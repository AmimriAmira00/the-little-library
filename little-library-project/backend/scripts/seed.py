"""Optional demo data for the FastAPI backend.

Run from the backend directory, after ``alembic upgrade head``:

    python -m scripts.seed           add the sample collection if the library is empty
    python -m scripts.seed --force   add it even if books already exist

Reads the same file as the Next.js seed script (data/sample-books.json) and
validates every book with the same schema the API uses.
"""

import json
import sys

from app.core.config import REPO_ROOT, get_settings
from app.database.session import SessionLocal
from app.repositories.book_repository import BookRepository
from app.repositories.cover_repository import CoverRepository
from app.schemas.book import BookWrite
from app.services.book_service import BookService
from app.services.cover_service import CoverService


def main() -> None:
    force = "--force" in sys.argv[1:]
    samples = json.loads((REPO_ROOT / "data" / "sample-books.json").read_text(encoding="utf-8"))

    with SessionLocal() as session:
        books = BookRepository(session)
        service = BookService(books, CoverService(CoverRepository(session), books, get_settings().max_cover_bytes))

        existing = len(service.list_books())
        if existing and not force:
            print(f"The library already holds {existing} books; nothing added. Use --force to add the samples anyway.")
            return

        for sample in samples:
            service.create_book(BookWrite.model_validate(sample))
        print(f"Shelved {len(samples)} sample books.")


if __name__ == "__main__":
    main()
