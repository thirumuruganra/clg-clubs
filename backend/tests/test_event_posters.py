import io
import os
import unittest
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi import UploadFile
from sqlalchemy.orm import Session as OrmSession
from starlette.datastructures import Headers

from app.database import engine
from app.models.club import Club
from app.models.event import Event
from app.models.user import User
from app.routers.events import upload_event_poster
from app.services.event_images import (
    MAX_POSTERS_PER_CLUB,
    cleanup_event_poster_overflow,
    clear_event_image,
    replace_event_image,
)


def _build_event(**overrides):
    now = datetime(2026, 5, 18, 12, 0, 0)
    values = {
        "id": uuid4(),
        "club_id": uuid4(),
        "club": SimpleNamespace(name="Robotics Club"),
        "start_time": now,
        "end_time": now + timedelta(hours=2),
        "image_url": None,
        "poster_storage_path": None,
        "poster_mime_type": None,
        "poster_size_bytes": None,
        "poster_uploaded_at": None,
        "poster_deleted_at": None,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class EventPosterAssetTests(unittest.TestCase):
    def test_replace_event_poster_uploads_and_sets_metadata(self) -> None:
        event = _build_event()

        with patch(
            "app.services.event_images.upload_image",
            return_value="https://storage.example/poster.png",
        ) as upload_image_mock:
            url = replace_event_image(event, "poster", b"\x89PNG\r\n\x1a\n" + b"rest")

        upload_image_mock.assert_called_once()
        self.assertEqual(url, "https://storage.example/poster.png")
        self.assertTrue(event.poster_storage_path.endswith("/poster"))
        self.assertEqual(event.poster_mime_type, "image/png")
        self.assertIsNotNone(event.poster_uploaded_at)
        self.assertIsNone(event.poster_deleted_at)

    def test_replace_event_poster_rejects_a_file_that_is_not_an_image(self) -> None:
        event = _build_event()

        with self.assertRaises(ValueError):
            replace_event_image(event, "poster", b"<script>not-an-image</script>")

    def test_clear_event_poster_deletes_storage_object_and_resets_fields(self) -> None:
        event = _build_event(image_url="https://storage.example/poster.png", poster_storage_path="clubs/x/event-1/poster")

        with patch("app.services.event_images.delete_storage_object") as delete_storage_object_mock:
            clear_event_image(event, "poster")

        delete_storage_object_mock.assert_called_once_with("clubs/x/event-1/poster")
        self.assertIsNone(event.image_url)
        self.assertIsNone(event.poster_storage_path)
        self.assertIsNotNone(event.poster_deleted_at)

    def test_clearing_never_deletes_the_file_an_address_names(self) -> None:
        base = "https://dummy.supabase.co/storage/v1/object/public/dummy/"
        event = _build_event(image_url=base + "clubs/other/event-2/poster")
        storage = {"SUPABASE_URL": "https://dummy.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "x", "SUPABASE_STORAGE_BUCKET": "dummy"}

        with patch.dict("os.environ", storage), patch("app.services.event_images.delete_storage_object") as delete:
            clear_event_image(event, "poster")

        delete.assert_not_called()
        self.assertIsNone(event.image_url)


@unittest.skipUnless(os.getenv("DATABASE_URL"), "requires a real database connection")
class EventPosterRetentionTests(unittest.TestCase):
    """Runs in a real transaction that tearDown rolls back; storage calls are patched."""

    def setUp(self):
        self.connection = engine.connect()
        self.transaction = self.connection.begin()
        self.db = OrmSession(bind=self.connection)

        patcher = patch("app.services.event_images.delete_storage_object")
        self.delete_mock = patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        self.db.close()
        self.transaction.rollback()
        self.connection.close()

    def _seed_club(self, poster_count):
        """Posters are seeded oldest first, all uploaded in the past."""
        admin = User(id=uuid4(), email=f"admin-{uuid4().hex}@test.local", role="CLUB_ADMIN")
        club = Club(id=uuid4(), name="Test Poster Club", category="TECH", admin_id=admin.id)
        self.db.add_all([admin, club])
        self.db.flush()
        uploaded = datetime.utcnow() - timedelta(days=30)
        events = [
            Event(
                id=uuid4(),
                club_id=club.id,
                title=f"Event {i}",
                start_time=uploaded,
                end_time=uploaded + timedelta(hours=2),
                poster_storage_path=f"{club.id}/poster-{i}",
                poster_uploaded_at=uploaded + timedelta(hours=i),
            )
            for i in range(poster_count)
        ]
        self.db.add_all(events)
        self.db.flush()
        return club, events

    def _without_poster(self, events):
        self.db.expire_all()
        return [event.title for event in events if event.poster_storage_path is None]

    def _upload(self, event):
        file = UploadFile(io.BytesIO(b"\x89PNG\r\n\x1a\nrest"), headers=Headers({"content-type": "image/png"}))
        with patch("app.services.event_images.upload_image", return_value="https://storage.example/poster.png"):
            return upload_event_poster(event.id, file, self.db, event.club.admin)

    def test_overflow_removes_only_that_clubs_oldest_poster(self) -> None:
        club, events = self._seed_club(MAX_POSTERS_PER_CLUB + 1)
        _, other_events = self._seed_club(MAX_POSTERS_PER_CLUB + 1)

        cleanup_event_poster_overflow(self.db, club.id)
        cleanup_event_poster_overflow(self.db, club.id)  # now at the limit: no-op

        self.delete_mock.assert_called_once_with(f"{club.id}/poster-0")
        self.assertEqual(self._without_poster(events), ["Event 0"])
        self.assertEqual(self._without_poster(other_events), [])

    def test_overflow_never_removes_an_upcoming_events_poster(self) -> None:
        club, events = self._seed_club(MAX_POSTERS_PER_CLUB + 2)
        for event in events[:-1]:
            event.end_time = datetime.utcnow() + timedelta(days=2)
        self.db.flush()

        cleanup_event_poster_overflow(self.db, club.id)

        # The newest upload goes, because only its event is finished.
        self.assertEqual(self._without_poster(events), [events[-1].title])

    def test_storage_failure_is_logged_and_does_not_stop_other_deletions(self) -> None:
        club, events = self._seed_club(MAX_POSTERS_PER_CLUB + 3)
        self.delete_mock.side_effect = [RuntimeError("storage 500"), httpx.ConnectTimeout("timeout"), True]

        with self.assertLogs("app.services.event_images", "ERROR") as logs:
            cleanup_event_poster_overflow(self.db, club.id)

        self.assertEqual(len(logs.records), 2)
        self.assertEqual(self._without_poster(events), ["Event 2"])

    def test_upload_replacing_oldest_poster_keeps_the_new_one(self) -> None:
        _, events = self._seed_club(MAX_POSTERS_PER_CLUB + 1)

        self._upload(events[0])

        self.assertEqual(self._without_poster(events), ["Event 1"])

    def test_upload_succeeds_when_cleanup_fails(self) -> None:
        _, events = self._seed_club(1)

        with patch("app.routers.events.cleanup_event_poster_overflow", side_effect=Exception("db down")):
            with self.assertLogs("app.routers.events", "ERROR"):
                response = self._upload(events[0])

        self.assertEqual(response["status"], "success")


if __name__ == "__main__":
    unittest.main()
