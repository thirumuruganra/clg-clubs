import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import false, text

from api_test_case import ApiTestCase
from app.core.security import create_access_token
from app.database import SessionLocal
from app.main import app
from app.models.club import Club
from app.models.club_member import ClubMember
from app.models.club_photo import ClubPhoto
from app.models.follow import Follow
from app.models.user import User
from app.services.club_photos import MAX_PHOTO_BYTES, MAX_PHOTOS_PER_CLUB
from app.utils.common import current_ist_datetime

PNG = b"\x89PNG\r\n\x1a\nrest"
DETAILS = {
    "motto": "Build things",
    "department": "IT",
    "student_coordinators": "Asha\nRavi",
    "faculty_coordinators": "Dr. Devi",
}


class ClubPageTestCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.url = f"/api/clubs/{self.club.id}"
        for name, target in (("upload", "upload_image"), ("delete_file", "delete_storage_object")):
            patcher = patch(f"app.services.club_photos.{target}")
            setattr(self, name, patcher.start())
            self.addCleanup(patcher.stop)
        self.upload.side_effect = lambda path, *_: f"https://storage.example/{path}"

    def _client(self, user=None):
        cookies = {"access_token": create_access_token({"user_id": user.id})} if user else {}
        return TestClient(app, cookies=cookies, raise_server_exceptions=False)

    def _get(self, user=None, path=None):
        return self._client(user).get(path or self.url).json()

    def _add_photo(self, user=None, content=PNG, url=None):
        return self._client(user or self.admin).post(f"{url or self.url}/photos", files={"file": ("x.png", content)})

    def _seed_photos(self, count, club=None):
        club = club or self.club
        photos = [ClubPhoto(club_id=club.id, url=f"https://x/{i}", storage_path=f"p/{i}") for i in range(count)]
        self.db.add_all(photos)
        # Also keeps the fixtures when an endpoint rolls back.
        self.db.commit()
        return photos


class ClubDetailsTests(ClubPageTestCase):
    def _update(self, **changes):
        response = self._send("PUT", self.admin, self.url, changes)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_details_are_saved_kept_and_cleared(self):
        self.assertEqual(self._update(**DETAILS).items() & DETAILS.items(), DETAILS.items())
        self._update(instagram_handle="@Chess")

        self._update(name="Renamed")
        club = self._get()
        self.assertEqual(club.items() & DETAILS.items(), DETAILS.items())
        self.assertEqual((club["name"], club["instagram_handle"]), ("Renamed", "chess"))

        fields = (*DETAILS, "instagram_handle")
        for empty in ("", "  ", None):
            with self.subTest(empty=empty):
                self._update(**dict.fromkeys(fields, "abc"))
                self._update(**dict.fromkeys(fields, empty))
                club = self._get()
                self.assertEqual([club[field] for field in fields], [None] * len(fields))
        self.assertEqual(self._get()["name"], "Renamed")

    def test_details_fit_their_columns(self):
        for field in DETAILS:
            text_too_long = "x" * (Club.__table__.c[field].type.length + 1)
            self.assertEqual(self._send("PUT", self.admin, self.url, {field: text_too_long}).status_code, 422)

    def test_clearing_the_logo_falls_back_to_the_google_picture(self):
        self.admin.picture = "https://google.example/me"
        self.club.logo_url = "https://x/logo"
        self.db.flush()
        self.assertEqual(self._update(name="Renamed")["logo_url"], "https://x/logo")
        self.assertEqual(self._update(logo_url="")["logo_url"], "https://google.example/me")

    def test_a_logo_address_cannot_be_chosen(self):
        self.admin.picture = "https://google.example/me"
        self.club.logo_url = "https://x/logo"
        self.db.flush()
        for url, status in (("https://x/other", 422), ("https://x/logo", 200), (self.admin.picture, 200), ("", 200)):
            self.assertEqual(self._send("PUT", self.admin, self.url, {"logo_url": url}).status_code, status, url)

        founder = self._add_user("CLUB_ADMIN")
        founder.picture = "https://google.example/founder"
        body = {"name": "Chess", "category": "TECH"}
        self.assertEqual(self._post(founder, "/api/clubs/", {**body, "logo_url": "https://x/logo"}).status_code, 422)
        created = self._post(founder, "/api/clubs/", {**body, "logo_url": founder.picture})
        self.assertEqual((created.status_code, created.json()["logo_url"]), (200, founder.picture))

    def test_a_logo_upload_only_deletes_its_own_clubs_files(self):
        base = "https://dummy.supabase.co/storage/v1/object/public/dummy/"
        own = f"club_logos/club-{self.club.id}/"
        storage = {"SUPABASE_URL": "https://dummy.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "x", "SUPABASE_STORAGE_BUCKET": "dummy"}
        with patch.dict("os.environ", storage), \
                patch("app.services.club_logos.upload_image", return_value=base + own + "logo"), \
                patch("app.services.club_logos.delete_storage_object") as delete:
            for path in ("clubs/other/event-1/poster", f"club_logos/club-{uuid4()}/logo",
                         own + "../../clubs/other/poster", own + "%2E%2E/x", own + "old"):
                self.club.logo_url = base + path
                self.db.flush()
                response = self._client(self.admin).post(f"{self.url}/logo", files={"file": ("x.png", PNG)})
                self.assertEqual(response.status_code, 200)
        delete.assert_called_once_with(own + "old")

    def test_one_club_per_admin_even_when_two_requests_race(self):
        founder = self._add_user("CLUB_ADMIN")
        self.db.commit()
        body = {"name": "Chess", "category": "TECH"}
        self.assertEqual(self._post(founder, "/api/clubs/", body).status_code, 200)
        self.assertEqual(self._post(founder, "/api/clubs/", body).status_code, 400)

        # The other request saved its club after this one had looked for it.
        real_query = self.db.query
        miss = lambda *args: real_query(*args).filter(false()) if args == (Club,) else real_query(*args)
        with patch.object(self.db, "query", side_effect=miss):
            response = self._post(founder, "/api/clubs/", body)
        self.assertEqual((response.status_code, response.json()["detail"]), (400, "This admin already manages a club"))
        self.assertEqual(self.db.query(Club).filter(Club.admin_id == founder.id).count(), 1)

    def test_list_does_not_carry_page_details(self):
        self._update(**DETAILS)
        self._seed_photos(1)
        listed = next(club for club in self._get(path="/api/clubs/") if club["id"] == str(self.club.id))
        self.assertEqual(self._get().keys() - listed.keys(), {*DETAILS, "photos"})

    def test_follow_state_comes_from_the_login_only(self):
        student, other = self._add_user(), self._add_user()
        self.db.add(Follow(user_id=student.id, club_id=self.club.id))
        self.db.flush()

        def follows(user, query=""):
            listed = self._get(user, f"/api/clubs/{query}")
            in_list = next(club for club in listed if club["id"] == str(self.club.id))
            return in_list["is_following"], self._get(user, f"{self.url}{query}")["is_following"]

        self.assertEqual(follows(student), (True, True))
        for snoop in (None, other):
            self.assertEqual(follows(snoop, f"?user_id={student.id}"), (False, False))

    def test_events_say_whether_they_finished_in_ist(self):
        now = current_ist_datetime()
        self._add_event(title="Over", start_time=now - timedelta(hours=2), end_time=now - timedelta(minutes=5))
        self._add_event(title="Ending", start_time=now - timedelta(hours=2), end_time=now + timedelta(minutes=5))
        finished = {event["title"]: event["is_finished"] for event in self._get(path=f"{self.url}/events")}
        self.assertEqual(finished, {"Over": True, "Ending": False, "Test Event": False})


class ClubPhotoTests(ClubPageTestCase):
    def test_add_and_remove(self):
        first, second = self._add_photo(), self._add_photo()
        self.assertEqual((first.status_code, second.status_code), (201, 201))
        self.assertCountEqual(self._get()["photos"], [first.json(), second.json()])

        response = self._client(self.admin).delete(f"{self.url}/photos/{first.json()['id']}")
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self._get()["photos"], [second.json()])
        self.delete_file.assert_called_once_with(self.upload.call_args_list[0].args[0])

    def test_ninth_photo_is_refused(self):
        self._seed_photos(MAX_PHOTOS_PER_CLUB - 1)
        self.assertEqual(self._add_photo().status_code, 201)
        self.assertEqual(self._add_photo().status_code, 422)
        self.assertEqual(len(self._get()["photos"]), 8)
        self.assertEqual(self.upload.call_count, 1)

    def test_only_real_small_images(self):
        for content in (b"", b"<script>", PNG + b"x" * MAX_PHOTO_BYTES):
            self.assertEqual(self._add_photo(content=content).status_code, 422)
        self.upload.assert_not_called()

    def test_only_the_clubs_own_admin(self):
        photo = self._seed_photos(1)[0]
        delegated = self._add_user()
        self.db.add(ClubMember(club_id=self.club.id, user_id=delegated.id, is_delegated_admin=True))
        other_admin = self._add_user("CLUB_ADMIN")
        self.db.commit()

        for user, status in ((None, 401), (self._add_user(), 403), (delegated, 403), (other_admin, 403)):
            client = self._client(user)
            self.assertEqual(client.post(f"{self.url}/photos", files={"file": ("x", PNG)}).status_code, status)
            self.assertEqual(client.delete(f"{self.url}/photos/{photo.id}").status_code, status)
        self.assertEqual(self._add_photo(url=f"/api/clubs/{uuid4()}").status_code, 404)
        self.upload.assert_not_called()
        self.assertEqual(len(self._get()["photos"]), 1)

    def test_photo_of_another_club_is_not_found(self):
        other = Club(id=uuid4(), name="Other", category="TECH", admin_id=self._add_user("CLUB_ADMIN").id)
        self.db.add(other)
        self.db.flush()
        photo = self._seed_photos(1, other)[0]
        self.assertEqual(self._client(self.admin).delete(f"{self.url}/photos/{photo.id}").status_code, 404)
        self.assertEqual(len(self._get(path=f"/api/clubs/{other.id}")["photos"]), 1)

    def test_failed_upload_adds_nothing(self):
        self._seed_photos(0)
        for error in (RuntimeError("storage 500"), httpx.ConnectTimeout("timeout")):
            self.upload.side_effect = error
            self.assertEqual(self._add_photo().status_code, 502)
        self.assertEqual(self._get()["photos"], [])

    def test_failed_save_removes_the_uploaded_file(self):
        self._seed_photos(0)
        self.upload.side_effect = lambda *_: None  # The url column refuses this
        self.assertEqual(self._add_photo().status_code, 500)
        self.assertEqual(self._get()["photos"], [])
        self.delete_file.assert_called_once_with(self.upload.call_args.args[0])

    def test_failed_file_delete_still_removes_the_photo(self):
        for photo, error in zip(self._seed_photos(2), (RuntimeError("storage 500"), httpx.ReadTimeout("timeout"))):
            self.delete_file.side_effect = error
            with self.assertLogs("app.services.club_photos", "ERROR"):
                self.assertEqual(self._client(self.admin).delete(f"{self.url}/photos/{photo.id}").status_code, 204)
        self.assertEqual(self._get()["photos"], [])

    def test_failed_row_delete_keeps_the_file(self):
        photo_url = f"{self.url}/photos/{self._seed_photos(1)[0].id}"
        with patch.object(self.db, "commit", side_effect=RuntimeError("db down")):
            self.assertEqual(self._client(self.admin).delete(photo_url).status_code, 500)
        self.delete_file.assert_not_called()

    def test_uploads_are_rate_limited(self):
        client = self._client()
        statuses = [client.post(f"{self.url}/photos").status_code for _ in range(31)]
        self.assertEqual(statuses, [401] * 30 + [429])

    def test_photos_are_deleted_with_their_club(self):
        self._seed_photos(2)
        self.db.delete(self.event)
        self.db.flush()
        self.db.execute(text("DELETE FROM clubs WHERE id = :id"), {"id": self.club.id})
        self.assertEqual(self.db.query(ClubPhoto).filter(ClubPhoto.club_id == self.club.id).count(), 0)

    def test_uploads_at_the_same_time_cannot_pass_the_limit(self):
        """Needs separate connections, so this club is really saved and then deleted."""
        app.dependency_overrides.clear()
        uploads = 3
        # Every upload is past the first count before any of them saves.
        barrier = Barrier(uploads, timeout=10)
        self.upload.side_effect = lambda path, *_: (barrier.wait(), f"https://x/{path}")[1]

        with SessionLocal() as db:
            admin = User(id=uuid4(), email=f"{uuid4().hex}@test.local", role="CLUB_ADMIN")
            db.add(admin)
            db.flush()
            club = Club(id=uuid4(), name="Crowded", category="TECH", admin_id=admin.id)
            db.add(club)
            db.flush()
            db.add_all(ClubPhoto(club_id=club.id, url="u", storage_path="p") for _ in range(MAX_PHOTOS_PER_CLUB - 1))
            db.commit()
            url = f"/api/clubs/{club.id}"
            try:
                with self._client(admin) as client, ThreadPoolExecutor(uploads) as pool:
                    send = lambda _: client.post(f"{url}/photos", files={"file": ("x.png", PNG)}).status_code
                    statuses = sorted(pool.map(send, range(uploads)))
                self.assertEqual(statuses, [201, 422, 422])
                self.assertEqual(db.query(ClubPhoto).filter(ClubPhoto.club_id == club.id).count(), MAX_PHOTOS_PER_CLUB)
                self.assertEqual(self.delete_file.call_count, 2)
            finally:
                db.rollback()
                db.delete(club)
                db.flush()
                db.delete(admin)
                db.commit()


class ClearEventFieldTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        patcher = patch("app.services.event_images.delete_storage_object")
        self.delete_file = patcher.start()
        self.addCleanup(patcher.stop)
        self.saved = {"image_url": "https://x/poster", "payment_link": "https://x/pay", "location": "Hall", "tag": "TECH"}
        for field, value in {**self.saved, "poster_storage_path": "clubs/x/poster"}.items():
            setattr(self.event, field, value)
        self.db.commit()

    def _update(self, **changes):
        return self._send("PUT", self.admin, f"/api/events/{self.event.id}", changes)

    def test_missing_fields_stay_unchanged(self):
        event = self._update(title="New").json()
        self.assertEqual((event["title"], {field: event[field] for field in self.saved}), ("New", self.saved))
        self.delete_file.assert_not_called()

    def test_removing_the_poster_deletes_its_file(self):
        event = self._update(image_url="").json()
        self.assertIsNone(event["image_url"])
        self.assertIsNone(self.event.poster_storage_path)
        self.delete_file.assert_called_once_with("clubs/x/poster")
        self.assertEqual(event["payment_link"], self.saved["payment_link"])
        # No poster left: nothing more to delete.
        self.assertEqual(self._update(image_url="").status_code, 200)
        self.delete_file.assert_called_once()

    def test_poster_stays_when_its_file_cannot_be_deleted(self):
        for error in (RuntimeError("storage 500"), httpx.ConnectTimeout("timeout")):
            self.delete_file.side_effect = error
            self.assertEqual(self._update(title="New", image_url="").status_code, 502)
        self.db.rollback()
        self.assertEqual((self.event.image_url, self.event.title), (self.saved["image_url"], "Test Event"))

    def test_an_image_address_cannot_be_chosen(self):
        other = "https://x/another-clubs-poster"
        self.assertEqual(self._update(title="New", image_url=other).status_code, 422)
        self.assertEqual((self.event.image_url, self.event.title), (self.saved["image_url"], "Test Event"))
        self.assertEqual(self._update(image_url=self.saved["image_url"]).status_code, 200)
        body = {"club_id": str(self.club.id), "title": "T", "start_time": "2030-01-01T10:00:00", "end_time": "2030-01-01T11:00:00"}
        self.assertEqual(self._post(self.admin, "/api/events/", {**body, "image_url": other}).status_code, 422)
        self.assertEqual(self._post(self.admin, "/api/events/", {**body, "image_url": None}).status_code, 200)
        self.delete_file.assert_not_called()

    def test_payment_link_is_cleared(self):
        for empty in ("", None):
            self._update(payment_link="https://x/pay")
            event = self._update(payment_link=empty).json()
            self.assertEqual((event["payment_link"], event["image_url"]), (None, self.saved["image_url"]))

    def test_null_cannot_clear_a_required_field(self):
        event = self._update(title=None, start_time=None, end_time=None, is_paid=None, tag=None).json()
        self.assertEqual((event["title"], event["tag"]), ("Test Event", "TECH"))
        self.assertIsNotNone(event["start_time"])


if __name__ == "__main__":
    unittest.main()
