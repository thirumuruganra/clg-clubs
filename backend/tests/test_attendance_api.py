import os
import unittest
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session as OrmSession

from app.core.security import create_access_token
from app.database import engine, get_db
from app.main import app
from app.models.club import Club
from app.models.club_member import ClubMember
from app.models.event import Event
from app.models.event_worker import EventWorker
from app.models.rsvp import RSVP
from app.models.user import User
from app.routers.auth import FRONTEND_DEFAULT_ORIGIN, _resolve_safe_frontend_redirect


@unittest.skipUnless(os.getenv("DATABASE_URL"), "requires a real database connection")
class AttendanceApiTests(unittest.TestCase):
    """Real app, real Postgres. The endpoints' commits land on savepoints that tearDown rolls back."""

    def setUp(self):
        self.connection = engine.connect()
        self.transaction = self.connection.begin()
        self.db = OrmSession(bind=self.connection, autoflush=False, join_transaction_mode="create_savepoint")

        self.admin = self._add_user("CLUB_ADMIN")
        self.club = Club(id=uuid4(), name="Test Club", category="TECH", admin_id=self.admin.id)
        self.db.add(self.club)
        self.db.flush()
        self.event = self._add_event()

        # Rebuilds the middleware, so request counts don't carry over between tests.
        app.middleware_stack = None
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.clear)

    def tearDown(self):
        self.db.close()
        self.transaction.rollback()
        self.connection.close()

    def _add_user(self, role="STUDENT", member=False):
        user = User(id=uuid4(), email=f"{uuid4().hex}@test.local", role=role)
        self.db.add(user)
        self.db.flush()
        if member:
            self.db.add(ClubMember(club_id=self.club.id, user_id=user.id))
            self.db.flush()
        return user

    def _add_event(self):
        event = Event(
            id=uuid4(),
            club_id=self.club.id,
            title="Test Event",
            start_time=datetime.utcnow(),
            end_time=datetime.utcnow() + timedelta(hours=2),
            attendance_qr_code="qr-code",
            attendance_qr_open=True,
            collect_feedback=True,
        )
        self.db.add(event)
        self.db.flush()
        return event

    def _add_rsvp(self, user, event=None, **values):
        rsvp = RSVP(id=uuid4(), user_id=user.id, event_id=(event or self.event).id, **values)
        self.db.add(rsvp)
        self.db.flush()
        return rsvp

    def _assign_volunteer(self, user):
        self.db.add(EventWorker(event_id=self.event.id, user_id=user.id, role="VOLUNTEER"))
        self.db.flush()

    def _send(self, method, user, path, body):
        client = TestClient(app, cookies={"access_token": create_access_token({"user_id": user.id})})
        return client.request(method, path, json=body)

    def _post(self, user, path, body):
        return self._send("POST", user, path, body)

    def _scan(self, user, **body):
        return self._post(user, f"/api/rsvp/events/{self.event.id}/attendance/checkin", {"qr_code": "qr-code", **body})

    def _bulk(self, user, rsvps, attended):
        body = {"rsvp_ids": [str(rsvp.id) for rsvp in rsvps], "attended": attended}
        return self._post(user, f"/api/rsvp/events/{self.event.id}/bulk-attendance", body)

    def _team(self):
        return {row.user_id: row.role for row in self.db.query(EventWorker).filter_by(event_id=self.event.id)}

    # Scanning

    def test_scan_registers_once_and_returns_what_the_page_needs(self):
        student = self._add_user()

        first = self._scan(student).json()
        marked_at = self.db.query(RSVP).filter_by(user_id=student.id).one().attended_marked_at
        second = self._scan(student).json()

        self.assertEqual(first["action"], "registered_and_marked_attended")
        self.assertEqual((first["event_title"], first["collect_feedback"]), ("Test Event", True))
        self.assertEqual(second["action"], "already_attended")
        self.assertEqual(second["rsvp_id"], first["rsvp_id"])
        rsvp = self.db.query(RSVP).filter_by(user_id=student.id).one()
        self.assertTrue(rsvp.attended)
        self.assertEqual(rsvp.attendance_role, "PARTICIPANT")
        self.assertIsNotNone(marked_at)
        self.assertEqual(rsvp.attended_marked_at, marked_at)
        self.assertEqual(self._team(), {})

    def test_scan_marks_an_existing_rsvp(self):
        student = self._add_user()
        rsvp = self._add_rsvp(student)

        response = self._scan(student).json()

        self.assertEqual((response["action"], response["rsvp_id"]), ("marked_attended", str(rsvp.id)))
        self.assertTrue(rsvp.attended)

    def test_first_feedback_is_kept(self):
        student = self._add_user()
        for body in ({}, {"feedback": "great"}, {"feedback": "changed"}):
            self.assertEqual(self._scan(student, **body).status_code, 200)

        self.assertEqual(self.db.query(RSVP).filter_by(user_id=student.id).one().feedback_text, "great")

    def test_scanning_member_joins_the_event_team_once(self):
        member = self._add_user(member=True)

        self._scan(member)
        self._scan(member)

        self.assertEqual(self._team(), {member.id: "CLUB_MEMBER"})

    def test_scan_by_member_assigned_as_volunteer_counts_as_member(self):
        member = self._add_user(member=True)
        self._assign_volunteer(member)

        response = self._scan(member)

        self.assertEqual((response.status_code, response.json()["attendance_role"]), (200, "CLUB_MEMBER"))

    def test_simultaneous_scans_by_one_member_share_one_row(self):
        member = self._add_user(member=True)

        def insert_after_the_other_scan_won(model):
            if model is RSVP:
                self._add_rsvp(member, attended=True, attended_marked_at=datetime(2026, 1, 1))
                self.db.add(EventWorker(event_id=self.event.id, user_id=member.id, role="CLUB_MEMBER"))
                self.db.flush()
            return insert(model)

        with patch("app.routers.rsvp.insert", insert_after_the_other_scan_won):
            response = self._scan(member)

        self.assertEqual((response.status_code, response.json()["action"]), (200, "already_attended"))
        self.assertEqual(self.db.query(RSVP).filter_by(user_id=member.id).count(), 1)
        self.assertEqual(self._team(), {member.id: "CLUB_MEMBER"})

    # Logging in on the way to the check-in page

    def test_scanned_link_survives_wrong_account_then_signup(self):
        scanned = f"/student/attendance-checkin?event_id={self.event.id}&qr=qr-code"
        client = TestClient(app, base_url="https://testserver", follow_redirects=False)

        def log_in(email, next_url):
            with patch("app.routers.auth.oauth.google") as google:
                google.authorize_redirect = AsyncMock(return_value=RedirectResponse("https://accounts.example"))
                google.authorize_access_token = AsyncMock(return_value={"userinfo": {"email": email}})
                client.get("/api/auth/login", params={"next": next_url})
                return client.get("/api/auth/callback").headers["location"]

        rejected = urlsplit(log_in("someone@test.local", scanned))
        query = parse_qs(rejected.query)
        self.assertEqual((rejected.path, query["error"]), ("/login", ["ssn_email_required"]))

        landed = log_in(f"{uuid4().hex}2212345@ssn.edu.in", query["next"][0])

        self.assertEqual(landed, FRONTEND_DEFAULT_ORIGIN + scanned)

    def test_login_never_redirects_to_another_site(self):
        origin = FRONTEND_DEFAULT_ORIGIN
        for value in ("https://evil.com", "evil.com", "\\\\evil.com", "javascript:alert(1)", "https:evil.com",
                      f"{origin}.evil.com", f"{origin}@evil.com", f"{origin}\\@evil.com", f"{origin}\t@evil.com"):
            self.assertIsNone(_resolve_safe_frontend_redirect(value), value)
        for value in ("//evil.com", "/\\evil.com", "/student/dashboard"):
            self.assertEqual(_resolve_safe_frontend_redirect(value), origin + value)

    # Assignment

    def test_member_cannot_be_assigned_as_volunteer(self):
        path = f"/api/events/{self.event.id}/workforce"
        member, student = self._add_user(member=True), self._add_user()

        def assign(user, role):
            return self._post(self.admin, path, {"user_id": str(user.id), "role": role}).status_code

        self.assertEqual(assign(member, "VOLUNTEER"), 422)
        self.assertEqual(assign(student, "CLUB_MEMBER"), 422)
        self.assertEqual(self._team(), {})
        self.assertEqual(assign(member, "CLUB_MEMBER"), 201)
        self.assertEqual(assign(student, "VOLUNTEER"), 201)

    # Attendance set by an admin

    def test_single_patch_marks_and_clears(self):
        member = self._add_user(member=True)
        rsvp = self._add_rsvp(member)

        def patch_attended(attended):
            return self._send("PATCH", self.admin, f"/api/rsvp/rsvps/{rsvp.id}", {"attended": attended}).status_code

        self.assertEqual(patch_attended(True), 200)
        self.assertEqual((rsvp.attended, rsvp.attendance_role), (True, "CLUB_MEMBER"))
        self.assertIsNotNone(rsvp.attended_marked_at)
        self.assertEqual(self._team(), {member.id: "CLUB_MEMBER"})

        self.assertEqual(patch_attended(False), 200)
        self.assertEqual((rsvp.attended, rsvp.attendance_role, rsvp.attended_marked_at), (False, None, None))

    def test_bulk_marks_and_clears_like_the_single_patch(self):
        member, volunteer, student = self._add_user(member=True), self._add_user(), self._add_user()
        self._assign_volunteer(volunteer)
        earlier = datetime(2026, 1, 1)
        rsvps = [self._add_rsvp(user) for user in (member, volunteer)]
        rsvps.append(self._add_rsvp(student, attended=True, attended_marked_at=earlier))

        response = self._bulk(self.admin, rsvps, True)

        self.assertEqual(response.json(), {"status": "success", "updated_count": 3})
        self.assertTrue(all(rsvp.attended and rsvp.attended_marked_at for rsvp in rsvps))
        self.assertEqual([r.attendance_role for r in rsvps], ["CLUB_MEMBER", "VOLUNTEER", "PARTICIPANT"])
        self.assertEqual(rsvps[2].attended_marked_at, earlier)
        self.assertEqual(self._team(), {member.id: "CLUB_MEMBER", volunteer.id: "VOLUNTEER"})

        self.assertEqual(self._bulk(self.admin, rsvps, False).status_code, 200)

        self.assertFalse(any(r.attended or r.attended_marked_at or r.attendance_role for r in rsvps))

    def test_bulk_ignores_rsvps_of_other_events(self):
        other = self._add_rsvp(self._add_user(), event=self._add_event())

        response = self._bulk(self.admin, [other], True)

        self.assertEqual((response.status_code, response.json()["updated_count"]), (200, 0))
        self.assertFalse(other.attended)

    def test_bulk_requires_admin_access_to_the_event(self):
        rsvp = self._add_rsvp(self._add_user())

        for outsider in (self._add_user(), self._add_user("CLUB_ADMIN"), self._add_user(member=True)):
            self.assertEqual(self._bulk(outsider, [rsvp], True).status_code, 403)

        self.assertFalse(rsvp.attended)


if __name__ == "__main__":
    unittest.main()
