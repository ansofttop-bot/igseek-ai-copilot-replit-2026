// Exact schema from the pre-upgrade pilot (df53513b86356d660e166011bde8ec56dbc2ee3a).
export const pilotSchema = `
CREATE TABLE IF NOT EXISTS igseek_connector_devices (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','linux','windows','macos','browser')),
  token_hash text UNIQUE,
  code_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  pair_expires_at timestamptz NOT NULL,
  paired_at timestamptz,
  token_expires_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  UNIQUE (id, owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_connector_code_idx ON igseek_connector_devices (owner_id,code_hash) WHERE code_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS igseek_connector_devices_owner_idx ON igseek_connector_devices(owner_id);
CREATE INDEX IF NOT EXISTS igseek_connector_pending_expiry_idx ON igseek_connector_devices(pair_expires_at) WHERE paired_at IS NULL;
CREATE INDEX IF NOT EXISTS igseek_connector_token_expiry_idx ON igseek_connector_devices(token_expires_at) WHERE revoked_at IS NULL AND paired_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS igseek_connector_tasks (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  device_id uuid NOT NULL,
  filename text NOT NULL,
  text_data text CHECK (octet_length(text_data) <= 98304),
  status text NOT NULL CHECK (status IN ('queued','awaiting_confirmation','saved','cancelled','error','expired','revoked')),
  detail text CHECK (detail IN ('system_write','user_confirmed')),
  offered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  finished_at timestamptz,
  FOREIGN KEY (device_id, owner_id) REFERENCES igseek_connector_devices(id, owner_id),
  CHECK ((status IN ('queued','awaiting_confirmation')) = (text_data IS NOT NULL)),
  CHECK ((status = 'saved') = (detail IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_connector_one_active_idx ON igseek_connector_tasks(device_id) WHERE status IN ('queued','awaiting_confirmation');
CREATE INDEX IF NOT EXISTS igseek_connector_tasks_owner_idx ON igseek_connector_tasks(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS igseek_connector_active_expiry_idx ON igseek_connector_tasks(expires_at) WHERE status IN ('queued','awaiting_confirmation');
CREATE INDEX IF NOT EXISTS igseek_connector_finished_idx ON igseek_connector_tasks(finished_at) WHERE finished_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS igseek_connector_limits (
  scope text PRIMARY KEY, expires_at timestamptz NOT NULL, hits integer NOT NULL
);
-- Deny direct access via REST/public database roles (app's table-owning role is trusted).
ALTER TABLE igseek_connector_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_connector_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_connector_limits ENABLE ROW LEVEL SECURITY;
`;
