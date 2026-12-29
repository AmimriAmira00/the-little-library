"""Single-owner password login and session endpoints (active when AUTH_ENABLED=true)."""

import datetime

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from app.core.auth import COOKIE_NAME, SESSION_TTL_SECONDS, create_session_token, verify_password
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.sync_guard import CSRF_HEADER

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginWrite(BaseModel):
    password: str


@router.get("/session")
def session_status(request: Request) -> dict[str, object]:
    settings = get_settings()
    if not settings.auth_enabled:
        return {"enabled": False, "authenticated": True}
    token = request.cookies.get(COOKIE_NAME)
    return {
        "enabled": True,
        "authenticated": verify_session_token(settings.session_secret, token),
    }


@router.post("/login")
def login(payload: LoginWrite, response: Response) -> dict[str, object]:
    settings = get_settings()
    if not settings.auth_enabled:
        return {"authenticated": True, "enabled": False}
    if not verify_password(payload.password, settings.auth_password_hash):
        raise AppError("That password is not correct. Please try again.", 401)
    token, expires = create_session_token(settings.session_secret)
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.environment.lower() != "development",
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )
    return {
        "authenticated": True,
        "enabled": True,
        "expires_at": datetime.datetime.fromtimestamp(expires, datetime.timezone.utc).isoformat(),
        CSRF_HEADER: "1",
    }


@router.post("/logout")
def logout(response: Response) -> dict[str, bool]:
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"authenticated": False}
