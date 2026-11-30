BEGIN;

ALTER TABLE public.social_profiles ADD COLUMN IF NOT EXISTS banner_path text;
ALTER TABLE public.social_profiles ADD CONSTRAINT social_profiles_owned_banner CHECK (
  banner_path IS NULL OR (
    split_part(banner_path, '/', 1) = user_id::text
    AND banner_path ~ '^[0-9a-f-]+/banner-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|avif)$'
  )
);

-- One transaction for social fields and the account avatar shared by Threads and commerce.
CREATE FUNCTION public.save_threads_profile_media(
  p_handle text, p_name text, p_bio text,
  p_set_avatar boolean, p_avatar text, p_set_banner boolean, p_banner text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_set_avatar AND p_avatar IS NOT NULL AND NOT (
    split_part(p_avatar, '/', 1) = caller::text AND
    p_avatar ~ '^[0-9a-f-]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|avif)$'
  ) THEN
    RAISE EXCEPTION 'Invalid avatar path' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.social_profiles (user_id, handle, display_name, bio, banner_path)
    VALUES (caller, p_handle, p_name, p_bio, CASE WHEN p_set_banner THEN p_banner END)
    ON CONFLICT (user_id) DO UPDATE SET
      handle = EXCLUDED.handle,
      display_name = EXCLUDED.display_name,
      bio = EXCLUDED.bio,
      banner_path = CASE WHEN p_set_banner THEN EXCLUDED.banner_path ELSE social_profiles.banner_path END;

  IF p_set_avatar THEN
    UPDATE public.profiles SET avatar_url = CASE WHEN p_avatar IS NOT NULL THEN '/api/public/avatar/' || p_avatar END
      WHERE id = caller;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Account profile unavailable' USING ERRCODE = '42501';
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.save_threads_profile_media(text, text, text, boolean, text, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_threads_profile_media(text, text, text, boolean, text, boolean, text)
  TO authenticated;

COMMIT;
