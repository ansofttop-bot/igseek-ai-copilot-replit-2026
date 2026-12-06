CREATE OR REPLACE FUNCTION public.igseek_req_header(header_name text)
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (NULLIF(current_setting('request.headers', true), '')::json ->> header_name),
    ''
  );
$$;

CREATE TABLE IF NOT EXISTS public.igseek_cloud_docs (
  user_id TEXT NOT NULL,
  collection TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  chat_id TEXT,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, collection, doc_id)
);

CREATE INDEX IF NOT EXISTS idx_igseek_cloud_docs_lookup
  ON public.igseek_cloud_docs (user_id, collection, chat_id);

CREATE TABLE IF NOT EXISTS public.igseek_redeemed_keys (
  key_hash TEXT PRIMARY KEY,
  redeemed_by TEXT NOT NULL,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  duration_days INTEGER NOT NULL DEFAULT 30
);

CREATE TABLE IF NOT EXISTS public.igseek_user_subscriptions (
  user_id TEXT PRIMARY KEY,
  plan TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'free',
  started_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  txn_id TEXT,
  duration_days INTEGER NOT NULL DEFAULT 30,
  proof TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.igseek_cloud_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.igseek_user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.igseek_redeemed_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS igseek_cloud_docs_tenant_policy ON public.igseek_cloud_docs;
CREATE POLICY igseek_cloud_docs_tenant_policy ON public.igseek_cloud_docs
  FOR ALL
  TO anon, authenticated, service_role
  USING (user_id = public.igseek_req_header('x-igseek-tenant'))
  WITH CHECK (user_id = public.igseek_req_header('x-igseek-tenant'));

DROP POLICY IF EXISTS igseek_user_subscriptions_tenant_policy ON public.igseek_user_subscriptions;
CREATE POLICY igseek_user_subscriptions_tenant_policy ON public.igseek_user_subscriptions
  FOR ALL
  TO anon, authenticated, service_role
  USING (user_id = public.igseek_req_header('x-igseek-tenant'))
  WITH CHECK (user_id = public.igseek_req_header('x-igseek-tenant'));

DROP POLICY IF EXISTS igseek_redeemed_keys_select_policy ON public.igseek_redeemed_keys;
CREATE POLICY igseek_redeemed_keys_select_policy ON public.igseek_redeemed_keys
  FOR SELECT
  TO anon, authenticated, service_role
  USING (key_hash = public.igseek_req_header('x-igseek-key-hash'));

DROP POLICY IF EXISTS igseek_redeemed_keys_insert_policy ON public.igseek_redeemed_keys;
CREATE POLICY igseek_redeemed_keys_insert_policy ON public.igseek_redeemed_keys
  FOR INSERT
  TO anon, authenticated, service_role
  WITH CHECK (
    key_hash = public.igseek_req_header('x-igseek-key-hash')
    AND redeemed_by = public.igseek_req_header('x-igseek-tenant')
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.igseek_cloud_docs TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.igseek_user_subscriptions TO anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.igseek_redeemed_keys TO anon, authenticated, service_role;
