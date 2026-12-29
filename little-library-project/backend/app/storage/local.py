"""Filesystem-backed implementation of AttachmentStorage."""

import uuid
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path

EXTENSIONS = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "text/plain": ".txt",
}


class AttachmentStorage(ABC):
    """Persists original uploaded files under stable, opaque keys."""

    @abstractmethod
    def save(self, data: bytes, content_type: str) -> str:
        """Store bytes and return the key used to read or delete them later."""

    @abstractmethod
    def save_at(self, key: str, data: bytes) -> None:
        """Store bytes under a specific opaque key (used by backup restore)."""

    @abstractmethod
    def read(self, key: str) -> bytes:
        """Return the original bytes for a stored key."""

    @abstractmethod
    def delete(self, key: str) -> None:
        """Remove a stored file; deleting a missing key is not an error."""


class LocalAttachmentStorage(AttachmentStorage):
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def _path(self, key: str) -> Path:
        candidate = (self.root / key).resolve()
        if candidate == self.root or not candidate.is_relative_to(self.root):
            raise ValueError("Invalid storage key.")
        return candidate

    def save(self, data: bytes, content_type: str) -> str:
        extension = EXTENSIONS.get(content_type, ".bin")
        key = f"{datetime.now(timezone.utc):%Y/%m}/{uuid.uuid4()}{extension}"
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return key

    def save_at(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def read(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)
