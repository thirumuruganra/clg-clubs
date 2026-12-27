import unittest
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient
from sqlalchemy.dialects.postgresql import insert

from api_test_case import ApiTestCase
from app.main import app
from app.models.event_worker import EventWorker
from app.models.rsvp import RSVP
from app.routers.auth import FRONTEND_DEFAULT_ORIGIN, _resolve_safe_frontend_redirect
from app.utils.common import current_ist_datetime


class AttendanceApiTests(ApiTestCase):
    def _add_rsvp(self, user, event=None, **values):
        rsvp = RSVP(id=uuid4(), user_id=user.id, event_id=(event or self.event).id, **values)
        self.db.add(rsvp)
        self.db.flush()
        return rsvp

    def _assign_volunteer(self, user):
        self.db.add(EventWorker(event_id=self.event.id, user_id=user.id, role="VOLUNTEER"))
        self.db.flush()

    def _scan(self, user, **body):
        return self._post(user, f"/api/rsvp/events/{self.event.id}/attendance/checkin", {"qr_code": "qr-code", **body})

    def _bulk(self, user, rsvps, attended):
        body = {"rsvp_ids": [str(rsvp.id) for rsvp in rsvps], "attended": attended}
        return self._post(user, f"/api/rsvp/events/{self.event.id}/bulk-attendance", body)

    def _team(self):
        return {row.user_id: row.role for row in self.db.query(EventWorker).filter_by(event_id=self.event.id)}

    # Registering

    def test_unregister_never_erases_attendance_or_payment(self):
        now = current_ist_datetime()
        finished = self._add_event(start_time=now - timedelta(hours=3), end_time=now - timedelta(hours=1))
        for event, values, status in (
            (self.event, {}, 200),
            (self.event, {"attended": True}, 409),
            (self.event, {"is_paid": True}, 409),
            (finished, {}, 409),
        ):
            student = self._add_user()
            self._add_rsvp(student, event, **values)
            response = self._send("DELETE", student, f"/api/rsvp/events/{event.id}/rsvp", None)
            left = self.db.query(RSVP).filter_by(user_id=student.id).count()
            self.assertEqual((response.status_code, left), (status, 0 if status == 200 else 1), values)

        self.assertEqual(self._post(self._add_user(), f"/api/rsvp/events/{finished.id}/rsvp", None).status_code, 409)

    # Scanning

    def test_reopening_the_qr_ends_the_old_code(self):
        def press(action):
            response = self._post(self.admin, f"/api/events/{self.event.id}/attendance-qr/{action}", None)
            return parse_qs(urlsplit(response.json().get("checkin_url", "")).query).get("qr", [None])[0]

        press("close")
        first = press("open")
        self.assertNotEqual(first, "qr-code")
        self.assertEqual(press("open"), first)

        press("close")
        second = press("open")
        self.assertNotEqual(second, first)
        student = self._add_user()
        path = f"/api/rsvp/events/{self.event.id}/attendance/checkin"
        self.assertEqual(self._post(student, path, {"qr_code": first}).status_code, 400)
        self.assertEqual(self._post(student, path, {"qr_code": second}).status_code, 200)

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
                google.authorize_access_token = AsyncMock(return_value={"userinfo": {"email": email, "email_verified": True, "sub": email}})
                client.get("/api/auth/login", params={"next": next_url})
                return client.get("/api/auth/callback").headers["location"]

        rejected = urlsplit(log_in("someone@test.local", scanned))
        query = parse_qs(rejected.query)
        self.assertEqual((rejected.path, query["error"]), ("/login", ["ssn_email_required"]))

        landed = log_in(f"{uuid4().hex}2212345@ssn.edu.in", query["next"][0])

        self.assertEqual(landed, FRONTEND_DEFAULT_ORIGIN + scanned)

    def test_cancelled_google_login_goes_back_to_the_login_page(self):
        client = TestClient(app, follow_redirects=False)
        with self.assertLogs("app.routers.auth", "ERROR"):
            response = client.get("/api/auth/callback?error=access_denied")
        self.assertEqual(response.headers["location"], f"{FRONTEND_DEFAULT_ORIGIN}/login?error=login_failed")

    def test_login_never_redirects_to_another_site(self):
        origin = FRONTEND_DEFAULT_ORIGIN
        for value in ("https://evil.com", "evil.com", "\\\\evil.com", "javascript:alert(1)", "https:evil.com", "http://[x",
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
