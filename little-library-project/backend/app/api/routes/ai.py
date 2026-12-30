"""Version 7 optional AI provider discovery and safe intent interpretation."""

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.session import get_db
from app.services.ai_provider import describe_providers
from app.services.assistant_service import interpret

router = APIRouter(prefix="/ai", tags=["ai"])


class InterpretRequest(BaseModel):
    message: str


@router.get("/providers")
def providers(db: Session = Depends(get_db)) -> dict[str, Any]:
    return describe_providers(get_settings(), _preferences(db))


@router.post("/interpret")
def post_interpret(payload: InterpretRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    message = payload.message.strip()[:2000]
    if not message:
        return {"reply": "Tell me what you are looking for.", "source": "builtin", "provider": "builtin", "model": "builtin-v1", "tool": None}
    return interpret(db, message)


def _preferences(db: Session) -> dict[str, Any]:
    from sqlalchemy import select

    from app.models.sync import UserPreference

    return {row.key: row.value for row in db.scalars(select(UserPreference)).all()}
