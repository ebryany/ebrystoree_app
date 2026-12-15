-- ============================================================================
-- Migrasi: Public Platform Ratings Ebrystore (public.platform_ratings)
-- ============================================================================
-- Tujuan:
--   Menyimpan penilaian (rating 1-5 bintang + ulasan singkat + tag) dari
--   pengunjung publik maupun pengguna login terhadap platform Ebrystore sendiri,
--   untuk ditampilkan di halaman beranda (Home).
--
-- Prinsip Keamanan (Security by Design + Supabase Postgres Best Practices):
--   1. RLS aktif & dipaksa (ENABLE + FORCE ROW LEVEL SECURITY).
--   2. Least-privilege: REVOKE ALL dari PUBLIC/anon/authenticated; hanya kolom
--      publik yang boleh dibaca lewat SELECT (kolom `ip_hash` dan `user_id`
--      TIDAK PERNAH terekspos ke peran klien).
--   3. Semua penulisan (INSERT/UPDATE/DELETE) diproses melalui server function
--      tervalidasi (Zod .strict(), honeypot, rate limit fail-closed, cek
--      pembeli terverifikasi di server).
--   4. Constraint `UNIQUE (user_id)` (NULLS DISTINCT bawaan Postgres) menjaga 1
--      rating autentik per akun login sekaligus tetap mengizinkan tamu publik,
--      dan indeks parsial `is_visible = true` mempercepat bacaan Home.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.platform_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewer_name text NOT NULL
    CHECK (char_length(btrim(reviewer_name)) BETWEEN 2 AND 60),
  reviewer_role text NULL
    CHECK (reviewer_role IS NULL OR char_length(btrim(reviewer_role)) <= 60),
  rating smallint NOT NULL
    CHECK (rating BETWEEN 1 AND 5),
  comment text NULL
    CHECK (comment IS NULL OR char_length(btrim(comment)) <= 500),
  tags text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(tags) <= 4),
  is_verified_buyer boolean NOT NULL DEFAULT false,
  is_visible boolean NOT NULL DEFAULT true,
  ip_hash text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_platform_ratings_user_id UNIQUE (user_id)
);

COMMENT ON TABLE public.platform_ratings IS
  'Penilaian publik terhadap platform Ebrystore untuk ditampilkan di halaman beranda.';

-- Jalur baca publik utama di Home (hanya baris terlihat, urut terbaru)
CREATE INDEX IF NOT EXISTS idx_platform_ratings_public_feed
  ON public.platform_ratings (created_at DESC)
  WHERE is_visible = true;

-- Proteksi anti-spam tamu per hash IP dalam jendela waktu
CREATE INDEX IF NOT EXISTS idx_platform_ratings_guest_ip_window
  ON public.platform_ratings (ip_hash, created_at DESC)
  WHERE ip_hash IS NOT NULL AND user_id IS NULL;

-- Trigger updated_at yang aman (search_path terkunci kosong)
CREATE OR REPLACE FUNCTION public.set_platform_ratings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_ratings_updated_at ON public.platform_ratings;
CREATE TRIGGER trg_platform_ratings_updated_at
  BEFORE UPDATE ON public.platform_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_platform_ratings_updated_at();

-- RLS + least-privilege column grants
ALTER TABLE public.platform_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_ratings FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_ratings FROM PUBLIC, anon, authenticated;

GRANT SELECT (
  id,
  reviewer_name,
  reviewer_role,
  rating,
  comment,
  tags,
  is_verified_buyer,
  created_at,
  updated_at
) ON TABLE public.platform_ratings TO anon, authenticated;

DROP POLICY IF EXISTS "Public can read visible platform ratings" ON public.platform_ratings;
CREATE POLICY "Public can read visible platform ratings"
  ON public.platform_ratings
  FOR SELECT
  TO anon, authenticated
  USING (is_visible = true);
