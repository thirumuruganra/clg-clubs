from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, contains_eager, joinedload
from sqlalchemy.dialects.postgresql import insert
from app.database import get_db
from app.models.rsvp import RSVP
from app.models.event import Event
from app.models.event_worker import EventWorker
from app.models.club_member import ClubMember
from app.models.user import User
from app.schemas import RSVPUpdate
from app.core.audit import log_security_event
from app.core.security import get_current_user
from app.services.club_admin_access import require_club_admin_access
from app.utils.academic_year import calculate_year_label, calculate_year_rank
from app.utils.common import current_ist_datetime, json_response
from typing import Optional, List
from uuid import UUID

router = APIRouter()


class AttendanceCheckinRequest(BaseModel):
    qr_code: str
    feedback: Optional[str] = Field(None, max_length=100)


class BulkRSVPUpdate(BaseModel):
    rsvp_ids: List[UUID]
    is_paid: bool


class BulkAttendanceUpdate(BaseModel):
    rsvp_ids: List[UUID]
    attended: bool


WORKFORCE_ROLE_MEMBER = "CLUB_MEMBER"
WORKFORCE_ROLE_VOLUNTEER = "VOLUNTEER"
ATTENDANCE_ROLE_PRIORITY = {
    RSVP.ATTENDANCE_ROLE_CLUB_MEMBER: 0,
    RSVP.ATTENDANCE_ROLE_VOLUNTEER: 1,
    RSVP.ATTENDANCE_ROLE_PARTICIPANT: 2,
}


def _verify_admin_owns_event(event_id: UUID, db: Session, current_user: User) -> Event:
    event = db.query(Event).options(joinedload(Event.club)).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    require_club_admin_access(event.club_id, current_user, db)
    return event


def _resolve_attendance_role(event: Event, user_id: UUID, db: Session) -> str:
    is_club_member = (
        db.query(ClubMember)
        .filter(ClubMember.club_id == event.club_id, ClubMember.user_id == user_id)
        .first()
        is not None
    )

    assignment = (
        db.query(EventWorker)
        .filter(EventWorker.event_id == event.id, EventWorker.user_id == user_id)
        .first()
    )

    if is_club_member:
        return RSVP.ATTENDANCE_ROLE_CLUB_MEMBER

    if assignment and assignment.role == WORKFORCE_ROLE_VOLUNTEER:
        return RSVP.ATTENDANCE_ROLE_VOLUNTEER

    return RSVP.ATTENDANCE_ROLE_PARTICIPANT


def _attendance_roles_by_user(event: Event, db: Session) -> dict[UUID, str]:
    """_resolve_attendance_role for a whole event in two queries. Users not listed are participants."""
    volunteers = db.query(EventWorker.user_id).filter(
        EventWorker.event_id == event.id, EventWorker.role == WORKFORCE_ROLE_VOLUNTEER
    )
    members = db.query(ClubMember.user_id).filter(ClubMember.club_id == event.club_id)
    return {
        **{row.user_id: RSVP.ATTENDANCE_ROLE_VOLUNTEER for row in volunteers},
        **{row.user_id: RSVP.ATTENDANCE_ROLE_CLUB_MEMBER for row in members},
    }


def _set_attendance(event: Event, rsvps: list[RSVP], attended: bool, roles: dict[UUID, str], db: Session) -> None:
    """Mark or clear attendance. Club members who attend also join the event team."""
    if attended:
        new_workers = [
            {"event_id": event.id, "user_id": rsvp.user_id, "role": WORKFORCE_ROLE_MEMBER}
            for rsvp in rsvps
            if roles.get(rsvp.user_id) == RSVP.ATTENDANCE_ROLE_CLUB_MEMBER
        ]
        if new_workers:
            db.execute(insert(EventWorker).values(new_workers).on_conflict_do_nothing())

    for rsvp in rsvps:
        if not attended:
            rsvp.attendance_role = None
            rsvp.attended_marked_at = None
        else:
            rsvp.attendance_role = roles.get(rsvp.user_id, RSVP.ATTENDANCE_ROLE_PARTICIPANT)
            if not rsvp.attended or rsvp.attended_marked_at is None:
                rsvp.attended_marked_at = current_ist_datetime()
        rsvp.attended = attended


def _attendance_role_sort_key(role: str | None) -> int:
    return ATTENDANCE_ROLE_PRIORITY.get(role or RSVP.ATTENDANCE_ROLE_PARTICIPANT, 2)


def _serialize_rsvp(rsvp: RSVP, attendance_role: str | None = None) -> dict:
    user = rsvp.user
    resolved_role = attendance_role or rsvp.attendance_role or RSVP.ATTENDANCE_ROLE_PARTICIPANT
    return {
        "id": rsvp.id,
        "user_id": rsvp.user_id,
        "attendance_role": resolved_role,
        "attended": rsvp.attended,
        "is_paid": rsvp.is_paid,
        "attended_marked_at": rsvp.attended_marked_at.isoformat() if rsvp.attended_marked_at else None,
        "created_at": rsvp.created_at.isoformat() if rsvp.created_at else None,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "department": user.department,
            "degree": user.degree,
            "batch": user.batch,
            "register_number": user.register_number,
            "section": user.section,
        } if user else None,
    }


def _attendance_year_rank(user: dict | None) -> int:
    if not user:
        return -1

    register_number = str(user.get("register_number") or "").strip()
    if register_number.lower() == "alumni":
        return 0

    batch = str(user.get("batch") or "").strip()
    degree = str(user.get("degree") or "").strip()
    if not batch.isdigit():
        return -1

    return calculate_year_rank(calculate_year_label(batch, degree, register_number))


def _sorted_rsvp_rows(rsvps: list[RSVP], roles: dict[UUID, str]) -> list[dict]:
    rows = [
        _serialize_rsvp(rsvp, roles.get(rsvp.user_id, RSVP.ATTENDANCE_ROLE_PARTICIPANT))
        for rsvp in rsvps
    ]

    def sort_key(row: dict) -> tuple[int, str, int, str]:
        user = row.get("user") or {}
        department = str(user.get("department") or "").strip().lower()
        name = str(user.get("name") or "").strip().lower()
        return (
            _attendance_role_sort_key(row.get("attendance_role")),
            department,
            -_attendance_year_rank(user),
            name,
        )

    return sorted(rows, key=sort_key)


@router.post("/events/{event_id}/rsvp")
def rsvp_to_event(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """RSVP to an event (register / 'I will be there'). Requires authentication."""
    # Verify event exists
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.end_time < current_ist_datetime():
        raise HTTPException(status_code=409, detail="This event has ended")

    # Check if user already RSVPed
    existing = db.query(RSVP).filter(
        RSVP.user_id == current_user.id, RSVP.event_id == event_id
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="Already RSVPed to this event")

    rsvp = RSVP(user_id=current_user.id, event_id=event_id)
    db.add(rsvp)
    db.commit()
    db.refresh(rsvp)

    return {
        "status": "success",
        "message": "Successfully registered for event",
        "rsvp_id": rsvp.id,
    }


@router.delete("/events/{event_id}/rsvp")
def cancel_rsvp(event_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Cancel an RSVP. Requires authentication."""
    rsvp = db.query(RSVP).filter(
        RSVP.user_id == current_user.id, RSVP.event_id == event_id
    ).first()
    if not rsvp:
        raise HTTPException(status_code=404, detail="RSVP not found")
    # The row also holds the attendance, payment and feedback, so deleting it would erase them.
    if rsvp.attended:
        raise HTTPException(status_code=409, detail="Your attendance is already marked, so you cannot unregister")
    if rsvp.is_paid:
        raise HTTPException(status_code=409, detail="You have paid for this event. Ask the club to cancel your registration")
    if rsvp.event.end_time < current_ist_datetime():
        raise HTTPException(status_code=409, detail="This event has ended")

    db.delete(rsvp)
    db.commit()

    return {"status": "success", "message": "RSVP cancelled"}


@router.get("/events/{event_id}/rsvps")
def get_event_rsvps(
    event_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get all RSVPs for an event (owning club admin only)."""
    event = _verify_admin_owns_event(event_id, db, current_user)

    rsvps = (
        db.query(RSVP)
        .options(joinedload(RSVP.user))
        .filter(RSVP.event_id == event_id)
        .all()
    )

    payload = {
        "event_id": event_id,
        "total": len(rsvps),
        "rsvps": _sorted_rsvp_rows(rsvps, _attendance_roles_by_user(event, db)),
    }

    log_security_event("authz.rsvp.read", actor_user_id=current_user.id, event_id=event_id, count=len(rsvps))
    return json_response(payload)

@router.get("/rsvps/me/activity")
def get_user_activity(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Get all attended events for the current user with the role they had at each, newest event first."""
    rsvps = (
        db.query(RSVP)
        .join(RSVP.event)
        .options(contains_eager(RSVP.event).joinedload(Event.club))
        .filter(RSVP.user_id == current_user.id, RSVP.attended == True)
        .order_by(Event.start_time.desc(), Event.id)
        .all()
    )

    activities = []
    for r in rsvps:
        activities.append({
            "event_name": r.event.title,
            "club_name": r.event.club.name if r.event.club else "Unknown Club",
            "start_time": r.event.start_time.isoformat() if r.event.start_time else None,
            "end_time": r.event.end_time.isoformat() if r.event.end_time else None,
            "role": r.attendance_role or RSVP.ATTENDANCE_ROLE_PARTICIPANT,
        })
    return activities


@router.patch("/rsvps/{rsvp_id}")
def update_rsvp_attendance(rsvp_id: UUID, update_data: RSVPUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Update RSVP attendance status. Requires club admin access (head or delegated admin)."""
    rsvp = db.query(RSVP).filter(RSVP.id == rsvp_id).first()
    if not rsvp:
        raise HTTPException(status_code=404, detail="RSVP not found")

    _verify_admin_owns_event(rsvp.event_id, db, current_user)

    if update_data.attended is not None:
        roles = {rsvp.user_id: _resolve_attendance_role(rsvp.event, rsvp.user_id, db)}
        _set_attendance(rsvp.event, [rsvp], update_data.attended, roles, db)
    if update_data.is_paid is not None:
        rsvp.is_paid = update_data.is_paid
    db.commit()
    
    return {"status": "success"}


@router.post("/events/{event_id}/bulk-payment")
def bulk_update_payments(event_id: UUID, update_data: BulkRSVPUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _verify_admin_owns_event(event_id, db, current_user)
    
    db.query(RSVP).filter(
        RSVP.event_id == event_id,
        RSVP.id.in_(update_data.rsvp_ids)
    ).update({"is_paid": update_data.is_paid}, synchronize_session=False)
    
    db.commit()
    return {"status": "success", "updated_count": len(update_data.rsvp_ids)}


@router.post("/events/{event_id}/bulk-attendance")
def bulk_update_attendance(event_id: UUID, update_data: BulkAttendanceUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Mark or clear attendance for many RSVPs of one event. Same effects as the single-RSVP PATCH."""
    event = _verify_admin_owns_event(event_id, db, current_user)

    # Ordered so two overlapping calls lock rows in the same order.
    rsvps = (
        db.query(RSVP)
        .filter(RSVP.event_id == event_id, RSVP.id.in_(update_data.rsvp_ids))
        .order_by(RSVP.id)
        .all()
    )
    _set_attendance(event, rsvps, update_data.attended, _attendance_roles_by_user(event, db), db)

    db.commit()
    return {"status": "success", "updated_count": len(rsvps)}


@router.post("/events/{event_id}/attendance/checkin")
def checkin_attendance_via_qr(
    event_id: UUID,
    payload: AttendanceCheckinRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark attendance by scanning an event QR. Auto-registers if RSVP doesn't exist."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")

    if not event.attendance_qr_code or payload.qr_code != event.attendance_qr_code:
        raise HTTPException(status_code=400, detail="Invalid attendance QR")

    if not event.attendance_qr_open:
        raise HTTPException(status_code=403, detail="Attendance QR is closed for this event")

    feedback_text = (payload.feedback or "").strip() or None
    attendance_role = _resolve_attendance_role(event, current_user.id, db)

    own_rsvp = db.query(RSVP).filter(RSVP.user_id == current_user.id, RSVP.event_id == event_id)
    rsvp = own_rsvp.first()
    action, message = "marked_attended", "Attendance marked successfully"
    if rsvp is None:
        # Two scans at once may both get here; the loser waits, then uses the winner's row.
        db.execute(insert(RSVP).values(user_id=current_user.id, event_id=event_id).on_conflict_do_nothing())
        rsvp = own_rsvp.one()
        action, message = "registered_and_marked_attended", "Registered and attendance marked successfully"
    if rsvp.attended:
        action, message = "already_attended", "Attendance already marked"

    if feedback_text and not (rsvp.attended and rsvp.feedback_text):
        rsvp.feedback_text = feedback_text
    _set_attendance(event, [rsvp], True, {current_user.id: attendance_role}, db)

    # Built before the commit, which would make every attribute reload.
    result = {
        "status": "success",
        "event_id": event_id,
        "event_title": event.title,
        "collect_feedback": bool(event.collect_feedback),
        "rsvp_id": rsvp.id,
        "attendance_role": attendance_role,
        "action": action,
        "message": message,
    }
    db.commit()
    return result
