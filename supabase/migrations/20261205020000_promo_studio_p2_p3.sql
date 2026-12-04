-- ============================================================================
-- STUDIO PROMOSI EBRYSTORE - EKSPANSI LENGKAP P1-2, P1-3, P2 & P3 (400 FITUR)
--
-- Mencakup:
--   1. `promo_moments` (Kalender Momen Indonesia & Akademik + seed 12 momen)
--   2. `promo_editor_projects` (Proyek Editor Video dengan optimistic lock)
--   3. `promo_audio_meta` (Pustaka Audio, TikTok CML ID, BPM, loudness, lisensi)
--   4. `promo_comments` (Inbox Komentar terpadu lintas kanal + tag & eskalasi CS)
--   5. `promo_settings` (Pengaturan operasional, budget AI, kill-switch, SOP, target)
--   6. `promo_shortlinks` (Tautan pendek ber-UTM internal-only + afiliasi kreator)
--   7. `promo_idea_comments` & `promo_trend_votes` (Kolaborasi tim & voting tren)
--   8. Seed 8 template animasi P2/P3 tambahan (total 12 template) + default settings
--   9. RLS default-deny di seluruh tabel baru (keamanan OWASP tetap berjalan di layer DB)
-- ============================================================================

-- 1. Kalender Momen Indonesia & Akademik
CREATE TABLE IF NOT EXISTS public.promo_moments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL CHECK (category IN ('nasional', 'belanja', 'akademik', 'musiman', 'internal')),
  start_date date NOT NULL,
  end_date date,
  prep_days_before integer NOT NULL DEFAULT 14 CHECK (prep_days_before BETWEEN 1 AND 90),
  suggested_pillar text NOT NULL DEFAULT 'promo' CHECK (suggested_pillar IN ('edukasi', 'demo', 'testimoni', 'balik_layar', 'promo', 'hiburan')),
  angle_note text,
  is_recurring boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (title, start_date)
);
CREATE INDEX IF NOT EXISTS idx_promo_moments_date ON public.promo_moments (start_date ASC);

-- 2. Proyek Editor Video (optimistic locking lewat `version` + batas spesifikasi)
CREATE TABLE IF NOT EXISTS public.promo_editor_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  script_id uuid REFERENCES public.promo_scripts(id) ON DELETE SET NULL,
  source_asset_id uuid REFERENCES public.promo_assets(id) ON DELETE SET NULL,
  aspect_ratio text NOT NULL DEFAULT '9:16' CHECK (aspect_ratio IN ('9:16', '1:1', '4:5', '16:9')),
  trim_start_sec numeric(8,2) NOT NULL DEFAULT 0 CHECK (trim_start_sec >= 0),
  trim_end_sec numeric(8,2) NOT NULL DEFAULT 20 CHECK (trim_end_sec > 0 AND trim_end_sec <= 180),
  playback_speed numeric(4,2) NOT NULL DEFAULT 1.0 CHECK (playback_speed BETWEEN 0.5 AND 2.0),
  transition_kind text NOT NULL DEFAULT 'cut' CHECK (transition_kind IN ('cut', 'fade', 'slide')),
  brightness integer NOT NULL DEFAULT 100 CHECK (brightness BETWEEN 50 AND 150),
  contrast integer NOT NULL DEFAULT 100 CHECK (contrast BETWEEN 50 AND 150),
  bg_blur_horizontal boolean NOT NULL DEFAULT false,
  normalize_lufs boolean NOT NULL DEFAULT true,
  auto_duck_music boolean NOT NULL DEFAULT true,
  watermark_enabled boolean NOT NULL DEFAULT true,
  intro_outro_enabled boolean NOT NULL DEFAULT false,
  is_ai_generated boolean NOT NULL DEFAULT false,
  subtitles_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  layers_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  locked_by uuid,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_editor_projects_updated ON public.promo_editor_projects (updated_at DESC);

-- 3. Metadata Audio & Musik Komersial (termasuk pelacak ID TikTok CML)
CREATE TABLE IF NOT EXISTS public.promo_audio_meta (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid REFERENCES public.promo_assets(id) ON DELETE CASCADE,
  title text NOT NULL,
  source_kind text NOT NULL DEFAULT 'upload' CHECK (source_kind IN ('upload', 'cml', 'sfx', 'tts', 'ai_music')),
  tiktok_cml_id text,
  license_tier text NOT NULL DEFAULT 'business_safe' CHECK (license_tier IN ('business_safe', 'personal_only', 'unknown')),
  license_proof text NOT NULL,
  mood text,
  bpm integer CHECK (bpm IS NULL OR bpm BETWEEN 40 AND 240),
  duration_sec integer CHECK (duration_sec IS NULL OR duration_sec BETWEEN 1 AND 600),
  beat_markers_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  lufs_normalized boolean NOT NULL DEFAULT false,
  mute_if_unlicensed boolean NOT NULL DEFAULT true,
  is_favorite boolean NOT NULL DEFAULT false,
  is_ai_generated boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_audio_meta_tier ON public.promo_audio_meta (license_tier, created_at DESC);

-- 4. Inbox Komentar Terpadu (plain text murni, wajib tinjauan manusia)
CREATE TABLE IF NOT EXISTS public.promo_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL CHECK (platform IN ('teras', 'instagram', 'facebook_page', 'youtube', 'threads', 'tiktok', 'google_business')),
  post_id uuid REFERENCES public.promo_posts(id) ON DELETE SET NULL,
  external_comment_id text,
  author_handle text NOT NULL,
  body_text text NOT NULL,
  tag text NOT NULL DEFAULT 'pertanyaan' CHECK (tag IN ('pertanyaan', 'keluhan', 'minat_beli', 'spam', 'sebutan')),
  sentiment text NOT NULL DEFAULT 'netral' CHECK (sentiment IN ('positif', 'netral', 'negatif')),
  status text NOT NULL DEFAULT 'baru' CHECK (status IN ('baru', 'ditugaskan', 'dibalas', 'selesai', 'disembunyikan', 'eskalasi_cs')),
  is_pinned boolean NOT NULL DEFAULT false,
  assigned_to uuid,
  reply_draft text,
  reply_sent_text text,
  replied_by uuid,
  replied_at timestamptz,
  forwarded_inquiry_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_comments_status ON public.promo_comments (status, tag, created_at DESC);

-- 5. Pengaturan Operasional Studio Promosi (termasuk Kill-Switch, Budget Cap, SOP, Target Mingguan)
CREATE TABLE IF NOT EXISTS public.promo_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE DEFAULT 'ebrystore',
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  default_language text NOT NULL DEFAULT 'id',
  default_channels text[] NOT NULL DEFAULT ARRAY['teras', 'youtube', 'facebook_page'],
  monthly_ai_budget_usd numeric(10,2) NOT NULL DEFAULT 25.00 CHECK (monthly_ai_budget_usd >= 0 AND monthly_ai_budget_usd <= 5000),
  daily_ai_limit_per_user integer NOT NULL DEFAULT 40 CHECK (daily_ai_limit_per_user BETWEEN 1 AND 500),
  daily_post_limit_per_account integer NOT NULL DEFAULT 5 CHECK (daily_post_limit_per_account BETWEEN 1 AND 50),
  min_post_gap_minutes integer NOT NULL DEFAULT 120 CHECK (min_post_gap_minutes BETWEEN 10 AND 1440),
  publish_kill_switch boolean NOT NULL DEFAULT false,
  retention_days integer NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 7 AND 365),
  require_two_person_approval boolean NOT NULL DEFAULT true,
  content_policy_text text NOT NULL DEFAULT 'Seluruh konten promosi Ebrystore wajib faktual terhadap harga katalog, menyertakan lisensi audio/aset, menandai aset AI realistis, serta memposisikan layanan akademik sebagai bimbingan, formatting, review, dan referensi belajar.',
  sop_text text NOT NULL DEFAULT '1. Tangkap tren valid atau pilih produk prioritas katalog. 2. Tulis naskah & periksa klaim terlarang. 3. Pilih template animasi 9:16 sesuai Brand Kit. 4. Ajukan persetujuan (2-orang). 5. Jadwalkan dalam WIB dengan tautan UTM otomatis.',
  pinned_notes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  weekly_targets_json jsonb NOT NULL DEFAULT '{"teras":5,"youtube":4,"facebook_page":4,"instagram":4,"tiktok":4,"threads":3}'::jsonb,
  recurring_slots_json jsonb NOT NULL DEFAULT '[{"day":"Senin","time":"11:30","channel":"teras","pillar":"edukasi"},{"day":"Rabu","time":"19:00","channel":"youtube","pillar":"demo"},{"day":"Jumat","time":"19:30","channel":"facebook_page","pillar":"promo"}]'::jsonb,
  evergreen_rules_json jsonb NOT NULL DEFAULT '{"enabled":true,"minRepeatDays":30}'::jsonb,
  brand_profiles_json jsonb NOT NULL DEFAULT '[{"slug":"ebrystore","name":"Ebrystore Utama","accent":"#0F5C5C"},{"slug":"teras","name":"Teras Social","accent":"#111827"}]'::jsonb,
  notifications_json jsonb NOT NULL DEFAULT '{"failedPublish":true,"expiringToken":true,"newComment":true,"dailyDigest":false}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Tautan Pendek Ber-UTM Internal & Afiliasi Kreator (anti open-redirect di level DB)
CREATE TABLE IF NOT EXISTS public.promo_shortlinks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,40}$'),
  label text NOT NULL,
  target_path text NOT NULL CHECK (target_path LIKE '/%' AND target_path NOT LIKE '//%'),
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  post_id uuid REFERENCES public.promo_posts(id) ON DELETE SET NULL,
  utm_source text NOT NULL DEFAULT 'social',
  utm_medium text NOT NULL DEFAULT 'short_video',
  utm_campaign text NOT NULL,
  utm_content text,
  creator_code text,
  voucher_code text,
  max_discount_pct integer CHECK (max_discount_pct IS NULL OR max_discount_pct BETWEEN 1 AND 50),
  click_count integer NOT NULL DEFAULT 0 CHECK (click_count >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_shortlinks_campaign ON public.promo_shortlinks (campaign_id, created_at DESC);

-- 7. Kolaborasi Tim: Komentar Ide & Voting Tren
CREATE TABLE IF NOT EXISTS public.promo_idea_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid NOT NULL REFERENCES public.promo_ideas(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  body_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promo_idea_comments_idea ON public.promo_idea_comments (idea_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.promo_trend_votes (
  trend_id uuid NOT NULL REFERENCES public.promo_trends(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trend_id, user_id)
);

-- 8. Kolom ekstensi ringan pada promo_assets untuk fitur P2/P3 (favorit, koleksi, izin tampil)
ALTER TABLE public.promo_assets
  ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS collection_name text,
  ADD COLUMN IF NOT EXISTS talent_consent_status text NOT NULL DEFAULT 'not_applicable'
    CHECK (talent_consent_status IN ('not_applicable', 'cleared', 'pending', 'missing'));

-- 9. Trigger updated_at otomatis
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'promo_moments', 'promo_editor_projects', 'promo_audio_meta',
    'promo_comments', 'promo_settings', 'promo_shortlinks'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_set_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER %I_set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 10. RLS Default-Deny di seluruh tabel baru (pertahanan layer DB)
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'promo_moments', 'promo_editor_projects', 'promo_audio_meta',
    'promo_comments', 'promo_settings', 'promo_shortlinks',
    'promo_idea_comments', 'promo_trend_votes'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated;', tbl);
    EXECUTE format('GRANT ALL ON public.%I TO service_role;', tbl);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_select_promo_staff ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_select_promo_staff ON public.%I FOR SELECT TO authenticated USING (public.has_permission(auth.uid(), ''promo.view''));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 11. Seed default promo_settings, 8 template animasi P2/P3 tambahan, dan 12 momen Indonesia + Akademik
INSERT INTO public.promo_settings (slug)
VALUES ('ebrystore')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.promo_templates (slug, name, category, aspect_ratio, default_duration_sec, schema_json)
VALUES
  ('before-after-9x16', 'Before vs After Split', 'before_after', '9:16', 18, '{"fields":["beforeLabel","afterLabel","beforeText","afterText","cta"]}'::jsonb),
  ('tutorial-3-steps', 'Tutorial 3 Langkah Cepat', 'tutorial_steps', '9:16', 24, '{"fields":["hook","step1","step2","step3","cta"]}'::jsonb),
  ('listicle-5-reasons', 'Listicle 5 Alasan', 'listicle', '9:16', 25, '{"fields":["hook","items","cta"]}'::jsonb),
  ('meme-top-bottom', 'Meme Teks Atas & Bawah', 'meme', '9:16', 12, '{"fields":["topText","bottomText","cta"]}'::jsonb),
  ('pov-story-9x16', 'POV Cerita Singkat', 'pov', '9:16', 16, '{"fields":["povTitle","scene1","scene2","payoff","cta"]}'::jsonb),
  ('mixed-media-textured', 'Mixed Media Bertekstur', 'mixed_media', '9:16', 20, '{"fields":["headline","subline","highlightStat","cta"]}'::jsonb),
  ('carousel-4x5-slides', 'Carousel Edukasi 4:5 (1080x1350)', 'carousel', '4:5', 15, '{"fields":["coverTitle","slides","cta"]}'::jsonb),
  ('story-safe-9x16', 'Story Promo Safe Area (1080x1920)', 'story', '9:16', 10, '{"fields":["headline","priceLabel","cta"]}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.promo_moments (title, category, start_date, end_date, prep_days_before, suggested_pillar, angle_note)
VALUES
  ('Harbolnas 12.12', 'belanja', '2026-12-12', '2026-12-14', 10, 'promo', 'Bundle template produktivitas, akun AI premium, dan voucher terbatas 48 jam.'),
  ('Libur Akhir Tahun & Resolusi 2027', 'musiman', '2026-12-25', '2027-01-03', 14, 'edukasi', 'Template Notion/Excel perencana tahunan dan CV ATS untuk cari kerja awal tahun.'),
  ('Gajian Akhir Bulan (Payday)', 'belanja', '2027-01-25', '2027-01-31', 7, 'promo', 'Promo checkout cepat pakai Saldo Ebrystore dan QRIS saat tanggal gajian.'),
  ('Awal Semester Genap Kampus', 'akademik', '2027-02-01', '2027-02-15', 14, 'edukasi', 'Template jadwal kuliah, makalah rapi, dan panduan sitasi Zotero/Mendeley.'),
  ('Awal Ramadan 1448 H', 'nasional', '2027-02-08', '2027-03-09', 21, 'edukasi', 'Konten produktivitas kerja/kuliah saat puasa serta jadwal publikasi sahur & ngabuburit.'),
  ('Promo Lebaran & THR', 'belanja', '2027-03-10', '2027-03-22', 14, 'promo', 'Upgrade tool kerja & template desain bisnis menggunakan budget THR.'),
  ('Musim UTS Semester Genap', 'akademik', '2027-04-05', '2027-04-20', 14, 'demo', 'Review tulisan, formatting laporan praktikum, dan template presentasi ringkas.'),
  ('Musim Proposal & Skripsi', 'akademik', '2027-05-01', '2027-06-30', 21, 'edukasi', 'Bimbingan struktur penulisan, cek sitasi, dan formatting otomatis tanpa klaim nilai.'),
  ('Musim UAS Semester Genap', 'akademik', '2027-06-15', '2027-06-30', 14, 'demo', 'Checklist persiapan laporan akhir dan demo produk digital hemat waktu.'),
  ('Tahun Ajaran Baru & OSPEK', 'akademik', '2027-08-01', '2027-08-31', 21, 'edukasi', 'Starter pack mahasiswa baru: template catatan, CV organisasi, dan presentasi.'),
  ('Promo Kemerdekaan 17 Agustus', 'nasional', '2027-08-14', '2027-08-18', 14, 'promo', 'Diskon khusus angka 17/45 dengan batas margin terjaga.'),
  ('Harbolnas 11.11', 'belanja', '2027-11-11', '2027-11-13', 21, 'promo', 'Hitung mundur 7 hari, demo 2.5D produk terlaris, dan kode voucher khusus kanal.')
ON CONFLICT (title, start_date) DO NOTHING;
