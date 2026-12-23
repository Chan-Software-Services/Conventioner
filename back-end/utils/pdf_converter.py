import io
import logging
import threading
from typing import Any, List, Optional

import pypdfium2 as pdfium

logger = logging.getLogger(__name__)

_PDFIUM_LOCK = threading.Lock()

_POINTS_PER_INCH = 72


class UnreadablePdf(Exception):
    pass


class TooManyPages(Exception):
    pass


def pdf_to_images(
    pdf_bytes: bytes, dpi: int = 200, *, max_pages: Optional[int] = None,
    max_side_px: Optional[int] = None,
) -> List[bytes]:
    if not pdf_bytes:
        raise UnreadablePdf("no bytes")
    result = _render_pages_as_png(pdf_bytes, dpi / _POINTS_PER_INCH, max_pages, max_side_px)
    if not result:
        raise UnreadablePdf("no page could be drawn")
    return result


def _page_scale(page: Any, scale: float, max_side_px: Optional[int]) -> float:
    if max_side_px is None:
        return scale
    width, height = page.get_size()
    longer = max(width, height)
    if longer <= 0:
        return scale
    return min(scale, max_side_px / longer)


def _render_pages_as_png(
    pdf_bytes: bytes, scale: float, max_pages: Optional[int], max_side_px: Optional[int],
) -> List[bytes]:
    with _PDFIUM_LOCK:
        try:
            document = pdfium.PdfDocument(pdf_bytes)
        except pdfium.PdfiumError as e:
            raise UnreadablePdf(f"PDFium could not open it ({type(e).__name__})") from e
        try:
            if max_pages is not None and len(document) > max_pages:
                raise TooManyPages(f"{len(document)} pages")
            result: List[bytes] = []
            for index in range(len(document)):
                page = document[index]
                try:
                    try:
                        bitmap = page.render(scale=_page_scale(page, scale, max_side_px))
                    except pdfium.PdfiumError as e:
                        logger.warning("Failed to draw page %d: %s", index + 1, type(e).__name__)
                        continue
                    try:
                        buf = io.BytesIO()
                        bitmap.to_pil().save(buf, format="PNG")
                        result.append(buf.getvalue())
                    except Exception as e:
                        logger.warning("Failed to encode page %d as PNG: %s", index + 1, type(e).__name__)
                    finally:
                        bitmap.close()
                finally:
                    page.close()
            return result
        finally:
            document.close()
