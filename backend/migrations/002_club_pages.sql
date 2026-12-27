-- Club pages: profile fields on clubs, and a club_photos table.
--
-- RUN THIS ON PRODUCTION BEFORE MERGING. Merging to main deploys, and the new
-- code reads these columns in every query that loads a club, so without them
-- every such request fails. create_all() cannot help: it creates a missing
-- club_photos table at startup, but never adds columns to an existing table.
--
-- Safe while the old version is live: it never reads the new columns, and they
-- are nullable with no default, so nothing is rewritten. If a long query holds
-- the clubs table, this gives up after 5 seconds instead of blocking the app.
--
-- Safe to run twice. All or nothing: the last line of output is COMMIT when it
-- worked. ROLLBACK means nothing changed, so just run it again.
--
-- Names match SQLAlchemy's defaults, so a migrated database and a fresh
-- create_all() database end up identical.
--
-- Usage: heroku pg:psql -a <app> -f backend/migrations/002_club_pages.sql
--    or: psql "$DATABASE_URL" -f backend/migrations/002_club_pages.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE clubs
    ADD COLUMN IF NOT EXISTS motto                VARCHAR(255),
    ADD COLUMN IF NOT EXISTS department           VARCHAR(100),
    ADD COLUMN IF NOT EXISTS student_coordinators VARCHAR(1000),
    ADD COLUMN IF NOT EXISTS faculty_coordinators VARCHAR(1000);

CREATE TABLE IF NOT EXISTS club_photos (
    id           UUID PRIMARY KEY,
    club_id      UUID NOT NULL REFERENCES clubs (id) ON DELETE CASCADE,
    url          VARCHAR(500) NOT NULL,
    storage_path VARCHAR(700) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_club_photos_club_id ON club_photos (club_id);

COMMIT;
