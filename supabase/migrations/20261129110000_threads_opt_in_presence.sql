BEGIN;

CREATE SCHEMA IF NOT EXISTS threads_presence_private;
REVOKE ALL ON SCHEMA threads_presence_private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS threads_presence_private.members (
  user_id uuid PRIMARY KEY REFERENCES public.social_profiles(user_id) ON DELETE CASCADE,
  sharing boolean NOT NULL DEFAULT false,
  active_until timestamptz,
  CHECK (sharing OR active_until IS NULL)
);
ALTER TABLE threads_presence_private.members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE threads_presence_private.members FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.threads_online_preference()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE((SELECT sharing FROM threads_presence_private.members WHERE user_id = auth.uid()), false);
$$;

CREATE OR REPLACE FUNCTION public.threads_set_online_preference(p_share boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL OR NOT EXISTS (SELECT 1 FROM public.social_profiles WHERE user_id = caller) THEN
    RAISE EXCEPTION 'Threads membership required' USING ERRCODE = '42501';
  END IF;
  IF p_share IS NULL THEN
    RAISE EXCEPTION 'Invalid preference' USING ERRCODE = '22004';
  END IF;
  INSERT INTO threads_presence_private.members (user_id, sharing)
  VALUES (caller, p_share)
  ON CONFLICT (user_id) DO UPDATE
    SET sharing = EXCLUDED.sharing,
        active_until = CASE WHEN EXCLUDED.sharing THEN members.active_until ELSE NULL END;
  RETURN p_share;
END;
$$;

CREATE OR REPLACE FUNCTION public.threads_renew_online()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN RETURN false; END IF;
  -- Coalesce simultaneous tabs; a disabled preference always wins over a renewal.
  UPDATE threads_presence_private.members
    SET active_until = statement_timestamp() + interval '55 seconds'
    WHERE user_id = caller AND sharing
      AND (active_until IS NULL OR active_until <= statement_timestamp() + interval '40 seconds');
  RETURN EXISTS (SELECT 1 FROM threads_presence_private.members WHERE user_id = caller AND sharing);
END;
$$;

CREATE OR REPLACE FUNCTION public.threads_online_members(p_ids uuid[])
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.social_profiles WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Threads membership required' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_ids), 0) > 60 THEN
    RAISE EXCEPTION 'Too many members' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT member.user_id FROM threads_presence_private.members AS member
    WHERE member.user_id = ANY (p_ids) AND member.sharing
      -- Clients can display the answer for at most 16s from request start, without exposing timestamps.
      AND member.active_until > statement_timestamp() + interval '16 seconds';
END;
$$;

REVOKE ALL ON FUNCTION public.threads_online_preference(), public.threads_set_online_preference(boolean),
  public.threads_renew_online(), public.threads_online_members(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.threads_online_preference(), public.threads_set_online_preference(boolean),
  public.threads_renew_online(), public.threads_online_members(uuid[]) TO authenticated;

COMMIT;
