-- Apply only to the explicitly selected IGSEEK_OWNER_STORAGE database.
-- This migration is not executed by builds or runtime code. No user rows,
-- notices, owner grants, Telegram messages or poll responses are created.
BEGIN;
SET LOCAL statement_timeout = '8000ms';
SELECT pg_advisory_xact_lock(hashtext('igseek_owner_community_v1'));
CREATE SCHEMA IF NOT EXISTS igseek_owner_community_v1;
DO $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM pg_namespace
   WHERE nspname='igseek_owner_community_v1'
   AND nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)
 ) THEN RAISE EXCEPTION 'Unexpected owner community schema owner'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS igseek_owner_community_v1.notices(
 id uuid PRIMARY KEY,
 owner_uid text NOT NULL CHECK(char_length(owner_uid) BETWEEN 1 AND 128),
 text text NOT NULL CHECK(char_length(text) BETWEEN 1 AND 280),
 audience text NOT NULL CHECK(audience IN ('all','free','pro','ultra')),
 audience_count bigint CHECK(audience_count IS NULL OR audience_count>=0),
 voter_key_tag text NOT NULL CHECK(voter_key_tag ~ '^[0-9a-f]{64}$'),
 published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS igseek_owner_community_v1.notice_acks(
 notice_id uuid NOT NULL REFERENCES igseek_owner_community_v1.notices(id),
 voter_digest text NOT NULL CHECK(voter_digest ~ '^[0-9a-f]{64}$'),
 acknowledged_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(notice_id,voter_digest)
);
CREATE TABLE IF NOT EXISTS igseek_owner_community_v1.decisions(
 owner_uid text NOT NULL CHECK(char_length(owner_uid) BETWEEN 1 AND 128),
 source_id text NOT NULL CHECK(source_id ~ '^[0-9a-f]{64}$'),
 state text NOT NULL CHECK(state IN ('accepted','rejected','assigned')),
 assignee text,
 CHECK((state='assigned' AND assignee IS NOT NULL AND assignee IN ('owner','submitter')) OR (state<>'assigned' AND assignee IS NULL)),
 revision integer NOT NULL CHECK(revision>=1),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_uid,source_id)
);
DO $$
BEGIN
 IF (
    SELECT count(*) FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
    WHERE n.nspname='igseek_owner_community_v1'
      AND c.relname IN ('notices','notice_acks','decisions') AND c.relkind='r'
      AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)
 )<>3 OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='igseek_owner_community_v1'
      AND tablename IN ('notices','notice_acks','decisions')
 ) THEN RAISE EXCEPTION 'Unsafe owner community tables'; END IF;
END $$;
ALTER TABLE igseek_owner_community_v1.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_owner_community_v1.notice_acks ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_owner_community_v1.decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA igseek_owner_community_v1 FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_community_v1 FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON SCHEMA igseek_owner_community_v1 FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_community_v1 FROM %I',role_name);
   IF has_schema_privilege(role_name,'igseek_owner_community_v1','USAGE') OR EXISTS(
     SELECT 1 FROM unnest(ARRAY['notices','notice_acks','decisions']) AS t(name)
     WHERE has_table_privilege(role_name,('igseek_owner_community_v1.'||t.name),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   ) THEN RAISE EXCEPTION 'Owner community client access is not isolated'; END IF;
  END IF;
 END LOOP;
END $$;
COMMIT;
