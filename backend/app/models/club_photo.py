import uuid

from sqlalchemy import Column, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from app.database import Base


class ClubPhoto(Base):
    __tablename__ = "club_photos"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    club_id = Column(UUID(as_uuid=True), ForeignKey("clubs.id", ondelete="CASCADE"), nullable=False, index=True)
    url = Column(String(500), nullable=False)
    storage_path = Column(String(700), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
