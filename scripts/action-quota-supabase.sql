-- Additive, service-side only. Install in the same PRIMARY database as image quotas.
-- One locked row per Firebase UID/UTC day, shared across subscriptions and devices.
BEGIN;
CREATE TABLE IF NOT EXISTS public.igseek_action_daily_v1 (
  actor text NOT NULL,
  utc_day date NOT NULL,
  used_ms integer NOT NULL DEFAULT 0 CHECK (used_ms >= 0),
  lease_id uuid,
  held_ms integer NOT NULL DEFAULT 0 CHECK (held_ms BETWEEN 0 AND 35000),
  lease_expires_at timestamptz,
  PRIMARY KEY(actor, utc_day),
  CHECK ((lease_id IS NULL AND held_ms=0 AND lease_expires_at IS NULL)
      OR (lease_id IS NOT NULL AND held_ms>0 AND lease_expires_at IS NOT NULL))
);
ALTER TABLE public.igseek_action_daily_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.igseek_action_daily_v1 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.igseek_action_daily_v1 TO service_role;

CREATE OR REPLACE FUNCTION public.igseek_action_meter_v1(
  p_op text, p_actor text, p_lease uuid, p_tier text,
  p_day date DEFAULT NULL, p_elapsed_ms integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  t timestamptz := clock_timestamp();
  d date := (t AT TIME ZONE 'UTC')::date;
  reset_at timestamptz;
  lim integer;
  held integer;
  r public.igseek_action_daily_v1;
  meta jsonb;
BEGIN
  IF p_actor IS NULL OR length(p_actor) NOT BETWEEN 1 AND 256 OR p_lease IS NULL OR
     p_tier IS NULL OR p_tier NOT IN ('free','pro') THEN
    RAISE EXCEPTION 'Invalid action meter input';
  END IF;
  lim := CASE WHEN p_tier='free' THEN 600000 ELSE 10800000 END;
  IF p_op='reserve' AND p_day IS NULL AND p_elapsed_ms IS NULL THEN
    -- Bounded per-user retention; no sensitive goals, screens, or action history.
    DELETE FROM public.igseek_action_daily_v1 WHERE actor=p_actor AND utc_day<d-2;
    INSERT INTO public.igseek_action_daily_v1(actor,utc_day) VALUES(p_actor,d)
      ON CONFLICT DO NOTHING;
  ELSIF p_op='finish' AND p_day IS NOT NULL AND p_elapsed_ms BETWEEN 0 AND 35000 THEN
    d := p_day;
  ELSE
    RAISE EXCEPTION 'Invalid action meter operation';
  END IF;
  SELECT * INTO STRICT r FROM public.igseek_action_daily_v1
    WHERE actor=p_actor AND utc_day=d FOR UPDATE;
  t := clock_timestamp();
  reset_at := ((d+1)::timestamp AT TIME ZONE 'UTC');
  meta := jsonb_build_object('day',d,'resetAt',reset_at,'limitMs',lim);
  IF p_op='finish' THEN
    -- A stale, duplicate or wrong-UID finish can never release another worker's hold.
    IF r.lease_id IS DISTINCT FROM p_lease OR r.lease_expires_at<=t THEN
      RETURN meta || jsonb_build_object('state','lost');
    END IF;
    UPDATE public.igseek_action_daily_v1 SET
      used_ms=used_ms+least(p_elapsed_ms,r.held_ms),held_ms=0,lease_id=NULL,lease_expires_at=NULL
      WHERE actor=p_actor AND utc_day=d RETURNING * INTO r;
    RETURN meta || jsonb_build_object('state','done','remainingMs',greatest(0,lim-r.used_ms));
  END IF;
  IF t>=reset_at THEN RETURN meta || jsonb_build_object('state','retry','retryMs',1); END IF;
  IF r.lease_id IS NOT NULL AND r.lease_expires_at>t THEN
    RETURN meta || jsonb_build_object('state','retry','retryMs',
      greatest(1,ceil(extract(epoch FROM (r.lease_expires_at-t))*1000)::integer));
  END IF;
  -- Only one running agent for each UID. Never count wall clock time for an orphaned
  -- lease: no successful response can be released without settling its actual work.
  held := least(35000,lim-r.used_ms,floor(extract(epoch FROM (reset_at-t))*1000)::integer);
  IF held<=0 THEN RETURN meta || jsonb_build_object('state','exhausted','remainingMs',0); END IF;
  UPDATE public.igseek_action_daily_v1 SET lease_id=p_lease,held_ms=held,
    lease_expires_at=t+(held+20000)*interval '1 millisecond'
    WHERE actor=p_actor AND utc_day=d RETURNING * INTO r;
  RETURN meta || jsonb_build_object('state','reserved','heldMs',held,
    'workDeadline',least(reset_at,r.lease_expires_at-interval '10 seconds'),
    'remainingMs',lim-r.used_ms);
END;
$$;
REVOKE ALL ON FUNCTION public.igseek_action_meter_v1(text,text,uuid,text,date,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.igseek_action_meter_v1(text,text,uuid,text,date,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
