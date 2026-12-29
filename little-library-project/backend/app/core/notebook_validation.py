"""Validation and sanitisation shared by the notebook's Python API."""

import uuid

import bleach
from pydantic import BaseModel, ConfigDict, field_validator, model_validator

ENTRY_TYPES = frozenset({"note", "quote", "idea", "code", "image", "attachment"})
VALID_LANGUAGES = frozenset(
    {
        "plain", "python", "javascript", "typescript", "sql", "html", "css", "json",
        "bash", "java", "csharp", "cpp", "go", "rust", "ruby", "php", "markdown",
    }
)
MAX_TITLE = 200
MAX_CONTENT = 100_000
MAX_LANGUAGE = 64
MAX_CATEGORY = 80
MAX_TAG_LENGTH = 40
MAX_TAGS = 12

ALLOWED_TAGS = [
    "p", "br", "strong", "em", "u", "s", "b", "i", "h2", "h3",
    "ul", "ol", "li", "blockquote", "code", "pre", "hr", "a",
]
ALLOWED_ATTRIBUTES = {"a": ["href", "target", "rel"]}
ALLOWED_PROTOCOLS = ["http", "https", "mailto"]


class NotebookEntryWrite(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    title: str
    content: str | None = None
    entry_type: str = "note"
    language: str | None = None
    category: str | None = None
    tags: list[str] = []

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A title is required.")
        if len(cleaned) > MAX_TITLE:
            raise ValueError(f"The title must be {MAX_TITLE} characters or fewer.")
        return cleaned

    @field_validator("entry_type")
    @classmethod
    def _entry_type(cls, value: str) -> str:
        if value not in ENTRY_TYPES:
            raise ValueError("Choose one of the notebook entry types.")
        return value

    @field_validator("language")
    @classmethod
    def _language(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        if value not in VALID_LANGUAGES:
            raise ValueError("Choose a supported programming language.")
        return value

    @field_validator("category")
    @classmethod
    def _category(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) > MAX_CATEGORY:
            raise ValueError(f"The category must be {MAX_CATEGORY} characters or fewer.")
        return cleaned or None

    @field_validator("tags")
    @classmethod
    def _tags(cls, value: list[str]) -> list[str]:
        result: list[str] = []
        seen: set[str] = set()
        for raw in value:
            if not isinstance(raw, str):
                raise ValueError("Tags must be a list of short labels.")
            tag = raw.strip()
            if not tag:
                continue
            if len(tag) > MAX_TAG_LENGTH:
                raise ValueError(f"Each tag must be {MAX_TAG_LENGTH} characters or fewer.")
            key = tag.casefold()
            if key not in seen:
                seen.add(key)
                result.append(tag)
        if len(result) > MAX_TAGS:
            raise ValueError(f"Use at most {MAX_TAGS} tags.")
        return result

    @model_validator(mode="after")
    def _content(self) -> "NotebookEntryWrite":
        if self.content is not None:
            if len(self.content) > MAX_CONTENT:
                raise ValueError(f"The content must be {MAX_CONTENT} characters or fewer.")
            if self.entry_type == "code":
                # Code is stored verbatim and never executed or interpreted as HTML.
                self.content = self.content.strip() or None
            else:
                cleaned = bleach.clean(
                    self.content,
                    tags=ALLOWED_TAGS,
                    attributes=ALLOWED_ATTRIBUTES,
                    protocols=ALLOWED_PROTOCOLS,
                    strip=True,
                )
                # An empty editor produces "<p></p>"; treat it as no content.
                self.content = None if cleaned.strip() in ("", "<p></p>") else cleaned
        return self


class NotebookDeletionConfirm(BaseModel):
    model_config = ConfigDict(extra="ignore")

    confirm_notebook_deletion: bool = True


def safe_filename(name: str) -> str:
    base = name.replace("\\", " ").replace("/", " ").strip()
    return base[:255] or "attachment.txt"


def sniff_attachment_type(data: bytes, filename: str) -> str | None:
    """Detect the original file type from its bytes; TXT is validated as UTF-8 text."""
    if filename.lower().endswith(".txt"):
        if any(byte == 0 or (byte < 0x20 and byte not in (0x09, 0x0A, 0x0D)) for byte in data):
            return None
        try:
            data.decode("utf-8")
        except UnicodeDecodeError:
            return None
        return "text/plain"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def parse_uuid(value: str, label: str = "identifier") -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError):
        raise ValueError(f"The {label} is not valid.") from None
