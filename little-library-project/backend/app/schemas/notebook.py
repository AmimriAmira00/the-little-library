"""Response schemas for notebook entries and original attachments."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

ATTACHMENT_URL_PREFIX = "/api/uploads/notebook/"


class NotebookAttachmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    entry_id: uuid.UUID
    book_id: uuid.UUID
    filename: str
    content_type: str
    byte_size: int
    created_at: datetime
    url: str = ""

    @classmethod
    def from_model(cls, model: object) -> "NotebookAttachmentRead":
        return cls.model_validate(model).model_copy(update={"url": f"{ATTACHMENT_URL_PREFIX}{model.id}"})  # type: ignore[attr-defined]


class NotebookEntryRead(BaseModel):
    id: uuid.UUID
    book_id: uuid.UUID
    title: str
    content: str | None
    entry_type: str
    language: str | None
    category: str | None
    tags: list[str] = Field(default_factory=list)
    attachments: list[NotebookAttachmentRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    revision: int = 1


class NotebookList(BaseModel):
    items: list[NotebookEntryRead]
    total: int


class NotebookSummary(BaseModel):
    entries: int
    attachments: int


class NotebookDeletionConfirm(BaseModel):
    model_config = ConfigDict(extra="ignore")

    confirm_notebook_deletion: bool = True
