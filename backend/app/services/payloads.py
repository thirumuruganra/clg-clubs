from sqlalchemy.orm import Session

from app.core.security import GOOGLE_CALENDAR_SCOPE
from app.models.club import Club
from app.models.club_member import ClubMember
from app.models.user import User
from app.utils.common import normalize_text, safe_json_list, unique_non_empty_strings


MIN_INTERESTS = 3
DEGREE_WITHOUT_SECTIONS = "M.Tech Integrated"


def is_profile_complete(user: User) -> bool:
    """The one rule for sending a student to the profile page. Club admins have no student profile to fill in.

    Only checks that values exist, so graduates with an old passout year are not locked out.
    """
    if user.role == "CLUB_ADMIN":
        return True
    required = [user.batch, user.department, user.degree, user.register_number]
    if user.degree != DEGREE_WITHOUT_SECTIONS:
        required.append(user.section)
    return all((value or "").strip() for value in required) and len(safe_json_list(user.interests)) >= MIN_INTERESTS


def student_payload(student: User) -> dict:
    """What club admins see about a student in member, follower and event team lists."""
    return {
        "name": student.name,
        "email": student.email,
        "picture": student.picture,
        "department": student.department,
        "degree": student.degree,
        "batch": student.batch,
        "register_number": student.register_number,
    }


def _joined_club_names(user: User, db: Session) -> list[str]:
    rows = (
        db.query(Club.name)
        .join(ClubMember, Club.id == ClubMember.club_id)
        .filter(ClubMember.user_id == user.id)
        .order_by(Club.name)
        .all()
    )
    return sorted(unique_non_empty_strings(row.name for row in rows), key=normalize_text)


def user_profile_payload(user: User, db: Session) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "picture": user.picture,
        "role": user.role,
        "batch": user.batch,
        "department": user.department,
        "degree": user.degree,
        "register_number": user.register_number,
        "section": user.section,
        "joined_clubs": _joined_club_names(user, db),
        "interests": safe_json_list(user.interests),
    }


def _resolve_managed_clubs(user: User, db: Session) -> list[dict]:
    head_clubs = db.query(Club).filter(Club.admin_id == user.id).order_by(Club.name, Club.id).all()

    delegated_club_ids = [
        row.club_id
        for row in db.query(ClubMember)
        .filter(ClubMember.user_id == user.id, ClubMember.is_delegated_admin == True)
        .all()
    ]
    delegated_clubs = (
        db.query(Club).filter(Club.id.in_(delegated_club_ids)).order_by(Club.name, Club.id).all()
        if delegated_club_ids
        else []
    )

    managed = [
        {"id": club.id, "name": club.name, "logo_url": club.logo_url, "is_head": True}
        for club in head_clubs
    ] + [
        {"id": club.id, "name": club.name, "logo_url": club.logo_url, "is_head": False}
        for club in delegated_clubs
    ]
    return managed


def event_payload(event, club, rsvp_count: int, **extra) -> dict:
    return {
        "id": event.id,
        "club_id": event.club_id,
        "club_name": club.name if club else None,
        "title": event.title,
        "description": event.description,
        "location": event.location,
        "start_time": event.start_time.isoformat() if event.start_time else None,
        "end_time": event.end_time.isoformat() if event.end_time else None,
        "tag": event.tag,
        "image_url": event.image_url,
        "keywords": event.keywords,
        "payment_link": event.payment_link,
        "payment_qr_url": event.payment_qr_url,
        "is_paid": event.is_paid,
        "registration_fees": event.registration_fees,
        "rsvp_count": rsvp_count,
        "attendance_qr_open": bool(event.attendance_qr_open),
        "collect_feedback": bool(event.collect_feedback),
        **extra,
    }


def auth_me_payload(user: User, db: Session) -> dict:
    payload = user_profile_payload(user, db)
    granted_scopes_list = safe_json_list(user.google_scopes)
    managed_clubs = _resolve_managed_clubs(user, db)
    payload.update(
        {
            "google_scopes": granted_scopes_list,
            "has_google_calendar_access": GOOGLE_CALENDAR_SCOPE in granted_scopes_list,
            "managed_club_id": managed_clubs[0]["id"] if managed_clubs else None,
            "managed_clubs": managed_clubs,
            "profile_complete": is_profile_complete(user),
        }
    )
    return payload
