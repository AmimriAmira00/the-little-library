"""Version 7 personal reading assistance (deterministic, real records only)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.services.assistant_service import organize, recommendations, suggest_categories

router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.get("/recommendations")
def get_recommendations(
    book_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    return recommendations(db, book_id)


@router.get("/suggest-categories")
def get_suggested_categories(
    q: str = Query(default="", max_length=200),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    return suggest_categories(db, q)


@router.get("/organize")
def get_organization(db: Session = Depends(get_db)) -> dict[str, object]:
    return organize(db)
