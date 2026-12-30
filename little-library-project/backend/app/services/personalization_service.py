"""Version 7 personal preferences, stored in user_preferences (no secrets)."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.reading import BookStamp
from app.models.sync import UserPreference

PERSONAL_KEYS = (
    "shelf_order",
    "saved_atmospheres",
    "librarian_greeting",
    "reading_preferences",
    "ai_provider",
    "ai_model",
    "ai_enabled",
)
AI_PROVIDERS = ("builtin", "openai_compatible", "anthropic")
ATMOSPHERES = (
    "rainy-afternoon",
    "golden-morning",
    "midnight-library",
    "autumn-evening",
    "winter-evening",
    "spring-morning",
    "foggy-library",
    "candlelight",
    "summer-afternoon",
)
READING_STATUSES = ("unread", "reading", "read", "abandoned")


def _stored(db: Session) -> dict[str, Any]:
    return {row.key: row.value for row in db.scalars(select(UserPreference)).all()}


def _string_list(value: Any, max_items: int, max_length: int) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        if isinstance(item, str):
            clean = item.strip()[:max_length]
            if clean and clean not in result:
                result.append(clean)
        if len(result) >= max_items:
            break
    return result


def _validate_patch(payload: dict[str, Any]) -> dict[str, Any]:
    patch: dict[str, Any] = {}
    if "shelf_order" in payload:
        patch["shelf_order"] = _string_list(payload["shelf_order"], 500, 64)
    if "librarian_greeting" in payload:
        patch["librarian_greeting"] = (
            payload["librarian_greeting"].strip()[:200] if isinstance(payload["librarian_greeting"], str) else ""
        )
    if "saved_atmospheres" in payload:
        saved: list[dict[str, Any]] = []
        if isinstance(payload["saved_atmospheres"], list):
            for entry in payload["saved_atmospheres"][:12]:
                if not isinstance(entry, dict):
                    continue
                atmosphere = entry.get("atmosphere")
                if atmosphere not in ATMOSPHERES:
                    continue
                saved.append(
                    {
                        "id": entry.get("id") if isinstance(entry.get("id"), str) and entry["id"] else f"atm-{len(saved) + 1}",
                        "name": str(entry.get("name") or atmosphere).strip()[:60] or atmosphere,
                        "atmosphere": atmosphere,
                        "intensity": max(0.0, min(1.0, float(entry.get("intensity", 0.5))))
                        if isinstance(entry.get("intensity"), (int, float))
                        else 0.5,
                        "soundEnabled": entry.get("soundEnabled") is True,
                        "volume": max(0.0, min(1.0, float(entry.get("volume", 0.3))))
                        if isinstance(entry.get("volume"), (int, float))
                        else 0.3,
                    }
                )
        patch["saved_atmospheres"] = saved
    if "reading_preferences" in payload:
        candidate = payload["reading_preferences"] if isinstance(payload["reading_preferences"], dict) else {}
        goal = candidate.get("annual_goal")
        status = candidate.get("default_status")
        patch["reading_preferences"] = {
            "annual_goal": max(1, min(1000, int(goal))) if isinstance(goal, int) and not isinstance(goal, bool) else None,
            "default_status": status if status in READING_STATUSES else "unread",
            "preferred_genres": _string_list(candidate.get("preferred_genres"), 12, 80),
        }
    if "ai_provider" in payload and payload["ai_provider"] in AI_PROVIDERS:
        patch["ai_provider"] = payload["ai_provider"]
    if "ai_model" in payload:
        patch["ai_model"] = payload["ai_model"].strip()[:100] if isinstance(payload["ai_model"], str) else ""
    if "ai_enabled" in payload:
        patch["ai_enabled"] = payload["ai_enabled"] is True
    return patch


def personal_preferences(db: Session) -> dict[str, Any]:
    stored = _stored(db)
    favourites = [
        str(row.book_id)
        for row in db.scalars(select(BookStamp).where(BookStamp.stamp_type == "favourite")).all()
    ]
    return {
        "favourite_book_ids": list(dict.fromkeys(favourites)),
        "shelf_order": [],
        "saved_atmospheres": [],
        "librarian_greeting": "",
        "reading_preferences": {"annual_goal": None, "default_status": "unread", "preferred_genres": []},
        "ai_provider": "builtin",
        "ai_model": "builtin-v1",
        "ai_enabled": False,
        **_validate_patch(stored),
    }


def update_personal_preferences(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    patch = _validate_patch(payload)
    for key, value in patch.items():
        row = db.get(UserPreference, key)
        if row is None:
            db.add(UserPreference(key=key, value=value))
        else:
            row.value = value
    db.commit()
    return personal_preferences(db)
