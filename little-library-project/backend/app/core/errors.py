"""Application errors and the single error contract every response follows.

Every non-2xx response has the shape ``{"detail": str, "errors"?: [{"field", "message"}]}``,
identical to the Next.js API, so the frontend handles both the same way.
"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("little_library")

VALIDATION_DETAIL = "Some of the details provided are not valid."
UNEXPECTED_DETAIL = "The library ran into an unexpected problem. Please try again."
STATUS_MESSAGE = "Choose unread, reading, read or abandoned."

REQUIRED_MESSAGES = {
    "title": "A title is required.",
    "author": "An author is required.",
    "reading_status": STATUS_MESSAGE,
    "file": "Choose an image file to upload.",
}


class AppError(Exception):
    """An error the API knows how to report."""

    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class NotFoundError(AppError):
    def __init__(self, detail: str = "That book is not in the library.") -> None:
        super().__init__(detail, 404)


class NotebookDeletionRequiredError(AppError):
    """Deleting a book with notebook content requires explicit confirmation."""

    def __init__(self, entries: int, attachments: int) -> None:
        super().__init__(
            "This book has a notebook. Confirm that its notes and attachments will also be removed.", 409
        )
        self.notebook_summary = {"entries": entries, "attachments": attachments}


class ConflictError(AppError):
    """An offline mutation was based on a stale revision of the server record."""

    def __init__(self, detail: str, resource: str, server: dict[str, Any]) -> None:
        super().__init__(detail, 409)
        self.code = "sync_conflict"
        self.resource = resource
        self.server = server


def _field_name(location: tuple[Any, ...]) -> str:
    parts = [str(part) for part in location if part not in ("body", "query", "path")]
    return ".".join(parts) or "body"


def _describe(error: dict[str, Any]) -> dict[str, str]:
    kind = str(error.get("type", ""))
    field = _field_name(tuple(error.get("loc", ())))
    message = str(error.get("msg", "Invalid value."))

    if kind == "json_invalid":
        return {"field": "body", "message": "The request body must be valid JSON."}
    if kind in ("model_attributes_type", "model_type", "dict_type"):
        return {"field": "body", "message": "Expected a JSON object describing the book."}
    if kind == "missing" and field in REQUIRED_MESSAGES:
        message = REQUIRED_MESSAGES[field]
    elif kind.startswith("uuid"):
        message = f"The {'cover' if field == 'cover_id' else 'book'} identifier is not valid."
    elif field == "status":
        message = STATUS_MESSAGE
    elif message.startswith("Value error, "):
        message = message[len("Value error, ") :]
    return {"field": field, "message": message}


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        content: dict[str, Any] = {"detail": exc.detail}
        duplicate = getattr(exc, "book", None)
        if duplicate is not None:
            from app.schemas.book import BookRead

            content["duplicate"] = BookRead.model_validate(duplicate).model_dump(mode="json")
        summary = getattr(exc, "notebook_summary", None)
        if summary is not None:
            content["notebook_summary"] = summary
        code = getattr(exc, "code", None)
        if code is not None:
            content["code"] = code
            content["resource"] = getattr(exc, "resource", None)
            content["server"] = getattr(exc, "server", None)
        return JSONResponse(status_code=exc.status_code, content=content)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [_describe(error) for error in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": VALIDATION_DETAIL, "errors": errors})

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        detail = exc.detail if isinstance(exc.detail, str) else "The request could not be completed."
        return JSONResponse(status_code=exc.status_code, content={"detail": detail})

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error", exc_info=exc)
        return JSONResponse(status_code=500, content={"detail": UNEXPECTED_DETAIL})
