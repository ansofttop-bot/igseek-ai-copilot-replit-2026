-- Operator-reviewed private migration; never run from public handlers.
BEGIN;
CREATE SCHEMA IF NOT EXISTS igseek_owner_origin_v1;
CREATE TABLE IF NOT EXISTS igseek_owner_origin_v1.profiles (
  owner_uid text PRIMARY KEY CHECK(char_length(owner_uid) BETWEEN 1 AND 128),
  revision bigint NOT NULL CHECK(revision > 0),
  public_profile jsonb CHECK(public_profile IS NULL OR jsonb_typeof(public_profile)='object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS igseek_owner_origin_v1.timeline (
  owner_uid text NOT NULL REFERENCES igseek_owner_origin_v1.profiles(owner_uid),
  id uuid NOT NULL,
  title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 100),
  summary text NOT NULL CHECK(char_length(summary) BETWEEN 1 AND 600),
  published_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_uid,id)
);
ALTER TABLE igseek_owner_origin_v1.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_owner_origin_v1.timeline ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA igseek_owner_origin_v1 FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_origin_v1 FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA igseek_owner_origin_v1 FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA igseek_owner_origin_v1 FROM %I',r);
    END IF;
  END LOOP;
END $$;
COMMIT;
