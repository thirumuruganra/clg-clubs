# Deployment

WAVC is deployed as a single Heroku app. The frontend is built during deployment and copied into `backend/app/static`, and FastAPI serves both the API and the built SPA.

## Prerequisites

- Heroku CLI installed and authenticated.
- A Heroku app.
- Heroku Postgres attached to the app.
- Google OAuth credentials for the production domain.
- A Supabase Storage bucket for club logos, club photos, event posters, and payment QR assets.

## Deployment Model

- `frontend/` is built with Vite.
- The root `postbuild` script builds the frontend and copies `frontend/dist` into `backend/app/static`.
- `Procfile` starts `uvicorn` from `backend/`.
- FastAPI serves `/api/*` routes and the built frontend from `/`.

## 1. Create the Heroku App

From the repository root:

```bash
heroku create your-app-name
heroku addons:create heroku-postgresql:essential-0 -a your-app-name
```

## 2. Configure Buildpacks

This app needs both Node.js and Python buildpacks.

```bash
heroku buildpacks:clear -a your-app-name
heroku buildpacks:add --index 1 heroku/nodejs -a your-app-name
heroku buildpacks:add --index 2 heroku/python -a your-app-name
```

## 3. Set Environment Variables

Required values:

```bash
heroku config:set APP_ENV=production -a your-app-name
heroku config:set SECRET_KEY=$(openssl rand -hex 32) -a your-app-name
heroku config:set FRONTEND_ORIGIN=https://your-app-name.herokuapp.com -a your-app-name
heroku config:set FRONTEND_ALLOWED_ORIGINS=https://your-app-name.herokuapp.com -a your-app-name
heroku config:set CORS_ALLOW_ORIGINS=https://your-app-name.herokuapp.com -a your-app-name
heroku config:set GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com -a your-app-name
heroku config:set GOOGLE_CLIENT_SECRET=your-google-client-secret -a your-app-name
heroku config:set SUPABASE_URL=https://your-project-id.supabase.co -a your-app-name
heroku config:set SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key -a your-app-name
heroku config:set SUPABASE_STORAGE_BUCKET=your-storage-bucket -a your-app-name
```

Notes:

- `DATABASE_URL` is supplied automatically by Heroku Postgres.
- `FRONTEND_ORIGIN` must be a valid absolute URL because attendance QR links use it.
- `GOOGLE_REDIRECT_URI` is optional. If not set, the backend derives the callback URL automatically.
- `JWT_SECRET_KEY` is optional. It signs login cookies and defaults to `SECRET_KEY`.
- `CLUB_ADMIN_EMAIL_ALLOWLIST` is optional: comma-separated club mailboxes, besides the seeded ones, that become club admins on first login.
- `DEV_TESTING_CLUB_EMAIL_ALLOWLIST` is for local testing and is ignored in production.

Optional tuning:

```bash
heroku config:set EVENT_POSTER_MAX_BYTES=2097152 -a your-app-name
heroku config:set EVENT_POSTER_MAX_PER_CLUB=5 -a your-app-name
heroku config:set CLUB_LOGO_MAX_BYTES=2097152 -a your-app-name
heroku config:set SESSION_SAMESITE=lax -a your-app-name
heroku config:set ACCESS_TOKEN_SAMESITE=lax -a your-app-name
heroku config:set SESSION_COOKIE_NAME=wavc_oauth_session -a your-app-name
```

## 4. Configure Google OAuth

In Google Cloud Console, add:

- Authorized JavaScript origin: `https://your-app-name.herokuapp.com`
- Authorized redirect URI: `https://your-app-name.herokuapp.com/api/auth/callback`

## 5. Deploy

Pushing to `main` deploys. `.github/workflows/heroku-deploy.yml` builds the frontend, commits the output and force-pushes to the Heroku app named by `HEROKU_APP` in that file. It needs the `HEROKU_API_KEY` repository secret.

To deploy by hand, build and commit the frontend first, on a throwaway branch. Heroku does not build it from a plain push:

```bash
git checkout -b heroku-release
npm run postbuild
git add -f backend/app/static
git commit -m "Deploy: bundle frontend build"
git push heroku HEAD:main --force
```

## Database migrations

The app has no migration framework and no boot-time schema migrations — `Base.metadata.create_all()` only creates tables that don't already exist, so it never retrofits a new column or index onto an existing database. Any change to `backend/app/models/*.py` that adds an index (or otherwise needs to reach a database that already has the table) ships as a one-off SQL file under `backend/migrations/`, applied by hand, in this order relative to the code deploy (dropping a column is the exception, see 003):

```bash
# Back up first — see the migration file's own header for the full sequence
# (heroku pg:backups:capture/download, then heroku pg:pull for a local rehearsal).
heroku pg:psql -a your-app-name -f backend/migrations/00N_description.sql
# then merge to main, which deploys
```

Indexes always go first, before the code that depends on them: they're additive (`CREATE INDEX CONCURRENTLY IF NOT EXISTS`, no write lock, safe against a running app) and speed up the *current* code too, so there's no reason to sequence them any other way. `essential-0` has no fork/follower support, so rehearse against a `heroku pg:pull` clone in local Postgres rather than against Heroku itself.

### 002: club pages (run before merging)

`002_club_pages.sql` adds columns that every club query in the new code reads. Merging to `main` deploys, and without the columns every request that loads a club fails. Startup cannot fix it: `create_all()` creates the new `club_photos` table but not the new `clubs` columns. So run it on production **before** merging:

```bash
heroku pg:backups:capture -a your-app-name
heroku pg:psql -a your-app-name -f backend/migrations/002_club_pages.sql
```

The last line must say `COMMIT`. `ROLLBACK` means nothing changed (usually the 5 second lock timeout), so run it again. It is safe to run twice and while the old version is live, which ignores the new columns. Any other existing database, such as your local one, needs it too.

### 003: drop unused columns (run after deploying)

`003_drop_unused_columns.sql` drops what the new code no longer uses, so it goes the other way round: deploy first, check that the new version is live, then run it. The old version reads and writes these columns on every login and logged-in request, so dropping them too early breaks it. The new version works with or without them.

```bash
heroku pg:backups:capture -a your-app-name
heroku pg:psql -a your-app-name -f backend/migrations/003_drop_unused_columns.sql
```

The last line must say `COMMIT`, and it is safe to run twice. The data in the dropped columns is gone afterwards; the file's header says what that is. Rolling back to the older code later needs the columns back first, with the `ALTER TABLE` line in that header.

### 004: Google account id (run before merging)

`004_google_sub.sql` adds `users.google_sub`, which every query that loads a user in the new code reads. Without it login and every logged-in request fail, so run it on production **before** merging:

```bash
heroku pg:backups:capture -a your-app-name
heroku pg:psql -a your-app-name -f backend/migrations/004_google_sub.sql
```

The last line must say `COMMIT`. `ROLLBACK` means nothing changed, so run it again. It is safe to run twice and while the old version is live. Any other existing database needs it too. The file's header says how to let a mailbox whose Google account was recreated log in again.

### 005: one club per admin (run before or after deploying)

`005_one_club_per_admin.sql` adds a unique constraint on `clubs.admin_id`. It is safe to run before or after deploying. It fails and changes nothing if one admin already owns two clubs; the file's header has the query that lists them.

```bash
heroku pg:backups:capture -a your-app-name
heroku pg:psql -a your-app-name -f backend/migrations/005_one_club_per_admin.sql
```

## 6. What the Build Does

The root `postbuild` script, run by the deploy workflow:

```bash
npm --prefix frontend install --include=dev
npm --prefix frontend run build
rm -rf backend/app/static
mkdir -p backend/app/static
cp -r frontend/dist/. backend/app/static/
```

That produces a single deployable FastAPI app that serves both API responses and frontend assets.

## 7. Verify the Deployment

```bash
heroku logs --tail -a your-app-name
heroku open -a your-app-name
```

Verify that:

- `/` loads the frontend.
- Google sign-in completes successfully.
- `/api/auth/me` works after login.
- Event poster and logo uploads work.
- Attendance QR links point to the correct production frontend origin.
