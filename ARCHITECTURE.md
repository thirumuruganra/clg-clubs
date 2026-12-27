# Architecture

## Overview

WAVC is a monorepo full-stack web application with a React frontend and a FastAPI backend. The backend exposes the API, handles authentication and business rules, connects to PostgreSQL, integrates with Supabase Storage for media assets, and serves the built frontend in production.

## Repository Layout

```text
.
├── backend/
│   ├── app/
│   │   ├── core/
│   │   ├── models/
│   │   ├── routers/
│   │   ├── services/
│   │   ├── utils/
│   │   └── main.py
│   ├── requirements.txt
│   └── tests/
├── bruno/            # one API request per endpoint, see bruno/README.md
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
├── Procfile
└── package.json
```

## High-Level Runtime Design

```text
Browser
  -> React SPA
  -> FastAPI API and static frontend host
  -> PostgreSQL
  -> Supabase Storage
  -> Google OAuth
```

## Frontend Architecture

The frontend is a React 19 SPA built with Vite.

- `frontend/src/main.jsx` boots the app and applies system dark mode.
- `frontend/src/App.jsx` defines route structure, lazy-loads pages, and protects role-based routes.
- `frontend/src/lib/pageCache.js` keeps each page's last data in memory, so going back to a page shows it at once while it reloads. Call `recordRsvp` or `recordFollow` after saving a change.
- `AuthProvider` loads the authenticated user and exposes auth state to the app.
- `frontend/src/pages/` contains the route-level screens for students and club admins.
- `frontend/src/components/` contains reusable UI and feature-specific components, including shared pieces pulled out of page-level duplication: `components/event/event-payment-info.jsx` and `event-detail-panel.jsx` (event modal body), `components/ui/roster-table.jsx` (member/follower list), and `components/ui/file-dropzone.jsx` / `club-logo-dropzone.jsx` with `lib/useImagePicker.js` (choose, drag-drop, check and preview an image).
- `frontend/src/lib/utils.js` holds small cross-page helpers (`getPersonInitial`, `eventMatchesSearch`, `formatEventMonthDay`).
- `frontend/src/lib/eventForm.js` holds what the create form (`CreateEventTab.jsx`) and the edit dialog (`EditEventModal.jsx`) share: validation, the request body, and the poster and payment QR requests.

### Frontend Route Groups

- Public routes: landing page, login, and shared event links (`/event?id=`).
- Student routes: dashboard, profile, calendar, clubs, club page (`/student/clubs/:clubId`), attendance check-in.
- Club admin routes: dashboard, setup, profile, calendar.

### Frontend Data Flow

- The frontend calls FastAPI endpoints under `/api`.
- In local development, Vite proxies `/api` to `http://localhost:8000`.
- In production, FastAPI serves the built SPA and the API from the same origin.

## Backend Architecture

The backend is a FastAPI application organized around routers, models, and service modules.

- `app/main.py` initializes the app, middleware, routers, startup tasks, and static hosting.
- `app/database.py` creates the SQLAlchemy engine and session factory for PostgreSQL.
- `app/routers/` groups API endpoints by domain.
- `app/models/` defines SQLAlchemy entities.
- `app/services/` contains business logic for storage, payload shaping, and authorization helpers.
- `app/services/event_queries.py` is a shared query builder (`event_rows_query()`, plus search/filter/sort helpers) used by every event/club/follow listing endpoint. It carries the club join and RSVP counts as correlated scalar subqueries so listings run in 1-3 queries regardless of row count, instead of one extra query per row.
- `app/core/` contains security, storage, audit, and rate-limiting infrastructure.

### Middleware and Platform Concerns

`app/main.py` configures:

- CORS for frontend origins.
- Session middleware for OAuth state.
- JWT cookie authentication.
- GZip compression.
- Baseline security headers (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, CSP, HSTS in production) set on every response, including error pages.
- Rate limiting for sensitive routes, event/club create, and file-upload endpoints. In-memory sliding window per process — correct only as long as production runs a single dyno/worker, since state isn't shared across processes. Logged-in requests are counted per user (only when the JWT verifies), so a crowd behind one campus IP is not throttled. Everyone else is counted by IP, taken from the last `X-Forwarded-For` entry: Heroku's router appends the real address, while clients can fake the earlier entries.
- Request gate (`RequestGateMiddleware`): at most `DB_POOL_SIZE` (15, `app/database.py`) `/api/` and `/e/` requests run at once and the rest queue. The connection pool has the same size and no overflow, so a request inside the gate always gets a connection. Keep the two equal, and gate any new route that uses the database. The Procfile sets `--workers 1`: Heroku's Python buildpack defaults `WEB_CONCURRENCY` to 2 on a 512 MB dyno, and two pools of 15 would exceed the 20-connection database limit. The gate also refuses bodies over 5 MB (413), because it holds them in memory.
- Keep-alive: the Procfile sets `--timeout-keep-alive 95`. Heroku's router reuses idle connections for 90 seconds; with uvicorn's default of 5 it can send a request on a connection that is just closing, and the user gets an error (H13 or H18).
- Database sessions: `get_db` gives GET requests an autocommit session, which saves the BEGIN and ROLLBACK round trips. A GET that writes must do it in one statement. Connections idle for more than 5 seconds are pinged before use, which replaces `pool_pre_ping`.
- SPA fallback routing for the built frontend.

### Runtime Schema Compatibility

At startup `create_all()` creates missing tables. It never adds columns or indexes to a table that already exists; those need a file in `backend/migrations/`, run by hand before the deploy (see DEPLOYMENT.md).

## API Domain Structure

### `auth`

- Google OAuth login and callback.
- JWT cookie issuance, signed with PyJWT (HS256) using a dedicated `JWT_SECRET_KEY`, falling back to the session `SECRET_KEY` if unset.
- Server-side JWT revocation via a per-user `token_version` column: logout increments it, and token verification rejects tokens minted before the current version.
- Current-user lookup and logout.
- Only verified `@ssn.edu.in` accounts can sign in (plus the dev testing allowlist outside production).
- A role is set once, when the account is created: register-number addresses are students, seeded or allowlisted club mailboxes are club admins, and everyone else is a student.
- Accounts are matched by Google account id (`users.google_sub`) before email, so a reissued address cannot take over the old account.

### `users`

- Student profile read and update.
- Interest selection.
- Joined clubs, read live from club memberships.
- Student directory endpoints for club member assignment.

### `clubs`

- Club creation and updates. In club and event updates, an empty optional field clears it and a missing one stays unchanged.
- Club detail retrieval, with the page details (motto, department, coordinators) and photos. The club list leaves those out.
- `is_following` comes from the login cookie, never from a parameter, so nobody can look up what another user follows.
- Club logo upload.
- Club photos, at most 8 per club. Only the club's own admin can change them, as with the profile and logo.
- Club member management. A member is active if they attended both of the club's last 2 finished events, skipping events where nobody was marked.
- Club-specific event listing. `is_finished` compares end times in IST, so pages do not depend on the device's timezone.

### `follow`

- Follow and unfollow flows.
- Student following list.
- Club follower list for owning admins.

### `events`

- Event CRUD.
- Calendar and feed endpoints.
- Recommended event ranking using interests, keywords, and followed clubs.
- Event poster upload.
- Payment QR upload and removal.
- Attendance QR generation and check-in URL support.
- Event workforce assignment for club members and volunteers.
- Short share links: `/e/{code}` redirects to `/event?id=`.
- Attendee feedback list for the owning admin, on events that collect it.

### `rsvp`

- RSVP and cancel RSVP.
- Event RSVP list for admins.
- Attendance marking, and QR check-in with optional feedback.
- Bulk payment updates.
- Student attended-event activity history, with the role held at each event (`rsvps.attendance_role`; empty means participant).

## Data Model

Core entities:

- `User`: identity, role, profile details, interests, granted Google scopes.
- `Club`: club metadata, admin ownership (one club per admin), logo, category, Instagram handle, motto, department, student and faculty coordinators (one name per line).
- `ClubPhoto`: a club page photo, deleted with its club.
- `Event`: event details, poster metadata, payment metadata, attendance QR state. Start and end times are stored as IST without a timezone, so compare them with `current_ist_datetime()` from `app/utils/common.py`, not UTC.
- `RSVP`: event registration, attendance status, payment status.
- `Follow`: student-to-club follow relationship.
- `ClubMember`: student membership in a club.
- `EventWorker`: event workforce assignment with member or volunteer roles.

`events.club_id/start_time/end_time`, `rsvps.event_id`, and `follows.club_id` are indexed (matching the existing `club_members`/`event_workers` indexes), since those columns drive every event listing and RSVP-count filter. Fresh databases get the indexes from the model definitions; existing databases need the one-off migration in `backend/migrations/` (see DEPLOYMENT.md).

## Key Application Flows

### Authentication Flow

1. User starts Google OAuth from the frontend. A logged-out visitor to a protected page goes to `/login?next=<page>`, which passes `next` to `/api/auth/login`.
2. FastAPI handles the OAuth callback.
3. The backend upserts the user, resolves the role, and sets a JWT cookie.
4. The user returns to the `next` page (frontend origins only), or to the student or club-admin experience. Students with an incomplete profile are sent to the profile page first, then continue to that page. The rule is `is_profile_complete` in `backend/app/services/payloads.py`; `/api/auth/me` returns it as `profile_complete`.

### Event Discovery Flow

1. The frontend requests `/api/events/feed` or `/api/events/all`.
2. The backend resolves personalization from follows and interests.
3. Events are returned with RSVP state, counts, and recommendation metadata.

### Attendance Flow

1. Club admin opens attendance QR for an event.
2. The backend builds a check-in URL using `FRONTEND_ORIGIN`.
3. Students check in through the frontend attendance page, which sends one request and retries it on 429, 5xx, or network errors. Repeat check-ins never create a second row.
4. A club member who checks in joins the event team. Club membership wins over a volunteer assignment, and members cannot be assigned as volunteers.
5. Admins review and update RSVP attendance and payment state, one by one or in bulk.

### Asset Flow

1. Club logos, club photos, event posters, and payment QR images are uploaded through API endpoints.
2. The backend validates uploads by inspecting file content, not the client-supplied `Content-Type` header.
3. The backend stores them in Supabase Storage.
4. Public asset URLs are saved in PostgreSQL.
5. FastAPI returns those URLs for frontend rendering.
6. For club photos the file is uploaded before its row is saved, and the row is deleted before its file. A failure can leave an unused file, but never a broken photo on the page.

### Poster Cleanup Flow

1. After a poster upload is committed, the backend enforces retention for that event's club, keeping at most `EVENT_POSTER_MAX_PER_CLUB` posters by deleting the oldest uploads of finished events. Posters of upcoming events are never deleted, so a club with many can go over the limit.
2. A failed cleanup is logged and does not fail the upload; the next upload for that club retries it.
3. There is no scheduled sweep, because a club's poster count only grows on upload.

## Production Serving Model

Production uses a single-app deployment model:

- Vite builds the frontend into `frontend/dist`.
- Deployment copies that output into `backend/app/static`.
- FastAPI serves static assets and falls back to `index.html` for SPA routes.
- The HTML response carries a `Link` header that preloads the page's chunks (from the Vite manifest) and, for logged-in users, its first API calls, so they load together instead of one round trip after another. `PAGE_PRELOADS` in `app/main.py` lists them per route; its URLs must match the page's `fetch()` URLs exactly, or the browser downloads them twice.

This keeps the frontend and backend on the same origin in production, which simplifies cookie auth, routing, and deployment.

## CI/CD and Scheduled Jobs

- `.github/workflows/heroku-deploy.yml` auto-deploys to Heroku on push to `main`: builds the frontend via the `postbuild` script (renamed from Heroku's implicit `heroku-postbuild` hook ahead of a future host migration), force-commits the built static output, then pushes to Heroku using the Heroku CLI git credential helper (`HEROKU_API_KEY`).
- `.github/workflows/supabase-keepalive.yml` runs daily and lists the Supabase storage bucket, preventing the free-tier project from auto-pausing after 7 days of inactivity. It also re-enables itself on each run, because GitHub disables schedules in public repos after 60 days without repo activity.
