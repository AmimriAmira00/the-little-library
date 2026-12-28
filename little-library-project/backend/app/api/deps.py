"""Dependency wiring: builds services for a request from one database session."""

from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.session import get_db
from app.repositories.book_repository import BookRepository
from app.repositories.cover_repository import CoverRepository
from app.repositories.notebook_repository import NotebookRepository
from app.repositories.reading_repository import (
    CategoryRepository,
    EventRepository,
    StampRepository,
    TagRepository,
)
from app.services.book_service import BookService
from app.services.catalog_service import CatalogService
from app.services.cover_service import CoverService
from app.services.notebook_service import NotebookService
from app.storage.local import AttachmentStorage, LocalAttachmentStorage


def get_attachment_storage() -> AttachmentStorage:
    return LocalAttachmentStorage(get_settings().notebook_storage_dir)


def get_cover_service(session: Session = Depends(get_db)) -> CoverService:
    return CoverService(CoverRepository(session), BookRepository(session), get_settings().max_cover_bytes)


def get_book_service(
    session: Session = Depends(get_db), storage: AttachmentStorage = Depends(get_attachment_storage)
) -> BookService:
    books = BookRepository(session)
    covers = CoverService(CoverRepository(session), books, get_settings().max_cover_bytes)
    return BookService(
        books,
        covers,
        NotebookRepository(session),
        storage,
        CategoryRepository(session),
        TagRepository(session),
        StampRepository(session),
        EventRepository(session),
    )


def get_catalog_service(
    session: Session = Depends(get_db), book_service: BookService = Depends(get_book_service)
) -> CatalogService:
    books = BookRepository(session)
    covers = CoverService(CoverRepository(session), books, get_settings().max_cover_bytes)
    return CatalogService(books, covers, book_service)


def get_notebook_service(
    session: Session = Depends(get_db), storage: AttachmentStorage = Depends(get_attachment_storage)
) -> NotebookService:
    return NotebookService(BookRepository(session), NotebookRepository(session), storage)
