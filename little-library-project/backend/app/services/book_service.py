"""Business logic for the catalogue and Version 4 reading management."""

import logging
import uuid
from datetime import datetime, timezone
from app.core.errors import NotFoundError, NotebookDeletionRequiredError
from app.core.normalize import identity_key
from app.core.reading_validation import derive_reading_percentage
from app.models.book import Book
from app.repositories.book_repository import BookRepository
from app.repositories.notebook_repository import NotebookRepository
from app.repositories.reading_repository import (
    CategoryRepository,
    EventRepository,
    StampRepository,
    TagRepository,
)
from app.schemas.book import BookList, BookQuery, BookRead, BookStampRead, BookWrite, ReadingStatus
from app.schemas.reading import (
    CategoryList,
    CategoryRead,
    CategoryWrite,
    LibraryStats,
    MonthBucket,
    NamedBucket,
    OkResponse,
    ProgressWrite,
    ReadingEventRead,
    ReadingHistory,
    RecentBook,
    StampList,
    StampWrite,
    TagList,
    TagRead,
    TagWrite,
)
from app.services.cover_service import CoverService
from app.storage.local import AttachmentStorage

logger = logging.getLogger("little_library")


def today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def month_buckets(values: list[str]) -> list[MonthBucket]:
    counts: dict[str, int] = {}
    for value in values:
        month = value[:7]
        if len(month) == 7 and month[4] == "-":
            counts[month] = counts.get(month, 0) + 1
    return [MonthBucket(month=month, count=count) for month, count in sorted(counts.items())]


def named_buckets(values: list[str]) -> list[NamedBucket]:
    counts: dict[str, tuple[str, int]] = {}
    for value in values:
        name = value.strip()
        if not name:
            continue
        key = name.casefold()
        if key in counts:
            label, count = counts[key]
            counts[key] = (label, count + 1)
        else:
            counts[key] = (name, 1)
    return [
        NamedBucket(name=label, count=count)
        for label, count in sorted(counts.values(), key=lambda item: (-item[1], item[0]))
    ]


class BookService:
    def __init__(
        self,
        books: BookRepository,
        covers: CoverService,
        notebook: NotebookRepository | None = None,
        storage: AttachmentStorage | None = None,
        categories: CategoryRepository | None = None,
        tags: TagRepository | None = None,
        stamps: StampRepository | None = None,
        events: EventRepository | None = None,
    ) -> None:
        self.books = books
        self.covers = covers
        self.notebook = notebook
        self.storage = storage
        self.categories = categories
        self.tags = tags
        self.stamps = stamps
        self.events = events

    def attach(self, books: list[Book]) -> list[BookRead]:
        ids = [book.id for book in books]
        stamps_by_book = self.stamps.list_for_books(ids) if self.stamps else {}
        tags_by_book = self.tags.get_for_books(ids) if self.tags else {}
        return [
            BookRead(
                id=book.id,
                title=book.title,
                subtitle=book.subtitle,
                author=book.author,
                description=book.description,
                cover_image_url=book.cover_image_url,
                isbn=book.isbn,
                publisher=book.publisher,
                publication_date=book.publication_date,
                language=book.language,
                genre=book.genre,
                source_provider=book.source_provider,
                source_id=book.source_id,
                source_url=book.source_url,
                categories=book.categories,
                tags=tags_by_book.get(book.id, []),
                reading_status=ReadingStatus(book.reading_status),
                current_page=book.current_page,
                total_pages=book.total_pages,
                reading_percentage=book.reading_percentage,
                reading_start_date=book.reading_start_date,
                last_reading_date=book.last_reading_date,
                completion_date=book.completion_date,
                stamps=[BookStampRead.model_validate(stamp) for stamp in stamps_by_book.get(book.id, [])],
                created_at=book.created_at,
                updated_at=book.updated_at,
                revision=book.revision,
            )
            for book in books
        ]

    def _sync_vocabulary(self, input: BookWrite) -> None:
        if self.categories is not None:
            self.categories.ensure_presets()
            self.categories.ensure_names(input.categories)

    def _record_status_side_effects(
        self, book_id: uuid.UUID, from_status: ReadingStatus, to_status: ReadingStatus, when: str
    ) -> None:
        if self.events is None:
            return
        if from_status == to_status:
            return
        self.events.add(
            book_id,
            "status_changed",
            when,
            from_status=from_status.value,
            to_status=to_status.value,
            detail=f"Status changed from {from_status.value} to {to_status.value}",
        )
        if to_status == ReadingStatus.READING:
            self.events.add(book_id, "reading_started", when, to_status=to_status.value, detail="Started reading")
        if to_status == ReadingStatus.READ:
            self.events.add(book_id, "completed", when, to_status=to_status.value, detail="Finished reading")
            if self.stamps is not None:
                self.stamps.upsert(book_id, "finished", "Finished reading", when, "wax")
        if to_status == ReadingStatus.ABANDONED:
            self.events.add(book_id, "abandoned", when, to_status=to_status.value, detail="Set aside")
            if self.stamps is not None:
                self.stamps.upsert(book_id, "abandoned", "Set aside", when, "ink")

    def list_books(self, query: BookQuery | None = None) -> BookList:
        items = self.attach(self.books.find_all(query))
        return BookList(items=items, total=len(items))

    def search_books(self, query: str, limit: int = 12) -> list[Book]:
        """Rank local books by title/author/category/tag matches for the librarian."""
        needle = identity_key(query)
        if not needle:
            return []
        scored: list[tuple[int, Book]] = []
        for book in self.books.find_all():
            title = identity_key(book.title)
            author = identity_key(book.author)
            score = 0
            if needle in title:
                score += 3
            if title.startswith(needle):
                score += 2
            if needle in author:
                score += 1
            if any(needle in identity_key(category) for category in (book.categories or [])):
                score += 1
            if self.tags is not None:
                if any(needle in identity_key(tag.name) for tag in self.tags.get_for_book(book.id)):
                    score += 1
            if score:
                scored.append((score, book))
        scored.sort(key=lambda item: (-item[0], item[1].title.casefold()))
        return [book for _, book in scored[: max(1, min(limit, 30))]]

    def get_book(self, book_id: uuid.UUID) -> Book:
        book = self.books.get(book_id)
        if book is None:
            raise NotFoundError()
        return book

    def get_book_read(self, book_id: uuid.UUID) -> BookRead:
        return self.attach([self.get_book(book_id)])[0]

    def record_added(self, book: Book) -> None:
        """Record the real 'added' event and decorative stamp for a new book."""
        if self.categories is not None:
            self.categories.ensure_presets()
            self.categories.ensure_names(book.categories)
        when = today()
        if self.events is not None:
            self.events.add(
                book.id,
                "added",
                when,
                to_status=book.reading_status,
                detail="Added to the collection",
            )
        if self.stamps is not None:
            self.stamps.upsert(
                book.id,
                "added",
                "Added to the collection",
                book.created_at.date().isoformat(),
                "ink",
            )

    def create_book(self, payload: BookWrite) -> BookRead:
        self._sync_vocabulary(payload)
        values = payload.model_dump(exclude={"reading_status", "tags"})
        status = payload.reading_status or ReadingStatus.UNREAD
        book = self.books.add(Book(**values, reading_status=status.value))
        if self.tags is not None:
            self.tags.set_for_book(book.id, payload.tags)
        self.record_added(book)
        if status != ReadingStatus.UNREAD:
            self._record_status_side_effects(book.id, ReadingStatus.UNREAD, status, today())
        return self.get_book_read(book.id)

    def update_book(self, book_id: uuid.UUID, payload: BookWrite) -> BookRead:
        """Full update. A missing reading status keeps the book on its current shelf."""
        book = self.get_book(book_id)
        previous_cover = book.cover_image_url
        from_status = ReadingStatus(book.reading_status)
        self._sync_vocabulary(payload)
        for field, value in payload.model_dump(exclude={"reading_status", "tags"}).items():
            setattr(book, field, value)
        if payload.reading_status is not None:
            book.reading_status = payload.reading_status.value
        book.revision = (book.revision or 1) + 1
        book = self.books.save(book)
        if self.tags is not None:
            self.tags.set_for_book(book_id, payload.tags)
        to_status = ReadingStatus(book.reading_status)
        if from_status != to_status:
            self._record_status_side_effects(book_id, from_status, to_status, today())
        if previous_cover != book.cover_image_url:
            self.covers.remove_if_unused(previous_cover)
        return self.get_book_read(book_id)

    def change_status(self, book_id: uuid.UUID, status: ReadingStatus) -> BookRead:
        book = self.get_book(book_id)
        from_status = ReadingStatus(book.reading_status)
        # Only the status changes: dates and page numbers stay as explicitly
        # recorded by the reader, never inferred from a status change.
        book.reading_status = status.value
        book.revision = (book.revision or 1) + 1
        self.books.save(book)
        self._record_status_side_effects(book_id, from_status, status, today())
        return self.get_book_read(book_id)

    def update_progress(self, book_id: uuid.UUID, payload: ProgressWrite) -> BookRead:
        self.get_book(book_id)
        percentage = derive_reading_percentage(
            payload.current_page, payload.total_pages, payload.reading_percentage
        )
        book = self.get_book(book_id)
        book.current_page = payload.current_page
        book.total_pages = payload.total_pages
        book.reading_percentage = percentage
        book.reading_start_date = payload.reading_start_date
        book.last_reading_date = payload.last_reading_date
        book.completion_date = payload.completion_date
        book.revision = (book.revision or 1) + 1
        self.books.save(book)
        if self.events is not None:
            self.events.add(
                book_id,
                "progress_updated",
                payload.last_reading_date or today(),
                detail="Reading progress updated",
            )
        return self.get_book_read(book_id)

    def delete_book(self, book_id: uuid.UUID, confirm_notebook_deletion: bool = False) -> None:
        book = self.get_book(book_id)
        cover_url = book.cover_image_url
        storage_keys: list[str] = []
        if self.notebook is not None:
            entry_count, attachment_count = self.notebook.summary(book_id)
            if entry_count > 0 and not confirm_notebook_deletion:
                raise NotebookDeletionRequiredError(entry_count, attachment_count)
            # Collect storage keys before the DB transaction cascades the rows.
            storage_keys = [item.storage_key for item in self.notebook.list_attachments(book_id)]
        self.books.delete(book)
        self.covers.remove_if_unused(cover_url)
        if self.storage is not None:
            for key in storage_keys:
                try:
                    self.storage.delete(key)
                except Exception:
                    logger.warning("Could not remove notebook attachment file %s", key, exc_info=True)

    def list_categories(self) -> CategoryList:
        if self.categories is None:
            raise RuntimeError("Category repository is not configured.")
        self.categories.ensure_presets()
        items = [CategoryRead.model_validate(row) for row in self.categories.list()]
        return CategoryList(items=items, total=len(items))

    def create_category(self, payload: CategoryWrite) -> CategoryRead:
        if self.categories is None:
            raise RuntimeError("Category repository is not configured.")
        self.categories.ensure_presets()
        return CategoryRead.model_validate(self.categories.create(payload.name))

    def rename_category(self, category_id: uuid.UUID, payload: CategoryWrite) -> CategoryRead:
        if self.categories is None:
            raise RuntimeError("Category repository is not configured.")
        before = self.categories.get(category_id)
        if before is None:
            raise NotFoundError("That category does not exist.")
        old_name = before.name.casefold()
        row = self.categories.rename(category_id, payload.name)
        if row is None:
            raise NotFoundError("That category does not exist.")
        # Categories live as names in books.categories; keep them consistent.
        for book in self.books.find_all():
            categories = book.categories or []
            if any(name.casefold() == old_name for name in categories):
                book.categories = [
                    row.name if name.casefold() == old_name else name for name in categories
                ]
                self.books.save(book)
        return CategoryRead.model_validate(row)

    def remove_category(self, category_id: uuid.UUID) -> OkResponse:
        if self.categories is None:
            raise RuntimeError("Category repository is not configured.")
        if self.categories.remove(category_id) is None:
            raise NotFoundError("That category does not exist or cannot be removed.")
        return OkResponse()

    def list_tags(self) -> TagList:
        if self.tags is None:
            raise RuntimeError("Tag repository is not configured.")
        items = [TagRead.model_validate(row) for row in self.tags.list()]
        return TagList(items=items, total=len(items))

    def create_tag(self, payload: TagWrite) -> TagRead:
        if self.tags is None:
            raise RuntimeError("Tag repository is not configured.")
        return TagRead.model_validate(self.tags.create(payload.name))

    def rename_tag(self, tag_id: uuid.UUID, payload: TagWrite) -> TagRead:
        if self.tags is None:
            raise RuntimeError("Tag repository is not configured.")
        row = self.tags.rename(tag_id, payload.name)
        if row is None:
            raise NotFoundError("That tag does not exist.")
        return TagRead.model_validate(row)

    def remove_tag(self, tag_id: uuid.UUID) -> OkResponse:
        if self.tags is None:
            raise RuntimeError("Tag repository is not configured.")
        if self.tags.remove(tag_id) is None:
            raise NotFoundError("That tag does not exist.")
        return OkResponse()

    def list_stamps(self, book_id: uuid.UUID) -> StampList:
        self.get_book(book_id)
        if self.stamps is None:
            raise RuntimeError("Stamp repository is not configured.")
        items = [BookStampRead.model_validate(row) for row in self.stamps.list_for_book(book_id)]
        return StampList(items=items, total=len(items))

    def add_stamp(self, book_id: uuid.UUID, payload: StampWrite) -> BookStampRead:
        self.get_book(book_id)
        if self.stamps is None:
            raise RuntimeError("Stamp repository is not configured.")
        label = payload.label or payload.stamp_type[0].upper() + payload.stamp_type[1:]
        row = self.stamps.upsert(book_id, payload.stamp_type, label, payload.stamp_date, payload.style or "wax")
        if self.events is not None:
            self.events.add(
                book_id, "stamp_added", row.stamp_date or today(), detail=f"Stamp: {row.label}"
            )
        return BookStampRead.model_validate(row)

    def remove_stamp(self, book_id: uuid.UUID, stamp_id: uuid.UUID) -> OkResponse:
        if self.stamps is None:
            raise RuntimeError("Stamp repository is not configured.")
        if self.stamps.remove(book_id, stamp_id) is None:
            raise NotFoundError("That stamp does not exist.")
        return OkResponse()

    def history(self) -> ReadingHistory:
        rows = self.events.list(500) if self.events else []
        items = [ReadingEventRead.model_validate(row) for row in rows]
        return ReadingHistory(
            items=items,
            total=len(items),
            summary={
                "books_added": sum(1 for item in items if item.event_type == "added"),
                "status_changes": sum(1 for item in items if item.event_type == "status_changed"),
                "progress_updates": sum(1 for item in items if item.event_type == "progress_updated"),
                "completed_events": sum(1 for item in items if item.event_type == "completed"),
                "abandoned_events": sum(1 for item in items if item.event_type == "abandoned"),
            },
        )

    def stats(self) -> LibraryStats:
        books = self.attach(self.books.find_all())
        events = self.events.list(2000) if self.events else []
        completed = [book for book in books if book.completion_date]
        started = [book for book in books if book.reading_start_date]
        return LibraryStats(
            total_books=len(books),
            read_books=sum(1 for book in books if book.reading_status == ReadingStatus.READ),
            unread_books=sum(1 for book in books if book.reading_status == ReadingStatus.UNREAD),
            reading_books=sum(1 for book in books if book.reading_status == ReadingStatus.READING),
            abandoned_books=sum(1 for book in books if book.reading_status == ReadingStatus.ABANDONED),
            completed_over_time=month_buckets([book.completion_date for book in completed if book.completion_date]),
            activity_over_time=month_buckets([str(event["event_date"]) for event in events]),
            added_over_time=month_buckets([book.created_at.date().isoformat() for book in books]),
            genre_distribution=named_buckets([book.genre or "" for book in books]),
            category_distribution=named_buckets(
                [name for book in books for name in (book.categories or [])]
            ),
            tag_distribution=named_buckets([name for book in books for name in book.tags]),
            recently_added=[
                RecentBook(
                    id=book.id,
                    title=book.title,
                    author=book.author,
                    reading_status=book.reading_status.value,
                    created_at=book.created_at,
                )
                for book in sorted(books, key=lambda b: b.created_at, reverse=True)[:8]
            ],
            books_with_start_date=len(started),
            books_with_completion_date=len(completed),
            reading_start_dates=[
                {
                    "id": str(book.id),
                    "title": book.title,
                    "reading_start_date": book.reading_start_date,
                    "completion_date": book.completion_date,
                }
                for book in sorted(started, key=lambda b: b.reading_start_date or "", reverse=True)[:20]
            ],
            completion_dates=[
                {"id": str(book.id), "title": book.title, "completion_date": book.completion_date}
                for book in sorted(completed, key=lambda b: b.completion_date or "", reverse=True)[:20]
            ],
        )
