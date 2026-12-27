from pydantic import BaseModel, NaiveDatetime, StringConstraints
from typing import Annotated, Optional, List, Literal
from datetime import datetime
from uuid import UUID
from urllib.parse import urlparse
import re

try:
    from pydantic import field_validator
except ImportError:  # pragma: no cover
    from pydantic import validator as field_validator


INSTAGRAM_HANDLE_PATTERN = re.compile(r"^[A-Za-z0-9._]{1,30}$")

ClubCategory = Literal["TECH", "NON_TECH"]


def _text(max_length: Optional[int] = None, min_length: Optional[int] = None):
    """Trimmed text. Lengths match the database columns, so long text is a 422 instead of a 500."""
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)]


def _validate_http_url(value: Optional[str], field_name: str) -> Optional[str]:
    if value is None:
        return None

    normalized = str(value).strip()
    if not normalized:
        return None

    parsed = urlparse(normalized)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError(f"{field_name} must be a valid http/https URL")

    return normalized


def _validate_instagram_handle(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None

    normalized = str(value).strip()
    if not normalized:
        return None

    if normalized.startswith("@"):
        normalized = normalized[1:]

    if not INSTAGRAM_HANDLE_PATTERN.fullmatch(normalized):
        raise ValueError("instagram_handle must contain only letters, numbers, dots, or underscores")

    return normalized.lower()


# ===== USER SCHEMAS =====

class UserUpdate(BaseModel):
    batch: _text(10, min_length=1)
    department: _text(100, min_length=1)
    degree: _text(50, min_length=1)
    register_number: _text(50, min_length=1)
    section: Optional[_text(20)] = None     # Required by the endpoint unless the degree has no sections
    interests: List[str]


# ===== CLUB SCHEMAS =====

class ClubBase(BaseModel):
    name: _text(255, min_length=1)
    category: ClubCategory
    logo_url: Optional[_text(500)] = None
    instagram_handle: Optional[str] = None

    @field_validator("logo_url")
    @classmethod
    def validate_logo_url(cls, value: Optional[str]) -> Optional[str]:
        return _validate_http_url(value, "logo_url")

    @field_validator("instagram_handle")
    @classmethod
    def validate_instagram_handle(cls, value: Optional[str]) -> Optional[str]:
        return _validate_instagram_handle(value)

class ClubCreate(ClubBase):
    pass

class ClubUpdate(BaseModel):
    name: Optional[_text(255, min_length=1)] = None
    category: Optional[ClubCategory] = None
    logo_url: Optional[_text(500)] = None
    instagram_handle: Optional[str] = None
    motto: Optional[_text(255)] = None
    department: Optional[_text(100)] = None
    student_coordinators: Optional[_text(1000)] = None     # One name per line
    faculty_coordinators: Optional[_text(1000)] = None     # One name per line

    @field_validator("logo_url")
    @classmethod
    def validate_logo_url(cls, value: Optional[str]) -> Optional[str]:
        return _validate_http_url(value, "logo_url")

    @field_validator("instagram_handle")
    @classmethod
    def validate_instagram_handle(cls, value: Optional[str]) -> Optional[str]:
        return _validate_instagram_handle(value)

# ===== EVENT SCHEMAS =====

class EventBase(BaseModel):
    title: _text(255, min_length=1)
    description: Optional[_text()] = None      # Short description (max 100 words)
    location: Optional[_text(255)] = None
    start_time: NaiveDatetime              # Campus wall-clock time, stored without a timezone
    end_time: NaiveDatetime
    tag: Optional[ClubCategory] = None
    image_url: Optional[_text(500)] = None
    keywords: Optional[_text(500)] = None
    payment_link: Optional[_text(500)] = None
    is_paid: Optional[bool] = False
    registration_fees: Optional[_text(100)] = None
    collect_feedback: Optional[bool] = False

    @field_validator("image_url")
    @classmethod
    def validate_image_url(cls, value: Optional[str]) -> Optional[str]:
        return _validate_http_url(value, "image_url")

    @field_validator("payment_link")
    @classmethod
    def validate_payment_link(cls, value: Optional[str]) -> Optional[str]:
        return _validate_http_url(value, "payment_link")

class EventCreate(EventBase):
    club_id: UUID

class EventUpdate(BaseModel):
    title: Optional[_text(255, min_length=1)] = None
    description: Optional[_text()] = None
    location: Optional[_text(255)] = None
    start_time: Optional[NaiveDatetime] = None
    end_time: Optional[NaiveDatetime] = None
    tag: Optional[ClubCategory] = None
    image_url: Optional[_text(500)] = None
    keywords: Optional[_text(500)] = None
    payment_link: Optional[_text(500)] = None
    is_paid: Optional[bool] = None
    registration_fees: Optional[_text(100)] = None
    collect_feedback: Optional[bool] = None

    @field_validator("image_url")
    @classmethod
    def validate_image_url(cls, value: Optional[str]) -> Optional[str]:
        return _validate_http_url(value, "image_url")

    @field_validator("payment_link")
    @classmethod
    def validate_payment_link(cls, value: Optional[str]) -> Optional[str]:
        return _validate_http_url(value, "payment_link")


# ===== RSVP SCHEMAS =====

class RSVPUpdate(BaseModel):
    attended: Optional[bool] = None
    is_paid: Optional[bool] = None


class EventFeedbackEntryResponse(BaseModel):
    rsvp_id: UUID
    user_id: UUID
    name: Optional[str] = None
    email: str
    degree: Optional[str] = None
    batch: Optional[str] = None
    register_number: Optional[str] = None
    feedback_text: str
    attended_marked_at: Optional[datetime] = None


class EventFeedbackListResponse(BaseModel):
    event_id: UUID
    feedback_count: int
    responses: List[EventFeedbackEntryResponse]


# ===== CLUB MEMBER SCHEMAS =====

class ClubMemberCreate(BaseModel):
    user_id: UUID


class ClubMemberAdminAccessUpdate(BaseModel):
    is_delegated_admin: bool


# ===== EVENT WORKFORCE SCHEMAS =====

class EventWorkforceCreate(BaseModel):
    user_id: UUID
    role: Literal["CLUB_MEMBER", "VOLUNTEER"]
