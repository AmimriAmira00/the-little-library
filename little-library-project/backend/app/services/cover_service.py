"""Business rules for uploaded cover images."""

import re
import uuid

from app.core.errors import AppError, NotFoundError
from app.models.cover_image import CoverImage
from app.repositories.book_repository import BookRepository
from app.repositories.cover_repository import CoverRepository

COVER_URL_PREFIX = "/api/uploads/covers/"
_UPLOADED_COVER_URL = re.compile(r"^/api/uploads/covers/([0-9a-fA-F-]{36})$")


def sniff_image_type(data: bytes) -> str | None:
    """Detect the image type from the first bytes instead of trusting the client."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


class CoverService:
    def __init__(self, covers: CoverRepository, books: BookRepository, max_bytes: int) -> None:
        self.covers = covers
        self.books = books
        self.max_bytes = max_bytes

    def store(self, data: bytes) -> str:
        """Validate and store an uploaded image; returns the address to save on the book."""
        if not data:
            raise AppError("Choose an image file to upload.", 422)
        if len(data) > self.max_bytes:
            raise AppError("The cover image must be 2 MB or smaller.", 413)
        content_type = sniff_image_type(data)
        if content_type is None:
            raise AppError("Cover images must be JPEG, PNG, WebP or GIF files.", 415)
        cover = self.covers.add(CoverImage(content_type=content_type, byte_size=len(data), data=data))
        return f"{COVER_URL_PREFIX}{cover.id}"

    def get(self, cover_id: uuid.UUID) -> CoverImage:
        cover = self.covers.get(cover_id)
        if cover is None:
            raise NotFoundError("That cover image does not exist.")
        return cover

    def remove_if_unused(self, url: str | None) -> None:
        """Delete an uploaded cover once no book points at it any more."""
        if not url:
            return
        match = _UPLOADED_COVER_URL.match(url)
        if not match or self.books.is_cover_referenced(url):
            return
        try:
            cover = self.covers.get(uuid.UUID(match.group(1)))
        except ValueError:
            return
        if cover is not None:
            self.covers.delete(cover)
