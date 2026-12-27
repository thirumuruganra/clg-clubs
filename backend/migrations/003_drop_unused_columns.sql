-- Drop a users column that the app no longer reads or writes.
--
-- RUN THIS ON PRODUCTION AFTER THE NEW CODE IS LIVE. The old version reads and
-- writes this column in every query that loads a user, so dropping it while
-- the old version still runs breaks login and every logged-in request. The new
-- version works with or without it, so there is no hurry.
--
-- ROLLING BACK to the older code after this needs the column back FIRST:
--   ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_clubs TEXT;
-- An empty column is enough for the older code to run.
--
-- WHAT IS LOST, for good:
--   joined_clubs  A copy of each student's club names. Current memberships are
--                 in club_members and are not touched. A name stored here
--                 without a club_members row is lost, and so is the old name
--                 of a club that was renamed. The app stopped showing those
--                 names earlier. Back up first if you may want them:
--                 heroku pg:backups:capture -a <app>
--
-- Safe to run twice. All or nothing: the last line of output is COMMIT when it
-- worked. ROLLBACK means nothing changed, so just run it again. If a long query
-- holds the users table, this gives up after 5 seconds instead of blocking the app.
--
-- Usage: heroku pg:psql -a <app> -f backend/migrations/003_drop_unused_columns.sql
--    or: psql "$DATABASE_URL" -f backend/migrations/003_drop_unused_columns.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE users
    DROP COLUMN IF EXISTS joined_clubs;

COMMIT;
