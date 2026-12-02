-- ============================================================================
-- Social Media (Teras & Klip) Super Admin Governance & Blue-Check Verification
-- ============================================================================
-- Additive, idempotent migration:
--   1. Verification badges & anti-self-verification DB triggers on social_profiles
--   2. social_verification_requests queue (strict RLS, single active request)
--   3. Moderation workflow columns & priority index on social_post_reports
--   4. Moderation metadata & official pin columns on social_posts
--   5. social_user_sanctions (service_role only)
--   6. social_moderation_rules (blocked_domain, blocked_keyword, reserved_handle)
--   7. Extend admin_badge_reads & mark_admin_badge_seen with 'socialReports'
-- ============================================================================

-- 1. Extend social_profiles with Super Admin verification & badge fields
ALTER TABLE public.social_profiles
  ADD COLUMN IF NOT EXISTS verification_tier text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS verification_label text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verification_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_lock_handle boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verification_review_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS custom_badges text[] NOT NULL DEFAULT '{}'::text[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_profiles_verification_tier_check'
      AND conrelid = 'public.social_profiles'::regclass
  ) THEN
    ALTER TABLE public.social_profiles
      ADD CONSTRAINT social_profiles_verification_tier_check
      CHECK (verification_tier IN ('none', 'verified_blue', 'official_brand', 'ebrystore_official'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_profiles_verification_label_check'
      AND conrelid = 'public.social_profiles'::regclass
  ) THEN
    ALTER TABLE public.social_profiles
      ADD CONSTRAINT social_profiles_verification_label_check
      CHECK (verification_label IS NULL OR char_length(btrim(verification_label)) <= 60);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_profiles_custom_badges_check'
      AND conrelid = 'public.social_profiles'::regclass
  ) THEN
    ALTER TABLE public.social_profiles
      ADD CONSTRAINT social_profiles_custom_badges_check
      CHECK (
        cardinality(custom_badges) <= 3
        AND custom_badges <@ ARRAY['top_creator', 'verified_mentor', 'early_adopter']::text[]
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_social_profiles_verified
  ON public.social_profiles (verification_tier, verified_at DESC)
  WHERE verification_tier <> 'none';

CREATE INDEX IF NOT EXISTS idx_social_profiles_review_required
  ON public.social_profiles (updated_at DESC)
  WHERE verification_review_required = true;

-- Hardened trigger: prevent authenticated clients from forging counters OR verification badges
CREATE OR REPLACE FUNCTION public.social_protect_profile_counters()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.followers_count := 0;
      NEW.following_count := 0;
      NEW.verification_tier := 'none';
      NEW.verification_label := NULL;
      NEW.verified_at := NULL;
      NEW.verified_by := NULL;
      NEW.verification_expires_at := NULL;
      NEW.verification_lock_handle := false;
      NEW.verification_review_required := false;
      NEW.custom_badges := '{}'::text[];
    ELSE
      NEW.followers_count := OLD.followers_count;
      NEW.following_count := OLD.following_count;
      NEW.verification_tier := OLD.verification_tier;
      NEW.verification_label := OLD.verification_label;
      NEW.verified_at := OLD.verified_at;
      NEW.verified_by := OLD.verified_by;
      NEW.verification_expires_at := OLD.verification_expires_at;
      NEW.verification_lock_handle := OLD.verification_lock_handle;
      NEW.verification_review_required := OLD.verification_review_required;
      NEW.custom_badges := OLD.custom_badges;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_social_profiles_protect_counters ON public.social_profiles;
CREATE TRIGGER trg_social_profiles_protect_counters
  BEFORE INSERT OR UPDATE ON public.social_profiles
  FOR EACH ROW EXECUTE FUNCTION public.social_protect_profile_counters();

-- Harden search_path on existing post counter trigger too
CREATE OR REPLACE FUNCTION public.social_protect_post_counters()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    NEW.likes_count := OLD.likes_count;
    NEW.replies_count := OLD.replies_count;
    NEW.reposts_count := OLD.reposts_count;
    NEW.quotes_count := OLD.quotes_count;
    NEW.bookmarks_count := OLD.bookmarks_count;
    NEW.views_count := OLD.views_count;
    NEW.auto_dm_count := OLD.auto_dm_count;
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Verification request queue (Blue Check & Official Brand applications)
CREATE TABLE IF NOT EXISTS public.social_verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_tier text NOT NULL DEFAULT 'verified_blue'
    CHECK (requested_tier IN ('verified_blue', 'official_brand')),
  category text NOT NULL
    CHECK (category IN ('creator', 'seller_brand', 'educator', 'public_figure')),
  evidence_url text NOT NULL
    CHECK (evidence_url ~ '^https?://' AND char_length(evidence_url) <= 500),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'info_requested', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text CHECK (review_note IS NULL OR char_length(review_note) <= 500),
  cooldown_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_social_verification_one_active
  ON public.social_verification_requests (user_id)
  WHERE status IN ('pending', 'info_requested');

CREATE INDEX IF NOT EXISTS idx_social_verification_queue
  ON public.social_verification_requests (status, created_at ASC)
  WHERE status IN ('pending', 'info_requested');

CREATE INDEX IF NOT EXISTS idx_social_verification_user_history
  ON public.social_verification_requests (user_id, created_at DESC);

ALTER TABLE public.social_verification_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_verification_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.social_verification_requests TO authenticated;
GRANT ALL ON TABLE public.social_verification_requests TO service_role;

DROP POLICY IF EXISTS social_verification_requests_select_own ON public.social_verification_requests;
CREATE POLICY social_verification_requests_select_own
  ON public.social_verification_requests
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 3. Extend social_post_reports with moderation workflow & SLA priority
ALTER TABLE public.social_post_reports
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS priority smallint NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolution_action text,
  ADD COLUMN IF NOT EXISTS resolution_note text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_post_reports_status_check'
      AND conrelid = 'public.social_post_reports'::regclass
  ) THEN
    ALTER TABLE public.social_post_reports
      ADD CONSTRAINT social_post_reports_status_check
      CHECK (status IN ('open', 'reviewing', 'resolved_removed', 'resolved_dismissed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_post_reports_priority_check'
      AND conrelid = 'public.social_post_reports'::regclass
  ) THEN
    ALTER TABLE public.social_post_reports
      ADD CONSTRAINT social_post_reports_priority_check
      CHECK (priority BETWEEN 1 AND 3);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_post_reports_resolution_action_check'
      AND conrelid = 'public.social_post_reports'::regclass
  ) THEN
    ALTER TABLE public.social_post_reports
      ADD CONSTRAINT social_post_reports_resolution_action_check
      CHECK (
        resolution_action IS NULL
        OR resolution_action IN ('dismiss', 'remove_post', 'remove_and_sanction', 'restore_post')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_post_reports_resolution_note_check'
      AND conrelid = 'public.social_post_reports'::regclass
  ) THEN
    ALTER TABLE public.social_post_reports
      ADD CONSTRAINT social_post_reports_resolution_note_check
      CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 500);
  END IF;
END $$;

-- Assign baseline triage priority for existing open reports
UPDATE public.social_post_reports
SET priority = CASE
  WHEN reason IN ('scam', 'harassment') THEN 3
  WHEN reason = 'inappropriate' THEN 2
  ELSE 1
END
WHERE status = 'open' AND priority = 2 AND reason IN ('scam', 'harassment', 'spam', 'other');

CREATE INDEX IF NOT EXISTS idx_social_post_reports_open_queue
  ON public.social_post_reports (priority DESC, created_at ASC)
  WHERE status IN ('open', 'reviewing');

CREATE INDEX IF NOT EXISTS idx_social_post_reports_post_status
  ON public.social_post_reports (post_id, status);

-- 4. Extend social_posts with moderation metadata & official pin support
ALTER TABLE public.social_posts
  ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz,
  ADD COLUMN IF NOT EXISTS moderation_reason text,
  ADD COLUMN IF NOT EXISTS is_official_notice boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pinned_until timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_posts_moderation_reason_check'
      AND conrelid = 'public.social_posts'::regclass
  ) THEN
    ALTER TABLE public.social_posts
      ADD CONSTRAINT social_posts_moderation_reason_check
      CHECK (moderation_reason IS NULL OR char_length(moderation_reason) <= 300);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_social_posts_pinned_active
  ON public.social_posts (created_at DESC)
  WHERE is_pinned = true AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_social_posts_video_url
  ON public.social_posts (video_url)
  WHERE video_url IS NOT NULL;

-- 5. Granular social-only user sanctions (service_role only)
CREATE TABLE IF NOT EXISTS public.social_user_sanctions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sanction_type text NOT NULL
    CHECK (sanction_type IN ('warning', 'mute_post', 'ban_reel', 'ban_autodm', 'ban_freebie', 'social_suspend')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 4 AND 500),
  issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoke_reason text CHECK (revoke_reason IS NULL OR char_length(revoke_reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_social_user_sanctions_active
  ON public.social_user_sanctions (user_id, sanction_type, created_at DESC)
  WHERE revoked_at IS NULL;

ALTER TABLE public.social_user_sanctions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_user_sanctions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.social_user_sanctions TO service_role;

-- 6. Dynamic moderation rules (blocked_domain, blocked_keyword, reserved_handle)
CREATE TABLE IF NOT EXISTS public.social_moderation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_type text NOT NULL
    CHECK (rule_type IN ('blocked_domain', 'blocked_keyword', 'reserved_handle')),
  pattern text NOT NULL CHECK (char_length(btrim(pattern)) BETWEEN 2 AND 120),
  action text NOT NULL DEFAULT 'block' CHECK (action IN ('block', 'flag')),
  is_active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 240),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_social_moderation_rules_type_pattern
  ON public.social_moderation_rules (rule_type, lower(pattern));

CREATE INDEX IF NOT EXISTS idx_social_moderation_rules_active
  ON public.social_moderation_rules (rule_type)
  WHERE is_active = true;

ALTER TABLE public.social_moderation_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_moderation_rules FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.social_moderation_rules TO service_role;

-- Seed baseline reserved handles against impersonation (idempotent)
INSERT INTO public.social_moderation_rules (rule_type, pattern, action, note)
VALUES
  ('reserved_handle', 'admin', 'block', 'Handle sistem terproteksi anti-peniruan'),
  ('reserved_handle', 'superadmin', 'block', 'Handle sistem terproteksi anti-peniruan'),
  ('reserved_handle', 'ebrystore', 'block', 'Handle resmi platform Ebrystore'),
  ('reserved_handle', 'official', 'block', 'Handle resmi terproteksi'),
  ('reserved_handle', 'support', 'block', 'Handle layanan bantuan terproteksi'),
  ('reserved_handle', 'moderator', 'block', 'Handle moderasi terproteksi'),
  ('reserved_handle', 'cs_ebrystore', 'block', 'Handle customer service resmi')
ON CONFLICT (rule_type, lower(pattern)) DO NOTHING;

-- 7. Extend admin_badge_reads & mark_admin_badge_seen RPC with 'socialReports'
DO $$
DECLARE
  v_con text;
BEGIN
  SELECT conname INTO v_con
  FROM pg_constraint
  WHERE conrelid = 'public.admin_badge_reads'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%badge_key%';
  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.admin_badge_reads DROP CONSTRAINT %I', v_con);
  END IF;
  ALTER TABLE public.admin_badge_reads
    ADD CONSTRAINT admin_badge_reads_badge_key_check
    CHECK (
      badge_key IN (
        'sellers',
        'productModeration',
        'serviceModeration',
        'orders',
        'chats',
        'payments',
        'topups',
        'refunds',
        'payouts',
        'tasks',
        'fulfillment',
        'po',
        'security',
        'socialReports'
      )
    );
END $$;

CREATE OR REPLACE FUNCTION public.mark_admin_badge_seen(_badge_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_seen_at timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT (
    public.has_permission(v_user, 'admin.dashboard.view')
    OR public.is_super_admin(v_user)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF _badge_key = 'socialReports' AND NOT public.is_super_admin(v_user) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF _badge_key IS NULL OR _badge_key NOT IN (
    'sellers',
    'productModeration',
    'serviceModeration',
    'orders',
    'chats',
    'payments',
    'topups',
    'refunds',
    'payouts',
    'tasks',
    'fulfillment',
    'po',
    'security',
    'socialReports'
  ) THEN
    RAISE EXCEPTION 'INVALID_BADGE_KEY';
  END IF;

  INSERT INTO public.admin_badge_reads (user_id, badge_key, seen_at)
  VALUES (v_user, _badge_key, now())
  ON CONFLICT (user_id, badge_key) DO UPDATE
    SET seen_at = GREATEST(public.admin_badge_reads.seen_at, now())
  RETURNING seen_at INTO v_seen_at;

  RETURN jsonb_build_object(
    'ok', true,
    'badge_key', _badge_key,
    'seen_at', v_seen_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_admin_badge_seen(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_admin_badge_seen(text) TO authenticated;
