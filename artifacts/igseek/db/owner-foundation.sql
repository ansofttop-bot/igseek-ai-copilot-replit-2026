-- Operator-run, one-time migration in the explicitly selected owner PostgreSQL
-- backend (currently expected to be the same Space Supabase database as creator
-- private storage; verify the project before applying). No UID is provisioned.
-- Do not apply from a build, API request, application credential or client.
-- A pre-existing schema is an error, not permission to overwrite it.
BEGIN;
CREATE SCHEMA igseek_owner_v1;
REVOKE ALL ON SCHEMA igseek_owner_v1 FROM PUBLIC;

CREATE TABLE igseek_owner_v1.owner_grant (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_uid text NOT NULL CHECK (char_length(owner_uid) BETWEEN 1 AND 128
    AND owner_uid=btrim(owner_uid) AND owner_uid !~ '[[:cntrl:]]'),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz CHECK (revoked_at IS NULL OR revoked_at>=granted_at)
);

CREATE TABLE igseek_owner_v1.owner_actions (
  action_id uuid PRIMARY KEY,
  owner_uid text NOT NULL CHECK (char_length(owner_uid) BETWEEN 1 AND 128),
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_.:-]{1,63}$'),
  revision_hash text NOT NULL CHECK (revision_hash ~ '^[0-9a-f]{64}$'),
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  state text NOT NULL CHECK (state IN ('prepared','claimed','succeeded','rejected','unconfirmed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at>created_at AND expires_at<=created_at+interval '5 minutes'),
  claimed_at timestamptz,
  completed_at timestamptz,
  UNIQUE (owner_uid,kind,revision_hash,payload_hash),
  CHECK ((state='prepared' AND claimed_at IS NULL AND completed_at IS NULL) OR
         (state='claimed' AND claimed_at IS NOT NULL AND completed_at IS NULL) OR
         (state IN ('succeeded','rejected','unconfirmed') AND claimed_at IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE igseek_owner_v1.owner_audit (
  id uuid PRIMARY KEY,
  owner_uid text NOT NULL CHECK (char_length(owner_uid) BETWEEN 1 AND 128),
  action text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.:-]{1,63}$'),
  outcome text NOT NULL CHECK (outcome IN ('prepared','claimed','succeeded','rejected','unconfirmed')),
  action_id uuid,
  revision_hash text CHECK (revision_hash IS NULL OR revision_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX owner_audit_recent ON igseek_owner_v1.owner_audit(owner_uid,created_at DESC,id DESC);

-- The service exposes only append/read audit operations. Block accidental
-- UPDATE, DELETE and TRUNCATE at the SQL layer too; no client policy exists.
CREATE FUNCTION igseek_owner_v1.reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'owner audit is append-only';
END;
$$;
REVOKE ALL ON FUNCTION igseek_owner_v1.reject_audit_mutation() FROM PUBLIC;
CREATE TRIGGER owner_audit_no_mutation BEFORE UPDATE OR DELETE OR TRUNCATE
ON igseek_owner_v1.owner_audit FOR EACH STATEMENT
EXECUTE FUNCTION igseek_owner_v1.reject_audit_mutation();

ALTER TABLE igseek_owner_v1.owner_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_owner_v1.owner_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_owner_v1.owner_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_v1 FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA igseek_owner_v1 REVOKE ALL ON TABLES FROM PUBLIC;

-- A private database/server owner role operates these tables; the PostgREST
-- anon/authenticated/service_role roles (including inherited privileges) must
-- have no access. Never add this schema to exposed PostgREST schemas.
DO $$
DECLARE role_name text; exposed boolean;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA igseek_owner_v1 FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_v1 FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA igseek_owner_v1 FROM %I',role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA igseek_owner_v1 REVOKE ALL ON TABLES FROM %I',role_name);
      SELECT has_schema_privilege(role_name::name,'igseek_owner_v1','USAGE') OR
        EXISTS (SELECT 1 FROM unnest(ARRAY['igseek_owner_v1.owner_grant','igseek_owner_v1.owner_actions','igseek_owner_v1.owner_audit']) AS t(name)
          WHERE has_table_privilege(role_name::name,t.name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
      INTO exposed;
      IF exposed THEN RAISE EXCEPTION 'owner schema client access is not isolated'; END IF;
    END IF;
  END LOOP;
END;
$$;
COMMIT;

-- Provision only after independent verification of the exact Firebase UID in
-- the authorized app and main Supabase user profile. The operator runs a
-- separate parameterized INSERT INTO ... (singleton,owner_uid) VALUES(true,$1).
-- Do not turn this into an upsert: existing singleton means STOP and investigate.
