import contextlib
import hashlib
import io
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Mapping, MutableMapping, NamedTuple, Optional

from flask import Request, Response
from PIL import Image as PILImage, ImageCms, ImageMath, ImageOps

from client_errors import (
    BadRequestError, ClientError, NotFoundError, traceback_without_messages,
)
from db_config import get_database
from floorplan_limits import UPLOAD_FORM_ALLOWANCE_BYTES
from tombstone import live
from utils.picture_type import picture_type

logger = logging.getLogger(__name__)

LOGOS_COLLECTION = "organization_logos"
logos_collection = get_database()[LOGOS_COLLECTION]

MAX_LOGO_BYTES = 1_000_000
MAX_LOGO_SIDE_PX = 5_000
LOGO_FIT_PX = 256
PNG_BIT_DEPTH_AT = 24
DECODERS = ("PNG", "JPEG", "WEBP")
PUBLIC_LOGO_CACHE_CONTROL = "public, max-age=300"

NOT_A_COLOUR = "Write the colour as # and six digits or letters from a to f, such as #1d3557."
NOT_A_LOOK = (
    "This look could not be read. Send a colour, a new logo or the logo's removal, "
    "and never a new logo with a removal."
)
LOGO_TOO_LARGE = f"This logo is larger than {MAX_LOGO_BYTES // 1_000_000} MB."
NOT_A_PICTURE = "This file is not a PNG, JPG or WebP."
TOO_MANY_PIXELS = (
    f"This logo has too many pixels. Send one at most {MAX_LOGO_SIDE_PX:,} pixels on each side."
)
UNREADABLE_LOGO = "This logo could not be read. Save it again as a PNG and send that."
NO_LOGO = "This organization has no logo."

A_COLOUR = re.compile(r"#[0-9a-fA-F]{6}")
A_VERSION = re.compile(r"[0-9a-f]{12}")


class LogoTooLarge(ClientError):
    status = 413

    def __init__(self):
        super().__init__(LOGO_TOO_LARGE)


class Logo(NamedTuple):
    id: str
    version: str
    width: int
    height: int


class Look(NamedTuple):
    colour: Optional[str]
    logo: Optional[Logo]

    def named(self) -> Dict[str, Optional[str]]:
        return {"colour": self.colour, "logo": self.logo.version if self.logo else None}


class Drawing(NamedTuple):
    png: bytes
    width: int
    height: int

    @property
    def version(self) -> str:
        return hashlib.sha256(self.png).hexdigest()[:12]


class Written(NamedTuple):
    before: Dict[str, Optional[str]]
    after: Dict[str, Optional[str]]
    served: Optional[Dict[str, Any]]


def _unread(organization: Mapping[str, Any], part: str) -> None:
    logger.warning(
        "The stored %s of organization %s could not be read", part, organization.get("id"))


def _stored_colour(organization: Mapping[str, Any], value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, str) and A_COLOUR.fullmatch(value):
        return value.lower()
    _unread(organization, "colour")
    return None


def _stored_logo(organization: Mapping[str, Any], value: Any) -> Optional[Logo]:
    if value is None:
        return None
    if isinstance(value, Mapping):
        logo = Logo(*(value.get(field) for field in Logo._fields))
        if (isinstance(logo.id, str) and logo.id
                and isinstance(logo.version, str) and A_VERSION.fullmatch(logo.version)
                and all(type(side) is int and side > 0 for side in (logo.width, logo.height))):
            return logo
    _unread(organization, "logo")
    return None


def _stored_look(organization: Mapping[str, Any]) -> Look:
    stored = organization.get("look")
    if stored is None:
        return Look(None, None)
    if not isinstance(stored, Mapping):
        _unread(organization, "look")
        return Look(None, None)
    return Look(_stored_colour(organization, stored.get("colour")),
                _stored_logo(organization, stored.get("logo")))


def served_look(organization: Optional[Mapping[str, Any]]) -> Optional[Dict[str, Any]]:
    if organization is None:
        return None
    look = _stored_look(organization)
    if look == Look(None, None):
        return None
    return {
        "organizationName": organization.get("name"),
        "colour": look.colour,
        "logoVersion": look.logo.version if look.logo else None,
    }


def serve_look_in(organization: MutableMapping[str, Any]) -> None:
    organization["look"] = served_look(organization)


def _colour_written(written: str) -> Optional[str]:
    if not written:
        return None
    if not A_COLOUR.fullmatch(written):
        raise BadRequestError(NOT_A_COLOUR)
    return written.lower()


def read_change(request: Request) -> Dict[str, Any]:
    if (request.content_length or 0) > MAX_LOGO_BYTES + UPLOAD_FORM_ALLOWANCE_BYTES:
        raise LogoTooLarge()
    fields = request.form.to_dict(flat=False)
    files = request.files.to_dict(flat=False)
    if (not (fields or files)
            or set(fields) - {"colour", "remove_logo"}
            or set(files) - {"logo"}
            or any(len(sent) != 1 for sent in [*fields.values(), *files.values()])
            or ("remove_logo" in fields and (fields["remove_logo"] != ["true"] or files))):
        raise BadRequestError(NOT_A_LOOK)
    change: Dict[str, Any] = {}
    if "colour" in fields:
        change["colour"] = _colour_written(fields["colour"][0])
    if "remove_logo" in fields:
        change["logo"] = None
    if files:
        change["logo"] = _drawn(files["logo"][0].read(MAX_LOGO_BYTES + 1))
    return change


def _unreadable(error: Exception) -> BadRequestError:
    logger.warning("An uploaded logo could not be read (%s)", type(error).__name__)
    return BadRequestError(UNREADABLE_LOGO)


def _opened(data: bytes) -> PILImage.Image:
    try:
        picture = PILImage.open(io.BytesIO(data), formats=DECODERS)
    except PILImage.DecompressionBombError:
        raise BadRequestError(TOO_MANY_PIXELS)
    except Exception as error:
        raise _unreadable(error)
    if max(picture.size) > MAX_LOGO_SIDE_PX:
        raise BadRequestError(TOO_MANY_PIXELS)
    return picture


def _scale_clear_colour_as_pixels_decode(picture: PILImage.Image, data: bytes) -> None:
    clear = picture.info.get("transparency")
    if clear is None or picture.format != "PNG":
        return
    bit_depth = data[PNG_BIT_DEPTH_AT]
    if picture.mode == "L" and bit_depth < 8:
        picture.info["transparency"] = clear * (255 // (2 ** bit_depth - 1))
    elif picture.mode == "RGB" and bit_depth == 16:
        picture.info["transparency"] = tuple(sample >> 8 for sample in clear)


def _in_eight_bits(picture: PILImage.Image) -> PILImage.Image:
    grey = picture.convert("I")
    eight_bits = grey.point(lambda value: value * (1 / 256)).convert("L")
    clear = picture.info.get("transparency")
    if clear is not None:
        eight_bits.putalpha(ImageMath.lambda_eval(
            lambda names: names["convert"]((names["grey"] != clear) * 255, "L"), grey=grey))
    return eight_bits


def _in_srgb(picture: PILImage.Image) -> PILImage.Image:
    profile = picture.info.get("icc_profile")
    if picture.mode.startswith("I"):
        picture = _in_eight_bits(picture)
    alpha = None
    if picture.has_transparency_data:
        with_alpha = picture.convert("RGBA")
        alpha = with_alpha.getchannel("A")
        if picture.mode in ("P", "PA"):
            picture = with_alpha
    if picture.mode == "CMYK":
        colours = picture
    else:
        colours = picture.convert("L" if picture.mode in ("1", "L", "LA") else "RGB")
    converted = None
    if profile:
        with contextlib.suppress(OSError, ImageCms.PyCMSError):
            converted = ImageCms.profileToProfile(
                colours, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.createProfile("sRGB"), outputMode="RGB")
    if converted is None:
        converted = colours.convert("RGB")
    if alpha is not None:
        converted.putalpha(alpha)
    return converted


def _drawn(data: bytes) -> Drawing:
    if len(data) > MAX_LOGO_BYTES:
        raise LogoTooLarge()
    if picture_type(data) is None:
        raise BadRequestError(NOT_A_PICTURE)
    picture = _opened(data)
    try:
        _scale_clear_colour_as_pixels_decode(picture, data)
        picture.load()
        drawing = _in_srgb(ImageOps.exif_transpose(picture))
        drawing.thumbnail((LOGO_FIT_PX, LOGO_FIT_PX))
        drawing.info.clear()
        out = io.BytesIO()
        drawing.save(out, "PNG")
    except Exception as error:
        raise _unreadable(error)
    return Drawing(out.getvalue(), *drawing.size)


def _store(organization_id: str, drawing: Drawing) -> Logo:
    logo = Logo(str(uuid.uuid4()), drawing.version, drawing.width, drawing.height)
    logos_collection.insert_one({
        "_id": logo.id,
        "organization_id": organization_id,
        "version": logo.version,
        "png": drawing.png,
        "stored_at": datetime.now(timezone.utc).isoformat(),
    })
    return logo


def _discard(organization_id: str, logo_id: str) -> None:
    try:
        logos_collection.delete_one({"_id": logo_id, "organization_id": organization_id})
    except Exception as error:
        logger.error(
            "A logo of organization %s was not deleted\n%s",
            organization_id, traceback_without_messages(error))


def _discard_unless_named(organizations: Any, organization_id: str, logo_id: str) -> None:
    try:
        organization = organizations.find_one(live({"id": organization_id}), {"id": 1, "look": 1})
    except Exception as error:
        logger.error(
            "A new logo of organization %s was kept, as it may be named\n%s",
            organization_id, traceback_without_messages(error))
        return
    named = _stored_look(organization or {}).logo
    if named is None or named.id != logo_id:
        _discard(organization_id, logo_id)


def write_look(organizations: Any, organization: Mapping[str, Any],
               change: Mapping[str, Any]) -> Optional[Written]:
    organization_id = organization["id"]
    stored = organization.get("look")
    before = _stored_look(organization).named()
    parts = dict(stored) if isinstance(stored, Mapping) else {}
    after = dict(before)
    added = replaced = None
    if "colour" in change and change["colour"] != before["colour"]:
        parts["colour"] = after["colour"] = change["colour"]
    if "logo" in change:
        drawing = change["logo"]
        version = drawing.version if drawing else None
        if version != before["logo"]:
            former = parts.get("logo")
            replaced = former.get("id") if isinstance(former, Mapping) else None
            added = _store(organization_id, drawing) if drawing else None
            parts["logo"] = added._asdict() if added else None
            after["logo"] = version
    if after == before:
        return Written(before, after, served_look(organization))

    try:
        written = organizations.update_one(
            live({"id": organization_id, "look": stored}), {"$set": {"look": parts}})
    except Exception:
        if added:
            _discard_unless_named(organizations, organization_id, added.id)
        raise
    if not written.matched_count:
        if added:
            _discard(organization_id, added.id)
        return None
    if replaced:
        _discard(organization_id, replaced)
    return Written(before, after, served_look({**organization, "look": parts}))


def _stored_png(organization_id: str, logo: Logo) -> Optional[bytes]:
    found = logos_collection.find_one({"_id": logo.id, "organization_id": organization_id})
    return bytes(found["png"]) if found else None


def logo_response(organization: Optional[Mapping[str, Any]], request: Request) -> Response:
    logo = _stored_look(organization or {}).logo
    if logo is None:
        raise NotFoundError(NO_LOGO)
    if request.if_none_match.contains_weak(logo.version):
        response = Response(status=304)
    else:
        png = _stored_png(organization["id"], logo)
        if png is None:
            raise NotFoundError(NO_LOGO)
        response = Response(png, mimetype="image/png")
    response.headers["Cache-Control"] = "private, no-cache"
    response.set_etag(logo.version)
    return response


def public_logo_response(organization: Optional[Mapping[str, Any]]) -> Optional[Response]:
    logo = _stored_look(organization or {}).logo
    png = _stored_png(organization["id"], logo) if logo else None
    if png is None:
        return None
    response = Response(png, mimetype="image/png")
    response.headers["Cache-Control"] = PUBLIC_LOGO_CACHE_CONTROL
    return response


def delete_logos_of(organization_id: str) -> None:
    logos_collection.delete_many({"organization_id": organization_id})
