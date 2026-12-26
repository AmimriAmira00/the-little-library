"""Storage abstraction for original notebook attachments.

Local filesystem storage is the development implementation. Swapping in object
storage later only requires another AttachmentStorage implementation.
"""

from app.storage.local import AttachmentStorage, LocalAttachmentStorage

__all__ = ["AttachmentStorage", "LocalAttachmentStorage"]
