import copy
import hashlib
import io
import logging
import struct
import zlib
from types import SimpleNamespace

import pytest
from PIL import Image, ImageCms, PngImagePlugin

import api.applicants as ApplicantsApi
import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.permissions as PermissionsApi
import db_config
import history as History
import organization_look as OrganizationLook
from conftest import (
    FakeApplicationsCollection, FakeOrganizations, FakeSlugMarketsCollection, install_organizations,
    sessions_load_through_get_user, skip_without_real_dependencies, stored_market,
)
from datatypes import MarketPhase

ORG = "ember-markets"
NAME = "Ember Markets"
LOOK_URL = f"/organizations/{ORG}/look"
LOGO_URL = f"{LOOK_URL}/logo"


def person(name):
    return SimpleNamespace(id=f"{name}-id", email=f"{name}@example.com")


OWNER, ADMIN, MEMBER, STRANGER = (person(n) for n in ("owner", "admin", "member", "stranger"))
PEOPLE = (OWNER, ADMIN, MEMBER, STRANGER)

NOT_A_COLOUR = "Write the colour as # and six digits or letters from a to f, such as #1d3557."
NOT_A_LOOK = ("This look could not be read. Send a colour, a new logo or the logo's removal, "
              "and never a new logo with a removal.")
NOT_THEIRS = "Only the organization's owner or its admins may change its look."
TOO_LARGE = "This logo is larger than 1 MB."
NOT_A_PICTURE = "This file is not a PNG, JPG or WebP."
TOO_MANY_PIXELS = "This logo has too many pixels. Send one at most 5,000 pixels on each side."
UNREADABLE = "This logo could not be read. Save it again as a PNG and send that."

RED, BLUE = (220, 30, 40), (20, 60, 200)


@pytest.fixture
def org(monkeypatch):
    organizations = install_organizations(monkeypatch, FakeOrganizations({
        "_id": "org-object-id", "id": ORG, "name": NAME,
        "people": {OWNER.id: "owner", ADMIN.id: "admin", MEMBER.id: "member"},
        "markets": [],
    }))
    by_email = {p.email: p for p in PEOPLE}
    by_id = {p.id: p for p in PEOPLE}
    monkeypatch.setattr(OrgsApi.UsersApi, "get_user", lambda email: by_email.get(email))
    monkeypatch.setattr(OrgsApi.UsersApi, "get_user_by_id", lambda user_id: by_id.get(user_id))
    monkeypatch.setattr(OrgsApi, "markets_collection", FakeApplicationsCollection())
    return organizations


@pytest.fixture
def logos(monkeypatch):
    fake = FakeApplicationsCollection()
    monkeypatch.setattr(OrganizationLook, "logos_collection", fake)
    return fake


@pytest.fixture
def history(monkeypatch):
    fake = FakeApplicationsCollection()
    monkeypatch.setattr(History, "history_collection", fake)
    return fake


@pytest.fixture
def signed_in(monkeypatch, org, logos, history):
    skip_without_real_dependencies()
    import app as app_module

    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    sessions_load_through_get_user(monkeypatch)
    accounts = {p.email: SimpleNamespace(
        **vars(p), is_active=True, is_authenticated=True, is_anonymous=False,
        get_id=lambda email=p.email: email) for p in PEOPLE}
    monkeypatch.setattr(OrgsApi.UsersApi, "get_user", accounts.get)

    def as_person(who=None):
        client = app_module.app.test_client()
        if who:
            with client.session_transaction() as session:
                session["_user_id"] = who.email
                session["_fresh"] = True
        return client

    return as_person


@pytest.fixture
def owner(signed_in):
    return signed_in(OWNER)


def put(client, colour=None, logo=None, remove=None, url=LOOK_URL, **fields):
    data = dict(fields)
    if colour is not None:
        data["colour"] = colour
    if logo is not None:
        data["logo"] = (io.BytesIO(logo), "logo.png")
    if remove is not None:
        data["remove_logo"] = remove
    return client.put(url, data=data, content_type="multipart/form-data")


def picture(size=(40, 20), mode="RGB", colour=RED, kind="PNG", **saving):
    out = io.BytesIO()
    Image.new(mode, size, colour).save(out, kind, **saving)
    return out.getvalue()


def stored_look(org):
    return org.doc.get("look")


def stored_picture(logos):
    [logo] = logos.documents
    return Image.open(io.BytesIO(logo["png"]))


def recorded(history):
    return [doc for doc in history.documents if doc.get("organization_id") == ORG]


def refusal(response):
    return response.status_code, response.get_json()["error"]


def chunks_of(png):
    at, kinds = 8, []
    while at < len(png):
        [length] = struct.unpack(">I", png[at:at + 4])
        kinds.append(png[at + 4:at + 8].decode("latin-1"))
        at += 12 + length
    return kinds


def png_of(width, height, depth, colour_type, data, clear=b""):
    def chunk(kind, body):
        return (struct.pack(">I", len(body)) + kind + body
                + struct.pack(">I", zlib.crc32(kind + body)))

    header = struct.pack(">IIBBBBB", width, height, depth, colour_type, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + (chunk(b"tRNS", clear) if clear else b"")
            + chunk(b"IDAT", zlib.compress(data)) + chunk(b"IEND", b""))


def png_claiming(width, height):
    return png_of(width, height, 8, 2, b"\x00")


def two_pixels(depth, colour_type, row, clear):
    return png_of(2, 1, depth, colour_type, b"\x00" + row, clear)


class TestTheColour:
    @pytest.mark.parametrize("sent, kept", [
        ("#1d3557", "#1d3557"), ("#F2B705", "#f2b705"), ("#FFFFFF", "#ffffff"),
        ("#000000", "#000000"),
    ])
    def test_any_colour_is_stored_as_sent_but_for_its_letters(self, owner, org, sent, kept):
        response = put(owner, colour=sent)

        assert response.status_code == 200
        assert response.get_json() == {
            "look": {"organizationName": NAME, "colour": kept, "logoVersion": None}}
        assert stored_look(org) == {"colour": kept}

    def test_an_empty_colour_takes_it_away(self, owner, org):
        put(owner, colour="#1d3557")

        response = put(owner, colour="")

        assert response.get_json() == {"look": None}
        assert stored_look(org) == {"colour": None}

    @pytest.mark.parametrize("sent", [
        "red", "1d3557", "#1d355", "#1d35577", "#1d355g", "#123", " #1d3557", "#1d3557\n",
    ])
    def test_a_colour_that_is_not_one_is_refused(self, owner, org, sent):
        assert refusal(put(owner, colour=sent)) == (400, NOT_A_COLOUR)
        assert stored_look(org) is None


class TestWhatABodyMaySay:
    @pytest.mark.parametrize("body", [
        {},
        {"colour": "#1d3557", "name": "Another name"},
        {"remove_logo": "false"},
        {"remove_logo": ""},
        {"logo": "not a file"},
        {"colour": ["#1d3557", "#000000"]},
    ], ids=["nothing", "another field", "remove false", "remove empty", "logo as text",
            "a colour twice"])
    def test_a_body_that_cannot_be_read_is_refused(self, owner, org, body):
        response = owner.put(LOOK_URL, data=body, content_type="multipart/form-data")

        assert refusal(response) == (400, NOT_A_LOOK)
        assert stored_look(org) is None

    def test_a_new_logo_with_a_removal_is_refused(self, owner, org, logos):
        assert refusal(put(owner, logo=picture(), remove="true")) == (400, NOT_A_LOOK)
        assert logos.documents == []

    @pytest.mark.parametrize("files", [
        {"colour": "a.png"}, {"picture": "a.png"}, {"logo": ["a.png", "b.png"]},
    ], ids=["a colour as a file", "another file", "two logos"])
    def test_a_file_the_body_has_no_room_for_is_refused(self, owner, logos, files):
        data = {
            field: [(io.BytesIO(picture()), name) for name in names]
            if isinstance(names, list) else (io.BytesIO(picture()), names)
            for field, names in files.items()
        }

        response = owner.put(LOOK_URL, data=data, content_type="multipart/form-data")

        assert refusal(response) == (400, NOT_A_LOOK)
        assert logos.documents == []

    def test_json_is_refused(self, owner):
        assert refusal(owner.put(LOOK_URL, json={"colour": "#1d3557"})) == (400, NOT_A_LOOK)


class TestWhoMayChangeIt:
    def test_an_admin_may(self, signed_in, org):
        assert put(signed_in(ADMIN), colour="#1d3557").status_code == 200

    @pytest.mark.parametrize("who", [MEMBER, STRANGER], ids=["a member", "a stranger"])
    def test_anyone_else_is_refused_before_the_file_is_read(self, signed_in, org, logos, who):
        client = signed_in(who)

        for body in (dict(logo=b"not a picture"), dict(logo=b"x" * 2_000_000),
                     dict(colour="#1d3557"), dict(colour="red")):
            assert refusal(put(client, **body)) == (403, NOT_THEIRS)

        assert stored_look(org) is None
        assert logos.documents == []

    def test_a_site_admin_who_is_none_of_its_people_is_refused(self, signed_in, monkeypatch):
        monkeypatch.setenv("SITE_ADMIN_EMAILS", STRANGER.email)

        assert refusal(put(signed_in(STRANGER), colour="#1d3557")) == (403, NOT_THEIRS)

    def test_signed_out_is_refused(self, signed_in, org):
        assert put(signed_in(), colour="#1d3557").status_code == 401
        assert stored_look(org) is None

    def test_an_organization_that_is_not_there_is_404(self, owner):
        response = put(owner, colour="#1d3557", url="/organizations/nowhere/look")

        assert response.status_code == 404


class TestTheLogoThatIsStored:
    @pytest.mark.parametrize("kind", ["PNG", "JPEG", "WEBP"])
    def test_png_jpeg_and_webp_are_taken_and_stored_as_our_png(self, owner, org, logos, kind):
        response = put(owner, logo=picture(kind=kind))

        assert response.status_code == 200
        [logo] = logos.documents
        version = hashlib.sha256(logo["png"]).hexdigest()[:12]
        assert logo["organization_id"] == ORG
        assert logo["version"] == version
        assert logo["stored_at"]
        assert stored_look(org) == {
            "logo": {"id": logo["_id"], "version": version, "width": 40, "height": 20}}
        assert response.get_json() == {
            "look": {"organizationName": NAME, "colour": None, "logoVersion": version}}
        assert stored_picture(logos).format == "PNG"

    @pytest.mark.parametrize("data", [
        b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        picture(kind="GIF"),
        b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n",
        b"<!doctype html><script>alert(1)</script>",
        b"",
    ], ids=["svg", "gif", "pdf", "html named logo.png", "empty"])
    def test_any_other_type_is_refused(self, owner, logos, data):
        assert refusal(put(owner, logo=data)) == (400, NOT_A_PICTURE)
        assert logos.documents == []

    def test_a_file_of_a_million_bytes_is_taken(self, owner):
        data = picture()

        assert put(owner, logo=data + bytes(1_000_000 - len(data))).status_code == 200

    @pytest.mark.parametrize("size", [1_000_001, 2_000_000])
    def test_a_larger_file_is_refused(self, owner, logos, size):
        data = picture()

        assert refusal(put(owner, logo=data + bytes(size - len(data)))) == (413, TOO_LARGE)
        assert logos.documents == []

    @pytest.mark.parametrize("width, height", [(5001, 10), (10, 5001), (100_000, 100_000)])
    def test_too_many_pixels_are_refused_before_decoding(self, owner, logos, width, height):
        assert refusal(put(owner, logo=png_claiming(width, height))) == (400, TOO_MANY_PIXELS)
        assert logos.documents == []

    @pytest.mark.parametrize("kind", ["JPEG", "WEBP"])
    def test_a_jpeg_or_a_webp_too_wide_is_refused_too(self, owner, logos, kind):
        assert refusal(put(owner, logo=picture((5001, 10), kind=kind))) == (400, TOO_MANY_PIXELS)
        assert logos.documents == []

    def test_five_thousand_pixels_a_side_are_taken(self, owner, logos):
        assert put(owner, logo=picture((5000, 5000), mode="1", colour=1)).status_code == 200
        assert stored_picture(logos).size == (256, 256)

    @pytest.mark.parametrize("data", [
        png_claiming(40, 20),
        picture(kind="PNG")[:-30],
        picture((200, 200), kind="JPEG")[:400],
        picture(kind="WEBP")[:40],
        b"\x89PNG\r\n\x1a\nnothing a decoder knows",
    ], ids=["short of pixels", "truncated png", "truncated jpeg", "truncated webp", "header only"])
    def test_a_file_that_will_not_decode_is_refused_in_words(self, owner, logos, data, caplog):
        with caplog.at_level(logging.WARNING, logger="organization_look"):
            assert refusal(put(owner, logo=data)) == (400, UNREADABLE)

        assert logos.documents == []
        [warning] = [r for r in caplog.records if r.name == "organization_look"]
        assert "could not be read" in warning.getMessage()

    @pytest.mark.parametrize("size, fitted", [
        ((600, 300), (256, 128)), ((300, 600), (128, 256)), ((40, 20), (40, 20)),
    ])
    def test_it_is_fitted_inside_256_without_enlarging(self, owner, org, logos, size, fitted):
        put(owner, logo=picture(size))

        assert stored_picture(logos).size == fitted
        assert (stored_look(org)["logo"]["width"], stored_look(org)["logo"]["height"]) == fitted

    def test_nothing_else_of_the_upload_is_kept(self, owner, logos):
        text = PngImagePlugin.PngInfo()
        text.add_text("Comment", "<script>alert(1)</script>")
        exif = Image.Exif()
        exif[0x010E] = "where it was taken"
        profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        data = picture(pnginfo=text, exif=exif, icc_profile=profile, dpi=(300, 300))

        put(owner, logo=data + b"<script>trailing</script>")

        [logo] = logos.documents
        assert set(chunks_of(logo["png"])) == {"IHDR", "IDAT", "IEND"}
        assert logo["png"].endswith(b"IEND\xaeB`\x82")
        assert b"script" not in logo["png"]

    def test_a_turned_jpeg_is_stored_upright(self, owner, logos):
        sideways = Image.new("RGB", (40, 20), BLUE)
        sideways.paste(RED, (0, 0, 20, 20))
        exif = Image.Exif()
        exif[0x0112] = 6
        out = io.BytesIO()
        sideways.save(out, "JPEG", quality=95, exif=exif)

        put(owner, logo=out.getvalue())

        upright = stored_picture(logos).convert("RGB")
        assert upright.size == (20, 40)
        assert upright.getpixel((10, 5)) == pytest.approx(RED, abs=8)
        assert upright.getpixel((10, 35)) == pytest.approx(BLUE, abs=8)

    def test_a_cmyk_jpeg_is_stored_as_rgb(self, owner, logos):
        put(owner, logo=picture(mode="CMYK", colour=(0, 255, 255, 0), kind="JPEG"))

        stored = stored_picture(logos)
        assert stored.mode == "RGB"
        assert stored.getpixel((5, 5)) == pytest.approx((255, 0, 0), abs=8)

    def test_a_palette_png_keeps_its_transparency(self, owner, logos):
        palette = Image.new("P", (40, 20), 0)
        palette.putpalette([0, 0, 0, *RED])
        palette.paste(1, (20, 0, 40, 20))
        out = io.BytesIO()
        palette.save(out, "PNG", transparency=0)

        put(owner, logo=out.getvalue())

        stored = stored_picture(logos)
        assert stored.mode == "RGBA"
        assert stored.getpixel((5, 5))[3] == 0
        assert stored.getpixel((30, 5)) == (*RED, 255)

    @pytest.mark.parametrize("mode, colour, clear", [
        ("L", 90, 90), ("RGB", RED, RED), ("I;16", 30000, 30000), ("1", 1, 1),
    ])
    def test_a_colour_marked_clear_stays_clear(self, owner, logos, mode, colour, clear):
        put(owner, logo=picture(mode=mode, colour=colour, transparency=clear))

        assert stored_picture(logos).convert("RGBA").getpixel((5, 5))[3] == 0

    @pytest.mark.parametrize("data, clear, opaque", [
        (two_pixels(4, 0, bytes([0xf0]), struct.pack(">H", 15)), 0, 1),
        (two_pixels(4, 0, bytes([0x50]), struct.pack(">H", 5)), 0, 1),
        (two_pixels(2, 0, bytes([0xc0]), struct.pack(">H", 3)), 0, 1),
        (two_pixels(16, 2, struct.pack(">6H", *[0x1234] * 3, *[0xabcd] * 3),
                    struct.pack(">3H", *[0x1234] * 3)), 0, 1),
        (two_pixels(16, 2, struct.pack(">6H", *[0xff00] * 3, 0, 0, 0),
                    struct.pack(">3H", *[0xff00] * 3)), 0, 1),
    ], ids=["4-bit white", "4-bit grey", "2-bit white", "16-bit colour", "16-bit white"])
    def test_a_colour_marked_clear_stays_clear_at_every_depth(
        self, owner, logos, data, clear, opaque,
    ):
        put(owner, logo=data)

        stored = stored_picture(logos).convert("RGBA")
        assert [stored.getpixel((x, 0))[3] for x in (clear, opaque)] == [0, 255]

    def test_a_sixteen_bit_grey_stays_grey(self, owner, logos):
        put(owner, logo=picture(mode="I;16", colour=0x8000))

        assert stored_picture(logos).convert("RGB").getpixel((5, 5)) == pytest.approx(
            (128, 128, 128), abs=1)

    def test_only_the_first_frame_of_an_animation_is_kept(self, owner, logos):
        out = io.BytesIO()
        Image.new("RGB", (40, 20), RED).save(
            out, "WEBP", save_all=True, lossless=True,
            append_images=[Image.new("RGB", (40, 20), BLUE)], duration=100)

        put(owner, logo=out.getvalue())

        stored = stored_picture(logos)
        assert getattr(stored, "n_frames", 1) == 1
        assert stored.convert("RGB").getpixel((5, 5)) == RED

    def test_its_colours_are_converted_by_its_profile(self, owner, logos):
        put(owner, logo=picture(colour=(255, 0, 0), icc_profile=red_and_green_swapped()))

        red, green, _blue = stored_picture(logos).convert("RGB").getpixel((5, 5))
        assert green > 200 and red < 60

    def test_a_profile_that_cannot_be_read_is_ignored(self, owner, logos):
        put(owner, logo=picture(icc_profile=b"not a profile"))

        assert stored_picture(logos).convert("RGB").getpixel((5, 5)) == RED


def red_and_green_swapped():
    profile = bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    [count] = struct.unpack(">I", profile[128:132])
    entries = {bytes(profile[at:at + 4]): at for at in range(132, 132 + 12 * count, 12)}
    red, green = entries[b"rXYZ"], entries[b"gXYZ"]
    profile[red + 4:red + 12], profile[green + 4:green + 12] = (
        profile[green + 4:green + 12], profile[red + 4:red + 12])
    return bytes(profile)


class TestAPartLeftOut:
    def test_a_logo_sent_alone_keeps_a_colour_another_admin_set_since(self, signed_in, org):
        put(signed_in(OWNER), colour="#1d3557")
        put(signed_in(ADMIN), colour="#c8102e")

        response = put(signed_in(OWNER), logo=picture())

        assert response.get_json()["look"]["colour"] == "#c8102e"
        assert stored_look(org)["colour"] == "#c8102e"

    def test_a_colour_sent_alone_keeps_the_logo(self, owner, org):
        put(owner, logo=picture())
        logo = stored_look(org)["logo"]

        put(owner, colour="#1d3557")

        assert stored_look(org) == {"logo": logo, "colour": "#1d3557"}


class TestReplacingAndRemoving:
    def test_a_new_logo_deletes_the_old_one(self, owner, org, logos):
        put(owner, logo=picture(colour=RED))
        put(owner, logo=picture(colour=BLUE))

        [kept] = logos.documents
        assert stored_look(org)["logo"]["id"] == kept["_id"]
        assert stored_picture(logos).convert("RGB").getpixel((5, 5)) == BLUE

    def test_removing_the_logo_deletes_it(self, owner, org, logos):
        put(owner, colour="#1d3557", logo=picture())

        response = put(owner, remove="true")

        assert response.get_json() == {
            "look": {"organizationName": NAME, "colour": "#1d3557", "logoVersion": None}}
        assert stored_look(org) == {"colour": "#1d3557", "logo": None}
        assert logos.documents == []

    def test_a_delete_that_fails_is_logged_and_changes_no_answer(
        self, owner, logos, monkeypatch, caplog,
    ):
        put(owner, logo=picture(colour=RED))

        def lost(_query):
            raise RuntimeError("the connection was lost at " + "-".join(("secret", "host")))

        monkeypatch.setattr(logos, "delete_one", lost)

        response = put(owner, logo=picture(colour=BLUE))

        assert response.status_code == 200
        assert "RuntimeError" in caplog.text
        assert "secret-host" not in caplog.text

    def test_a_save_that_loses_to_another_is_409_and_keeps_the_winners_logo(
        self, owner, org, logos, history,
    ):
        winner = {"id": "winners-logo", "version": "aaaaaaaaaaaa", "width": 1, "height": 1}

        def the_other_admin_saves():
            logos.insert_one({"_id": winner["id"], "organization_id": ORG, "png": b"winner"})
            org.doc["look"] = {"logo": winner}

        org.before_write = the_other_admin_saves

        response = put(owner, logo=picture())

        assert response.status_code == 409
        assert response.get_json()["code"] == "organization_changed"
        assert stored_look(org) == {"logo": winner}
        assert [doc["_id"] for doc in logos.documents] == ["winners-logo"]
        assert recorded(history) == []

    def test_an_organization_deleted_meanwhile_is_404_and_keeps_no_logo(self, owner, org, logos):
        org.before_write = lambda: org.doc.update(deleting={"by": OWNER.email})

        assert put(owner, logo=picture()).status_code == 404
        assert logos.documents == []

    def test_a_write_that_fails_removes_the_new_logo(self, owner, org, logos):
        org.cut_at = 1

        assert put(owner, logo=picture()).status_code == 500
        assert logos.documents == []

    def test_a_write_whose_answer_is_lost_keeps_the_logo_the_organization_names(
        self, owner, org, logos, monkeypatch,
    ):
        update_one = org.update_one

        def applied_then_lost(*args, **kwargs):
            update_one(*args, **kwargs)
            raise RuntimeError("the answer was lost")

        monkeypatch.setattr(org, "update_one", applied_then_lost)

        assert put(owner, logo=picture()).status_code == 500
        assert [doc["_id"] for doc in logos.documents] == [stored_look(org)["logo"]["id"]]

    def test_a_write_and_a_read_back_that_both_fail_keep_the_new_logo(
        self, owner, org, logos, monkeypatch,
    ):
        def the_database_goes(*_args, **_kwargs):
            def gone(*_args, **_kwargs):
                raise RuntimeError("the connection was lost")

            monkeypatch.setattr(org, "find_one", gone)
            raise RuntimeError("the connection was lost")

        monkeypatch.setattr(org, "update_one", the_database_goes)

        assert put(owner, logo=picture()).status_code == 500
        assert len(logos.documents) == 1


class TestAnUnchangedLook:
    @pytest.mark.parametrize("again", [
        {"colour": "#1d3557"}, {"colour": "#1D3557"}, {"logo": picture()},
        {"colour": "#1d3557", "logo": picture()},
    ], ids=["colour", "colour in capitals", "logo", "both"])
    def test_writes_and_records_nothing(self, owner, org, logos, history, again):
        put(owner, colour="#1d3557", logo=picture())
        writes, records, [logo] = len(org.writes), len(recorded(history)), logos.documents

        response = put(owner, **again)

        assert response.status_code == 200
        assert response.get_json()["look"]["logoVersion"] == logo["version"]
        assert (len(org.writes), len(recorded(history))) == (writes, records)
        assert logos.documents == [logo]

    @pytest.mark.parametrize("nothing", [{"remove": "true"}, {"colour": ""}])
    def test_taking_away_what_is_not_there_writes_nothing(self, owner, org, history, nothing):
        response = put(owner, **nothing)

        assert response.get_json() == {"look": None}
        assert org.writes == []
        assert recorded(history) == []


class TestTheHistory:
    def test_one_entry_a_change_names_each_part_before_and_after(self, owner, logos, history):
        put(owner, colour="#1d3557", logo=picture())
        [logo] = logos.documents

        [entry] = recorded(history)
        assert (entry["action"], entry["kind"]) == ("change-organization", "look_changed")
        assert entry["actor"] == OWNER.email
        assert entry["detail"] == {
            "before": {"colour": None, "logo": None},
            "after": {"colour": "#1d3557", "logo": logo["version"]},
        }

    def test_a_part_left_alone_is_not_named(self, owner, history):
        put(owner, colour="#1d3557")
        put(owner, colour="#c8102e")

        assert recorded(history)[-1]["detail"] == {
            "before": {"colour": "#1d3557"}, "after": {"colour": "#c8102e"}}


class TestServingTheLogo:
    @pytest.mark.parametrize("who", [OWNER, ADMIN, MEMBER], ids=["owner", "admin", "member"])
    def test_its_people_get_the_png(self, signed_in, logos, who):
        put(signed_in(OWNER), logo=picture())
        [logo] = logos.documents

        response = signed_in(who).get(f"{LOGO_URL}?v=whatever")

        assert response.status_code == 200
        assert response.data == logo["png"]
        assert response.mimetype == "image/png"
        assert response.headers["Cache-Control"] == "private, no-cache"
        assert response.headers["ETag"] == f'"{logo["version"]}"'
        assert response.headers["X-Content-Type-Options"] == "nosniff"

    def test_a_known_tag_is_304_after_the_same_check(self, signed_in, logos):
        put(signed_in(OWNER), logo=picture())
        [logo] = logos.documents
        known = {"If-None-Match": f'"{logo["version"]}"'}

        answer = signed_in(MEMBER).get(LOGO_URL, headers=known)

        assert (answer.status_code, answer.data) == (304, b"")
        assert answer.headers["ETag"] == f'"{logo["version"]}"'
        assert answer.headers["Cache-Control"] == "private, no-cache"
        assert signed_in(STRANGER).get(LOGO_URL, headers=known).status_code == 404

    def test_anyone_else_is_404(self, signed_in):
        put(signed_in(OWNER), logo=picture())

        assert signed_in(STRANGER).get(LOGO_URL).status_code == 404
        assert signed_in(OWNER).get("/organizations/nowhere/look/logo").status_code == 404

    def test_signed_out_is_401(self, signed_in):
        assert signed_in().get(LOGO_URL).status_code == 401

    def test_no_logo_is_404(self, owner):
        put(owner, colour="#1d3557")

        assert owner.get(LOGO_URL).status_code == 404

    def test_a_logo_whose_file_is_gone_is_404(self, owner, logos):
        put(owner, logo=picture())
        logos.documents = []

        assert owner.get(LOGO_URL).status_code == 404


def both_reads(client):
    one = client.get(f"/organizations/{ORG}").get_json()["organization"]
    [listed] = client.get("/organizations").get_json()["organizations"]
    return one, listed


class TestTheReads:
    def test_serve_the_look_and_never_the_logos_id(self, signed_in, logos):
        put(signed_in(OWNER), colour="#1d3557", logo=picture())
        [logo] = logos.documents

        for read in both_reads(signed_in(MEMBER)):
            assert read["look"] == {
                "organizationName": NAME, "colour": "#1d3557", "logoVersion": logo["version"]}
            assert logo["_id"] not in str(read)

    def test_an_organization_with_no_look_reads_null(self, owner):
        for read in both_reads(owner):
            assert read["look"] is None

    def test_a_stored_theme_still_reads_and_is_not_served(self, owner, org):
        org.doc["theme"] = {"primary_color": "#000000", "secondary_color": "#ffffff"}

        for read in both_reads(owner):
            assert read["name"] == NAME
            assert "theme" not in read

    @pytest.mark.parametrize("stored, colour, logo_version", [
        ({"colour": "tangerine-secret", "logo": {
            "id": "l1", "version": "abc123abc123", "width": 1, "height": 1}},
         None, "abc123abc123"),
        ({"colour": "#1d3557", "logo": {"id": "tangerine-secret", "version": "v"}},
         "#1d3557", None),
        ({"colour": "#1d3557", "logo": "tangerine-secret"}, "#1d3557", None),
        ({"colour": 7, "logo": {"id": "l1", "version": "", "width": True, "height": 1}},
         None, None),
        ("tangerine-secret", None, None),
    ], ids=["colour", "logo short a field", "logo not a record", "both", "look not a record"])
    def test_a_part_that_cannot_be_read_is_absent_and_logged_without_its_value(
        self, owner, org, caplog, stored, colour, logo_version,
    ):
        org.doc["look"] = stored
        expected = None if colour is None and logo_version is None else {
            "organizationName": NAME, "colour": colour, "logoVersion": logo_version}

        with caplog.at_level(logging.WARNING):
            for read in both_reads(owner):
                assert read["look"] == expected

        assert ORG in caplog.text
        assert "tangerine-secret" not in caplog.text

    def test_a_change_of_one_part_leaves_an_unreadable_other_as_it_was(self, owner, org):
        org.doc["look"] = {"colour": "tangerine"}

        put(owner, logo=picture())

        assert stored_look(org)["colour"] == "tangerine"


class TestDeletingTheOrganization:
    def test_deletes_every_logo_under_its_id_and_no_other(self, owner, logos):
        put(owner, logo=picture())
        logos.insert_one({"_id": "orphan", "organization_id": ORG, "png": b"left behind"})
        logos.insert_one({"_id": "theirs", "organization_id": "another-org", "png": b"kept"})

        response = owner.delete(f"/organizations/{ORG}")

        assert response.status_code == 200
        assert [doc["_id"] for doc in logos.documents] == ["theirs"]


@pytest.fixture
def markets(monkeypatch, org):
    monkeypatch.setattr(PermissionsApi, "organizations_collection", org)
    collection = FakeSlugMarketsCollection([])
    monkeypatch.setattr(MarketsApi, "markets_collection", collection)
    monkeypatch.setattr(db_config, "get_database", lambda: {"markets": collection})

    def stored(phase=MarketPhase.APPLICATIONS, intake_mode="form", **overrides):
        fields = {"organizationId": ORG, "roles": {OWNER.id: "owner"}, **overrides}
        collection.docs = [{**stored_market(phase, intakeMode=intake_mode, **fields), "_id": "m1"}]
        return collection

    return stored


MARKET_URL = "/markets/market-123"


def market_read(client):
    response = client.get(MARKET_URL)
    assert response.status_code == 200, response.get_json()
    return response.get_json()["market"]


class TestTheMarketRead:
    def test_carries_the_organizations_look(self, signed_in, markets, logos):
        put(signed_in(OWNER), colour="#1d3557", logo=picture())
        [logo] = logos.documents
        markets()

        served = market_read(signed_in(OWNER))["organizationLook"]

        assert served == {
            "organizationName": NAME, "colour": "#1d3557", "logoVersion": logo["version"]}

    @pytest.mark.parametrize("organization", [
        {}, {"organizationId": None}, {"organizationId": "gone-markets"},
    ], ids=["no look", "no organization", "no such organization"])
    def test_reads_null_without_one_to_carry(self, signed_in, markets, organization):
        markets(**organization)

        assert market_read(signed_in(OWNER))["organizationLook"] is None

    def test_reads_null_for_a_deleted_organization(self, signed_in, markets, org):
        put(signed_in(OWNER), colour="#1d3557")
        org.doc["deleting"] = {"at": "2026-12-01T00:00:00+00:00"}
        markets()

        assert market_read(signed_in(OWNER))["organizationLook"] is None

    def test_a_change_is_in_the_next_read_of_every_market_and_writes_none(
        self, signed_in, markets, monkeypatch,
    ):
        collection = markets()
        archived = {
            **collection.docs[0], "_id": "m2", "id": "market-456",
            "phase": MarketPhase.ARCHIVED.value,
        }
        collection.docs.append(archived)
        monkeypatch.setattr(OrgsApi, "markets_collection", collection)
        before = copy.deepcopy(collection.docs)
        owner = signed_in(OWNER)

        for colour in ("#1d3557", "#c8102e"):
            put(owner, colour=colour)

            for market_id in ("market-123", "market-456"):
                read = owner.get(f"/markets/{market_id}").get_json()["market"]
                assert read["organizationLook"]["colour"] == colour

        assert collection.docs == before


SLUG = "test-market"
PAGE_URL = f"/public/markets/{SLUG}/vendor-page"


def public_read(signed_in):
    response = signed_in().get(PAGE_URL)
    assert response.status_code == 200, response.get_json()
    return response


class TestThePublicRead:
    def test_carries_the_organizations_look(self, signed_in, markets, logos):
        put(signed_in(OWNER), colour="#1d3557", logo=picture())
        [logo] = logos.documents
        markets()

        response = public_read(signed_in)

        assert response.get_json()["look"] == {
            "organizationName": NAME, "colour": "#1d3557", "logoVersion": logo["version"]}
        assert logo["_id"] not in response.get_data(as_text=True)

    @pytest.mark.parametrize("organization", [
        {}, {"organizationId": None}, {"organizationId": "gone-markets"},
    ], ids=["no look", "no organization", "no such organization"])
    def test_has_null_and_no_name_without_a_look(self, signed_in, markets, organization):
        markets(**organization)

        response = public_read(signed_in)

        assert response.get_json()["look"] is None
        assert NAME not in response.get_data(as_text=True)

    def test_has_null_for_a_deleted_organization(self, signed_in, markets, org):
        put(signed_in(OWNER), colour="#1d3557")
        org.doc["deleting"] = {"at": "2026-12-01T00:00:00+00:00"}
        markets()

        assert public_read(signed_in).get_json()["look"] is None

    @pytest.mark.parametrize("phase", [MarketPhase.APPLICATIONS, MarketPhase.ARCHIVED])
    def test_a_change_is_in_the_next_read(self, signed_in, markets, phase):
        markets(phase)

        for colour in ("#1d3557", "#c8102e"):
            put(signed_in(OWNER), colour=colour)

            assert public_read(signed_in).get_json()["look"]["colour"] == colour


MARKET_LOGO_URL = f"{MARKET_URL}/organization-logo"
A_VIEWER_OUTSIDE_THE_ORGANIZATION = {OWNER.id: "owner", STRANGER.id: "viewer"}


class TestTheMarketsLogo:
    def test_serves_whoever_reads_the_market_as_the_organizations_route_does(
        self, signed_in, owner, markets,
    ):
        put(owner, logo=picture())
        markets(roles=A_VIEWER_OUTSIDE_THE_ORGANIZATION)
        own = owner.get(f"{LOOK_URL}/logo")

        response = signed_in(STRANGER).get(MARKET_LOGO_URL)

        assert response.status_code == 200
        assert response.data == own.data
        for header in ("Content-Type", "Cache-Control", "ETag", "X-Content-Type-Options"):
            assert response.headers[header] == own.headers[header]

    def test_answers_the_version_the_reader_has_with_304(self, owner, markets):
        put(owner, logo=picture())
        markets()
        tag = owner.get(MARKET_LOGO_URL).headers["ETag"]

        response = owner.get(MARKET_LOGO_URL, headers={"If-None-Match": tag})

        assert response.status_code == 304
        assert response.data == b""

    def test_refuses_a_person_with_no_role_as_the_market_read_does(
        self, signed_in, owner, markets,
    ):
        put(owner, logo=picture())
        markets()
        stranger = signed_in(STRANGER)
        read = stranger.get(MARKET_URL)

        response = stranger.get(MARKET_LOGO_URL)

        assert (response.status_code, response.get_json()) == (read.status_code, read.get_json())
        assert response.status_code == 404

    @pytest.mark.parametrize("overrides", [{}, {"organizationId": None},
                                           {"organizationId": "no-such-organization"}],
                             ids=["no logo", "no organization", "no such organization"])
    def test_answers_that_there_is_no_logo(self, owner, markets, overrides):
        put(owner, colour="#1d3557")
        markets(**overrides)

        response = owner.get(MARKET_LOGO_URL)

        assert response.status_code == 404
        assert response.get_json() == {"error": OrganizationLook.NO_LOGO}


PUBLIC_LOGO_URL = f"/public/markets/{SLUG}/logo"
NO_SUCH_MARKET = {"error": ApplicantsApi.MARKET_NOT_FOUND}
EVERY_INTAKE = ("form", "google_form")


@pytest.fixture
def a_logo(owner):
    assert put(owner, logo=picture()).status_code == 200


@pytest.mark.usefixtures("a_logo")
class TestThePublicLogo:
    def test_serves_anyone_the_png_for_five_minutes(self, signed_in, logos, markets):
        markets()
        [stored] = logos.documents

        response = signed_in().get(f"{PUBLIC_LOGO_URL}?v=whatever")

        assert response.status_code == 200
        assert response.data == bytes(stored["png"])
        assert response.headers["Content-Type"] == "image/png"
        assert response.headers["Cache-Control"] == "public, max-age=300"
        assert response.headers["X-Content-Type-Options"] == "nosniff"

    @pytest.mark.parametrize("intake_mode", EVERY_INTAKE)
    @pytest.mark.parametrize("results_published", [False, True])
    @pytest.mark.parametrize("phase", list(MarketPhase))
    def test_serves_exactly_the_markets_the_vendor_page_read_serves(
        self, signed_in, markets, phase, results_published, intake_mode,
    ):
        markets(phase=phase, intake_mode=intake_mode, resultsPublished=results_published)
        anyone = signed_in()
        page = anyone.get(PAGE_URL)

        response = anyone.get(PUBLIC_LOGO_URL)

        assert response.status_code == page.status_code
        if response.status_code != 200:
            assert response.get_json() == NO_SUCH_MARKET

    @pytest.mark.parametrize("phase,intake_mode", [
        (MarketPhase.DRAFT, "form"),
        (MarketPhase.DRAFT, "google_form"),
        (MarketPhase.APPLICATIONS, "google_form"),
    ], ids=["draft", "Google Form draft", "Google Form before results"])
    def test_keeps_the_logo_of_a_market_with_no_public_page(
        self, signed_in, markets, phase, intake_mode,
    ):
        markets(phase=phase, intake_mode=intake_mode)

        response = signed_in().get(PUBLIC_LOGO_URL)

        assert (response.status_code, response.get_json()) == (404, NO_SUCH_MARKET)

    @pytest.mark.parametrize("overrides", [{"organizationId": None},
                                           {"organizationId": "no-such-organization"},
                                           {"slug": "another-market"}],
                             ids=["no organization", "no such organization", "no such address"])
    def test_answers_as_no_market_when_there_is_no_logo_to_serve(
        self, signed_in, markets, overrides,
    ):
        markets(**overrides)

        response = signed_in().get(PUBLIC_LOGO_URL)

        assert (response.status_code, response.get_json()) == (404, NO_SUCH_MARKET)

    def test_answers_as_no_market_for_an_organization_with_no_logo(
        self, signed_in, owner, markets,
    ):
        put(owner, remove="true", colour="#1d3557")
        markets()

        response = signed_in().get(PUBLIC_LOGO_URL)

        assert (response.status_code, response.get_json()) == (404, NO_SUCH_MARKET)

    def test_answers_as_no_market_when_the_logos_file_is_gone(self, signed_in, logos, markets):
        markets()
        logos.documents.clear()

        response = signed_in().get(PUBLIC_LOGO_URL)

        assert (response.status_code, response.get_json()) == (404, NO_SUCH_MARKET)


class TestNoRouteTakesALogosId:
    def test_every_logo_route_is_addressed_by_its_organization_or_market(self):
        import app as app_module

        rules = [rule for rule in app_module.app.url_map.iter_rules()
                 if "logo" in rule.rule.replace("logout", "")]

        assert {(rule.rule, tuple(sorted(rule.arguments))) for rule in rules} == {
            ("/organizations/<org_id>/look/logo", ("org_id",)),
            ("/markets/<market_id>/organization-logo", ("market_id",)),
            ("/public/markets/<market_slug>/logo", ("market_slug",)),
        }

    def test_a_floorplan_route_given_one_finds_no_image(self, owner, logos):
        put(owner, logo=picture())
        [stored] = logos.documents

        for ask in (owner.get, owner.delete):
            response = ask(f"/floorplans/{stored['_id']}")

            assert (response.status_code, response.get_json()) == (
                404, {"error": "Image not found"})
        assert logos.documents == [stored]
