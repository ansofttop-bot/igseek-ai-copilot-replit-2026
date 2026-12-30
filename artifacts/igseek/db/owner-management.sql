-- Explicit database-owner migration for the isolated owner access manager.
-- Apply in the SAME selected private PostgreSQL as the owner singleton.
-- No roles, subscriptions or account records are created by this migration.
BEGIN;
CREATE SCHEMA IF NOT EXISTS igseek_owner_management_v1;
CREATE TABLE IF NOT EXISTS igseek_owner_management_v1.role_overrides (
  user_id text PRIMARY KEY CHECK(char_length(user_id) BETWEEN 1 AND 128),
  enabled boolean NOT NULL,
  capabilities text[] NOT NULL CHECK(
    array_position(capabilities,NULL) IS NULL AND cardinality(capabilities) BETWEEN 0 AND 6
    AND capabilities <@ ARRAY['creator:dashboard','creator:stats','creator:ideas','creator:posts','creator:polls','creator:customization']::text[]
  ),
  version uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK((enabled AND cardinality(capabilities)>0) OR (NOT enabled AND cardinality(capabilities)=0))
);
CREATE TABLE IF NOT EXISTS igseek_owner_management_v1.role_consents (
  user_id text NOT NULL REFERENCES igseek_owner_management_v1.role_overrides(user_id),
  version text NOT NULL CHECK(char_length(version) BETWEEN 1 AND 64),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,version)
);
CREATE TABLE IF NOT EXISTS igseek_owner_management_v1.subscriptions (
  user_id text PRIMARY KEY CHECK(char_length(user_id) BETWEEN 1 AND 128),
  enabled boolean NOT NULL,
  proof text CHECK(octet_length(proof)<=8192),
  version uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK((enabled AND proof IS NOT NULL) OR (NOT enabled AND proof IS NULL))
);
CREATE TABLE IF NOT EXISTS igseek_owner_management_v1.access_audit (
  action_id uuid PRIMARY KEY,
  actor_uid text NOT NULL CHECK(char_length(actor_uid) BETWEEN 1 AND 128),
  target_uid text NOT NULL CHECK(char_length(target_uid) BETWEEN 1 AND 128),
  operation text NOT NULL CHECK(operation IN ('grant','revoke','subscription','revoke_subscription')),
  change jsonb NOT NULL CHECK(octet_length(change::text)<=2048),
  before_revision text NOT NULL CHECK(before_revision ~ '^[0-9a-f]{64}$'),
  after_revision text NOT NULL CHECK(after_revision ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_access_audit_target ON igseek_owner_management_v1.access_audit(target_uid,created_at DESC);
DO $$
DECLARE n text; t text; current_oid oid;
BEGIN
  SELECT oid INTO current_oid FROM pg_roles WHERE rolname=current_user;
  IF current_user IN ('anon','authenticated','service_role')
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='igseek_owner_management_v1' AND nspowner=current_oid)
    THEN RAISE EXCEPTION 'Unexpected owner management schema ownership'; END IF;
  FOREACH t IN ARRAY ARRAY['role_overrides','role_consents','subscriptions','access_audit'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
       WHERE ns.nspname='igseek_owner_management_v1' AND c.relname=t AND c.relowner=current_oid AND c.relkind='r')
      OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='igseek_owner_management_v1' AND tablename=t)
      THEN RAISE EXCEPTION 'Unexpected owner management table'; END IF;
    EXECUTE format('ALTER TABLE igseek_owner_management_v1.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON TABLE igseek_owner_management_v1.%I FROM PUBLIC',t);
  END LOOP;
  REVOKE ALL ON SCHEMA igseek_owner_management_v1 FROM PUBLIC;
  FOREACH n IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=n) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA igseek_owner_management_v1 FROM %I',n);
      FOREACH t IN ARRAY ARRAY['role_overrides','role_consents','subscriptions','access_audit'] LOOP
        EXECUTE format('REVOKE ALL ON TABLE igseek_owner_management_v1.%I FROM %I',t,n);
        IF has_schema_privilege(n,'igseek_owner_management_v1','USAGE') OR
          has_table_privilege(n,'igseek_owner_management_v1.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          THEN RAISE EXCEPTION 'Management schema exposed'; END IF;
      END LOOP;
    END IF;
  END LOOP;
END $$;
COMMIT;
