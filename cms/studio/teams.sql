-- Run as the Etapel database owner. Create etapel_teams_app as a dedicated
-- non-superuser before applying. No access to content, leads or Directus tokens.
BEGIN;
CREATE SCHEMA IF NOT EXISTS studio_teams;
REVOKE ALL ON SCHEMA studio_teams FROM PUBLIC;
GRANT USAGE ON SCHEMA studio_teams TO etapel_teams_app;
CREATE TABLE IF NOT EXISTS studio_teams.trial (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_by uuid NOT NULL
);
GRANT SELECT, INSERT(started_by) ON studio_teams.trial TO etapel_teams_app;
CREATE TABLE IF NOT EXISTS studio_teams.checkout (
  attempt uuid PRIMARY KEY,
  seats smallint NOT NULL CHECK (seats BETWEEN 1 AND 15),
  requested_by uuid NOT NULL,
  session_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT, INSERT(attempt,seats,requested_by), UPDATE(session_id) ON studio_teams.checkout TO etapel_teams_app;
CREATE TABLE IF NOT EXISTS studio_teams.receipts (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT INSERT(event_id,event_type) ON studio_teams.receipts TO etapel_teams_app;
COMMIT;
