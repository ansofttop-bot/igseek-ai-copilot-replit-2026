-- Optional operator-reviewed schema migration. No users are granted access
-- by installing this schema. Do not apply on every web request.
BEGIN;
CREATE TABLE IF NOT EXISTS public.igseek_creator_grants (
  user_id TEXT PRIMARY KEY CHECK (char_length(user_id) BETWEEN 1 AND 128),
  role TEXT NOT NULL CHECK (role = 'cofounder'),
  capabilities TEXT[] NOT NULL CHECK (
    cardinality(capabilities) BETWEEN 1 AND 6
    AND array_position(capabilities, NULL) IS NULL
    AND capabilities <@ ARRAY[
      'creator:dashboard', 'creator:stats', 'creator:ideas',
      'creator:posts', 'creator:polls', 'creator:customization'
    ]::TEXT[]
  ),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
ALTER TABLE public.igseek_creator_grants ENABLE ROW LEVEL SECURITY;
-- No authenticated or anonymous app account can view, insert, or alter a grant.
REVOKE ALL ON public.igseek_creator_grants FROM PUBLIC;
-- Supabase uses these roles; vanilla PostgreSQL installations need not.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.igseek_creator_grants FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.igseek_creator_grants FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON public.igseek_creator_grants FROM service_role';
    EXECUTE 'GRANT SELECT ON public.igseek_creator_grants TO service_role';
  END IF;
END $$;
-- No policies granting client access, no function that writes grants, and
-- no default entitlement. Existing DB owner provisions an approved exact UID.
-- Separate personal consent; the service role gets append-only consent,
-- never UPDATE/DELETE or access to modify the grant table.
CREATE TABLE IF NOT EXISTS public.igseek_creator_consents (
  user_id TEXT NOT NULL REFERENCES public.igseek_creator_grants(user_id),
  version TEXT NOT NULL CHECK (char_length(version) BETWEEN 1 AND 64),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, version)
);
ALTER TABLE public.igseek_creator_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.igseek_creator_consents FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.igseek_creator_consents FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.igseek_creator_consents FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON public.igseek_creator_consents FROM service_role';
    EXECUTE 'GRANT SELECT, INSERT ON public.igseek_creator_consents TO service_role';
  END IF;
END $$;
COMMIT;
