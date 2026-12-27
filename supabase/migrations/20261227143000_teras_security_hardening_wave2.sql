-- ============================================================================
-- EBRYSTORE TERAS: Security Hardening Wave 2 (Zero-Trust DB, RLS, RPC & Storage)
-- ============================================================================
-- Menutup seluruh temuan audit database Teras (F-01 s/d F-07 + Story cleanup CHECK):
--   1. F-01: Cabut direct INSERT/DELETE authenticated pada social_post_likes,
--            social_post_bookmarks, social_follows + drop 6 write policies.
--   2. F-02: Buat 6 RPC service_role-only (`*_for_user`, SET search_path = '')
--            untuk like, bookmark, repost (anti-bloat & cek moderated_at),
--            follow (cek eksistensi social_profiles), poll vote, reaction;
--            cabut EXECUTE 6 RPC lama dari PUBLIC, anon, authenticated.
--   3. F-03: Cabut SELECT authenticated pada social_post_tips + perketat
--            idempotency conflict check pada send_social_post_tip & give_social_post_hype.
--   4. F-04: Cabut direct client write storage.objects untuk bucket `avatars`
--            (seluruh unggahan avatar/banner kini lewat server-side Sharp/EXIF strip).
--   5. F-05: Column-level SELECT pada social_profiles, social_post_reports, dan
--            social_verification_requests agar kolom internal Super Admin tidak bocor.
--   6. F-06: Perketat RLS SELECT social_post_likes/reactions/hypes/follows &
--            social_posts_select_visible (moderated_at IS NULL) + governance guard
--            pada RPC threads_online_* (blokir social_suspend & social_enabled=false).
--   7. F-07: Longgarkan CHECK social_stories_content_present khusus baris
--            deleted_at/moderated_at (fix cron cleanup 23514), drop policy yatim,
--            dan aktifkan FORCE ROW LEVEL SECURITY di seluruh 24 tabel Teras.
--
-- CATATAN ZERO-DOWNTIME:
--   Deploy kode Web & Mobile API terbaru (yang sudah memanggil `*_for_user` via
--   service_role + upload avatar server-side) TERLEBIH DAHULU sebelum menerapkan
--   migrasi ini ke production Supabase.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. F-01: Cabut direct write PostgREST pada likes, bookmarks, follows
-- ============================================================================
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.social_post_likes,
  public.social_post_bookmarks,
  public.social_follows
FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "social_post_likes_insert_own" ON public.social_post_likes;
DROP POLICY IF EXISTS "social_post_likes_delete_own" ON public.social_post_likes;
DROP POLICY IF EXISTS "social_post_bookmarks_insert_own" ON public.social_post_bookmarks;
DROP POLICY IF EXISTS "social_post_bookmarks_delete_own" ON public.social_post_bookmarks;
DROP POLICY IF EXISTS "social_follows_insert_own" ON public.social_follows;
DROP POLICY IF EXISTS "social_follows_delete_own" ON public.social_follows;

-- ============================================================================
-- 2. F-02: Perbarui trigger relasi (dukung restore repost) + 6 RPC service_role-only
-- ============================================================================
CREATE OR REPLACE FUNCTION public.social_sync_post_relations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.deleted_at IS NULL)
     OR (TG_OP = 'UPDATE' AND OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL) THEN
    IF NEW.parent_id IS NOT NULL THEN
      UPDATE public.social_posts SET replies_count = replies_count + 1 WHERE id = NEW.parent_id;
      IF NEW.root_id IS NOT NULL AND NEW.root_id <> NEW.parent_id THEN
        UPDATE public.social_posts SET replies_count = replies_count + 1 WHERE id = NEW.root_id;
      END IF;
    END IF;
    IF NEW.repost_of_id IS NOT NULL THEN
      IF NEW.is_repost_only THEN
        UPDATE public.social_posts SET reposts_count = reposts_count + 1 WHERE id = NEW.repost_of_id;
      ELSE
        UPDATE public.social_posts SET quotes_count = quotes_count + 1 WHERE id = NEW.repost_of_id;
      END IF;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    IF OLD.parent_id IS NOT NULL THEN
      UPDATE public.social_posts SET replies_count = GREATEST(0, replies_count - 1) WHERE id = OLD.parent_id;
      IF OLD.root_id IS NOT NULL AND OLD.root_id <> OLD.parent_id THEN
        UPDATE public.social_posts SET replies_count = GREATEST(0, replies_count - 1) WHERE id = OLD.root_id;
      END IF;
    END IF;
    IF OLD.repost_of_id IS NOT NULL THEN
      IF OLD.is_repost_only THEN
        UPDATE public.social_posts SET reposts_count = GREATEST(0, reposts_count - 1) WHERE id = OLD.repost_of_id;
      ELSE
        UPDATE public.social_posts SET quotes_count = GREATEST(0, quotes_count - 1) WHERE id = OLD.repost_of_id;
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.social_sync_post_relations() FROM PUBLIC, anon, authenticated;

-- 2a. Like (service_role only)
CREATE OR REPLACE FUNCTION public.toggle_social_post_like_for_user(
  _actor_id uuid,
  _post_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_liked boolean;
  v_count integer;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_posts
    WHERE id = _post_id
      AND deleted_at IS NULL
      AND moderated_at IS NULL
  ) THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.social_post_likes
    WHERE post_id = _post_id AND user_id = _actor_id
  ) THEN
    DELETE FROM public.social_post_likes
    WHERE post_id = _post_id AND user_id = _actor_id;
    v_liked := false;
  ELSE
    INSERT INTO public.social_post_likes (post_id, user_id)
    VALUES (_post_id, _actor_id)
    ON CONFLICT DO NOTHING;
    v_liked := true;
  END IF;

  SELECT likes_count INTO v_count
  FROM public.social_posts
  WHERE id = _post_id;

  RETURN jsonb_build_object('liked', v_liked, 'likes_count', COALESCE(v_count, 0));
END;
$$;

-- 2b. Bookmark (service_role only)
CREATE OR REPLACE FUNCTION public.toggle_social_post_bookmark_for_user(
  _actor_id uuid,
  _post_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_saved boolean;
  v_count integer;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_posts
    WHERE id = _post_id
      AND deleted_at IS NULL
      AND moderated_at IS NULL
  ) THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.social_post_bookmarks
    WHERE post_id = _post_id AND user_id = _actor_id
  ) THEN
    DELETE FROM public.social_post_bookmarks
    WHERE post_id = _post_id AND user_id = _actor_id;
    v_saved := false;
  ELSE
    INSERT INTO public.social_post_bookmarks (post_id, user_id)
    VALUES (_post_id, _actor_id)
    ON CONFLICT DO NOTHING;
    v_saved := true;
  END IF;

  SELECT bookmarks_count INTO v_count
  FROM public.social_posts
  WHERE id = _post_id;

  RETURN jsonb_build_object('bookmarked', v_saved, 'bookmarks_count', COALESCE(v_count, 0));
END;
$$;

-- 2c. Repost (service_role only; verifikasi target aktif/non-moderasi + reuse baris soft-delete anti-bloat)
CREATE OR REPLACE FUNCTION public.toggle_social_post_repost_for_user(
  _actor_id uuid,
  _post_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_id uuid;
  v_existing_id uuid;
  v_deleted_id uuid;
  v_reposted boolean;
  v_count integer;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT CASE WHEN is_repost_only AND repost_of_id IS NOT NULL THEN repost_of_id ELSE id END
    INTO v_target_id
  FROM public.social_posts
  WHERE id = _post_id
    AND deleted_at IS NULL
    AND moderated_at IS NULL;

  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  -- Pastikan target asli (bila di-unwrap dari repost wrapper) masih aktif dan belum dimoderasi
  IF NOT EXISTS (
    SELECT 1
    FROM public.social_posts
    WHERE id = v_target_id
      AND deleted_at IS NULL
      AND moderated_at IS NULL
  ) THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  PERFORM pg_advisory_xact_lock(710011, hashtext(_actor_id::text || ':' || v_target_id::text));

  SELECT id INTO v_existing_id
  FROM public.social_posts
  WHERE author_id = _actor_id
    AND repost_of_id = v_target_id
    AND is_repost_only = true
    AND deleted_at IS NULL
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.social_posts
    SET deleted_at = now()
    WHERE id = v_existing_id;
    v_reposted := false;
  ELSE
    -- Reuse baris repost lama yang pernah dihapus oleh user sendiri agar tabel tidak bloat
    SELECT id INTO v_deleted_id
    FROM public.social_posts
    WHERE author_id = _actor_id
      AND repost_of_id = v_target_id
      AND is_repost_only = true
      AND deleted_at IS NOT NULL
      AND moderated_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_deleted_id IS NOT NULL THEN
      UPDATE public.social_posts
      SET deleted_at = NULL, created_at = now()
      WHERE id = v_deleted_id;
    ELSE
      INSERT INTO public.social_posts (author_id, repost_of_id, is_repost_only, body)
      VALUES (_actor_id, v_target_id, true, '');
    END IF;
    v_reposted := true;
  END IF;

  SELECT reposts_count INTO v_count
  FROM public.social_posts
  WHERE id = v_target_id;

  RETURN jsonb_build_object(
    'reposted', v_reposted,
    'reposts_count', COALESCE(v_count, 0),
    'target_id', v_target_id
  );
END;
$$;

-- 2d. Follow (service_role only; verifikasi target punya profil Teras agar tidak jadi oracle auth.users)
CREATE OR REPLACE FUNCTION public.toggle_social_follow_for_user(
  _actor_id uuid,
  _target_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_following boolean;
  v_followers_count integer;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;
  IF _actor_id = _target_user_id THEN
    RAISE EXCEPTION 'CANNOT_FOLLOW_SELF';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.social_profiles
    WHERE user_id = _target_user_id
  ) THEN
    RAISE EXCEPTION 'TARGET_NOT_FOUND';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.social_follows
    WHERE follower_id = _actor_id AND following_id = _target_user_id
  ) THEN
    DELETE FROM public.social_follows
    WHERE follower_id = _actor_id AND following_id = _target_user_id;
    v_following := false;
  ELSE
    INSERT INTO public.social_follows (follower_id, following_id)
    VALUES (_actor_id, _target_user_id)
    ON CONFLICT DO NOTHING;
    v_following := true;
  END IF;

  SELECT followers_count INTO v_followers_count
  FROM public.social_profiles
  WHERE user_id = _target_user_id;

  RETURN jsonb_build_object(
    'following', v_following,
    'followers_count', COALESCE(v_followers_count, 0)
  );
END;
$$;

-- 2e. Vote Poll (service_role only)
CREATE OR REPLACE FUNCTION public.vote_social_poll_for_user(
  _actor_id uuid,
  _post_id uuid,
  _option_index smallint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_options jsonb;
  v_expires timestamptz;
  v_len integer;
  v_counts jsonb;
  v_total integer;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT poll_options, poll_expires_at
    INTO v_options, v_expires
  FROM public.social_posts
  WHERE id = _post_id
    AND deleted_at IS NULL
    AND moderated_at IS NULL;

  IF v_options IS NULL THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND';
  END IF;
  IF v_expires IS NOT NULL AND v_expires < now() THEN
    RAISE EXCEPTION 'POLL_EXPIRED';
  END IF;

  v_len := jsonb_array_length(v_options);
  IF _option_index < 0 OR _option_index >= v_len THEN
    RAISE EXCEPTION 'INVALID_OPTION';
  END IF;

  INSERT INTO public.social_post_poll_votes (post_id, user_id, option_index)
  VALUES (_post_id, _actor_id, _option_index)
  ON CONFLICT (post_id, user_id)
  DO UPDATE SET option_index = EXCLUDED.option_index, created_at = now();

  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'index', idx,
          'votes', COALESCE(cnt.c, 0)
        )
        ORDER BY idx
      ),
      '[]'::jsonb
    ),
    COALESCE(SUM(COALESCE(cnt.c, 0)), 0)::integer
    INTO v_counts, v_total
  FROM generate_series(0, v_len - 1) AS idx
  LEFT JOIN (
    SELECT option_index, COUNT(*)::integer AS c
    FROM public.social_post_poll_votes
    WHERE post_id = _post_id
    GROUP BY option_index
  ) cnt ON cnt.option_index = idx;

  RETURN jsonb_build_object(
    'viewer_option', _option_index,
    'counts', v_counts,
    'total_votes', v_total
  );
END;
$$;

-- 2f. Reaction (service_role only)
CREATE OR REPLACE FUNCTION public.toggle_social_post_reaction_for_user(
  _actor_id uuid,
  _post_id uuid,
  _reaction text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing text;
  v_viewer_reaction text;
  v_counts jsonb;
  v_total integer;
BEGIN
  IF _actor_id IS NULL THEN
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
      AND moderated_at IS NULL
      AND is_repost_only = false
  ) THEN
    RAISE EXCEPTION 'POST_NOT_FOUND';
  END IF;

  SELECT reaction
    INTO v_existing
  FROM public.social_post_reactions
  WHERE post_id = _post_id
    AND user_id = _actor_id
  FOR UPDATE;

  IF v_existing = _reaction THEN
    DELETE FROM public.social_post_reactions
    WHERE post_id = _post_id
      AND user_id = _actor_id;
    v_viewer_reaction := NULL;
  ELSE
    INSERT INTO public.social_post_reactions (post_id, user_id, reaction, created_at)
    VALUES (_post_id, _actor_id, _reaction, now())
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

-- Hak eksekusi ketat: HANYA service_role untuk 6 RPC baru
REVOKE ALL ON FUNCTION
  public.toggle_social_post_like_for_user(uuid, uuid),
  public.toggle_social_post_bookmark_for_user(uuid, uuid),
  public.toggle_social_post_repost_for_user(uuid, uuid),
  public.toggle_social_follow_for_user(uuid, uuid),
  public.vote_social_poll_for_user(uuid, uuid, smallint),
  public.toggle_social_post_reaction_for_user(uuid, uuid, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.toggle_social_post_like_for_user(uuid, uuid),
  public.toggle_social_post_bookmark_for_user(uuid, uuid),
  public.toggle_social_post_repost_for_user(uuid, uuid),
  public.toggle_social_follow_for_user(uuid, uuid),
  public.vote_social_poll_for_user(uuid, uuid, smallint),
  public.toggle_social_post_reaction_for_user(uuid, uuid, text)
TO service_role;

-- Cabut akses direct PostgREST authenticated pada 6 RPC lama
REVOKE ALL ON FUNCTION
  public.toggle_social_post_like(uuid),
  public.toggle_social_post_bookmark(uuid),
  public.toggle_social_post_repost(uuid),
  public.toggle_social_follow(uuid),
  public.vote_social_poll(uuid, smallint),
  public.toggle_social_post_reaction(uuid, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.toggle_social_post_like(uuid),
  public.toggle_social_post_bookmark(uuid),
  public.toggle_social_post_repost(uuid),
  public.toggle_social_follow(uuid),
  public.vote_social_poll(uuid, smallint),
  public.toggle_social_post_reaction(uuid, text)
TO service_role;

-- ============================================================================
-- 3. F-03: Tutup eksposur ledger social_post_tips & perketat send_social_post_tip
-- ============================================================================
REVOKE ALL ON TABLE public.social_post_tips FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "social_post_tips_select_auth" ON public.social_post_tips;

CREATE OR REPLACE FUNCTION public.send_social_post_tip(
  _sender_id uuid,
  _post_id uuid,
  _amount bigint,
  _note text DEFAULT NULL,
  _idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recipient_id uuid;
  v_first_lock uuid;
  v_second_lock uuid;
  v_existing public.social_post_tips;
  v_balance bigint;
  v_tip_id uuid;
  v_clean_note text;
  v_post_total bigint;
  v_post_count integer;
BEGIN
  IF _sender_id IS NULL OR _post_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT';
  END IF;

  IF _amount NOT IN (2000, 5000, 10000, 25000) THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  IF _idempotency_key IS NULL OR char_length(btrim(_idempotency_key)) < 8 OR char_length(_idempotency_key) > 120 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;

  SELECT author_id
    INTO v_recipient_id
  FROM public.social_posts
  WHERE id = _post_id
    AND deleted_at IS NULL
    AND moderated_at IS NULL
    AND is_repost_only = false;

  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'POST_NOT_FOUND';
  END IF;

  IF v_recipient_id = _sender_id THEN
    RAISE EXCEPTION 'SELF_TIP_FORBIDDEN';
  END IF;

  IF _sender_id::text < v_recipient_id::text THEN
    v_first_lock := _sender_id;
    v_second_lock := v_recipient_id;
  ELSE
    v_first_lock := v_recipient_id;
    v_second_lock := _sender_id;
  END IF;

  PERFORM pg_advisory_xact_lock(710003, hashtext(v_first_lock::text));
  PERFORM pg_advisory_xact_lock(710003, hashtext(v_second_lock::text));

  SELECT * INTO v_existing
  FROM public.social_post_tips
  WHERE idempotency_key = btrim(_idempotency_key);

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.sender_id <> _sender_id
       OR v_existing.post_id <> _post_id
       OR v_existing.amount <> _amount THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
    END IF;

    SELECT COALESCE(SUM(amount), 0)::bigint, COUNT(*)::integer
      INTO v_post_total, v_post_count
    FROM public.social_post_tips
    WHERE post_id = _post_id;

    RETURN jsonb_build_object(
      'tip_id', v_existing.id,
      'amount', v_existing.amount,
      'recipient_id', v_existing.recipient_id,
      'sender_balance', public._ledger_balance(_sender_id),
      'post_tips_total', v_post_total,
      'post_tips_count', v_post_count,
      'duplicate', true
    );
  END IF;

  v_balance := public._ledger_balance(_sender_id);
  IF v_balance < _amount THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;

  v_clean_note := NULLIF(left(btrim(COALESCE(_note, '')), 100), '');

  INSERT INTO public.social_post_tips (
    post_id, sender_id, recipient_id, amount, note, idempotency_key
  )
  VALUES (
    _post_id, _sender_id, v_recipient_id, _amount, v_clean_note, btrim(_idempotency_key)
  )
  RETURNING id INTO v_tip_id;

  INSERT INTO public.credit_ledger (
    user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key
  )
  VALUES
    (
      _sender_id,
      'debit',
      _amount,
      'adjustment',
      v_tip_id,
      'TIP-' || left(v_tip_id::text, 8),
      COALESCE('Traktir Teras: ' || v_clean_note, 'Traktir apresiasi kiriman Teras'),
      _sender_id,
      'social_tip_debit:' || v_tip_id::text
    ),
    (
      v_recipient_id,
      'credit',
      _amount,
      'adjustment',
      v_tip_id,
      'TIP-' || left(v_tip_id::text, 8),
      COALESCE('Terima Traktir Teras: ' || v_clean_note, 'Terima traktir apresiasi kiriman Teras'),
      _sender_id,
      'social_tip_credit:' || v_tip_id::text
    );

  SELECT COALESCE(SUM(amount), 0)::bigint, COUNT(*)::integer
    INTO v_post_total, v_post_count
  FROM public.social_post_tips
  WHERE post_id = _post_id;

  RETURN jsonb_build_object(
    'tip_id', v_tip_id,
    'amount', _amount,
    'recipient_id', v_recipient_id,
    'sender_balance', v_balance - _amount,
    'post_tips_total', v_post_total,
    'post_tips_count', v_post_count,
    'duplicate', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.send_social_post_tip(uuid, uuid, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_social_post_tip(uuid, uuid, bigint, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.give_social_post_hype(
  _user_id uuid,
  _post_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_author_id uuid;
  v_week text;
  v_already boolean := false;
  v_used integer := 0;
  v_post_count integer := 0;
BEGIN
  IF _user_id IS NULL OR _post_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT';
  END IF;

  SELECT author_id
    INTO v_author_id
  FROM public.social_posts
  WHERE id = _post_id
    AND deleted_at IS NULL
    AND moderated_at IS NULL
    AND is_repost_only = false;

  IF v_author_id IS NULL THEN
    RAISE EXCEPTION 'POST_NOT_FOUND';
  END IF;

  IF v_author_id = _user_id THEN
    RAISE EXCEPTION 'SELF_HYPE_FORBIDDEN';
  END IF;

  PERFORM pg_advisory_xact_lock(710009, hashtext(_user_id::text));

  v_week := to_char(now() AT TIME ZONE 'Asia/Jakarta', 'IYYY-"W"IW');

  SELECT EXISTS (
    SELECT 1 FROM public.social_post_hypes
    WHERE post_id = _post_id AND user_id = _user_id
  ) INTO v_already;

  IF NOT v_already THEN
    SELECT COUNT(*)::integer
      INTO v_used
    FROM public.social_post_hypes
    WHERE user_id = _user_id
      AND week_key = v_week;

    IF v_used >= 3 THEN
      RAISE EXCEPTION 'WEEKLY_HYPE_LIMIT_REACHED';
    END IF;

    INSERT INTO public.social_post_hypes (post_id, user_id, week_key)
    VALUES (_post_id, _user_id, v_week)
    ON CONFLICT (post_id, user_id) DO NOTHING;
  END IF;

  SELECT COUNT(*)::integer INTO v_used
  FROM public.social_post_hypes
  WHERE user_id = _user_id AND week_key = v_week;

  SELECT COUNT(*)::integer INTO v_post_count
  FROM public.social_post_hypes
  WHERE post_id = _post_id;

  RETURN jsonb_build_object(
    'hyped', true,
    'already_hyped', v_already,
    'author_id', v_author_id,
    'post_hype_count', v_post_count,
    'week_key', v_week,
    'weekly_used', v_used,
    'weekly_remaining', GREATEST(0, 3 - v_used)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.give_social_post_hype(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.give_social_post_hype(uuid, uuid) TO service_role;

-- ============================================================================
-- 4. F-04: Tutup direct client write pada bucket Storage `avatars`
--    (unggah avatar & banner wajib via server-side Sharp/EXIF strip + governance)
-- ============================================================================
DROP POLICY IF EXISTS "avatars_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "avatars_update_own" ON storage.objects;
DROP POLICY IF EXISTS "avatars_delete_own" ON storage.objects;

DROP POLICY IF EXISTS "avatars_select_own" ON storage.objects;
CREATE POLICY "avatars_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

-- ============================================================================
-- 5. F-05: Column-level SELECT pada social_profiles, social_post_reports,
--          dan social_verification_requests (sembunyikan kolom internal Admin)
-- ============================================================================
DO $$
DECLARE
  safe_cols text;
BEGIN
  -- 5a. social_profiles (kecualikan verified_by, verification_lock_handle, verification_review_required)
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'social_profiles'
    AND column_name NOT IN ('verified_by', 'verification_lock_handle', 'verification_review_required');

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.social_profiles FROM PUBLIC, anon, authenticated;
    EXECUTE format('GRANT SELECT (%s) ON public.social_profiles TO authenticated;', safe_cols);
  END IF;

  -- 5b. social_post_reports (kecualikan reviewed_by, resolution_note, resolution_action, priority)
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'social_post_reports'
    AND column_name NOT IN ('reviewed_by', 'resolution_note', 'resolution_action', 'priority');

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.social_post_reports FROM PUBLIC, anon, authenticated;
    EXECUTE format('GRANT SELECT (%s) ON public.social_post_reports TO authenticated;', safe_cols);
  END IF;

  -- 5c. social_verification_requests (kecualikan reviewed_by)
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'social_verification_requests'
    AND column_name NOT IN ('reviewed_by');

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.social_verification_requests FROM PUBLIC, anon, authenticated;
    EXECUTE format('GRANT SELECT (%s) ON public.social_verification_requests TO authenticated;', safe_cols);
  END IF;
END $$;

DROP POLICY IF EXISTS "social_post_reports_select_own_or_admin" ON public.social_post_reports;
CREATE POLICY "social_post_reports_select_own_or_admin" ON public.social_post_reports
  FOR SELECT TO authenticated
  USING (reporter_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "social_verification_requests_select_own" ON public.social_verification_requests;
CREATE POLICY "social_verification_requests_select_own" ON public.social_verification_requests
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ============================================================================
-- 6. F-06: Perketat RLS SELECT tabel engagement/graph, social_posts, & presence RPC
-- ============================================================================
DROP POLICY IF EXISTS "social_posts_select_visible" ON public.social_posts;
CREATE POLICY "social_posts_select_visible" ON public.social_posts
  FOR SELECT TO authenticated
  USING (
    (deleted_at IS NULL AND moderated_at IS NULL)
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "social_post_likes_select_auth" ON public.social_post_likes;
CREATE POLICY "social_post_likes_select_auth" ON public.social_post_likes
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "social_post_reactions_select_auth" ON public.social_post_reactions;
CREATE POLICY "social_post_reactions_select_auth" ON public.social_post_reactions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "social_post_hypes_select_auth" ON public.social_post_hypes;
CREATE POLICY "social_post_hypes_select_auth" ON public.social_post_hypes
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "social_post_bookmarks_select_own" ON public.social_post_bookmarks;
CREATE POLICY "social_post_bookmarks_select_own" ON public.social_post_bookmarks
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "social_follows_select_auth" ON public.social_follows;
CREATE POLICY "social_follows_select_auth" ON public.social_follows
  FOR SELECT TO authenticated
  USING (
    follower_id = (SELECT auth.uid())
    OR following_id = (SELECT auth.uid())
  );

-- Gate presence RPCs terhadap social_suspend dan kill-switch social_enabled = false
CREATE OR REPLACE FUNCTION public.threads_set_online_preference(p_share boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL OR NOT EXISTS (SELECT 1 FROM public.social_profiles WHERE user_id = caller) THEN
    RAISE EXCEPTION 'Threads membership required' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.system_settings
    WHERE key = 'social_enabled'
      AND lower(trim(both '"' FROM COALESCE(value::text, ''))) IN ('false', '0')
  ) THEN
    RAISE EXCEPTION 'Social module disabled' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.social_user_sanctions
    WHERE user_id = caller
      AND sanction_type = 'social_suspend'
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Social account suspended' USING ERRCODE = '42501';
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
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN RETURN false; END IF;
  IF EXISTS (
    SELECT 1 FROM public.system_settings
    WHERE key = 'social_enabled'
      AND lower(trim(both '"' FROM COALESCE(value::text, ''))) IN ('false', '0')
  ) THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.social_user_sanctions
    WHERE user_id = caller
      AND sanction_type = 'social_suspend'
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > now())
  ) THEN
    RETURN false;
  END IF;

  UPDATE threads_presence_private.members
    SET active_until = statement_timestamp() + interval '55 seconds'
    WHERE user_id = caller AND sharing
      AND (active_until IS NULL OR active_until <= statement_timestamp() + interval '40 seconds');
  RETURN EXISTS (SELECT 1 FROM threads_presence_private.members WHERE user_id = caller AND sharing);
END;
$$;

CREATE OR REPLACE FUNCTION public.threads_online_members(p_ids uuid[])
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL OR NOT EXISTS (SELECT 1 FROM public.social_profiles WHERE user_id = caller) THEN
    RAISE EXCEPTION 'Threads membership required' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.system_settings
    WHERE key = 'social_enabled'
      AND lower(trim(both '"' FROM COALESCE(value::text, ''))) IN ('false', '0')
  ) THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.social_user_sanctions
    WHERE user_id = caller
      AND sanction_type = 'social_suspend'
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Social account suspended' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_ids), 0) > 60 THEN
    RAISE EXCEPTION 'Too many members' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
    SELECT member.user_id FROM threads_presence_private.members AS member
    WHERE member.user_id = ANY (p_ids) AND member.sharing
      AND member.active_until > statement_timestamp() + interval '16 seconds';
END;
$$;

REVOKE ALL ON FUNCTION
  public.threads_set_online_preference(boolean),
  public.threads_renew_online(),
  public.threads_online_members(uuid[])
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.threads_set_online_preference(boolean),
  public.threads_renew_online(),
  public.threads_online_members(uuid[])
TO authenticated;

-- ============================================================================
-- 7. F-07 + Story Cleanup CHECK Fix + Drop Policy Yatim + FORCE RLS (24 Tabel)
-- ============================================================================

-- 7a. Izinkan media_path = NULL pada Story yang sudah deleted_at/moderated_at
--     agar cron social-story-cleanup tidak pernah gagal error 23514.
ALTER TABLE public.social_stories
  DROP CONSTRAINT IF EXISTS social_stories_content_present;

ALTER TABLE public.social_stories
  ADD CONSTRAINT social_stories_content_present CHECK (
    deleted_at IS NOT NULL
    OR moderated_at IS NOT NULL
    OR (story_type = 'text' AND char_length(btrim(caption)) >= 1)
    OR (story_type IN ('image', 'video') AND media_path IS NOT NULL AND char_length(btrim(media_path)) >= 10)
  );

-- 7b. Hapus policy tulis yatim yang tidak lagi dipakai pasca REVOKE
DROP POLICY IF EXISTS "social_profiles_insert_own" ON public.social_profiles;
DROP POLICY IF EXISTS "social_profiles_update_own" ON public.social_profiles;
DROP POLICY IF EXISTS "social_post_reports_insert_own" ON public.social_post_reports;

-- 7c. Aktifkan FORCE ROW LEVEL SECURITY pada seluruh 24 tabel Teras & Social
DO $$
DECLARE
  tbl text;
  teras_tables text[] := ARRAY[
    'public.social_profiles',
    'public.social_posts',
    'public.social_post_likes',
    'public.social_post_bookmarks',
    'public.social_follows',
    'public.social_post_reports',
    'public.social_post_freebies',
    'public.social_post_auto_dm_deliveries',
    'public.social_post_poll_votes',
    'public.social_thread_realtime_signals',
    'threads_presence_private.members',
    'public.social_verification_requests',
    'public.social_user_sanctions',
    'public.social_moderation_rules',
    'public.social_notes',
    'public.social_post_reactions',
    'public.social_post_tips',
    'public.social_post_hypes',
    'public.social_stories',
    'public.social_story_views',
    'public.social_story_reactions',
    'public.social_story_replies',
    'public.social_story_poll_votes',
    'public.social_story_mutes'
  ];
BEGIN
  FOREACH tbl IN ARRAY teras_tables LOOP
    IF to_regclass(tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY;', tbl);
      EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY;', tbl);
    END IF;
  END LOOP;
END $$;

COMMIT;
