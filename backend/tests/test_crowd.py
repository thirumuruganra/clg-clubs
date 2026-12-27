import asyncio
import os
import unittest
from collections import Counter
from inspect import iscoroutinefunction
from uuid import uuid4

import httpx
from fastapi.routing import APIRoute, iter_route_contexts

from app.core.security import create_access_token
from app.database import get_db
from app.main import RequestGateMiddleware, app

CROWD = 150


async def _send_all(requests):
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        responses = await asyncio.gather(*(client.request(method, url, **kwargs) for method, url, kwargs in requests))
    return Counter(response.status_code for response in responses)


def _new_token():
    return create_access_token({"user_id": uuid4()})


@unittest.skipUnless(os.getenv("DATABASE_URL"), "requires a real database connection")
class CrowdTests(unittest.TestCase):
    """Real app and connection pool. Unknown ids keep it read-only, but every request still queries."""

    def setUp(self):
        # Rebuilds the middleware: fresh request counts, and a gate for this test's event loop.
        app.middleware_stack = None

    def _scan(self, token, **headers):
        url = f"/api/rsvp/events/{uuid4()}/attendance/checkin"
        return "POST", url, {"json": {"qr_code": "x"}, "headers": {"Cookie": f"access_token={token}", **headers}}

    def test_logged_in_crowd_opening_an_event_never_locks_up(self):
        # The login check takes a connection, then the endpoint needs a worker thread.
        requests = [
            ("GET", f"/api/events/{uuid4()}", {"headers": {"Cookie": f"access_token={_new_token()}"}})
            for _ in range(CROWD)
        ]
        self.assertEqual(asyncio.run(_send_all(requests)), {404: CROWD})

    def test_every_route_that_uses_the_database_is_gated(self):
        def uses_db(dependant):
            return dependant.call is get_db or any(uses_db(child) for child in dependant.dependencies)

        routes = [
            route
            for route in iter_route_contexts(app.routes)
            if isinstance(route.original_route, APIRoute) and uses_db(route.dependant)
        ]
        self.assertGreater(len(routes), 30)
        self.assertEqual([r.path for r in routes if not r.path.startswith(RequestGateMiddleware.PATHS)], [])
        # Database calls block, so in an async endpoint they stall every other request.
        # The Google callback is the one exception: it has to await Google.
        self.assertEqual([r.path for r in routes if iscoroutinefunction(r.endpoint)], ["/api/auth/callback"])

    def test_logged_in_crowd_behind_one_ip_is_not_rate_limited(self):
        statuses = asyncio.run(_send_all([self._scan(_new_token()) for _ in range(CROWD)]))
        # 401 because these users don't exist: the point is that none of them is a 429.
        self.assertEqual(statuses, {401: CROWD})

    def test_crowd_logging_in_behind_one_ip_is_not_rate_limited(self):
        with self.assertLogs("app.routers.auth", "ERROR"):
            statuses = asyncio.run(_send_all([("GET", "/api/auth/callback?error=denied", {})] * 400))
        self.assertEqual(statuses, {302: 400})

    def test_huge_body_is_refused_without_being_kept(self):
        sent = 0

        async def body():
            nonlocal sent
            for _ in range(20):
                sent += 1
                yield b"x" * 1024 * 1024

        statuses = asyncio.run(_send_all([("POST", "/api/events/", {"content": body()})]))
        # It is read to the end, because a browser only shows the answer after sending everything.
        self.assertEqual((statuses, sent), ({413: 1}, 20))

    def test_huge_body_is_refused_without_being_kept(self):
        sent = 0

        async def body():
            nonlocal sent
            for _ in range(20):
                sent += 1
                yield b"x" * 1024 * 1024

        statuses = asyncio.run(_send_all([("POST", "/api/events/", {"content": body()})]))
        # It is read to the end, because a browser only shows the answer after sending everything.
        self.assertEqual((statuses, sent), ({413: 1}, 20))

    def test_one_user_is_still_limited(self):
        token = _new_token()
        self.assertEqual(asyncio.run(_send_all([self._scan(token) for _ in range(61)])), {401: 60, 429: 1})

    def test_forged_tokens_and_forwarded_addresses_do_not_dodge_the_limit(self):
        requests = [self._scan(f"forged-{i}", **{"X-Forwarded-For": f"10.0.0.{i}, 203.0.113.7"}) for i in range(61)]
        self.assertEqual(asyncio.run(_send_all(requests)), {401: 60, 429: 1})

    def test_slow_body_does_not_hold_a_slot(self):
        async def run():
            stalled = asyncio.Event()

            async def slow_body():
                yield b"{"
                await stalled.wait()
                yield b"}"

            transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                url = f"/api/rsvp/events/{uuid4()}/attendance/checkin"
                slow = [asyncio.create_task(client.post(url, content=slow_body())) for _ in range(20)]
                await asyncio.sleep(0.1)
                quick = await asyncio.wait_for(client.get(f"/api/events/{uuid4()}"), timeout=2)
                stalled.set()
                await asyncio.gather(*slow)
            return quick.status_code

        self.assertEqual(asyncio.run(run()), 404)


if __name__ == "__main__":
    unittest.main()
