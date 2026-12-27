import os
import re
import unittest
from uuid import uuid4

from fastapi.routing import APIRoute, iter_route_contexts
from fastapi.testclient import TestClient

from app.main import app

# Everything else must refuse a request without a login cookie.
PUBLIC_ROUTES = {
    ("GET", "/"),
    ("GET", "/{full_path:path}"),
    ("GET", "/e/{code}"),
    ("GET", "/api/auth/login"),
    ("GET", "/api/auth/login/calendar"),
    ("GET", "/api/auth/callback"),
    ("GET", "/api/auth/logout"),
    ("GET", "/api/clubs/"),
    ("GET", "/api/clubs/{club_id}"),
    ("GET", "/api/clubs/{club_id}/events"),
    ("GET", "/api/events/all"),
    ("GET", "/api/events/feed"),
    ("GET", "/api/events/{event_id}"),
    ("GET", "/api/events/{event_id}/activity"),
}


@unittest.skipUnless(os.getenv("DATABASE_URL"), "requires a real database connection")
class ApiSmokeTests(unittest.TestCase):
    def test_every_route_outside_the_public_list_needs_a_login(self):
        routes = {
            (method, route.path)
            for route in iter_route_contexts(app.routes)
            if isinstance(route.original_route, APIRoute)
            for method in route.methods
        }
        self.assertEqual(PUBLIC_ROUTES - routes, set(), "public list names routes that no longer exist")
        self.assertGreater(len(routes - PUBLIC_ROUTES), 25)

        for method, path in sorted(routes - PUBLIC_ROUTES):
            with self.subTest(f"{method} {path}"):
                # Rebuilds the middleware, so the rate limit never answers first.
                app.middleware_stack = None
                # No body: a 422 here would mean the route looks at the body before the login.
                response = TestClient(app).request(method, re.sub(r"\{[^}]+\}", str(uuid4()), path))
                self.assertIn(response.status_code, (401, 403))


if __name__ == "__main__":
    unittest.main()
