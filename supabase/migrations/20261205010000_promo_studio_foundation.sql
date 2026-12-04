-- ============================================================================
-- STUDIO PROMOSI EBRYSTORE - FONDASI TAHAP P1-1 (SECURITY-BY-DESIGN OWASP)
--
-- Mencakup:
--   1. 5 permission RBAC promo.* (Separation of Duties, OWASP A01:2025 / API5:2023)
--   2. Bucket storage privat `promo-assets` tanpa SVG/HTML/PHP (OWASP ASVS V5)
--   3. 13 tabel inti `promo_*` + `promo_stock_cache` dengan RLS default-deny
--   4. Trigger DB pengunci naskah pasca-approval (`A08:2025`) dan constraint
--      anti self-approval `approver_id <> author_id` (`A01:2025`)
--   5. Seed awal Brand Kit Ebrystore dan 4 template animasi P1
--
-- Rollback:
--   DROP TABLE IF EXISTS public.promo_stock_cache, public.promo_usage,
--     public.promo_approvals, public.promo_metrics_daily,
--     public.promo_post_targets, public.promo_posts, public.promo_renders,
--     public.promo_templates, public.promo_assets, public.promo_scripts,
--     public.promo_ideas, public.promo_trends, public.promo_accounts,
--     public.promo_brand_kit CASCADE;
--   DELETE FROM public.role_permissions WHERE permission_key LIKE 'promo.%';
--   DELETE FROM public.permissions WHERE key LIKE 'promo.%';
-- ============================================================================

-- 1. Seed RBAC permissions (Separation of Duties)
INSERT INTO public.permissions (key, group_name, description, is_transactional) VALUES
  ('promo.view', 'Studio Promosi', 'Melihat ruang kerja, tren, ide, aset, dan analitik Studio Promosi', false),
  ('promo.create', 'Studio Promosi', 'Membuat dan mengedit draf tren, ide, naskah, serta mengunggah aset promosi', false),
  ('promo.approve', 'Studio Promosi', 'Meninjau dan menyetujui draf promosi sebelum dijadwalkan', true),
  ('promo.publish', 'Studio Promosi', 'Menjadwalkan dan menerbitkan konten promosi ke kanal resmi', true),
  ('promo.accounts.manage', 'Studio Promosi', 'Mengelola Brand Kit, akun OAuth sosmed, batas biaya, dan kill-switch promosi', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions (role, permission_key)
SELECT 'super_admin'::app_role, p.key
FROM (VALUES
  ('promo.view'),
  ('promo.create'),
  ('promo.approve'),
  ('promo.publish'),
  ('promo.accounts.manage')
) AS p(key)
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role, permission_key)
SELECT 'admin'::app_role, p.key
FROM (VALUES
  ('promo.view'),
  ('promo.create'),
  ('promo.approve'),
  ('promo.publish')
) AS p(key)
ON CONFLICT DO NOTHING;

-- 2. Storage bucket privat khusus Studio Promosi (ASVS V5: tanpa SVG/HTML/script)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'promo-assets',
  'promo-assets',
  false,
  104857600,
  ARRAY[
    'video/mp4',
    'video/webm',
    'image/png',
    'image/jpeg',
    'image/webp',
    'audio/mpeg',
    'audio/wav',
    'audio/mp4',
    'audio/ogg'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 104857600,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Tabel 1: Brand Kit Ebrystore
CREATE TABLE IF NOT EXISTS public.promo_brand_kit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE DEFAULT 'ebrystore',
  brand_name text NOT NULL DEFAULT 'Ebrystore',
  logo_light_url text,
  logo_dark_url text,
  logo_monogram_url text,
  primary_hex text NOT NULL DEFAULT '#0F5C5C',
  accent_hex text NOT NULL DEFAULT '#14B8A6',
  surface_light_hex text NOT NULL DEFAULT '#FFFFFF',
  surface_dark_hex text NOT NULL DEFAULT '#0A0A0A',
  ink_light_hex text NOT NULL DEFAULT '#111827',
  ink_dark_hex text NOT NULL DEFAULT '#F9FAFB',
  font_display text NOT NULL DEFAULT 'Sora',
  font_body text NOT NULL DEFAULT 'Plus Jakarta Sans',
  min_caption_px integer NOT NULL DEFAULT 36 CHECK (min_caption_px BETWEEN 18 AND 120),
  tone_of_voice text NOT NULL DEFAULT 'Jelas, langsung ke manfaat produk, tanpa janji berlebihan.',
  required_terms text[] NOT NULL DEFAULT ARRAY['Ebrystore', 'Teras', 'Saldo Ebrystore'],
  forbidden_terms text[] NOT NULL DEFAULT ARRAY['dijamin lulus', 'jamin nilai A', '100% pasti lulus', 'kerjakan tugasmu'],
  cta_templates text[] NOT NULL DEFAULT ARRAY[
    'Cek detail produknya lewat tautan di bio.',
    'Tanya langsung lewat Chat Toko di Ebrystore.',
    'Checkout cepat pakai Saldo Ebrystore atau QRIS.'
  ],
  academic_disclaimer text NOT NULL DEFAULT 'Layanan pendampingan akademik berfokus pada bimbingan, formatting, review tulisan, dan referensi belajar.',
  version integer NOT NULL DEFAULT 1,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Tabel 2: Radar Tren
CREATE TABLE IF NOT EXISTS public.promo_trends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('tiktok', 'instagram', 'youtube', 'threads', 'teras', 'facebook')),
  source_url text NOT NULL,
  format_kind text NOT NULL DEFAULT 'kinetic_typography',
  hook_note text,
  audio_note text,
  duration_sec integer CHECK (duration_sec IS NULL OR duration_sec BETWEEN 3 AND 180),
  lifecycle_status text NOT NULL DEFAULT 'baru' CHECK (lifecycle_status IN ('baru', 'naik', 'puncak', 'menurun', 'kedaluwarsa')),
  relevance_score integer NOT NULL DEFAULT 70 CHECK (relevance_score BETWEEN 0 AND 100),
  risk_note text,
  category_tag text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_trends_status ON public.promo_trends (lifecycle_status, created_at DESC);

-- 5. Tabel 3: Bank Ide
CREATE TABLE IF NOT EXISTS public.promo_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  hook text NOT NULL,
  angle_summary text,
  pillar text NOT NULL CHECK (pillar IN ('edukasi', 'demo', 'testimoni', 'balik_layar', 'promo', 'hiburan')),
  target_format text NOT NULL CHECK (target_format IN ('reels', 'shorts', 'carousel', 'story', 'teras')),
  status text NOT NULL DEFAULT 'mentah' CHECK (status IN ('mentah', 'disetujui', 'produksi', 'terbit', 'arsip')),
  impact_score integer NOT NULL DEFAULT 3 CHECK (impact_score BETWEEN 1 AND 5),
  effort_score integer NOT NULL DEFAULT 2 CHECK (effort_score BETWEEN 1 AND 5),
  audience_tag text,
  product_id uuid,
  trend_id uuid REFERENCES public.promo_trends(id) ON DELETE SET NULL,
  source_citation text NOT NULL,
  is_ai_assisted boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_ideas_status ON public.promo_ideas (status, created_at DESC);

-- 6. Tabel 4: Naskah & Caption (terkunci pasca-approval via trigger DB, A08:2025)
CREATE TABLE IF NOT EXISTS public.promo_scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid REFERENCES public.promo_ideas(id) ON DELETE SET NULL,
  title text NOT NULL,
  scenes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  captions_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  hashtags text[] NOT NULL DEFAULT ARRAY[]::text[],
  estimated_duration_sec integer NOT NULL DEFAULT 20 CHECK (estimated_duration_sec BETWEEN 3 AND 180),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'approved', 'archived')),
  version integer NOT NULL DEFAULT 1,
  locked_at timestamptz,
  author_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.promo_scripts_guard_approved()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'approved' AND NEW.status <> 'archived' THEN
    IF NEW.scenes_json IS DISTINCT FROM OLD.scenes_json
       OR NEW.captions_json IS DISTINCT FROM OLD.captions_json
       OR NEW.title IS DISTINCT FROM OLD.title THEN
      RAISE EXCEPTION 'PROMO_SCRIPT_LOCKED_AFTER_APPROVAL';
    END IF;
  END IF;
  IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN
    NEW.locked_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_promo_scripts_guard_approved ON public.promo_scripts;
CREATE TRIGGER trg_promo_scripts_guard_approved
  BEFORE UPDATE ON public.promo_scripts
  FOR EACH ROW EXECUTE FUNCTION public.promo_scripts_guard_approved();

-- 7. Tabel 5: Pustaka Media & Stok Video (storage privat + lisensi wajib, ASVS V5)
CREATE TABLE IF NOT EXISTS public.promo_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  asset_kind text NOT NULL CHECK (asset_kind IN ('video', 'image', 'audio')),
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 104857600),
  sha256_hash text NOT NULL,
  width integer,
  height integer,
  duration_sec numeric(8,2),
  orientation text NOT NULL DEFAULT 'vertical' CHECK (orientation IN ('vertical', 'square', 'portrait', 'landscape', 'audio')),
  source_provider text NOT NULL CHECK (source_provider IN ('upload', 'pexels', 'pixabay', 'catalog', 'veo', 'imagen', 'cml')),
  source_external_id text,
  source_url text,
  creator_attribution text,
  license_type text NOT NULL,
  license_status text NOT NULL DEFAULT 'cleared' CHECK (license_status IN ('cleared', 'needs_review', 'restricted')),
  is_ai_generated boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_assets_kind ON public.promo_assets (asset_kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_promo_assets_sha256 ON public.promo_assets (sha256_hash);

-- 8. Tabel 6: Template Animasi Terdaftar (allowlist kode, tanpa eval)
CREATE TABLE IF NOT EXISTS public.promo_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL,
  aspect_ratio text NOT NULL DEFAULT '9:16',
  default_duration_sec integer NOT NULL DEFAULT 20,
  schema_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Tabel 7: Antrean Render Video
CREATE TABLE IF NOT EXISTS public.promo_renders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid REFERENCES public.promo_templates(id) ON DELETE SET NULL,
  script_id uuid REFERENCES public.promo_scripts(id) ON DELETE SET NULL,
  props_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'rendering', 'completed', 'failed', 'cancelled')),
  output_asset_id uuid REFERENCES public.promo_assets(id) ON DELETE SET NULL,
  error_code text,
  duration_ms integer,
  cost_usd numeric(10,4) NOT NULL DEFAULT 0,
  requested_by uuid NOT NULL,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Tabel 8: Akun Terhubung OAuth (token ciphertext terenkripsi AES-256-GCM fail-closed)
CREATE TABLE IF NOT EXISTS public.promo_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL CHECK (platform IN ('teras', 'facebook_page', 'instagram', 'youtube', 'tiktok', 'threads', 'x')),
  account_label text NOT NULL,
  external_account_id text NOT NULL,
  scopes text[] NOT NULL DEFAULT ARRAY[]::text[],
  access_token_ciphertext text,
  refresh_token_ciphertext text,
  token_key_version text NOT NULL DEFAULT 'k1',
  token_expires_at timestamptz,
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('active', 'expiring', 'revoked', 'disconnected', 'error')),
  is_sandbox boolean NOT NULL DEFAULT false,
  daily_limit_override integer CHECK (daily_limit_override IS NULL OR daily_limit_override BETWEEN 1 AND 50),
  connected_by uuid NOT NULL,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform, external_account_id)
);

-- 11. Tabel 9: Konten Publikasi
CREATE TABLE IF NOT EXISTS public.promo_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid REFERENCES public.promo_ideas(id) ON DELETE SET NULL,
  script_id uuid REFERENCES public.promo_scripts(id) ON DELETE SET NULL,
  asset_id uuid REFERENCES public.promo_assets(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  title text NOT NULL,
  utm_content text,
  target_path text,
  is_ai_labeled boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'approved', 'scheduled', 'published', 'paused', 'archived')),
  author_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 12. Tabel 10: Target Publikasi per Kanal (idempotency_key wajib, A08:2025)
CREATE TABLE IF NOT EXISTS public.promo_post_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.promo_posts(id) ON DELETE CASCADE,
  account_id uuid REFERENCES public.promo_accounts(id) ON DELETE SET NULL,
  platform text NOT NULL CHECK (platform IN ('teras', 'facebook_page', 'instagram', 'youtube', 'tiktok', 'threads', 'x')),
  caption text NOT NULL DEFAULT '',
  first_comment text,
  scheduled_for timestamptz,
  published_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'publishing', 'published', 'failed', 'cancelled')),
  idempotency_key text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  external_post_id text,
  permalink text,
  sanitized_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, platform, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_promo_post_targets_schedule ON public.promo_post_targets (status, scheduled_for);

-- 13. Tabel 11: Metrik Harian Agregat
CREATE TABLE IF NOT EXISTS public.promo_metrics_daily (
  id bigserial PRIMARY KEY,
  target_id uuid NOT NULL REFERENCES public.promo_post_targets(id) ON DELETE CASCADE,
  metric_day date NOT NULL,
  views integer NOT NULL DEFAULT 0 CHECK (views >= 0),
  likes integer NOT NULL DEFAULT 0 CHECK (likes >= 0),
  comments integer NOT NULL DEFAULT 0 CHECK (comments >= 0),
  shares integer NOT NULL DEFAULT 0 CHECK (shares >= 0),
  saves integer NOT NULL DEFAULT 0 CHECK (saves >= 0),
  utm_clicks integer NOT NULL DEFAULT 0 CHECK (utm_clicks >= 0),
  attributed_orders integer NOT NULL DEFAULT 0 CHECK (attributed_orders >= 0),
  attributed_revenue bigint NOT NULL DEFAULT 0 CHECK (attributed_revenue >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (target_id, metric_day)
);

-- 14. Tabel 12: Riwayat Persetujuan (Append-only & anti self-approval, A01:2025 / A09:2025)
CREATE TABLE IF NOT EXISTS public.promo_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('script', 'post')),
  entity_id uuid NOT NULL,
  author_id uuid NOT NULL,
  approver_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved', 'changes_requested', 'rejected')),
  note text,
  checklist_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promo_approvals_no_self_approve CHECK (approver_id <> author_id)
);

-- 15. Tabel 13: Pemakaian AI, Render & Storage (hard budget cap, LLM10:2025 / API4:2023)
CREATE TABLE IF NOT EXISTS public.promo_usage (
  id bigserial PRIMARY KEY,
  usage_month text NOT NULL,
  category text NOT NULL CHECK (category IN ('ai_text', 'ai_video', 'ai_image', 'render', 'storage', 'x_post')),
  actor_user_id uuid NOT NULL,
  units integer NOT NULL DEFAULT 1 CHECK (units >= 0),
  cost_usd numeric(10,4) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  provider text,
  model_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_usage_month ON public.promo_usage (usage_month, category);

-- 16. Tabel Pendukung: Cache Pencarian Stok Video 24 Jam (Kepatuhan Pixabay + anti-burst)
CREATE TABLE IF NOT EXISTS public.promo_stock_cache (
  cache_key text PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('pexels', 'pixabay')),
  query_text text NOT NULL,
  orientation text NOT NULL,
  results_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 17. Trigger updated_at otomatis
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'promo_brand_kit', 'promo_trends', 'promo_ideas', 'promo_scripts',
    'promo_assets', 'promo_templates', 'promo_renders', 'promo_accounts',
    'promo_posts', 'promo_post_targets'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_set_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER %I_set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 18. RLS Default-Deny di SELURUH tabel Studio Promosi (A01:2025 / API1:2023 / API3:2023)
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'promo_brand_kit', 'promo_trends', 'promo_ideas', 'promo_scripts',
    'promo_assets', 'promo_templates', 'promo_renders', 'promo_accounts',
    'promo_posts', 'promo_post_targets', 'promo_metrics_daily',
    'promo_approvals', 'promo_usage', 'promo_stock_cache'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated;', tbl);
    EXECUTE format('GRANT ALL ON public.%I TO service_role;', tbl);
  END LOOP;
END $$;

-- Kebijakan SELECT terbatas hanya pada tabel non-rahasia untuk staf berizin `promo.view`.
-- `promo_accounts` sengaja TIDAK diberikan SELECT ke authenticated (hanya service_role via DTO aman).
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'promo_brand_kit', 'promo_trends', 'promo_ideas', 'promo_scripts',
    'promo_assets', 'promo_templates', 'promo_renders',
    'promo_posts', 'promo_post_targets', 'promo_metrics_daily',
    'promo_approvals', 'promo_usage'
  ]
  LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_select_promo_staff ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_select_promo_staff ON public.%I FOR SELECT TO authenticated USING (public.has_permission(auth.uid(), ''promo.view''));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 19. Seed awal Brand Kit Ebrystore & 4 Template Animasi P1
INSERT INTO public.promo_brand_kit (slug, brand_name)
VALUES ('ebrystore', 'Ebrystore')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.promo_templates (slug, name, category, aspect_ratio, default_duration_sec, schema_json)
VALUES
  ('kinetic-typography-9x16', 'Kinetic Typography 9:16', 'kinetic_typography', '9:16', 18, '{"fields":["hook","points","cta","price"]}'::jsonb),
  ('mockup-25d-product', 'Mockup Produk 2.5D', 'mockup_25d', '9:16', 22, '{"fields":["productName","screenshotAssetId","highlights","cta"]}'::jsonb),
  ('promo-price-countdown', 'Harga & Hitung Mundur Promo', 'promo_countdown', '9:16', 15, '{"fields":["productName","originalPrice","promoPrice","deadlineLabel","cta"]}'::jsonb),
  ('social-proof-testimonial', 'Testimoni Pembeli Bergerak', 'testimonial', '9:16', 16, '{"fields":["quote","rating","productName","cta"]}'::jsonb)
ON CONFLICT (slug) DO NOTHING;
