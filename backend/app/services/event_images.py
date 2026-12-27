import logging
import os
from datetime import datetime
from uuid import UUID

import httpx
from sqlalchemy.orm import Session

from app.core.storage import (
    delete_storage_object,
    extract_storage_object_path_from_public_url,
)
from app.models.event import Event
from app.services.image_assets import ALLOWED_IMAGE_MIME_TYPES, slugify_segment, upload_image, validate_image_bytes
from app.utils.common import current_ist_datetime


logger = logging.getLogger(__name__)

MAX_EVENT_IMAGE_BYTES = int(os.getenv("EVENT_POSTER_MAX_BYTES", str(2 * 1024 * 1024)))
MAX_POSTERS_PER_CLUB = max(1, int(os.getenv("EVENT_POSTER_MAX_PER_CLUB", "5")))

# Every event image has {kind}_storage_path, _mime_type, _size_bytes, _uploaded_at and _deleted_at columns.
IMAGE_LABELS = {"poster": "Poster", "payment_qr": "Payment QR"}
IMAGE_URL_COLUMNS = {"poster": "image_url", "payment_qr": "payment_qr_url"}


def _build_object_path(event: Event, kind: str) -> str:
    club_name = event.club.name if getattr(event, "club", None) else None
    club_folder = slugify_segment(club_name, f"club-{event.club_id}")
    return f"clubs/{club_folder}/event-{event.id}/{kind.replace('_', '-')}"


def _event_poster_age_key(event: Event) -> tuple[datetime, datetime, datetime, str]:
    return (
        event.poster_uploaded_at or datetime.min,
        event.start_time or datetime.min,
        event.end_time or datetime.min,
        str(event.id),
    )


def cleanup_event_poster_overflow(db: Session, club_id: UUID) -> None:
    """Bring the club down to MAX_POSTERS_PER_CLUB posters, deleting only those of finished events, oldest first."""
    poster_events = (
        db.query(Event)
        .filter(Event.club_id == club_id, Event.poster_storage_path.isnot(None))
        .all()
    )
    poster_events.sort(key=_event_poster_age_key)

    now = current_ist_datetime()
    finished_events = [event for event in poster_events if event.end_time < now]
    overflow = max(0, len(poster_events) - MAX_POSTERS_PER_CLUB)

    for event in finished_events[:overflow]:
        try:
            clear_event_image(event, "poster")
        except (RuntimeError, httpx.HTTPError):
            logger.exception("Failed to delete overflow poster for event %s", event.id)

    db.commit()


def replace_event_image(event: Event, kind: str, file_bytes: bytes) -> str:
    """Upload a new "poster" or "payment_qr" and return its public URL."""
    mime_type = validate_image_bytes(file_bytes, MAX_EVENT_IMAGE_BYTES, ALLOWED_IMAGE_MIME_TYPES, IMAGE_LABELS[kind])

    object_path = (getattr(event, f"{kind}_storage_path") or "").strip() or _build_object_path(event, kind)
    public_url = upload_image(object_path, file_bytes, mime_type)

    setattr(event, IMAGE_URL_COLUMNS[kind], public_url)
    setattr(event, f"{kind}_storage_path", object_path)
    setattr(event, f"{kind}_mime_type", mime_type)
    setattr(event, f"{kind}_size_bytes", len(file_bytes))
    setattr(event, f"{kind}_uploaded_at", datetime.utcnow())
    setattr(event, f"{kind}_deleted_at", None)

    return public_url


def clear_event_image(event: Event, kind: str) -> None:
    """Delete the file first, so a storage failure leaves the event pointing at it."""
    object_path = (getattr(event, f"{kind}_storage_path") or "").strip()
    if not object_path:
        object_path = extract_storage_object_path_from_public_url(getattr(event, IMAGE_URL_COLUMNS[kind]) or "") or ""

    if object_path:
        delete_storage_object(object_path)

    setattr(event, IMAGE_URL_COLUMNS[kind], None)
    setattr(event, f"{kind}_storage_path", None)
    setattr(event, f"{kind}_mime_type", None)
    setattr(event, f"{kind}_size_bytes", None)
    setattr(event, f"{kind}_deleted_at", datetime.utcnow())
