-- Owner-reviewed migration; no runtime DDL. Keep schema off the REST
-- exposed-schemas list. Run as the trusted server DB role (or grant only its
-- existing privileged role the necessary usage/select/insert/update).
BEGIN;
CREATE SCHEMA IF NOT EXISTS igseek_creator;
REVOKE ALL ON SCHEMA igseek_creator FROM PUBLIC;
CREATE TABLE IF NOT EXISTS igseek_creator.polls (
 id uuid PRIMARY KEY,
 creator_id text NOT NULL CHECK (char_length(creator_id) BETWEEN 1 AND 160),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 280),
 kind text NOT NULL CHECK(kind IN ('choice','text')),
 options jsonb NOT NULL CHECK(jsonb_typeof(options)='array'),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
 voter_key_tag text,
 created_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz,
 closed_at timestamptz,
 CHECK((kind='choice' AND jsonb_array_length(options) BETWEEN 2 AND 8) OR (kind='text' AND jsonb_array_length(options)=0)),
 CHECK((status='draft' AND published_at IS NULL AND closed_at IS NULL) OR
       (status='published' AND published_at IS NOT NULL AND voter_key_tag IS NOT NULL AND closed_at IS NULL) OR
       (status='closed' AND published_at IS NOT NULL AND voter_key_tag IS NOT NULL AND closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_creator_single_live_poll ON igseek_creator.polls((true)) WHERE status='published';
CREATE INDEX IF NOT EXISTS igseek_creator_polls_owner ON igseek_creator.polls(creator_id,created_at DESC);
CREATE TABLE IF NOT EXISTS igseek_creator.poll_responses (
 poll_id uuid NOT NULL REFERENCES igseek_creator.polls(id) ON DELETE CASCADE,
 voter_digest text NOT NULL CHECK(voter_digest ~ '^[0-9a-f]{64}$'),
 disposition text NOT NULL CHECK(disposition IN ('vote','skip')),
 bucket smallint CHECK(bucket BETWEEN 0 AND 7),
 PRIMARY KEY(poll_id,voter_digest),
 CHECK((disposition='skip' AND bucket IS NULL) OR (disposition='vote' AND bucket IS NOT NULL))
);
-- IDs of voters and verbatim text are never written; a poll-specific keyed digest
-- is used for idempotency only. Access is server-only, not Firebase/client REST.
REVOKE ALL ON TABLE igseek_creator.polls, igseek_creator.poll_responses FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
   EXECUTE 'REVOKE ALL ON SCHEMA igseek_creator FROM anon';
   EXECUTE 'REVOKE ALL ON TABLE igseek_creator.polls, igseek_creator.poll_responses FROM anon';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
   EXECUTE 'REVOKE ALL ON SCHEMA igseek_creator FROM authenticated';
   EXECUTE 'REVOKE ALL ON TABLE igseek_creator.polls, igseek_creator.poll_responses FROM authenticated';
 END IF;
END $$;
COMMIT;
