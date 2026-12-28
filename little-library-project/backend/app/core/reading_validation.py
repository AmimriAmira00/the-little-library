"""Version 4 reading validation rules shared by FastAPI schemas and services.

Messages mirror ``frontend/src/features/books/bookValidation.ts`` so both API
stacks and the browser agree on what is accepted and how errors are described.
"""

import re
from typing import Any

STATUS_MESSAGE = "Choose unread, reading, read or abandoned."
PUBLICATION_DATE_MESSAGE = "Use a year (1890), a year and month (1890-07) or a full date (1890-07-01)."

_PARTIAL_DATE = re.compile(r"([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")


def is_valid_publication_date(value: str) -> bool:
    """Accept "YYYY", "YYYY-MM" or a real calendar date "YYYY-MM-DD"."""
    match = _PARTIAL_DATE.fullmatch(value)
    if not match:
        return False
    year, month, day = match.groups()
    if month is None:
        return True
    if not 1 <= int(month) <= 12:
        return False
    if day is None:
        return True
    is_leap_year = (int(year) % 4 == 0 and int(year) % 100 != 0) or int(year) % 400 == 0
    days_in_month = [31, 29 if is_leap_year else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][int(month) - 1]
    return 1 <= int(day) <= days_in_month

MESSAGES = {
    "body": "Expected a JSON object describing the book.",
    "calendarDate": "Use a real calendar date in YYYY-MM-DD format.",
    "currentPage": "The current page must be a whole number of 0 or more.",
    "totalPages": "The total pages must be a whole number of 1 or more.",
    "pageOrder": "The current page cannot be greater than the total pages.",
    "percentage": "Reading percentage must be a whole number between 0 and 100.",
    "categories": "Categories must be a list of short text labels (at most 12).",
    "tags": "Tags must be a list of short text labels (at most 20).",
    "categoryName": "Enter a category name of 80 characters or fewer.",
    "tagName": "Enter a tag name of 60 characters or fewer.",
    "stampType": "Choose one of the available stamp types.",
    "stampStyle": "Choose wax, ink or ribbon for the stamp style.",
    "stampLabel": "A stamp label must be 80 characters or fewer.",
    "sort": "Choose a supported sort field.",
    "direction": "Choose asc or desc for the sort direction.",
}

STAMP_TYPES = frozenset({"added", "finished", "favourite", "important", "abandoned", "custom"})
STAMP_STYLES = frozenset({"wax", "ink", "ribbon"})
SORT_FIELDS = frozenset({"title", "author", "created_at", "publication_date", "reading_status", "updated_at"})
DIRECTIONS = frozenset({"asc", "desc"})

_CALENDAR_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and value.strip() == "")


def is_valid_calendar_date(value: str) -> bool:
    return bool(_CALENDAR_DATE.fullmatch(value)) and is_valid_publication_date(value)


def validate_label_list(value: Any, kind: str) -> list[str] | None | ValueError:
    """Normalise a list of category/tag labels, raising ValueError with the
    frontend's message when the input is invalid."""
    if is_blank(value):
        return None
    max_length = 120 if kind == "categories" else 60
    max_count = 12 if kind == "categories" else 20
    message = MESSAGES[kind]
    if not isinstance(value, list) or len(value) > max_count:
        raise ValueError(message)
    result: list[str] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, str):
            raise ValueError(message)
        cleaned = item.strip()
        key = cleaned.casefold()
        if not cleaned or len(cleaned) > max_length:
            raise ValueError(message)
        if key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result or None


INT_MESSAGE_KEYS = {
    "current_page": "currentPage",
    "total_pages": "totalPages",
    "reading_percentage": "percentage",
}


def validate_optional_int(value: Any, field: str, minimum: int, maximum: int | None = None) -> int | None:
    """Validate an optional integer progress field or raise ValueError."""
    if is_blank(value):
        return None
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value < minimum
        or (maximum is not None and value > maximum)
    ):
        raise ValueError(MESSAGES[INT_MESSAGE_KEYS[field]])
    return value


def validate_optional_date(value: Any) -> str | None:
    if is_blank(value):
        return None
    text = value.strip() if isinstance(value, str) else ""
    if not is_valid_calendar_date(text):
        raise ValueError(MESSAGES["calendarDate"])
    return text


def derive_reading_percentage(
    current_page: int | None, total_pages: int | None, explicit: int | None
) -> int | None:
    """Derive a percentage from page numbers only when no explicit value was given."""
    if explicit is not None:
        return explicit
    if current_page is not None and total_pages is not None and total_pages > 0:
        return min(100, round((current_page / total_pages) * 100))
    return None


def check_page_order(current_page: int | None, total_pages: int | None) -> None:
    if current_page is not None and total_pages is not None and current_page > total_pages:
        raise ValueError(MESSAGES["pageOrder"])
