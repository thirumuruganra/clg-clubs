from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session
from sqlalchemy import func
import logging
import re
import os
import secrets
import string
import uuid
from urllib.parse import urlencode, urlparse
from uuid import UUID
import httpx
from app.database import get_db
from app.models.event import Event
from app.models.event_worker import EventWorker
from app.models.club_member import ClubMember
from app.models.rsvp import RSVP
from app.models.follow import Follow
from app.models.user import User
from app.schemas import EventCreate, EventUpdate, EventWorkforceCreate, EventFeedbackListResponse
from app.core.security import get_current_user, get_optional_user
from app.services.authz_rules import resolve_personalization_user_id
from app.services.club_admin_access import require_club_admin_access
from app.services.event_posters import (
    MAX_POSTER_BYTES,
    cleanup_event_poster_overflow,
    replace_event_poster,
    clear_event_poster,
)
from app.services.event_payment_qrs import replace_event_payment_qr, clear_event_payment_qr
from app.services.event_queries import (
    apply_event_filters,
    apply_event_search,
    apply_event_sort,
    event_rows_query,
)
from app.services.payloads import event_payload
from app.utils.common import current_ist_datetime, safe_json_list
from datetime import datetime, timedelta
from typing import Optional, List

logger = logging.getLogger(__name__)

router = APIRouter()


def _require_frontend_checkin_base_url() -> str:
    raw_origin = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173").strip().rstrip("/")

    parsed_origin = urlparse(raw_origin)
    if parsed_origin.scheme not in {"http", "https"} or not parsed_origin.netloc:
        raise RuntimeError(
            "FRONTEND_ORIGIN must be a valid absolute URL (for example, http://localhost:5173)."
        )

    return raw_origin


FRONTEND_CHECKIN_BASE_URL = _require_frontend_checkin_base_url()

WORKFORCE_ROLE_MEMBER = "CLUB_MEMBER"
WORKFORCE_ROLE_VOLUNTEER = "VOLUNTEER"


def _word_count(text: Optional[str]) -> int:
    if not text:
        return 0
    return len(text.split())


def _validate_short_description(description: Optional[str]) -> None:
    if description is not None and _word_count(description) > 100:
        raise HTTPException(status_code=422, detail="Description must be 100 words or fewer")


def _validate_event_times(start_time: datetime, end_time: datetime) -> None:
    if end_time <= start_time:
        raise HTTPException(status_code=422, detail="End time must be after start time")


def _tokenize_text(raw_text: Optional[str]) -> set[str]:
    if not raw_text:
        return set()
    return {token for token in re.findall(r"[a-z0-9]+", raw_text.lower()) if token}


def _build_attendance_checkin_url(event_id: UUID, qr_code: str) -> str:
    query = urlencode({"event_id": event_id, "qr": qr_code})
    return f"{FRONTEND_CHECKIN_BASE_URL}/student/attendance-checkin?{query}"


_SHORT_CODE_ALPHABET = string.ascii_letters + string.digits
_SHORT_CODE_LENGTH = 7


def _generate_short_code(db: Session) -> str:
    for _ in range(10):
        candidate = "".join(secrets.choice(_SHORT_CODE_ALPHABET) for _ in range(_SHORT_CODE_LENGTH))
        if not db.query(Event).filter(Event.short_code == candidate).first():
            return candidate
    raise HTTPException(status_code=500, detail="Could not generate short link")


def _require_admin_owned_event(event_id: UUID, db: Session, current_user: User) -> Event:
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    require_club_admin_access(event.club_id, current_user, db)

    return event


def _normalize_user_interests(interests: List[str]) -> set[str]:
    normalized_tokens = set()
    for interest in interests:
        normalized_tokens.update(_tokenize_text(str(interest)))
    return normalized_tokens


def _serialize_event_worker(assignment: EventWorker, worker: User) -> dict:
    return {
        "id": assignment.id,
        "event_id": assignment.event_id,
        "user_id": assignment.user_id,
        "role": assignment.role,
        "created_at": assignment.created_at.isoformat() if assignment.created_at else None,
        "name": worker.name,
        "email": worker.email,
        "picture": worker.picture,
        "department": worker.department,
        "degree": worker.degree,
        "batch": worker.batch,
        "register_number": worker.register_number,
        "section": worker.section,
    }


def _calculate_recommendation_score(event: Event, interest_tokens: set[str], is_followed_club: bool) -> float:
    keyword_tokens = _tokenize_text(event.keywords)
    content_tokens = _tokenize_text(f"{event.title or ''} {event.description or ''}")

    keyword_overlap = len(keyword_tokens & interest_tokens)
    content_overlap = len(content_tokens & interest_tokens)

    # Heavier weight on explicit event keywords than fallback content text.
    score = (keyword_overlap * 6.0) + (content_overlap * 2.0)
    if is_followed_club:
        score += 1.5

    if event.start_time:
        hours_until = (event.start_time - current_ist_datetime()).total_seconds() / 3600
        if hours_until >= 0:
            # Prefer near-future events as a soft tie breaker.
            score += max(0.0, 1.0 - min(hours_until, 168) / 168)

    return score


@router.get("/all")
def get_all_events(search: Optional[str] = Query(None), db: Session = Depends(get_db)):
    """Get all events (for calendar view)."""
    query = event_rows_query(db)
    query = apply_event_search(query, search)
    rows = query.order_by(Event.start_time.asc()).all()
    return [event_payload(event, club, rsvp_count) for event, club, rsvp_count in rows]


@router.get("/feed")
def get_event_feed(
    type: str = Query("following", pattern="^(following|discover|recommended)$"),
    user_id: Optional[UUID] = Query(None),
    search: Optional[str] = Query(None),
    tag: Optional[str] = Query(None, pattern="^(TECH|NON_TECH)$"),
    is_paid: Optional[bool] = Query(None),
    starts_within_days: Optional[int] = Query(None, ge=0),
    sort: str = Query("recommended", pattern="^(recommended|soonest|popular)$"),
    limit: Optional[int] = Query(None, ge=1, le=200),
    offset: Optional[int] = Query(None, ge=0),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """
    Get event feed.
    - type=following: events from clubs the user follows
    - type=discover: events from clubs the user does NOT follow
    - type=recommended: ranked mixed feed by user interests + recency
    - sort (soonest/popular) is applied in SQL; the default "recommended"
      sort keeps the current Python scoring pass, unchanged.
    """
    personalization_user_id = resolve_personalization_user_id(user_id, current_user.id if current_user else None)

    followed_club_ids = []
    interest_tokens = set()

    if personalization_user_id:
        followed_club_ids = [
            f.club_id for f in db.query(Follow).filter(Follow.user_id == personalization_user_id).all()
        ]
        user = db.query(User).filter(User.id == personalization_user_id).first()
        if user:
            interest_tokens = _normalize_user_interests(safe_json_list(user.interests))

    empty_envelope = {"events": [], "total": 0, "upcoming_week_count": 0, "registered_count": 0}

    query = event_rows_query(db, personalization_user_id=personalization_user_id)

    if not personalization_user_id:
        # If no user_id, return all events chronologically.
        query = apply_event_search(query, search)
        query = apply_event_filters(query, tag=tag, is_paid=is_paid, starts_within_days=starts_within_days)
        effective_sort = "soonest"
    else:
        if type == "following":
            if not followed_club_ids:
                return empty_envelope
            query = query.filter(Event.club_id.in_(followed_club_ids))
            query = apply_event_search(query, search)
            query = apply_event_filters(query, tag=tag, is_paid=is_paid, starts_within_days=starts_within_days)
            effective_sort = "soonest"
        elif type == "discover":
            if followed_club_ids:
                query = query.filter(~Event.club_id.in_(followed_club_ids))
            query = apply_event_search(query, search)
            query = apply_event_filters(query, tag=tag, is_paid=is_paid, starts_within_days=starts_within_days)
            effective_sort = "soonest"
        else:  # recommended
            query = query.filter(Event.end_time >= current_ist_datetime())
            query = apply_event_search(query, search)
            query = apply_event_filters(query, tag=tag, is_paid=is_paid, starts_within_days=starts_within_days)
            effective_sort = sort

    if effective_sort == "recommended":
        # Recommendation scoring only exists in Python, so fetch the full
        # filtered set, score-sort it, then slice for pagination.
        rows = query.all()
        rows = sorted(
            rows,
            key=lambda row: (
                -_calculate_recommendation_score(row.Event, interest_tokens, row.Event.club_id in followed_club_ids),
                row.Event.start_time or datetime.max,
            ),
        )
        total = len(rows)
        if limit is not None or offset is not None:
            start = offset or 0
            rows = rows[start: start + limit] if limit is not None else rows[start:]
    else:
        total = query.count()
        sorted_query = apply_event_sort(query, effective_sort)
        if offset is not None:
            sorted_query = sorted_query.offset(offset)
        if limit is not None:
            sorted_query = sorted_query.limit(limit)
        rows = sorted_query.all()

    result = []
    for row in rows:
        event, club, rsvp_count = row.Event, row.Club, row.rsvp_count
        is_from_followed_club = event.club_id in followed_club_ids
        is_rsvped = False
        recommendation_score = 0.0
        if personalization_user_id:
            is_rsvped = row.personal_attended is not None
            if type == "recommended":
                recommendation_score = _calculate_recommendation_score(event, interest_tokens, is_from_followed_club)

        result.append(event_payload(
            event, club, rsvp_count,
            is_rsvped=is_rsvped,
            is_from_followed_club=is_from_followed_club,
            recommendation_score=recommendation_score,
        ))

    upcoming_week_count = 0
    registered_count = 0
    if personalization_user_id:
        now = current_ist_datetime()
        week_end = now + timedelta(days=7)
        upcoming_week_count = db.query(func.count(Event.id)).filter(
            Event.end_time >= now, Event.start_time >= now, Event.start_time <= week_end
        ).scalar()
        registered_count = db.query(func.count(func.distinct(RSVP.event_id))).join(
            Event, RSVP.event_id == Event.id
        ).filter(RSVP.user_id == personalization_user_id, Event.end_time >= now).scalar()

    return {
        "events": result,
        "total": total,
        "upcoming_week_count": upcoming_week_count,
        "registered_count": registered_count,
    }


@router.get("/{event_id}")
def get_event(
    event_id: UUID,
    user_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Get a single event by ID."""
    personalization_user_id = resolve_personalization_user_id(user_id, current_user.id if current_user else None)

    row = (
        event_rows_query(db, personalization_user_id=personalization_user_id)
        .filter(Event.id == event_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Event not found")
    event, club, rsvp_count = row.Event, row.Club, row.rsvp_count
    personal_attended = row.personal_attended if personalization_user_id else None

    # Live activity: RSVPs in the last hour
    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    recent_rsvps = db.query(func.count(RSVP.id)).filter(
        RSVP.event_id == event.id,
        RSVP.created_at >= one_hour_ago
    ).scalar()

    return event_payload(
        event, club, rsvp_count,
        is_rsvped=personal_attended is not None,
        attended=bool(personal_attended),
        recent_activity=recent_rsvps,
    )


@router.post("/")
def create_event(event: EventCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Create a new event. Only CLUB_ADMIN users who own the club can create events."""
    _validate_short_description(event.description)
    _validate_event_times(event.start_time, event.end_time)

    club = require_club_admin_access(event.club_id, current_user, db)

    db_event = Event(
        club_id=event.club_id,
        title=event.title,
        description=event.description,
        location=event.location,
        start_time=event.start_time,
        end_time=event.end_time,
        tag=event.tag,
        image_url=event.image_url,
        keywords=event.keywords,
        payment_link=event.payment_link,
        is_paid=event.is_paid,
        registration_fees=event.registration_fees,
        collect_feedback=event.collect_feedback,
    )
    db.add(db_event)
    db.commit()
    db.refresh(db_event)

    return event_payload(db_event, club, rsvp_count=0)


@router.post("/{event_id}/poster")
def upload_event_poster(
    event_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload or replace an event poster in Supabase Storage bucket."""
    event = _require_admin_owned_event(event_id, db, current_user)

    file_bytes = file.file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Poster file is empty")

    try:
        poster_payload = replace_event_poster(event, file_bytes, file.content_type or "")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Poster upload failed. Verify Supabase bucket settings. {exc}",
        ) from exc

    db.commit()
    db.refresh(event)

    # Runs after the commit so the new poster counts as the club's newest.
    try:
        cleanup_event_poster_overflow(db, event.club_id)
    except Exception:
        logger.exception("Poster cleanup failed after upload for event %s", event_id)

    return {
        "status": "success",
        "event_id": event_id,
        "image_url": poster_payload["image_url"],
        "poster_storage_path": poster_payload["poster_storage_path"],
        "max_size_bytes": MAX_POSTER_BYTES,
    }


@router.post("/{event_id}/payment-qr")
def upload_event_payment_qr(
    event_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload or replace an event payment QR in Supabase Storage bucket."""
    event = _require_admin_owned_event(event_id, db, current_user)

    file_bytes = file.file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Payment QR file is empty")

    try:
        qr_payload = replace_event_payment_qr(event, file_bytes, file.content_type or "")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Payment QR upload failed. Verify Supabase bucket settings. {exc}",
        ) from exc

    db.commit()
    db.refresh(event)

    return {
        "status": "success",
        "event_id": event.id,
        "payment_qr_url": qr_payload["payment_qr_url"],
        "payment_qr_storage_path": qr_payload["payment_qr_storage_path"],
        "max_size_bytes": qr_payload["max_size_bytes"],
    }


@router.delete("/{event_id}/payment-qr")
def delete_event_payment_qr(
    event_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete an event payment QR from Supabase Storage bucket."""
    event = _require_admin_owned_event(event_id, db, current_user)

    if not event.payment_qr_storage_path and not event.payment_qr_url:
        return {"status": "success", "event_id": event.id, "payment_qr_url": None}

    try:
        clear_event_payment_qr(event)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Failed to delete payment QR: {exc}") from exc

    db.commit()
    db.refresh(event)

    return {"status": "success", "event_id": event.id, "payment_qr_url": None}


@router.put("/{event_id}")
def update_event(event_id: UUID, event_update: EventUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Update an existing event. Only the club admin who owns the event can update it."""
    _validate_short_description(event_update.description)

    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    club = require_club_admin_access(event.club_id, current_user, db)

    # Only when the times change, so an old event with bad times can still be edited.
    start_time = event_update.start_time or event.start_time
    end_time = event_update.end_time or event.end_time
    if (start_time, end_time) != (event.start_time, event.end_time):
        _validate_event_times(start_time, end_time)

    if event_update.title is not None:
        event.title = event_update.title
    # Sent but empty clears these; not sent leaves them alone.
    sent = event_update.model_fields_set
    if "description" in sent:
        event.description = event_update.description
    if "location" in sent:
        event.location = event_update.location
    if event_update.start_time is not None:
        event.start_time = event_update.start_time
    if event_update.end_time is not None:
        event.end_time = event_update.end_time
    if event_update.tag is not None:
        event.tag = event_update.tag
    if "image_url" in sent:
        normalized_image_url = (event_update.image_url or "").strip()
        current_image_url = (event.image_url or "").strip()

        if normalized_image_url == current_image_url:
            pass
        elif not normalized_image_url:
            try:
                clear_event_poster(event)
            except (RuntimeError, httpx.HTTPError) as exc:
                raise HTTPException(status_code=502, detail=f"Failed to delete existing poster: {exc}") from exc
        else:
            if event.poster_storage_path:
                try:
                    clear_event_poster(event)
                except RuntimeError as exc:
                    raise HTTPException(status_code=502, detail=f"Failed to delete existing poster: {exc}") from exc
                event.poster_deleted_at = None
            event.image_url = normalized_image_url
    if "keywords" in sent:
        event.keywords = event_update.keywords
    if "payment_link" in sent:
        event.payment_link = event_update.payment_link
    if event_update.is_paid is not None:
        event.is_paid = event_update.is_paid
    if "registration_fees" in sent:
        event.registration_fees = event_update.registration_fees
    if event_update.collect_feedback is not None:
        event.collect_feedback = event_update.collect_feedback

    db.commit()
    db.refresh(event)

    # `club` is already held from require_club_admin_access() above and
    # this endpoint never mutates the club, so no need to re-fetch it.
    rsvp_count = db.query(RSVP).filter(RSVP.event_id == event.id).count()

    return event_payload(event, club, rsvp_count)


@router.post("/{event_id}/short-link")
def get_event_short_link(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Get (or lazily generate) a short share link for an event."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    if not event.short_code:
        event.short_code = _generate_short_code(db)
        db.commit()
        db.refresh(event)

    return {
        "event_id": event.id,
        "short_code": event.short_code,
        "short_url": f"{FRONTEND_CHECKIN_BASE_URL}/e/{event.short_code}",
    }


@router.get("/{event_id}/attendance-qr")
def get_event_attendance_qr(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Get attendance QR payload for an event (club admin owner only)."""
    event = _require_admin_owned_event(event_id, db, current_user)

    if not event.attendance_qr_code:
        event.attendance_qr_code = uuid.uuid4().hex
        db.commit()
        db.refresh(event)

    return {
        "event_id": event.id,
        "attendance_qr_open": bool(event.attendance_qr_open),
        "checkin_url": _build_attendance_checkin_url(event.id, event.attendance_qr_code),
    }


@router.post("/{event_id}/attendance-qr/open")
def open_event_attendance_qr(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Open attendance QR for student scans (club admin owner only)."""
    event = _require_admin_owned_event(event_id, db, current_user)

    if not event.attendance_qr_code:
        event.attendance_qr_code = uuid.uuid4().hex

    event.attendance_qr_open = True
    db.commit()
    db.refresh(event)

    return {
        "status": "success",
        "event_id": event.id,
        "attendance_qr_open": True,
        "checkin_url": _build_attendance_checkin_url(event.id, event.attendance_qr_code),
    }


@router.post("/{event_id}/attendance-qr/close")
def close_event_attendance_qr(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Close attendance QR scans for an event (club admin owner only)."""
    event = _require_admin_owned_event(event_id, db, current_user)

    event.attendance_qr_open = False
    db.commit()

    return {
        "status": "success",
        "event_id": event.id,
        "attendance_qr_open": False,
    }


@router.get("/{event_id}/feedback", response_model=EventFeedbackListResponse)
def get_event_feedback(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Get collected attendee feedback for an event (club admin owner only)."""
    event = _require_admin_owned_event(event_id, db, current_user)

    rows = (
        db.query(RSVP, User)
        .join(User, RSVP.user_id == User.id)
        .filter(RSVP.event_id == event.id, RSVP.feedback_text.isnot(None))
        .order_by(RSVP.attended_marked_at.desc())
        .all()
    )

    responses = [
        {
            "rsvp_id": rsvp.id,
            "user_id": rsvp.user_id,
            "name": user.name,
            "email": user.email,
            "degree": user.degree,
            "batch": user.batch,
            "register_number": user.register_number,
            "feedback_text": rsvp.feedback_text,
            "attended_marked_at": rsvp.attended_marked_at,
        }
        for rsvp, user in rows
    ]

    return {
        "event_id": event.id,
        "feedback_count": len(responses),
        "responses": responses,
    }


@router.get("/{event_id}/workforce")
def get_event_workforce(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Get workforce assignments (club members + volunteers) for one event."""
    event = _require_admin_owned_event(event_id, db, current_user)

    assignments = (
        db.query(EventWorker, User)
        .join(User, EventWorker.user_id == User.id)
        .filter(EventWorker.event_id == event_id)
        .all()
    )

    workers = [_serialize_event_worker(assignment, worker) for assignment, worker in assignments]
    workers.sort(
        key=lambda row: (
            row.get("role") != WORKFORCE_ROLE_MEMBER,
            str(row.get("name") or row.get("email") or "").strip().lower(),
            str(row.get("user_id") or ""),
        )
    )

    member_count = sum(1 for row in workers if row.get("role") == WORKFORCE_ROLE_MEMBER)
    volunteer_count = sum(1 for row in workers if row.get("role") == WORKFORCE_ROLE_VOLUNTEER)

    return {
        "event_id": event_id,
        "club_id": event.club_id,
        "member_count": member_count,
        "volunteer_count": volunteer_count,
        "workers": workers,
    }


@router.post("/{event_id}/workforce", status_code=201)
def add_event_workforce_member(
    event_id: UUID,
    payload: EventWorkforceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Assign a club member or volunteer to an event."""
    event = _require_admin_owned_event(event_id, db, current_user)

    student = db.query(User).filter(User.id == payload.user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    if student.role != "STUDENT":
        raise HTTPException(status_code=422, detail="Only students can be assigned")

    is_club_member = (
        db.query(ClubMember)
        .filter(ClubMember.club_id == event.club_id, ClubMember.user_id == payload.user_id)
        .first()
        is not None
    )
    if payload.role == WORKFORCE_ROLE_MEMBER and not is_club_member:
        raise HTTPException(status_code=422, detail="User must be a club member for CLUB_MEMBER role")
    if payload.role == WORKFORCE_ROLE_VOLUNTEER and is_club_member:
        raise HTTPException(status_code=422, detail="Club members cannot be volunteers. Assign them as a club member instead.")

    existing_assignment = (
        db.query(EventWorker)
        .filter(EventWorker.event_id == event_id, EventWorker.user_id == payload.user_id)
        .first()
    )
    if existing_assignment:
        if existing_assignment.role == payload.role:
            raise HTTPException(status_code=400, detail="Student is already assigned to this event")
        raise HTTPException(
            status_code=400,
            detail=f"Student is already assigned as {existing_assignment.role}. Remove and add again to change role.",
        )

    assignment = EventWorker(event_id=event_id, user_id=payload.user_id, role=payload.role)
    db.add(assignment)
    db.commit()
    db.refresh(assignment)

    return _serialize_event_worker(assignment, student)


@router.delete("/{event_id}/workforce/{assignment_id}", status_code=204)
def remove_event_workforce_member(
    event_id: UUID,
    assignment_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove one workforce assignment from an event."""
    _require_admin_owned_event(event_id, db, current_user)

    assignment = (
        db.query(EventWorker)
        .filter(EventWorker.id == assignment_id, EventWorker.event_id == event_id)
        .first()
    )
    if not assignment:
        raise HTTPException(status_code=404, detail="Workforce assignment not found")

    db.delete(assignment)
    db.commit()
    return None


@router.delete("/{event_id}")
def delete_event(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Delete an event. Only the club admin who owns the event can delete it."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    club = require_club_admin_access(event.club_id, current_user, db)

    if event.poster_storage_path or event.image_url:
        try:
            clear_event_poster(event)
        except RuntimeError as exc:
            raise HTTPException(status_code=502, detail=f"Failed to delete event poster from storage: {exc}") from exc
    if event.payment_qr_storage_path or event.payment_qr_url:
        try:
            clear_event_payment_qr(event)
        except RuntimeError as exc:
            raise HTTPException(status_code=502, detail=f"Failed to delete payment QR from storage: {exc}") from exc

    # Delete associated RSVPs first
    db.query(RSVP).filter(RSVP.event_id == event_id).delete()
    db.query(EventWorker).filter(EventWorker.event_id == event_id).delete()
    db.delete(event)
    db.commit()

    return {"status": "success", "message": "Event deleted"}


@router.get("/{event_id}/activity")
def get_event_activity(event_id: UUID, db: Session = Depends(get_db)):
    """Get live activity for an event (RSVP count in the last hour)."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    recent_count = db.query(RSVP).filter(
        RSVP.event_id == event_id,
        RSVP.created_at >= one_hour_ago
    ).count()

    total_count = db.query(RSVP).filter(RSVP.event_id == event_id).count()

    return {
        "event_id": event_id,
        "recent_rsvps": recent_count,
        "total_rsvps": total_count,
    }
