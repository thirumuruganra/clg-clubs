import json
import unittest
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient

from api_test_case import ApiTestCase
from app.main import app
from app.models.event import Event
from app.routers.auth import FRONTEND_DEFAULT_ORIGIN
from app.utils.academic_year import PASSOUT_YEAR_MAX_AHEAD, get_effective_academic_year

THIS_YEAR = get_effective_academic_year()
PROFILE = {
    "batch": str(THIS_YEAR),
    "department": "IT",
    "degree": "B.Tech",
    "register_number": "3122000000001",
    "section": "A",
    "interests": ["AI", "Music", "Film"],
}


class ProfileTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.student = self._add_user()

    def _save(self, **changes):
        body = {key: value for key, value in {**PROFILE, **changes}.items() if value is not ...}
        return self._send("PUT", self.student, f"/api/users/{self.student.id}", body)

    def _is_complete(self, user=None):
        return self._send("GET", user or self.student, "/api/auth/me", None).json()["profile_complete"]

    def _store(self, user, **changes):
        for key, value in {**PROFILE, **changes}.items():
            setattr(user, key, json.dumps(value) if key == "interests" else value)
        self.db.flush()

    def test_saving_a_full_profile_completes_it(self):
        self.assertFalse(self._is_complete())
        self.assertEqual(self._save(department="  IT  ").status_code, 200)
        self.assertEqual(self.student.department, "IT")
        self.assertTrue(self._is_complete())

    def test_every_field_is_required_and_not_blank(self):
        for field in PROFILE:
            for value in (..., None, [" ", " ", " "] if field == "interests" else "  "):
                with self.subTest(field=field, value=value):
                    self.assertEqual(self._save(**{field: value}).status_code, 422)

    def test_bad_values_are_rejected(self):
        for changes in (
            {"interests": ["AI", "ai", "Music"]},
            {"interests": ["x" * 51, "Music", "Film"]},
            {"interests": [str(number) for number in range(51)]},
            {"section": "D"},
            {"register_number": "123"},
            {"department": "x" * 101},
            {"degree": "x" * 51},
            {"batch": str(THIS_YEAR - 1)},
            {"batch": str(THIS_YEAR + PASSOUT_YEAR_MAX_AHEAD + 1)},
        ):
            with self.subTest(changes):
                self.assertEqual(self._save(**changes).status_code, 422)

    def test_section_is_optional_for_mtech_integrated(self):
        for section in (..., None, " "):
            with self.subTest(section):
                self.assertEqual(self._save(degree="M.Tech Integrated", section=section).status_code, 200)
                self.assertIsNone(self.student.section)
                self.assertTrue(self._is_complete())

    def test_graduate_keeps_a_passout_year_that_is_no_longer_offered(self):
        self._store(self.student, batch="2020")

        self.assertTrue(self._is_complete())
        self.assertEqual(self._save(batch="2020").status_code, 200)
        self.assertEqual(self._save(batch="2021").status_code, 422)

    def test_a_missing_value_makes_the_profile_incomplete(self):
        for field in PROFILE:
            with self.subTest(field):
                self._store(self.student, **{field: ["AI", "Music"] if field == "interests" else " "})
                self.assertFalse(self._is_complete())

    def test_club_admin_never_needs_a_student_profile(self):
        self.assertTrue(self._is_complete(self.admin))

    def test_login_lands_on_the_right_page(self):
        def landing_page(user):
            user.email = f"{user.id.hex}@ssn.edu.in"
            self.db.flush()
            client = TestClient(app, base_url="https://testserver", follow_redirects=False)
            with patch("app.routers.auth.oauth.google") as google:
                google.authorize_redirect = AsyncMock(return_value=RedirectResponse("https://accounts.example"))
                google.authorize_access_token = AsyncMock(return_value={"userinfo": {"email": user.email, "email_verified": True, "sub": user.id.hex}})
                client.get("/api/auth/login", params={"next": "http://[x"})
                return client.get("/api/auth/callback").headers["location"].removeprefix(FRONTEND_DEFAULT_ORIGIN)

        self.assertEqual(landing_page(self.student), "/student/profile")
        self._store(self.student, batch="2020")
        self.assertEqual(landing_page(self.student), "/student/dashboard")
        self.assertEqual(landing_page(self.admin), "/club/dashboard")


class ClubAndEventTests(ApiTestCase):
    def _create_event(self, **changes):
        body = {
            "club_id": str(self.club.id),
            "title": "Hackathon",
            "start_time": "2030-01-01T10:00:00",
            "end_time": "2030-01-01T12:00:00",
            "tag": "TECH",
            **changes,
        }
        return self._post(self.admin, "/api/events/", body)

    def _update_event(self, **changes):
        return self._send("PUT", self.admin, f"/api/events/{self.event.id}", changes)

    def test_event_text_is_trimmed_and_fits_its_column(self):
        response = self._create_event(title=" " + "x" * 255 + " ", location=" Hall ")
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.json()["title"], response.json()["location"]), ("x" * 255, "Hall"))

        too_long = {
            field: "https://example.com/" + "x" * Event.__table__.c[field].type.length
            for field in ("title", "location", "keywords", "payment_link", "image_url", "registration_fees")
        }
        for changes in ({"title": "  "}, {"tag": "tech"}, *({field: value} for field, value in too_long.items())):
            with self.subTest(changes):
                self.assertEqual(self._create_event(**changes).status_code, 422)
                self.assertEqual(self._update_event(**changes).status_code, 422)

    def test_long_text_is_rejected(self):
        for length, status in ((2000, 200), (2001, 422)):
            self.assertEqual(self._create_event(description="x" * length).status_code, status)
            self.assertEqual(self._update_event(description="x" * length).status_code, status)

        for path in ("/api/events/all", "/api/events/feed"):
            for length, status in ((100, 200), (101, 422)):
                response = self._send("GET", self.admin, f"{path}?search={'x' * length}", None)
                self.assertEqual(response.status_code, status, path)

    def test_search_wildcards_match_only_themselves(self):
        self._add_event(title="Zz100% fun")
        self._add_event(title="Zz100 fun")
        for term, expected in (("zz100%25", ["Zz100% fun"]), ("zz_00", [])):
            found = self._send("GET", self.admin, f"/api/events/all?search={term}", None).json()
            self.assertEqual([event["title"] for event in found], expected, term)

    def test_event_must_end_after_it_starts(self):
        for end_time in ("2030-01-01T10:00:00", "2030-01-01T09:00:00"):
            self.assertEqual(self._create_event(end_time=end_time).status_code, 422)
        self.assertEqual(self._create_event(end_time="2030-01-01T12:00:00Z").status_code, 422)

    def test_update_checks_a_new_time_against_the_saved_one(self):
        start, end = self.event.start_time, self.event.end_time
        hour = timedelta(hours=1)

        self.assertEqual(self._update_event(start_time=(end + hour).isoformat()).status_code, 422)
        self.assertEqual(self._update_event(end_time=(start - hour).isoformat()).status_code, 422)
        self.assertEqual((self.event.start_time, self.event.end_time), (start, end))

        both = {"start_time": (end + hour).isoformat(), "end_time": (end + 2 * hour).isoformat()}
        self.assertEqual(self._update_event(**both).status_code, 200)

    def test_old_event_with_bad_values_can_still_be_edited(self):
        same_time = datetime(2025, 1, 1, 10)
        self.event.start_time = self.event.end_time = same_time
        self.event.tag = "Workshop"
        self.db.flush()

        times = {"start_time": same_time.isoformat(), "end_time": same_time.isoformat()}
        for changes in ({"title": "New"}, {"title": "Newer", **times}):
            self.assertEqual(self._update_event(**changes).status_code, 200)
        self.assertEqual((self.event.title, self.event.tag), ("Newer", "Workshop"))

    def test_club_name_and_category(self):
        founder = self._add_user("CLUB_ADMIN")
        for changes in ({"name": " "}, {"name": "x" * 256}, {"category": "SPORTS"}):
            with self.subTest(changes):
                body = {"name": "Chess", "category": "NON_TECH", **changes}
                self.assertEqual(self._post(founder, "/api/clubs/", body).status_code, 422)
                self.assertEqual(self._send("PUT", self.admin, f"/api/clubs/{self.club.id}", changes).status_code, 422)

        created = self._post(founder, "/api/clubs/", {"name": " Chess ", "category": "NON_TECH"})
        self.assertEqual((created.status_code, created.json()["name"]), (200, "Chess"))
        updated = self._send("PUT", self.admin, f"/api/clubs/{self.club.id}", {"instagram_handle": "chess"})
        self.assertEqual((updated.status_code, updated.json()["name"]), (200, "Test Club"))


if __name__ == "__main__":
    unittest.main()
