-- Run explicitly on the configured primary Supabase for REST-only deployments.
-- Atomic quota reservations; never reset existing rows.
BEGIN;
CREATE TABLE IF NOT EXISTS public.igseek_image_quota_v2 (
  actor text NOT NULL, kind text NOT NULL,
  state jsonb NOT NULL DEFAULT '{"slots":[],"resetAt":0}'::jsonb,
  PRIMARY KEY(actor,kind)
);
ALTER TABLE public.igseek_image_quota_v2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.igseek_image_quota_v2 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.igseek_image_quota_v2 TO service_role;

CREATE OR REPLACE FUNCTION public.igseek_image_quota_cas(
  p_actor text, p_kind text, p_previous jsonb DEFAULT NULL, p_next jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF p_next IS NULL THEN
    RETURN (SELECT state FROM public.igseek_image_quota_v2 WHERE actor=p_actor AND kind=p_kind);
  ELSIF p_previous IS NULL THEN
    INSERT INTO public.igseek_image_quota_v2(actor,kind,state)
      VALUES (p_actor,p_kind,p_next) ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.igseek_image_quota_v2 SET state=p_next
      WHERE actor=p_actor AND kind=p_kind AND state=p_previous;
  END IF;
  RETURN to_jsonb(FOUND);
END;
$$;
REVOKE ALL ON FUNCTION public.igseek_image_quota_cas(text,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.igseek_image_quota_cas(text,text,jsonb,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
