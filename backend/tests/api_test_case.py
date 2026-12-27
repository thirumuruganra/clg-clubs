import os
import unittest
from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as OrmSession

from app.core.security import create_access_token
from app.database import engine, get_db
from app.main import app
from app.models.club import Club
from app.models.club_member import ClubMember
from app.models.event import Event
from app.models.user import User
from app.utils.common import current_ist_datetime


@unittest.skipUnless(os.getenv("DATABASE_URL"), "requires a real database connection")
class ApiTestCase(unittest.TestCase):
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

    def _add_event(self, **values):
        now = current_ist_datetime()
        event = Event(**{
            "id": uuid4(),
            "club_id": self.club.id,
            "title": "Test Event",
            "start_time": now,
            "end_time": now + timedelta(hours=2),
            "attendance_qr_code": "qr-code",
            "attendance_qr_open": True,
            "collect_feedback": True,
            **values,
        })
        self.db.add(event)
        self.db.flush()
        return event

    def _send(self, method, user, path, body):
        client = TestClient(app, cookies={"access_token": create_access_token({"user_id": user.id})})
        return client.request(method, path, json=body)

    def _post(self, user, path, body):
        return self._send("POST", user, path, body)
