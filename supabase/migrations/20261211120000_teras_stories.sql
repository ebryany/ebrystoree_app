-- ============================================================================
-- EBRYSTORE TERAS: Story Teras (24 Jam, Kombinasi IG + Facebook + WhatsApp)
-- Additive & idempotent migration. ZERO modifikasi tabel Baseline 1 & 2.
-- ============================================================================

-- 1. Bucket Storage Privat khusus Story Teras (Foto & Video <= 30 detik, maks 15 MB)
-- Mematuhi guard global 20261003240000: wajib file_size_limit & allowed_mime_types, tanpa SVG/HTML.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'social-stories',
  'social-stories',
  false,
  15728640,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'video/mp4',
    'video/webm'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Tabel Utama: public.social_stories
CREATE TABLE IF NOT EXISTS public.social_stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  story_type text NOT NULL CHECK (story_type IN ('image', 'video', 'text')),
  media_path text,
  media_mime text,
  poster_path text,
  duration_sec smallint NOT NULL DEFAULT 5 CHECK (duration_sec BETWEEN 3 AND 30),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 280),
  text_style jsonb CHECK (
    text_style IS NULL OR (
      jsonb_typeof(text_style) = 'object' AND octet_length(text_style::text) <= 2048
    )
  ),
  stickers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(stickers) = 'array'
    AND jsonb_array_length(stickers) <= 4
    AND octet_length(stickers::text) <= 4096
  ),
  attached_product_id uuid REFERENCES public.digital_products(id) ON DELETE SET NULL,
  attached_service_id uuid REFERENCES public.marketplace_services(id) ON DELETE SET NULL,
  attached_store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  audience text NOT NULL DEFAULT 'public' CHECK (audience IN ('public', 'followers', 'close_friends')),
  views_count integer NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  reactions_count integer NOT NULL DEFAULT 0 CHECK (reactions_count >= 0),
  replies_count integer NOT NULL DEFAULT 0 CHECK (replies_count >= 0),
  is_highlighted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  deleted_at timestamptz,
  moderated_at timestamptz,
  moderated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  moderation_reason text,
  CONSTRAINT social_stories_expiry_bounds CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '25 hours'
  ),
  CONSTRAINT social_stories_content_present CHECK (
    (story_type = 'text' AND char_length(btrim(caption)) >= 1)
    OR (story_type IN ('image', 'video') AND media_path IS NOT NULL AND char_length(btrim(media_path)) >= 10)
  )
);

CREATE INDEX IF NOT EXISTS idx_social_stories_active_feed
  ON public.social_stories (expires_at DESC, created_at DESC)
  WHERE deleted_at IS NULL AND moderated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_social_stories_author_active
  ON public.social_stories (author_id, created_at ASC)
  WHERE deleted_at IS NULL AND moderated_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_social_stories_media_path_unique
  ON public.social_stories (media_path)
  WHERE media_path IS NOT NULL;

-- 3. Daftar Penonton Story (privasi: hanya pemilik Story yang dapat membaca)
CREATE TABLE IF NOT EXISTS public.social_story_views (
  story_id uuid NOT NULL REFERENCES public.social_stories(id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_id)
);

CREATE INDEX IF NOT EXISTS idx_social_story_views_viewer
  ON public.social_story_views (viewer_id, viewed_at DESC);

-- 4. Reaksi Emoji Cepat pada Story
CREATE TABLE IF NOT EXISTS public.social_story_reactions (
  story_id uuid NOT NULL REFERENCES public.social_stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('heart', 'fire', 'clap', 'bulb', 'wow', 'curious')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_social_story_reactions_story
  ON public.social_story_reactions (story_id, updated_at DESC);

-- 5. Balasan Story (Dual-Smart: langsung ke Chat Toko untuk Seller atau privat untuk kreator personal)
CREATE TABLE IF NOT EXISTS public.social_story_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.social_stories(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  inquiry_id uuid REFERENCES public.product_inquiries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_social_story_replies_story
  ON public.social_story_replies (story_id, created_at DESC);

-- 6. Polling pada Stiker Story (suara privat, klien hanya melihat agregat)
CREATE TABLE IF NOT EXISTS public.social_story_poll_votes (
  story_id uuid NOT NULL REFERENCES public.social_stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option_index smallint NOT NULL CHECK (option_index BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, user_id)
);

-- 7. Bisu Story per Kreator (gaya WhatsApp Status Muted)
CREATE TABLE IF NOT EXISTS public.social_story_mutes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  muted_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, muted_user_id),
  CONSTRAINT social_story_mutes_not_self CHECK (user_id <> muted_user_id)
);

-- ============================================================================
-- Least-Privilege Grants & RLS (Mutual Zero-Trust)
-- ============================================================================

ALTER TABLE public.social_stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_story_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_story_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_story_poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_story_mutes ENABLE ROW LEVEL SECURITY;

-- Cabut seluruh hak berbahaya & tulis langsung dari PUBLIC, anon, authenticated
REVOKE ALL ON TABLE
  public.social_stories,
  public.social_story_views,
  public.social_story_reactions,
  public.social_story_replies,
  public.social_story_poll_votes,
  public.social_story_mutes
FROM PUBLIC, anon, authenticated;

-- Service role penuh (seluruh mutasi bisnis divalidasi di server + Zod + Rate Limit + Governance)
GRANT ALL ON TABLE
  public.social_stories,
  public.social_story_views,
  public.social_story_reactions,
  public.social_story_replies,
  public.social_story_poll_votes,
  public.social_story_mutes
TO service_role;

-- Column-level SELECT aman pada social_stories untuk authenticated (kecualikan kolom moderasi internal)
GRANT SELECT (
  id,
  author_id,
  story_type,
  media_path,
  media_mime,
  poster_path,
  duration_sec,
  caption,
  text_style,
  stickers,
  attached_product_id,
  attached_service_id,
  attached_store_id,
  audience,
  views_count,
  reactions_count,
  replies_count,
  is_highlighted,
  created_at,
  expires_at,
  deleted_at
) ON public.social_stories TO authenticated;

GRANT SELECT ON public.social_story_views TO authenticated;
GRANT SELECT ON public.social_story_reactions TO authenticated;
GRANT SELECT ON public.social_story_replies TO authenticated;
GRANT SELECT ON public.social_story_mutes TO authenticated;
-- social_story_poll_votes sengaja ZERO GRANT ke authenticated/anon (privasi pemilih)

-- Kebijakan RLS dengan (SELECT auth.uid()) untuk performa optimal
DROP POLICY IF EXISTS "social_stories_select_active" ON public.social_stories;
CREATE POLICY "social_stories_select_active"
  ON public.social_stories
  FOR SELECT
  TO authenticated
  USING (
    deleted_at IS NULL
    AND moderated_at IS NULL
    AND (expires_at > now() OR is_highlighted = true)
    AND (
      audience = 'public'
      OR author_id = (SELECT auth.uid())
      OR (
        audience = 'followers'
        AND EXISTS (
          SELECT 1
          FROM public.social_follows sf
          WHERE sf.follower_id = (SELECT auth.uid())
            AND sf.following_id = social_stories.author_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "social_story_views_select_owner_or_self" ON public.social_story_views;
CREATE POLICY "social_story_views_select_owner_or_self"
  ON public.social_story_views
  FOR SELECT
  TO authenticated
  USING (
    viewer_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.social_stories s
      WHERE s.id = social_story_views.story_id
        AND s.author_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "social_story_reactions_select_owner_or_self" ON public.social_story_reactions;
CREATE POLICY "social_story_reactions_select_owner_or_self"
  ON public.social_story_reactions
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.social_stories s
      WHERE s.id = social_story_reactions.story_id
        AND s.author_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "social_story_replies_select_participant" ON public.social_story_replies;
CREATE POLICY "social_story_replies_select_participant"
  ON public.social_story_replies
  FOR SELECT
  TO authenticated
  USING (
    sender_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.social_stories s
      WHERE s.id = social_story_replies.story_id
        AND s.author_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "social_story_mutes_select_self" ON public.social_story_mutes;
CREATE POLICY "social_story_mutes_select_self"
  ON public.social_story_mutes
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ============================================================================
-- RPC Atomik (SECURITY DEFINER + SET search_path = public, non-anon)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_social_story_view(
  _story_id uuid,
  _viewer_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author_id uuid;
  v_inserted integer := 0;
  v_views integer := 0;
BEGIN
  IF _viewer_id IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT author_id, views_count
    INTO v_author_id, v_views
    FROM public.social_stories
   WHERE id = _story_id
     AND deleted_at IS NULL
     AND moderated_at IS NULL
     AND (expires_at > now() OR is_highlighted = true);

  IF v_author_id IS NULL THEN
    RETURN 0;
  END IF;

  INSERT INTO public.social_story_views (story_id, viewer_id)
  VALUES (_story_id, _viewer_id)
  ON CONFLICT (story_id, viewer_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 AND v_author_id <> _viewer_id THEN
    UPDATE public.social_stories
       SET views_count = views_count + 1
     WHERE id = _story_id
    RETURNING views_count INTO v_views;
  END IF;

  RETURN COALESCE(v_views, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.record_social_story_view(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_social_story_view(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.toggle_social_story_reaction(
  _story_id uuid,
  _user_id uuid,
  _reaction text
)
RETURNS TABLE(viewer_reaction text, reactions_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing text;
  v_next text;
  v_total integer := 0;
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF _reaction NOT IN ('heart', 'fire', 'clap', 'bulb', 'wow', 'curious') THEN
    RAISE EXCEPTION 'Reaksi tidak valid.';
  END IF;

  SELECT reaction
    INTO v_existing
    FROM public.social_story_reactions
   WHERE story_id = _story_id AND user_id = _user_id;

  IF v_existing = _reaction THEN
    DELETE FROM public.social_story_reactions
     WHERE story_id = _story_id AND user_id = _user_id;
    v_next := NULL;
  ELSE
    INSERT INTO public.social_story_reactions (story_id, user_id, reaction, updated_at)
    VALUES (_story_id, _user_id, _reaction, now())
    ON CONFLICT (story_id, user_id)
    DO UPDATE SET reaction = EXCLUDED.reaction, updated_at = now();
    v_next := _reaction;
  END IF;

  SELECT count(*)::integer INTO v_total
    FROM public.social_story_reactions
   WHERE story_id = _story_id;

  UPDATE public.social_stories
     SET reactions_count = v_total
   WHERE id = _story_id;

  RETURN QUERY SELECT v_next, v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_social_story_reaction(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_social_story_reaction(uuid, uuid, text) TO service_role;

-- ============================================================================
-- Publikasi Realtime dengan Daftar Kolom Aman Eksplisit
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime
        DROP TABLE public.social_stories;
    EXCEPTION WHEN undefined_object OR object_not_in_prerequisite_state THEN
      NULL;
    END;
    ALTER PUBLICATION supabase_realtime
      ADD TABLE public.social_stories (
        id,
        author_id,
        story_type,
        audience,
        created_at,
        expires_at,
        deleted_at
      );
  END IF;
END;
$$;
