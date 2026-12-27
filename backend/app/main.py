from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.sessions import SessionMiddleware
from app.database import DB_POOL_SIZE, engine, Base, get_db
from app.routers import auth, users, events, clubs, rsvp, follow
from app.core.rate_limit import InMemoryRateLimitMiddleware, RateLimitRule
from app.core.security import verify_token
from app.utils.common import parse_csv_env, is_production_environment, require_env
import asyncio
import json
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID
from dotenv import load_dotenv

# Import all models so Base.metadata.create_all picks them up
from app.models.user import User
from app.models.club import Club
from app.models.event import Event
from app.models.event_worker import EventWorker
from app.models.rsvp import RSVP
from app.models.follow import Follow
from app.models.club_member import ClubMember
from app.models.club_photo import ClubPhoto

load_dotenv()

# Create all tables in the database
Base.metadata.create_all(bind=engine)


app = FastAPI(
    title="WAVC API",
    description="What's Active in Various Clubs — Campus event management platform",
    version="1.0.0",
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach baseline security headers to every response."""

    _SUPABASE = urlsplit(os.getenv("SUPABASE_URL", "").strip())
    _STORAGE_ORIGIN = f"{_SUPABASE.scheme}://{_SUPABASE.netloc}" if _SUPABASE.netloc else "https://*.supabase.co"
    _CSP = (
        "default-src 'self'; "
        "script-src 'self'; "
        "script-src-attr 'unsafe-inline'; "
        "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; "
        f"img-src 'self' data: blob: https://lh3.googleusercontent.com {_STORAGE_ORIGIN}; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none'"
    )

    def __init__(self, app, *, https_only: bool) -> None:
        super().__init__(app)
        self._https_only = https_only

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "geolocation=(), camera=(), microphone=()")
        response.headers.setdefault("Content-Security-Policy", self._CSP)
        if self._https_only:
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=63072000; includeSubDomains"
            )
        return response


class RequestGateMiddleware:
    """Let only DB_POOL_SIZE database-backed requests run at once; the rest wait here.

    Without it, requests holding a connection wait for a worker thread while every
    worker thread waits for a connection, and nothing moves until the pool times out.
    """

    # /e/ is the only route outside /api that opens a database session.
    PATHS = ("/api/", "/e/")
    # Bodies are held in memory, before anyone checks the login. The largest real one is a 2 MB image.
    MAX_BODY_BYTES = 5 * 1024 * 1024

    def __init__(self, app) -> None:
        self.app = app
        self._slots = asyncio.Semaphore(DB_POOL_SIZE)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith(self.PATHS):
            await self.app(scope, receive, send)
            return

        # Read the body before taking a slot, so a slow phone or upload can't hold one.
        messages = []
        body_bytes = 0
        more_body = True
        while more_body:
            message = await receive()
            more_body = message.get("more_body", False)
            body_bytes += len(message.get("body", b""))
            if body_bytes <= self.MAX_BODY_BYTES:
                messages.append(message)
            else:
                # Read the rest without keeping it: a browser only shows the answer after sending everything.
                messages.clear()
        if body_bytes > self.MAX_BODY_BYTES:
            response = JSONResponse({"detail": "File is too large"}, status_code=413)
            await response(scope, receive, send)
            return
        messages.reverse()

        async def replay():
            return messages.pop() if messages else await receive()

        async with self._slots:
            await self.app(scope, replay, send)


class ImmutableStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
        return response


default_cors_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
cors_allow_origins = parse_csv_env("CORS_ALLOW_ORIGINS", default_cors_origins)
app_is_production = is_production_environment()
session_same_site = os.getenv("SESSION_SAMESITE", "lax").strip().lower()
if session_same_site not in {"lax", "strict", "none"}:
    session_same_site = "lax"
if session_same_site == "none" and not app_is_production:
    session_same_site = "lax"

# Innermost middleware: rate-limited requests never wait for a slot, and gated
# responses still get CORS and security headers.
app.add_middleware(RequestGateMiddleware)

app.add_middleware(
    InMemoryRateLimitMiddleware,
    rules=[
        # Counted by IP, because nobody is logged in yet: a whole campus can share one address.
        RateLimitRule(path_prefix="/api/auth/callback", limit=3000, window_seconds=60, methods=frozenset({"GET"})),
        # Logged-out visitors never load these, so the per-IP count does not hit a campus.
        RateLimitRule(path_prefix="/api/events/all", limit=300, window_seconds=60, methods=frozenset({"GET"})),
        RateLimitRule(path_prefix="/api/events/feed", limit=300, window_seconds=60, methods=frozenset({"GET"})),
        RateLimitRule(path_prefix="/api/users/", limit=120, window_seconds=60, methods=frozenset({"GET", "PUT", "PATCH"})),
        RateLimitRule(path_prefix="/api/follow/users/", limit=80, window_seconds=60, methods=frozenset({"GET"})),
        RateLimitRule(path_prefix="/api/rsvp/events/", limit=100, window_seconds=60, methods=frozenset({"GET", "DELETE"})),
        RateLimitRule(path_prefix="/api/rsvp/events/", limit=60, window_seconds=60, methods=frozenset({"POST"})),
        RateLimitRule(path_prefix="/api/rsvp/rsvps/", limit=30, window_seconds=60, methods=frozenset({"PATCH"})),
        # Club/event mutation + file-upload endpoints were previously unlimited,
        # allowing an authenticated account to hammer Supabase Storage or spam
        # event/club creation with no throttle.
        RateLimitRule(path_prefix="/api/events/", limit=40, window_seconds=60, methods=frozenset({"POST", "PUT", "DELETE"})),
        RateLimitRule(path_prefix="/api/clubs/", limit=30, window_seconds=60, methods=frozenset({"POST", "PUT"})),
    ],
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_allow_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-CSRF-Token"],
)

app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)

# Session Middleware for OAuth state
app.add_middleware(
    SessionMiddleware,
    secret_key=require_env("SECRET_KEY"),
    session_cookie=os.getenv("SESSION_COOKIE_NAME", "wavc_oauth_session"),
    same_site=session_same_site,
    https_only=app_is_production,
)

# Outermost middleware so headers land on every response, including
# rate-limit 429s, CORS preflights, and error responses.
app.add_middleware(SecurityHeadersMiddleware, https_only=app_is_production)

# Register all routers
app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(users.router, prefix="/api/users", tags=["users"])
app.include_router(events.router, prefix="/api/events", tags=["events"])
app.include_router(clubs.router, prefix="/api/clubs", tags=["clubs"])
app.include_router(rsvp.router, prefix="/api/rsvp", tags=["rsvp"])
app.include_router(follow.router, prefix="/api/follow", tags=["follow"])


@app.get("/e/{code}", include_in_schema=False)
def short_link_redirect(code: str, db: Session = Depends(get_db)):
    event = db.query(Event).filter(Event.short_code == code).first()
    event_id = event.id if event else code
    return RedirectResponse(url=f"/event?id={event_id}", status_code=302)


frontend_dist_dir = Path(__file__).resolve().parent / "static"
frontend_index_file = frontend_dist_dir / "index.html"
frontend_assets_dir = frontend_dist_dir / "assets"


# What each page loads first: its code (chunk names in the Vite build) and its API calls.
# The HTML response names them in a Link header, so the browser fetches them all at once
# instead of finding them one round trip at a time. API URLs must match the page's fetch()
# exactly, or the browser downloads them twice.
ME = "/api/auth/me"
PAGE_PRELOADS = {
    "/": (["LandingPage"], []),
    "/login": (["Login"], [ME]),
    "/event": (["EventRedirect"], [ME]),
    "/student/dashboard": (["StudentDashboard"], [ME, "/api/events/feed?sort=recommended", "/api/rsvp/rsvps/me/activity"]),
    "/student/profile": (["StudentProfile"], [ME]),
    "/student/calendar": (["StudentCalendar"], [ME, "/api/events/all", "/api/clubs/"]),
    "/student/clubs": (["StudentClubs"], [ME, "/api/clubs/"]),
    "/student/clubs/{id}": (["ClubPage"], [ME, "/api/clubs/{id}", "/api/clubs/{id}/events"]),
    "/student/attendance-checkin": (["StudentAttendanceCheckin"], [ME]),
    "/club/dashboard": (["ClubsDashboard", "EventManagementTab"], [ME]),
    "/club/dashboard/{id}": (["ClubsDashboard", "EventManagementTab"], [ME, "/api/clubs/{id}", "/api/clubs/{id}/events"]),
    "/club/setup": (["ClubsSetup"], [ME]),
    "/club/profile": (["ClubsProfile"], [ME]),
    "/club/calendar": (["ClubsCalendar"], [ME]),
}


def load_chunk_links(manifest_file: Path) -> dict[str, list[str]]:
    """Chunk name -> Link header values for its JS and CSS and those of its static imports."""
    try:
        manifest = json.loads(manifest_file.read_text())
    except (OSError, ValueError):
        return {}

    def links(key: str, seen: set[str]) -> list[str]:
        chunk = manifest[key]
        # The entry chunk is already in the HTML.
        if key in seen or chunk.get("isEntry"):
            return []
        seen.add(key)
        found = [f"</{chunk['file']}>; rel=modulepreload"]
        found += [f"</{css}>; rel=preload; as=style; crossorigin" for css in chunk.get("css", [])]
        for imported in chunk.get("imports", []):
            found += links(imported, seen)
        return found

    return {chunk["name"]: links(key, set()) for key, chunk in manifest.items() if "name" in chunk}


frontend_chunk_links = load_chunk_links(frontend_dist_dir / ".vite" / "manifest.json")


def page_preload_header(path: str, logged_in: bool) -> str:
    route = path.rstrip("/") or "/"
    parent, _, last = route.rpartition("/")
    club_id = ""
    try:
        # Only a parsed UUID reaches the header, never text from the URL.
        club_id = str(UUID(last))
        route = f"{parent}/{{id}}"
    except ValueError:
        pass

    chunks, api_calls = PAGE_PRELOADS.get(route, ([], []))
    links = [link for chunk in chunks for link in frontend_chunk_links.get(chunk, [])]
    if logged_in:
        links += [f"<{url.replace('{id}', club_id)}>; rel=preload; as=fetch; crossorigin" for url in api_calls]
    return ", ".join(dict.fromkeys(links))


def frontend_html_response(request: Request) -> FileResponse:
    headers = {"Cache-Control": "no-cache"}
    preloads = page_preload_header(request.url.path, bool(verify_token(request.cookies.get("access_token", ""))))
    if preloads:
        headers["Link"] = preloads
    return FileResponse(frontend_index_file, headers=headers)

if frontend_assets_dir.exists():
    app.mount("/assets", ImmutableStaticFiles(directory=str(frontend_assets_dir)), name="frontend-assets")


@app.get("/")
def read_root(request: Request):
    if frontend_index_file.exists():
        return frontend_html_response(request)
    return {"message": "Welcome to the WAVC API"}


@app.get("/{full_path:path}", include_in_schema=False)
def frontend_spa_fallback(full_path: str, request: Request):
    if full_path.startswith("api"):
        raise HTTPException(status_code=404, detail="Not Found")

    if frontend_index_file.exists():
        # full_path can hold "..", or start with "/" and replace the folder. Never serve a file outside it.
        requested_path = Path(os.path.normpath(frontend_dist_dir / full_path))
        if requested_path.is_relative_to(frontend_dist_dir) and requested_path.is_file():
            return FileResponse(requested_path)
        return frontend_html_response(request)

    raise HTTPException(status_code=404, detail="Not Found")
