-- Apply after creator-polls-v1.sql to the same private creator database.
-- The old text/choice constraints stay intact. A notice is text with no question.
BEGIN;
ALTER TABLE igseek_creator.polls ADD COLUMN IF NOT EXISTS delivery text NOT NULL DEFAULT 'optional'
  CHECK (delivery IN ('required','optional','notice') AND (delivery <> 'notice' OR kind='text'));
CREATE UNIQUE INDEX IF NOT EXISTS igseek_creator_one_question
  ON igseek_creator.polls((true)) WHERE status='published' AND delivery <> 'notice';
DROP INDEX IF EXISTS igseek_creator.igseek_creator_single_live_poll;
CREATE INDEX IF NOT EXISTS igseek_creator_login_queue
  ON igseek_creator.polls(published_at,id) WHERE status='published';
CREATE TABLE IF NOT EXISTS igseek_creator.profiles (
  owner_id text PRIMARY KEY CHECK(char_length(owner_id) BETWEEN 1 AND 128),
  public_profile jsonb CHECK(jsonb_typeof(public_profile)='object'),
  appearance jsonb CHECK(jsonb_typeof(appearance)='object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_original_creator ON igseek_creator.profiles((true));
ALTER TABLE igseek_creator.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON igseek_creator.profiles FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE ALL ON igseek_creator.profiles FROM %I',r);
   END IF;
 END LOOP;
END $$;
COMMIT;
