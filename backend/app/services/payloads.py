from sqlalchemy import and_, or_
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


def _user_club_rows(user: User, db: Session) -> list:
    """(id, name, logo_url, admin_id, is_delegated_admin) of each club the user heads or belongs to.

    is_delegated_admin is None where the user is not a member.
    """
    return (
        db.query(Club.id, Club.name, Club.logo_url, Club.admin_id, ClubMember.is_delegated_admin)
        .outerjoin(ClubMember, and_(ClubMember.club_id == Club.id, ClubMember.user_id == user.id))
        .filter(or_(Club.admin_id == user.id, ClubMember.id.isnot(None)))
        .order_by(Club.name, Club.id)
        .all()
    )


def _joined_club_names(club_rows: list) -> list[str]:
    names = (club.name for club in club_rows if club.is_delegated_admin is not None)
    return sorted(unique_non_empty_strings(names), key=normalize_text)


def user_profile_payload(user: User, db: Session) -> dict:
    return _profile_payload(user, _user_club_rows(user, db))


def _profile_payload(user: User, club_rows: list) -> dict:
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
        "joined_clubs": _joined_club_names(club_rows),
        "interests": safe_json_list(user.interests),
    }


def _managed_clubs(user: User, club_rows: list) -> list[dict]:
    """Clubs the user heads, then clubs where they are a delegated admin."""
    head_clubs = [(club, True) for club in club_rows if club.admin_id == user.id]
    delegated_clubs = [(club, False) for club in club_rows if club.is_delegated_admin]
    return [
        {"id": club.id, "name": club.name, "logo_url": club.logo_url, "is_head": is_head}
        for club, is_head in head_clubs + delegated_clubs
    ]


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
    club_rows = _user_club_rows(user, db)
    payload = _profile_payload(user, club_rows)
    managed_clubs = _managed_clubs(user, club_rows)
    payload.update(
        {
            "has_google_calendar_access": GOOGLE_CALENDAR_SCOPE in safe_json_list(user.google_scopes),
            "managed_club_id": managed_clubs[0]["id"] if managed_clubs else None,
            "managed_clubs": managed_clubs,
            "profile_complete": is_profile_complete(user),
        }
    )
    return payload
