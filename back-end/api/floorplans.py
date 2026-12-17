import io
import logging
from typing import Callable, Optional, Tuple

from bson import ObjectId
from flask import Blueprint, Response, request, jsonify, send_file
from flask_login import login_required
from PIL import Image as PILImage

from api.floorplans_access import image_asking, image_refusal, market_refusal
import api.market_actions as Actions
from client_errors import traceback_without_messages
import floorplan_limits as Limits
import api.markets as MarketsApi
import history as History
import usage_limits as UsageLimits
from services.gridfs_service import bytes_held_for_markets, delete_image, get_image, upload_image
from utils.pdf_converter import TooManyPages, UnreadablePdf, pdf_to_images

logger = logging.getLogger(__name__)

floorplans_bp = Blueprint("floorplans", __name__)


def _get_image_dimensions(image_data: bytes):
    try:
        img = PILImage.open(io.BytesIO(image_data))
        return img.size
    except Exception as exc:
        logger.warning("Could not determine image dimensions: %s", type(exc).__name__)
        return (0, 0)


def detect_mimetype(image_data: bytes) -> str:
    try:
        img = PILImage.open(io.BytesIO(image_data))
        fmt = img.format
        if fmt:
            return f"image/{fmt.lower()}"
    except Exception:
        pass
    return "image/png"


PDF = "application/pdf"

PDF_HEADER_WITHIN = 1024

NOT_A_FLOORPLAN = "This file is not a PNG, JPG, WebP or PDF."


def uploaded_type(data: bytes) -> Optional[str]:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if b"%PDF-" in data[:PDF_HEADER_WITHIN]:
        return PDF
    return None


def _sent_as_pdf(file) -> bool:
    return (file.content_type or "").lower() == PDF or (file.filename or "").lower().endswith(".pdf")


def _within_the_bytes_quota(market_id: str, adding: int,
                            store: Callable[[], Tuple[Response, int]]) -> Tuple[Response, int]:
    organization = None
    if UsageLimits.limits_on():
        context = MarketsApi.load_market_context(market_id)
        organization = context.organization_dict if context else None
    if not organization:
        return store()
    organization_id = organization["id"]
    with UsageLimits.reservation(UsageLimits.floorplan_bytes_key(organization_id), adding) as ahead:
        sentence = UsageLimits.floorplan_bytes_refusal(
            organization.get("name") or "",
            lambda: bytes_held_for_markets(
                MarketsApi.organization_market_ids(organization_id)) + ahead,
            adding)
        if sentence is not None:
            return jsonify({"error": sentence}), 400
        return store()


@floorplans_bp.route("/upload", methods=["POST"])
@login_required
def upload_floorplan():
    length = request.content_length
    if length is not None and length > Limits.MAX_UPLOAD_BYTES + Limits.UPLOAD_FORM_ALLOWANCE_BYTES:
        return jsonify({"error": Limits.UPLOAD_TOO_LARGE}), 413
    try:
        market_id = request.form.get("market_id")
        refusal = market_refusal(market_id, Actions.CHANGE_SETUP, edits=True)
        if refusal:
            return refusal

        file = request.files.get("file")
        if not file:
            return jsonify({"error": "No file provided"}), 400

        file_bytes = file.read()
        if not file_bytes:
            return jsonify({"error": "Empty file"}), 400
        if len(file_bytes) > Limits.MAX_UPLOAD_BYTES:
            return jsonify({"error": Limits.UPLOAD_TOO_LARGE}), 413

        filename = file.filename or "floorplan"
        kind = uploaded_type(file_bytes)
        if kind is None:
            if _sent_as_pdf(file):
                return jsonify({"error": Limits.unreadable_pdf(filename)}), 400
            return jsonify({"error": NOT_A_FLOORPLAN}), 400

        if kind == PDF:
            try:
                page_images = pdf_to_images(
                    file_bytes, max_pages=Limits.MAX_PDF_PAGES,
                    max_side_px=Limits.MAX_PDF_PAGE_SIDE_PX)
            except TooManyPages:
                return jsonify({"error": Limits.TOO_MANY_PDF_PAGES}), 400
            except UnreadablePdf as exc:
                logger.info("Refused an unreadable PDF for market %s: %s", market_id, exc)
                return jsonify({"error": Limits.unreadable_pdf(filename)}), 400

            def store_the_pages() -> Tuple[Response, int]:
                pages = []
                for i, page_bytes in enumerate(page_images):
                    page_filename = f"{filename}_page_{i + 1}.png"
                    gridfs_id = upload_image(page_bytes, page_filename, market_id)
                    width, height = _get_image_dimensions(page_bytes)
                    pages.append({
                        "gridfs_id": gridfs_id,
                        "width": width,
                        "height": height,
                    })
                return jsonify({"pages": pages}), 201

            return _within_the_bytes_quota(
                market_id, sum(len(page) for page in page_images), store_the_pages)

        def store_the_image() -> Tuple[Response, int]:
            gridfs_id = upload_image(file_bytes, filename, market_id)
            width, height = _get_image_dimensions(file_bytes)
            return jsonify({
                "gridfs_id": gridfs_id,
                "width": width,
                "height": height,
            }), 201

        return _within_the_bytes_quota(market_id, len(file_bytes), store_the_image)

    except Exception as exc:
        logger.error("Error uploading floorplan\n%s", traceback_without_messages(exc))
        return jsonify({"error": "Internal server error"}), 500


@floorplans_bp.route("/<gridfs_id>", methods=["GET"])
@login_required
def get_floorplan(gridfs_id: str):
    if image_refusal(gridfs_id, Actions.READ, edits=False):
        return jsonify({"error": "Image not found"}), 404

    tag = str(ObjectId(gridfs_id))
    if request.if_none_match.contains_weak(tag):
        unchanged = Response(status=304)
        return _asked_about_again(unchanged, tag)

    image_data = get_image(gridfs_id)
    if image_data is None:
        return jsonify({"error": "Image not found"}), 404

    mimetype = detect_mimetype(image_data)
    return _asked_about_again(send_file(io.BytesIO(image_data), mimetype=mimetype), tag)


def _asked_about_again(response: Response, tag: str) -> Response:
    response.headers["Cache-Control"] = "private, no-cache"
    response.set_etag(tag)
    return response


@floorplans_bp.route("/<gridfs_id>", methods=["DELETE"])
@login_required
def delete_floorplan(gridfs_id: str):
    try:
        asked, refusal = image_asking(gridfs_id, Actions.CHANGE_SETUP, edits=True)
        if refusal:
            return refusal

        success = delete_image(gridfs_id)
        if not success:
            return jsonify({"error": "Image not found"}), 404
        asked.record(
            kind=History.FLOORPLAN_IMAGE_DELETED, subject={"image_id": gridfs_id},
            detail=lambda: History.changes({"image_id": gridfs_id}, {"image_id": None}),
        )

        return jsonify({"message": "Image deleted successfully"}), 200

    except Exception as exc:
        logger.error("Error deleting floorplan %s\n%s", gridfs_id, traceback_without_messages(exc))
        return jsonify({"error": "Internal server error"}), 500
