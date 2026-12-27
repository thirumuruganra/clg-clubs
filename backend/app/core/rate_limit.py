from __future__ import annotations

import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Iterable

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.security import verify_token


@dataclass(frozen=True)
class RateLimitRule:
    path_prefix: str
    limit: int
    window_seconds: int
    methods: frozenset[str]


class InMemoryRateLimitMiddleware:
    """Sliding-window rate limiter for targeted sensitive endpoints."""

    # ponytail: one process only. A second dyno or worker would count separately
    # and let through that many times more; move the counts to a shared store then.

    def __init__(self, app, rules: Iterable[RateLimitRule]) -> None:
        self.app = app
        self._rules = tuple(rules)
        self._events: dict[str, deque[float]] = defaultdict(deque)

    def _seconds_to_wait(self, key: str, rule: RateLimitRule) -> int:
        """Count this request. Returns 0 when it is allowed, else when to retry."""
        now = time.time()
        events = self._events[key]
        while events and events[0] < now - rule.window_seconds:
            events.popleft()

        if len(events) >= rule.limit:
            return int(max(1, events[0] + rule.window_seconds - now))

        events.append(now)
        return 0

    def _resolve_client_key(self, request: Request) -> str:
        # Campus Wi-Fi can put a whole event behind one IP, so logged-in users
        # are counted one by one. Only a verified token counts as logged in.
        token = request.cookies.get("access_token")
        payload = verify_token(token) if token else None
        if payload and payload.get("user_id"):
            return f"user:{payload['user_id']}"

        # Heroku's router appends the real client address, so only the last
        # entry is trustworthy. request.client.host is the first one, because
        # the Procfile runs uvicorn with --forwarded-allow-ips='*'.
        forwarded_for = request.headers.getlist("x-forwarded-for")
        if forwarded_for:
            return forwarded_for[-1].split(",")[-1].strip()
        return request.client.host if request.client else "unknown"

    def _matching_rule(self, path: str, method: str) -> RateLimitRule | None:
        normalized_method = method.upper()
        for rule in self._rules:
            if path.startswith(rule.path_prefix) and normalized_method in rule.methods:
                return rule
        return None

    async def __call__(self, scope, receive, send):
        rule = self._matching_rule(scope["path"], scope["method"]) if scope["type"] == "http" else None
        if rule is None:
            await self.app(scope, receive, send)
            return

        key = f"{rule.path_prefix}:{self._resolve_client_key(Request(scope))}"
        retry_after_seconds = self._seconds_to_wait(key, rule)

        if retry_after_seconds:
            response = JSONResponse(
                status_code=429,
                content={"detail": "Too many requests"},
                headers={"Retry-After": str(retry_after_seconds)},
            )
            await response(scope, receive, send)
            return

        await self.app(scope, receive, send)
