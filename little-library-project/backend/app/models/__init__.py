"""SQLAlchemy models. Importing this package registers every table on Base.metadata."""

from app.models.book import Book
from app.models.cover_image import CoverImage
from app.models.notebook_attachment import NotebookAttachment
from app.models.notebook_entry import NotebookEntry
from app.models.reading import BookStamp, BookTag, Category, ReadingEvent, Tag
from app.models.sync import SyncMutation, UserPreference

__all__ = [
    "Book",
    "CoverImage",
    "NotebookEntry",
    "NotebookAttachment",
    "Category",
    "Tag",
    "BookTag",
    "BookStamp",
    "ReadingEvent",
    "SyncMutation",
    "UserPreference",
]
