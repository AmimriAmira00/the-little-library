"""Database operations for uploaded cover images."""

import uuid

from sqlalchemy.orm import Session

from app.models.cover_image import CoverImage


class CoverRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def add(self, cover: CoverImage) -> CoverImage:
        self.session.add(cover)
        self.session.commit()
        self.session.refresh(cover)
        return cover

    def get(self, cover_id: uuid.UUID) -> CoverImage | None:
        return self.session.get(CoverImage, cover_id)

    def delete(self, cover: CoverImage) -> None:
        self.session.delete(cover)
        self.session.commit()
