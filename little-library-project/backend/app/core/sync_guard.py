"""Optimistic concurrency and idempotency helpers for offline synchronization."""

from typing import Any

from fastapi import Request

from app.core.errors import ConflictError

IDEMPOTENCY_HEADER = "Idempotency-Key"
BASE_REVISION_HEADER = "X-Base-Revision"
CSRF_HEADER = "X-Little-Library"


def base_revision(request: Request) -> int | None:
    """Return the client's expected revision header, or None if not supplied."""
    raw = request.headers.get(BASE_REVISION_HEADER)
    if raw is None:
        return None
    try:
        return int(raw)
    except ValueError:
        return None


def assert_revision(
    request: Request, expected: int | None, current_revision: int, resource: str, server: dict[str, Any]
) -> None:
    """Reject a mutation when the server record has advanced since the client's copy."""
    if expected is None or expected == current_revision:
        return
    raise ConflictError(
        "This record changed on another device since you last synchronized. Choose which version to keep.",
        resource,
        server,
    )
