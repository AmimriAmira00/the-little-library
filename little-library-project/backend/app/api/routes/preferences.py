"""Personal preferences synchronized across devices."""

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.session import get_db
from app.models.sync import UserPreference

router = APIRouter(prefix="/preferences", tags=["preferences"])


@router.get("")
def preferences(db: Session = Depends(get_db)) -> dict[str, object]:
    return {row.key: row.value for row in db.scalars(select(UserPreference)).all()}


@router.put("")
def put_preferences(payload: dict[str, object], db: Session = Depends(get_db)) -> dict[str, bool]:
    for key, value in payload.items():
        if not key or len(key) > 100:
            raise AppError("A preference key is invalid.", 422)
        row = db.get(UserPreference, key)
        if row is None:
            db.add(UserPreference(key=key, value=value))
        else:
            row.value = value
    db.commit()
    return {"ok": True}
