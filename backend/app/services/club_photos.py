import logging
from uuid import UUID, uuid4

import httpx
from sqlalchemy.orm import Session

from app.core.storage import delete_storage_object
from app.models.club import Club
from app.models.club_photo import ClubPhoto
from app.services.image_assets import ALLOWED_IMAGE_MIME_TYPES, upload_image, validate_image_bytes


logger = logging.getLogger(__name__)

MAX_PHOTO_BYTES = 1024 * 1024
MAX_PHOTOS_PER_CLUB = 8


def _check_room(db: Session, club_id: UUID) -> None:
    if db.query(ClubPhoto).filter(ClubPhoto.club_id == club_id).count() >= MAX_PHOTOS_PER_CLUB:
        raise ValueError(f"A club can have at most {MAX_PHOTOS_PER_CLUB} photos. Remove one first.")


def _delete_file(storage_path: str) -> None:
    """Best effort: no row points at the file, so a leftover is never shown."""
    try:
        delete_storage_object(storage_path)
    except (RuntimeError, httpx.HTTPError):
        logger.exception("Failed to delete club photo file %s", storage_path)


def add_club_photo(db: Session, club_id: UUID, file_bytes: bytes) -> ClubPhoto:
    mime_type = validate_image_bytes(file_bytes, MAX_PHOTO_BYTES, ALLOWED_IMAGE_MIME_TYPES, "Photo")
    _check_room(db, club_id)

    storage_path = f"club_photos/club-{club_id}/{uuid4()}"
    url = upload_image(storage_path, file_bytes, mime_type)
    try:
        # Lock the club, so of two uploads at once only one can take the last place.
        # After the upload, because that can take many seconds.
        db.query(Club.id).filter(Club.id == club_id).with_for_update().one()
        _check_room(db, club_id)
        photo = ClubPhoto(club_id=club_id, url=url, storage_path=storage_path)
        db.add(photo)
        db.commit()
    except Exception:
        db.rollback()
        _delete_file(storage_path)
        raise
    return photo


def remove_club_photo(db: Session, photo: ClubPhoto) -> None:
    # Row first: if the file went first and the commit failed, the page would show a broken photo.
    storage_path = photo.storage_path
    db.delete(photo)
    db.commit()
    _delete_file(storage_path)
