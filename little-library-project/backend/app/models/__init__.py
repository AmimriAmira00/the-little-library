"""SQLAlchemy models. Importing this package registers every table on Base.metadata."""

from app.models.book import Book
from app.models.cover_image import CoverImage

__all__ = ["Book", "CoverImage"]
