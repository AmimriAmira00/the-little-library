"""Version 7 personal preferences endpoint (no secrets)."""

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.session import get_db
from app.services.personalization_service import personal_preferences, update_personal_preferences

router = APIRouter(prefix="/personalization", tags=["personalization"])


@router.get("")
def get_preferences(db: Session = Depends(get_db)) -> dict[str, Any]:
    return personal_preferences(db)


@router.put("")
def put_preferences(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise AppError("A JSON object is required.", 422)
    return update_personal_preferences(db, payload)
