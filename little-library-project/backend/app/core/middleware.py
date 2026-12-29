"""Security headers, optional authentication and offline-mutation idempotency."""

import json
import logging
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.exc import IntegrityError
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from app.core.auth import COOKIE_NAME, verify_session_token
from app.core.config import get_settings
from app.core.sync_guard import CSRF_HEADER, IDEMPOTENCY_HEADER
from app.database.session import SessionLocal
from app.models.sync import SyncMutation

logger = logging.getLogger("little_library")

MUTATING = frozenset({"POST", "PUT", "PATCH", "DELETE"})
PUBLIC_PATHS = frozenset({"/api/health", "/api/auth/login", "/api/auth/session"})
NO_IDEMPOTENCY = ("/api/auth/", "/api/backup/")
MAX_STORED_RESPONSE_BYTES = 1_000_000


def _security_headers(response: Response) -> Response:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    return response


def _unauthorized() -> JSONResponse:
    return JSONResponse(status_code=401, content={"detail": "Sign in to access the library."})


class ApiGuardMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        settings = get_settings()
        path = request.url.path
        is_api = path.startswith(settings.api_prefix)
        enabled = settings.auth_enabled

        if is_api and enabled and path not in PUBLIC_PATHS:
            bearer = None
            authorization = request.headers.get("authorization", "")
            if authorization.lower().startswith("bearer "):
                bearer = authorization[7:].strip()
            token = bearer or request.cookies.get(COOKIE_NAME)
            if not verify_session_token(settings.session_secret, token):
                return _security_headers(_unauthorized())
            if request.method in MUTATING and bearer is None and request.headers.get(CSRF_HEADER) != "1":
                return _security_headers(
                    JSONResponse(status_code=403, content={"detail": "Missing the library's request header."})
                )
            origin = request.headers.get("origin")
            if origin:
                allowed = set(settings.cors_origin_list) | {f"{request.url.scheme}://{request.headers.get('host', '')}"}
                if origin not in allowed:
                    return _security_headers(
                        JSONResponse(status_code=403, content={"detail": "This browser origin is not allowed."})
                    )

        mutation_key = None
        if is_api and request.method in MUTATING and not path.startswith(NO_IDEMPOTENCY):
            candidate = request.headers.get(IDEMPOTENCY_HEADER, "").strip()
            if 1 <= len(candidate) <= 128:
                mutation_key = candidate
                with SessionLocal() as session:
                    existing = session.get(SyncMutation, mutation_key)
                    if existing is not None:
                        return _security_headers(JSONResponse(status_code=existing.status, content=existing.body))

        response = await call_next(request)
        response = _security_headers(response)

        if mutation_key and 200 <= response.status_code < 300:
            content_type = response.headers.get("content-type", "")
            if "application/json" in content_type:
                body = b"".join([chunk async for chunk in response.body_iterator])
                if len(body) <= MAX_STORED_RESPONSE_BYTES:
                    try:
                        payload: Any = json.loads(body)
                        with SessionLocal() as session:
                            session.add(SyncMutation(client_mutation_id=mutation_key, status=response.status_code, body=payload))
                            session.commit()
                    except (ValueError, IntegrityError):
                        pass  # A concurrent retry already stored this mutation.
                headers = dict(response.headers)
                headers.pop("content-length", None)
                response = Response(content=body, status_code=response.status_code, headers=headers)
        return response
