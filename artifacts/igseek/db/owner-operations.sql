-- Apply explicitly to the same owner-selected PostgreSQL deployment as
-- owner foundation. No live settings are modified by deploying the code.
-- Run as the trusted owner storage DB role; never via client PostgREST.
BEGIN;
CREATE SCHEMA IF NOT EXISTS igseek_owner_ops_v1;
REVOKE ALL ON SCHEMA igseek_owner_ops_v1 FROM PUBLIC;
CREATE TABLE IF NOT EXISTS igseek_owner_ops_v1.runtime_settings (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK(singleton),
  revision bigint NOT NULL CHECK(revision>0),
  settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object'),
  previous_settings jsonb CHECK(previous_settings IS NULL OR jsonb_typeof(previous_settings)='object'),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS igseek_owner_ops_v1.events (
  revision bigint PRIMARY KEY CHECK(revision>1),
  operation text NOT NULL CHECK(operation IN ('configure','restore')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO igseek_owner_ops_v1.runtime_settings(singleton,revision,settings)
VALUES(true,1,'{"maintenance":false,"paused":false,"disabledModels":[],"disabledFeatures":[]}'::jsonb)
ON CONFLICT(singleton) DO NOTHING;
ALTER TABLE igseek_owner_ops_v1.runtime_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_owner_ops_v1.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_ops_v1 FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='igseek_owner_ops_v1' AND nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)) THEN
    RAISE EXCEPTION 'Unexpected owner operations schema owner';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname='igseek_owner_ops_v1') AND relname IN ('runtime_settings','events') AND (relowner<>(SELECT oid FROM pg_roles WHERE rolname=current_user) OR relkind<>'r')) THEN
    RAISE EXCEPTION 'Unexpected owner operations table owner';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='igseek_owner_ops_v1') THEN RAISE EXCEPTION 'Unexpected owner operations policy'; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA igseek_owner_ops_v1 FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_ops_v1 FROM %I',role_name);
      IF has_schema_privilege(role_name,'igseek_owner_ops_v1','USAGE') OR
        has_table_privilege(role_name,'igseek_owner_ops_v1.runtime_settings','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
        has_table_privilege(role_name,'igseek_owner_ops_v1.events','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
        RAISE EXCEPTION 'Owner operations client access is not isolated';
      END IF;
    END IF;
  END LOOP;
END $$;
COMMIT;
