-- ============================================================================
-- Teras Interactive Micro-Play Migration (Security by Design + Least Privilege)
-- 1. `public.social_notes`: Teras Notes 24 Jam (1 active note per user, RLS)
-- 2. `public.social_post_reactions`: Multi-Emoji Reaction Wheel + atomic RPC
-- 3. `public.social_posts.interactive_payload`: Spoiler, Scratch Voucher, Before/After
-- 100% additive & idempotent. Zero destructive changes to existing data.
-- ============================================================================

-- 1. Teras Notes 24 Jam (`public.social_notes`)
CREATE TABLE IF NOT EXISTS public.social_notes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 60),
  mood text CHECK (
    mood IS NULL OR mood IN ('promo', 'open_slot', 'fast_respon', 'kerja', 'santai', 'tanya')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  CONSTRAINT social_notes_expiry_window CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '25 hours'
  )
);

CREATE INDEX IF NOT EXISTS idx_social_notes_active_expires
  ON public.social_notes (expires_at DESC, created_at DESC);

ALTER TABLE public.social_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.social_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.social_notes TO authenticated;
GRANT ALL ON public.social_notes TO service_role;

DROP POLICY IF EXISTS "social_notes_select_active_auth" ON public.social_notes;
CREATE POLICY "social_notes_select_active_auth" ON public.social_notes
  FOR SELECT TO authenticated
  USING (expires_at > now());

-- 2. Multi-Emoji Post Reactions (`public.social_post_reactions`)
CREATE TABLE IF NOT EXISTS public.social_post_reactions (
  post_id uuid NOT NULL REFERENCES public.social_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('fire', 'clap', 'bulb', 'wow', 'curious')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_social_post_reactions_post_reaction
  ON public.social_post_reactions (post_id, reaction);

CREATE INDEX IF NOT EXISTS idx_social_post_reactions_user
  ON public.social_post_reactions (user_id, post_id);

ALTER TABLE public.social_post_reactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.social_post_reactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.social_post_reactions TO authenticated;
GRANT ALL ON public.social_post_reactions TO service_role;

DROP POLICY IF EXISTS "social_post_reactions_select_auth" ON public.social_post_reactions;
CREATE POLICY "social_post_reactions_select_auth" ON public.social_post_reactions
  FOR SELECT TO authenticated
  USING (true);

-- Atomic RPC for toggling/switching emoji reactions on a post
CREATE OR REPLACE FUNCTION public.toggle_social_post_reaction(
  _post_id uuid,
  _reaction text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_existing text;
  v_viewer_reaction text;
  v_counts jsonb;
  v_total integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF _reaction NOT IN ('fire', 'clap', 'bulb', 'wow', 'curious') THEN
    RAISE EXCEPTION 'INVALID_REACTION';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_posts
    WHERE id = _post_id
      AND deleted_at IS NULL
      AND is_repost_only = false
  ) THEN
    RAISE EXCEPTION 'POST_NOT_FOUND';
  END IF;

  SELECT reaction
    INTO v_existing
  FROM public.social_post_reactions
  WHERE post_id = _post_id
    AND user_id = v_uid
  FOR UPDATE;

  IF v_existing = _reaction THEN
    DELETE FROM public.social_post_reactions
    WHERE post_id = _post_id
      AND user_id = v_uid;
    v_viewer_reaction := NULL;
  ELSE
    INSERT INTO public.social_post_reactions (post_id, user_id, reaction, created_at)
    VALUES (_post_id, v_uid, _reaction, now())
    ON CONFLICT (post_id, user_id)
    DO UPDATE SET reaction = EXCLUDED.reaction, created_at = now();
    v_viewer_reaction := _reaction;
  END IF;

  SELECT
    COALESCE(jsonb_object_agg(r.reaction, r.cnt), '{}'::jsonb),
    COALESCE(SUM(r.cnt), 0)::integer
  INTO v_counts, v_total
  FROM (
    SELECT reaction, COUNT(*)::integer AS cnt
    FROM public.social_post_reactions
    WHERE post_id = _post_id
    GROUP BY reaction
  ) r;

  RETURN jsonb_build_object(
    'viewer_reaction', v_viewer_reaction,
    'counts', v_counts,
    'total', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_social_post_reaction(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_social_post_reaction(uuid, text) TO authenticated, service_role;

-- 3. Extend `public.social_posts` with validated `interactive_payload` JSONB
--    Supports: spoiler, scratchVoucher, beforeAfter
ALTER TABLE public.social_posts
  ADD COLUMN IF NOT EXISTS interactive_payload jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'social_posts_interactive_payload_check'
  ) THEN
    ALTER TABLE public.social_posts
      ADD CONSTRAINT social_posts_interactive_payload_check
      CHECK (
        interactive_payload IS NULL OR (
          jsonb_typeof(interactive_payload) = 'object'
          AND octet_length(interactive_payload::text) <= 4096
        )
      );
  END IF;
END $$;

ALTER TABLE public.social_posts DROP CONSTRAINT IF EXISTS social_posts_has_content;
ALTER TABLE public.social_posts
  ADD CONSTRAINT social_posts_has_content CHECK (
    is_repost_only = true
    OR char_length(btrim(body)) > 0
    OR jsonb_array_length(media) > 0
    OR video_url IS NOT NULL
    OR poll_options IS NOT NULL
    OR has_freebie = true
    OR interactive_payload IS NOT NULL
    OR attached_product_id IS NOT NULL
    OR attached_service_id IS NOT NULL
    OR repost_of_id IS NOT NULL
  );

-- 4. Publish `social_notes` safe columns to `supabase_realtime` for live Notes strip updates
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'social_notes'
    ) THEN
      ALTER PUBLICATION supabase_realtime
        ADD TABLE public.social_notes (user_id, body, mood, created_at, expires_at);
    END IF;
  END IF;
END $$;
