from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload
from app.database import get_db
from app.models.club import Club
from app.models.club_member import ClubMember
from app.models.club_photo import ClubPhoto
from app.models.event import Event
from app.models.event_worker import EventWorker
from app.models.follow import Follow
from app.models.rsvp import RSVP
from app.models.user import User
from app.schemas import ClubCreate, ClubMemberAdminAccessUpdate, ClubMemberCreate, ClubUpdate
from app.core.security import get_current_user, get_optional_user
from app.services.club_admin_access import require_club_admin_access, require_club_head
from app.services.club_logos import MAX_LOGO_BYTES, replace_club_logo
from app.services.club_photos import add_club_photo, remove_club_photo
from app.services.event_queries import event_rows_query
from app.services.membership_sync import sync_user_joined_clubs_projection
from app.services.payloads import event_payload
from app.utils.common import current_ist_datetime, normalize_text
from uuid import UUID
import httpx

router = APIRouter()

# An active member attended this many of the club's latest finished events, all of them.
ACTIVE_MEMBER_EVENTS = 2


def _club_payload(club: Club, follower_count: int, is_following: bool = False):
    admin_picture = club.admin.picture if club.admin else None
    icon_url = club.logo_url or admin_picture

    return {
        "id": club.id,
        "name": club.name,
        "logo_url": club.logo_url,
        "icon_url": icon_url,
        "admin_picture": admin_picture,
        "category": club.category,
        "instagram_handle": club.instagram_handle,
        "admin_id": club.admin_id,
        "follower_count": follower_count,
        "is_following": is_following,
    }


def _club_detail_payload(club: Club, follower_count: int, is_following: bool, db: Session):
    photos = (
        db.query(ClubPhoto)
        .filter(ClubPhoto.club_id == club.id)
        .order_by(ClubPhoto.created_at, ClubPhoto.id)
        .all()
    )
    return {
        **_club_payload(club, follower_count, is_following),
        "motto": club.motto,
        "department": club.department,
        "student_coordinators": club.student_coordinators,
        "faculty_coordinators": club.faculty_coordinators,
        "photos": [{"id": photo.id, "url": photo.url} for photo in photos],
    }


def _follower_count_subquery():
    return select(func.count(Follow.id)).where(Follow.club_id == Club.id).correlate(Club).scalar_subquery()


@router.get("/")
def get_all_clubs(db: Session = Depends(get_db), current_user: User | None = Depends(get_optional_user)):
    """Get all clubs with follower count and follow status for current user."""
    columns = [Club, _follower_count_subquery().label("follower_count")]
    if current_user:
        is_following_count = (
            select(func.count(Follow.id))
            .where(Follow.club_id == Club.id, Follow.user_id == current_user.id)
            .correlate(Club)
            .scalar_subquery()
        )
        columns.append(is_following_count.label("is_following_count"))

    rows = db.query(*columns).options(joinedload(Club.admin)).all()

    return [
        _club_payload(row.Club, row.follower_count, bool(row.is_following_count) if current_user else False)
        for row in rows
    ]


@router.get("/{club_id}")
def get_club(
    club_id: UUID,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Get a single club by ID, with its page details and photos."""
    club = db.query(Club).options(joinedload(Club.admin)).filter(Club.id == club_id).first()
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")

    follower_count = db.query(func.count(Follow.id)).filter(Follow.club_id == club.id).scalar()
    is_following = False
    if current_user:
        is_following = db.query(Follow).filter(
            Follow.user_id == current_user.id, Follow.club_id == club.id
        ).first() is not None

    return _club_detail_payload(club, follower_count, is_following, db)


def _active_members(club_id: UUID, db: Session) -> tuple[int, set[UUID]]:
    """How many recent events count towards being active, and who attended all of them.

    Events where nobody was marked are skipped, so a club that forgets to take attendance
    does not make everyone inactive. With too few events nobody is active.
    """
    recent_events = (
        db.query(Event.id)
        .filter(
            Event.club_id == club_id,
            Event.end_time < current_ist_datetime(),
            Event.rsvps.any(RSVP.attended == True),
        )
        .order_by(Event.end_time.desc(), Event.id)
        .limit(ACTIVE_MEMBER_EVENTS)
        .all()
    )
    if len(recent_events) < ACTIVE_MEMBER_EVENTS:
        return len(recent_events), set()

    attendees = (
        db.query(RSVP.user_id)
        .filter(RSVP.event_id.in_([event.id for event in recent_events]), RSVP.attended == True)
        .group_by(RSVP.user_id)
        .having(func.count(RSVP.id) == ACTIVE_MEMBER_EVENTS)
    )
    return ACTIVE_MEMBER_EVENTS, {row.user_id for row in attendees}


@router.get("/{club_id}/members")
def get_club_members(
    club_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get all club members. Accessible by the owning CLUB_ADMIN or a delegated admin member."""
    require_club_admin_access(club_id, current_user, db)

    member_rows = (
        db.query(ClubMember, User)
        .join(User, ClubMember.user_id == User.id)
        .filter(ClubMember.club_id == club_id)
        .all()
    )
    active_event_count, active_user_ids = _active_members(club_id, db)

    members = []
    for membership, student in member_rows:
        members.append(
            {
                "id": membership.id,
                "club_id": membership.club_id,
                "user_id": membership.user_id,
                "created_at": membership.created_at.isoformat() if membership.created_at else None,
                "name": student.name,
                "email": student.email,
                "picture": student.picture,
                "department": student.department,
                "degree": student.degree,
                "batch": student.batch,
                "register_number": student.register_number,
                "is_delegated_admin": bool(membership.is_delegated_admin),
                "is_active": membership.user_id in active_user_ids,
            }
        )

    members.sort(key=lambda member: (normalize_text(member.get("name") or member.get("email")), str(member["user_id"])))

    return {
        "club_id": club_id,
        "member_count": len(members),
        "active_event_count": active_event_count,
        "members": members,
    }


@router.post("/{club_id}/members", status_code=status.HTTP_201_CREATED)
def add_club_member(
    club_id: UUID,
    payload: ClubMemberCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a student as a club member. Only the owning CLUB_ADMIN can access this."""
    club = require_club_head(club_id, current_user, db)

    student = db.query(User).filter(User.id == payload.user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    if student.role != "STUDENT":
        raise HTTPException(status_code=422, detail="Only students can be added as club members")

    existing = (
        db.query(ClubMember)
        .filter(ClubMember.club_id == club_id, ClubMember.user_id == payload.user_id)
        .first()
    )
    if existing:
        raise HTTPException(status_code=400, detail="Student is already a club member")

    membership = ClubMember(club_id=club_id, user_id=payload.user_id)
    db.add(membership)
    sync_user_joined_clubs_projection(db, student)

    db.commit()
    db.refresh(membership)

    return {
        "id": membership.id,
        "club_id": membership.club_id,
        "user_id": membership.user_id,
        "created_at": membership.created_at.isoformat() if membership.created_at else None,
        "name": student.name,
        "email": student.email,
        "picture": student.picture,
        "department": student.department,
        "degree": student.degree,
        "batch": student.batch,
        "register_number": student.register_number,
        "is_delegated_admin": False,
        "is_active": membership.user_id in _active_members(club_id, db)[1],
    }


@router.delete("/{club_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_club_member(
    club_id: UUID,
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove a student from club members. Only the owning CLUB_ADMIN can access this."""
    club = require_club_head(club_id, current_user, db)

    membership = (
        db.query(ClubMember)
        .filter(ClubMember.club_id == club_id, ClubMember.user_id == user_id)
        .first()
    )
    if not membership:
        raise HTTPException(status_code=404, detail="Student is not a member of this club")

    student = db.query(User).filter(User.id == user_id).first()
    db.delete(membership)

    club_event_ids = db.query(Event.id).filter(Event.club_id == club_id).subquery()
    db.query(EventWorker).filter(
        EventWorker.user_id == user_id,
        EventWorker.event_id.in_(club_event_ids),
    ).delete(synchronize_session=False)

    if student:
        sync_user_joined_clubs_projection(db, student)

    db.commit()
    return None


@router.patch("/{club_id}/members/{user_id}/admin-access")
def set_club_member_admin_access(
    club_id: UUID,
    user_id: UUID,
    payload: ClubMemberAdminAccessUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Grant or revoke delegated admin access for a club member. Only the owning CLUB_ADMIN can access this."""
    require_club_head(club_id, current_user, db)

    membership = (
        db.query(ClubMember)
        .filter(ClubMember.club_id == club_id, ClubMember.user_id == user_id)
        .first()
    )
    if not membership:
        raise HTTPException(status_code=404, detail="Student is not a member of this club")

    membership.is_delegated_admin = payload.is_delegated_admin
    db.commit()
    db.refresh(membership)

    student = db.query(User).filter(User.id == user_id).first()

    return {
        "id": membership.id,
        "club_id": membership.club_id,
        "user_id": membership.user_id,
        "created_at": membership.created_at.isoformat() if membership.created_at else None,
        "name": student.name if student else None,
        "email": student.email if student else None,
        "picture": student.picture if student else None,
        "department": student.department if student else None,
        "degree": student.degree if student else None,
        "batch": student.batch if student else None,
        "register_number": student.register_number if student else None,
        "is_delegated_admin": bool(membership.is_delegated_admin),
    }


@router.post("/")
def create_club(club: ClubCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Create a new club. Only CLUB_ADMIN users can create clubs."""
    if current_user.role != "CLUB_ADMIN":
        raise HTTPException(status_code=403, detail="Only CLUB_ADMIN users can create clubs")

    # Check if admin already has a club
    existing = db.query(Club).filter(Club.admin_id == current_user.id).first()
    if existing:
        raise HTTPException(status_code=400, detail="This admin already manages a club")

    requested_logo_url = (club.logo_url or "").strip()
    default_logo_url = (current_user.picture or "").strip()

    db_club = Club(
        name=club.name,
        logo_url=requested_logo_url or default_logo_url or None,
        category=club.category,
        instagram_handle=club.instagram_handle,
        admin_id=current_user.id,
    )
    db.add(db_club)
    db.commit()
    db.refresh(db_club)

    return _club_payload(db_club, follower_count=0, is_following=False)


@router.put("/{club_id}")
def update_club(club_id: UUID, club_update: ClubUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Update an existing club. Only the owning admin can update."""
    club = db.query(Club).filter(Club.id == club_id).first()
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")
    if club.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only update your own club")

    if club_update.name is not None:
        club.name = club_update.name
    if club_update.category is not None:
        club.category = club_update.category
    # Sent but empty clears the field; not sent leaves it alone.
    sent = club_update.model_fields_set
    if "logo_url" in sent:
        normalized_logo_url = (club_update.logo_url or "").strip()
        fallback_logo_url = (current_user.picture or "").strip()
        club.logo_url = normalized_logo_url or fallback_logo_url or None
    for field in ("instagram_handle", "motto", "department", "student_coordinators", "faculty_coordinators"):
        if field in sent:
            setattr(club, field, getattr(club_update, field) or None)

    db.commit()
    db.refresh(club)

    follower_count = db.query(Follow).filter(Follow.club_id == club.id).count()

    return _club_detail_payload(club, follower_count, False, db)


@router.post("/{club_id}/logo")
def upload_club_logo(
    club_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload or replace a club logo in Supabase Storage under club_logos/club-<id>/."""
    club = db.query(Club).filter(Club.id == club_id).first()
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")
    if club.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only update your own club logo")

    file_bytes = file.file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Logo file is empty")

    try:
        logo_payload = replace_club_logo(club, file_bytes, file.content_type or "")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Logo upload failed. Verify Supabase bucket settings. {exc}",
        ) from exc

    db.commit()
    db.refresh(club)

    follower_count = db.query(Follow).filter(Follow.club_id == club.id).count()

    return {
        "status": "success",
        "club_id": club.id,
        "logo_url": logo_payload["logo_url"],
        "logo_storage_path": logo_payload["logo_storage_path"],
        "max_size_bytes": MAX_LOGO_BYTES,
        "club": _club_payload(club, follower_count=follower_count, is_following=False),
    }


def _require_own_club(club_id: UUID, current_user: User, db: Session) -> None:
    """Same check as the club profile and logo: the club's own admin, not delegated admins."""
    club = db.query(Club).filter(Club.id == club_id).first()
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")
    if club.admin_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only update your own club photos")


@router.post("/{club_id}/photos", status_code=status.HTTP_201_CREATED)
def upload_club_photo(
    club_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a photo to the club page, stored in Supabase Storage under club_photos/club-<id>/."""
    _require_own_club(club_id, current_user, db)

    try:
        photo = add_club_photo(db, club_id, file.file.read())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except (RuntimeError, httpx.HTTPError) as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Photo upload failed. Verify Supabase bucket settings. {exc}",
        ) from exc

    return {"id": photo.id, "url": photo.url}


@router.delete("/{club_id}/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_club_photo(
    club_id: UUID,
    photo_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove a photo from the club page and delete its file."""
    _require_own_club(club_id, current_user, db)

    photo = db.query(ClubPhoto).filter(ClubPhoto.id == photo_id, ClubPhoto.club_id == club_id).first()
    if not photo:
        raise HTTPException(status_code=404, detail="Photo not found")

    remove_club_photo(db, photo)
    return None


@router.get("/{club_id}/events")
def get_club_events(club_id: UUID, db: Session = Depends(get_db)):
    """Get all events for a specific club."""
    club = db.query(Club).filter(Club.id == club_id).first()
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")

    now = current_ist_datetime()
    rows = (
        event_rows_query(db, with_attended=True)
        .filter(Event.club_id == club_id)
        .order_by(Event.start_time.asc())
        .all()
    )
    return [
        event_payload(
            event, club, rsvp_count,
            attended_count=attended_count,
            is_finished=event.end_time < now,
        )
        for event, _club, rsvp_count, attended_count in rows
    ]
