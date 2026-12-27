import os
import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from psycopg2.extensions import TRANSACTION_STATUS_IDLE
from sqlalchemy import text

from app import database
from app.core.security import create_access_token
from app.database import DB_POOL_SIZE, AutocommitSession, SessionLocal, engine
from app.main import app
from app.models.club import Club
from app.models.event import Event
from app.models.user import User
from app.utils.common import current_ist_datetime


@unittest.skipUnless(os.getenv("DATABASE_URL"), "requires a real database connection")
class DatabaseSessionTests(unittest.TestCase):
    """The real pool and get_db, which the other API tests replace."""

    def test_autocommit_reads_open_no_transaction(self):
        with AutocommitSession() as db:
            db.execute(text("SELECT 1"))
            raw = db.connection().connection.dbapi_connection
            self.assertEqual(raw.info.transaction_status, TRANSACTION_STATUS_IDLE)

    def test_autocommit_does_not_leak_to_the_next_user_of_a_connection(self):
        sessions = [AutocommitSession() for _ in range(DB_POOL_SIZE)]
        for db in sessions:
            db.execute(text("SELECT 1"))
        for db in sessions:
            db.close()

        email = f"{uuid4().hex}@test.local"
        sessions = [SessionLocal() for _ in range(DB_POOL_SIZE)]
        for index, db in enumerate(sessions):
            db.add(User(email=f"{index}-{email}", role="STUDENT"))
            db.flush()
        for db in sessions:
            db.rollback()
            db.close()
        with SessionLocal() as db:
            self.assertEqual(db.query(User).filter(User.email.endswith(email)).count(), 0)

    def test_get_requests_that_write_are_saved(self):
        with SessionLocal() as db:
            admin = User(id=uuid4(), email=f"{uuid4().hex}@test.local", role="CLUB_ADMIN")
            db.add(admin)
            db.flush()
            club = Club(id=uuid4(), name="Saved", category="TECH", admin_id=admin.id)
            db.add(club)
            db.flush()
            now = current_ist_datetime()
            event = Event(club_id=club.id, title="Saved", start_time=now, end_time=now + timedelta(hours=1))
            db.add(event)
            db.commit()
            try:
                client = TestClient(app, cookies={"access_token": create_access_token({"user_id": admin.id})})
                qr = client.get(f"/api/events/{event.id}/attendance-qr").json()
                db.refresh(event)
                self.assertIn(event.attendance_qr_code, qr["checkin_url"])

                headers = {"Cookie": f"access_token={client.cookies['access_token']}"}
                client.get("/api/auth/logout", follow_redirects=False)
                self.assertEqual(TestClient(app).get("/api/auth/me", headers=headers).status_code, 401)
            finally:
                db.rollback()
                for row in (event, club, admin):
                    db.delete(row)
                    db.flush()
                db.commit()

    def test_idle_connections_the_server_closed_are_replaced(self):
        with SessionLocal() as db, SessionLocal() as other:
            pid = db.execute(text("SELECT pg_backend_pid()")).scalar()
            other.execute(text("SELECT 1"))
            db.close()
            other.execute(text("SELECT pg_terminate_backend(:pid)"), {"pid": pid})

        with patch.object(database, "PING_AFTER_IDLE_SECONDS", -1):
            sessions = [AutocommitSession() for _ in range(DB_POOL_SIZE)]
            pids = {db.execute(text("SELECT pg_backend_pid()")).scalar() for db in sessions}
            for db in sessions:
                db.close()
        self.assertEqual(len(pids), DB_POOL_SIZE)
        self.assertNotIn(pid, pids)


if __name__ == "__main__":
    unittest.main()
