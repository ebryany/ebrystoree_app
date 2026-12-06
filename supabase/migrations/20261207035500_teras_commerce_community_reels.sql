-- ============================================================================
-- Teras Paket 3 & 4 Migration (Financial-Grade Zero-Trust + Least Privilege)
-- 1. `public.social_post_tips` + atomic deadlock-free `send_social_post_tip` RPC
--    - Uses `credit_ledger` (source_type = 'adjustment', reference = 'TIP-...')
--      so zero ACCESS EXCLUSIVE lock on `credit_ledger` and 100% compatible with
--      existing `/dashboard/saldo` ledger UI.
--    - Acquires sorted `pg_advisory_xact_lock(710003, hashtext(uid::text))`
--      matching `apply_credit_to_order` to guarantee zero race/double-spend.
-- 2. `public.social_post_hypes` + atomic weekly-quota `give_social_post_hype` RPC
-- 3. Expand `social_posts_interactive_payload_check` to 8192 bytes for hotspots/bounty
-- 100% additive & idempotent. Zero destructive changes.
-- ============================================================================

-- 1. Traktir Saldo Ebrystore 1-Ketuk (`public.social_post_tips`)
CREATE TABLE IF NOT EXISTS public.social_post_tips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.social_posts(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount bigint NOT NULL CHECK (amount IN (2000, 5000, 10000, 25000)),
  note text CHECK (note IS NULL OR char_length(btrim(note)) <= 100),
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT social_post_tips_no_self_tip CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_social_post_tips_post
  ON public.social_post_tips (post_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_post_tips_sender
  ON public.social_post_tips (sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_post_tips_recipient
  ON public.social_post_tips (recipient_id, created_at DESC);

ALTER TABLE public.social_post_tips ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.social_post_tips FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.social_post_tips TO authenticated;
GRANT ALL ON public.social_post_tips TO service_role;

DROP POLICY IF EXISTS "social_post_tips_select_auth" ON public.social_post_tips;
CREATE POLICY "social_post_tips_select_auth" ON public.social_post_tips
  FOR SELECT TO authenticated
  USING (true);

-- Atomic, idempotent, deadlock-free Saldo tip RPC (service_role ONLY!)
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
SET search_path = public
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
    AND is_repost_only = false;

  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'POST_NOT_FOUND';
  END IF;

  IF v_recipient_id = _sender_id THEN
    RAISE EXCEPTION 'SELF_TIP_FORBIDDEN';
  END IF;

  -- Deterministic sorted advisory lock in namespace 710003 (same as apply_credit_to_order)
  IF _sender_id::text < v_recipient_id::text THEN
    v_first_lock := _sender_id;
    v_second_lock := v_recipient_id;
  ELSE
    v_first_lock := v_recipient_id;
    v_second_lock := _sender_id;
  END IF;

  PERFORM pg_advisory_xact_lock(710003, hashtext(v_first_lock::text));
  PERFORM pg_advisory_xact_lock(710003, hashtext(v_second_lock::text));

  -- Idempotency check
  SELECT * INTO v_existing
  FROM public.social_post_tips
  WHERE idempotency_key = btrim(_idempotency_key);

  IF v_existing.id IS NOT NULL THEN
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

  -- Balanced double-entry debit & credit on immutable credit_ledger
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

-- 2. Weekly Hype System (`public.social_post_hypes` - max 3 hypes per user per ISO week WIB)
CREATE TABLE IF NOT EXISTS public.social_post_hypes (
  post_id uuid NOT NULL REFERENCES public.social_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_key text NOT NULL CHECK (week_key ~ '^[0-9]{4}-W[0-9]{2}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_social_post_hypes_week_user
  ON public.social_post_hypes (user_id, week_key);

CREATE INDEX IF NOT EXISTS idx_social_post_hypes_week_post
  ON public.social_post_hypes (week_key, post_id);

ALTER TABLE public.social_post_hypes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.social_post_hypes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.social_post_hypes TO authenticated;
GRANT ALL ON public.social_post_hypes TO service_role;

DROP POLICY IF EXISTS "social_post_hypes_select_auth" ON public.social_post_hypes;
CREATE POLICY "social_post_hypes_select_auth" ON public.social_post_hypes
  FOR SELECT TO authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.give_social_post_hype(
  _user_id uuid,
  _post_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

-- 3. Expand `social_posts_interactive_payload_check` max size to 8192 bytes for hotspots + bounty
ALTER TABLE public.social_posts
  DROP CONSTRAINT IF EXISTS social_posts_interactive_payload_check;

ALTER TABLE public.social_posts
  ADD CONSTRAINT social_posts_interactive_payload_check
  CHECK (
    interactive_payload IS NULL OR (
      jsonb_typeof(interactive_payload) = 'object'
      AND octet_length(interactive_payload::text) <= 8192
    )
  ) NOT VALID;

ALTER TABLE public.social_posts
  VALIDATE CONSTRAINT social_posts_interactive_payload_check;
