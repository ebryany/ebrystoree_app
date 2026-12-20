-- ============================================================================
-- NATAGAMESTORE — Phase 2: DuniaGames-Style Editorial Hub, Explore & Member
-- Memenuhi OWASP Top 10 (2025/2026):
-- - A01 Broken Access Control: RLS aktif & REVOKE ALL FROM anon/authenticated
-- - A04 Cryptographic Failures: password scrypt + SHA-256 session token hash
-- - A05 Injection: strict CHECK constraints & parameterized RPCs
-- - A06 Insecure Design: atomic FOR UPDATE slot check pendaftaran turnamen
-- ============================================================================

-- 1. Selaraskan palet aksen default ke Crimson Gaming (#E11D48) + Gold (#F59E0B)
--    hanya bila masih menggunakan default biru lama (#38BDF8)
ALTER TABLE public.nata_brand_settings
  ALTER COLUMN accent_color SET DEFAULT '#E11D48';

UPDATE public.nata_brand_settings
   SET accent_color = '#E11D48',
       secondary_accent = '#F59E0B',
       updated_at = now()
 WHERE singleton = true
   AND upper(accent_color) = '#38BDF8';

-- 2. Lengkapi katalog awal agar grid Top-Up Game 8-kolom mencakup game & voucher populer
INSERT INTO public.nata_games (
  slug, name, publisher, category, digiflazz_brands, digiflazz_categories,
  accent_hex, input_mode, user_id_label, user_id_placeholder, zone_id_label, zone_id_placeholder,
  server_options, id_guide, description, is_popular, is_active, sort_order
)
VALUES
  (
    'google-play', 'Google Play', 'Google', 'voucher',
    ARRAY['GOOGLE PLAY INDONESIA', 'GOOGLE PLAY'], ARRAY['Voucher', 'Games'],
    '#10B981', 'phone_number', 'Nomor WhatsApp Penerima Kode', '081234567890', '', '',
    '[]'::jsonb,
    'Kode voucher Google Play Indonesia akan tampil langsung pada halaman struk resmi setelah QRIS lunas.',
    'Voucher Google Play Indonesia resmi untuk top-up aplikasi & game Android.',
    true, true, 25
  ),
  (
    'garena-shell', 'Garena Shell', 'Garena', 'voucher',
    ARRAY['GARENA', 'GARENA SHELL'], ARRAY['Voucher', 'Games'],
    '#E11D48', 'phone_number', 'Nomor WhatsApp Penerima Kode', '081234567890', '', '',
    '[]'::jsonb,
    'Kode Voucher Garena Shell otomatis tampil di struk SN dan dapat ditukar di kiosgamer.co.id.',
    'Beli Garena Shell resmi 33 sampai 330 Shell otomatis 24 jam.',
    true, true, 35
  ),
  (
    'magic-chess-gogo', 'Magic Chess: Go Go', 'Vizta Games', 'game',
    ARRAY['MAGIC CHESS GO GO', 'MAGIC CHESS', 'MCGG'], ARRAY['Games'],
    '#F59E0B', 'user_id_and_zone', 'User ID', 'Contoh: 123456789', 'Server ID', 'Contoh: 1234',
    '[]'::jsonb,
    'Buka profil di pojok kiri atas lobi Magic Chess: Go Go untuk melihat User ID dan Server ID.',
    'Top-up Diamond Magic Chess: Go Go cepat 24 jam cukup User ID & Server ID.',
    true, true, 45
  )
ON CONFLICT (slug) DO NOTHING;

-- Tambah banner slide kedua & ketiga agar Hero Carousel multi-slide langsung hidup
INSERT INTO public.nata_banners (title, subtitle, badge, cta_label, target_url, accent_hex, sort_order)
SELECT
  'Bayar QRIS 0% Biaya Admin, Masuk Hitungan Detik',
  'Scan dari DANA, GoPay, OVO, ShopeePay, BCA, BRI, dan Mandiri. Tanpa perlu daftar akun dan bebas biaya layanan.',
  'QRIS 0% Admin',
  'Cek Daftar Harga',
  '/daftar-harga',
  '#E11D48',
  20
WHERE (SELECT count(*) FROM public.nata_banners) < 2;

INSERT INTO public.nata_banners (title, subtitle, badge, cta_label, target_url, accent_hex, sort_order)
SELECT
  'Pulsa, Paket Data, Token PLN & E-Wallet 24 Jam',
  'Lengkapi kebutuhan digital harian dalam satu tempat lengkap dengan bukti SN resmi 20 digit.',
  'PPOB Otomatis',
  'Isi Token PLN',
  '/topup/token-pln',
  '#F59E0B',
  30
WHERE (SELECT count(*) FROM public.nata_banners) < 3;

-- 3. Tabel Artikel Explore NataGamestore
CREATE TABLE IF NOT EXISTS public.nata_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  title text NOT NULL,
  excerpt text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Panduan',
  game_name text NOT NULL DEFAULT 'Gaming',
  cover_url text NOT NULL DEFAULT '',
  accent_hex text NOT NULL DEFAULT '#E11D48' CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_articles_active
  ON public.nata_articles (is_active, sort_order ASC, published_at DESC);

INSERT INTO public.nata_articles (slug, title, excerpt, content, category, game_name, accent_hex, sort_order)
VALUES
  (
    'cara-aman-top-up-tanpa-password',
    'Panduan Aman Top-Up Game Instan Cukup User ID Tanpa Kata Sandi',
    'Kenali perbedaan top-up resmi jalur User ID dengan metode login yang berisiko terhadap keamanan akun.',
    E'Top-up resmi hanya membutuhkan User ID dan Zone/Server ID tanpa pernah meminta email atau kata sandi akun Anda.\n\n1. Salin User ID langsung dari halaman profil dalam game untuk menghindari salah ketik.\n2. Periksa kembali nominal serta nomor WhatsApp penerima struk sebelum memindai QRIS.\n3. Simpan nomor invoice NATA dan kode SN resmi yang tampil di struk sebagai arsip transaksi Anda.',
    'Keamanan',
    'Semua Game',
    '#E11D48',
    10
  ),
  (
    'optimasi-weekly-diamond-pass-hemat',
    'Strategi Berlangganan Weekly Diamond Pass Agar Total Diamond Maksimal',
    'Bandingkan perolehan diamond harian Weekly Pass versus paket reguler untuk persiapan event skin.',
    E'Weekly Diamond Pass memberikan akumulasi diamond lebih hemat bagi pemain aktif yang rutin login setiap hari.\n\nTips utama:\n- Aktifkan pass minimal 7 hari sebelum event draw atau kolaborasi dimulai.\n- Klaim hadiah harian tepat setelah reset server pukul 15.00 WIB agar tidak hangus.\n- Pastikan saldo QRIS Anda mencukupi nominal pas termasuk kode unik 3 digit agar verifikasi berjalan otomatis.',
    'Tips Hemat',
    'Mobile Legends',
    '#F59E0B',
    20
  ),
  (
    'jadwal-cutoff-harian-server-ppob',
    'Mengenal Jam Cut-Off Harian Operator & Server Game Supaya Transaksi Lancar',
    'Kenapa beberapa produk PLN atau operator seluler jeda singkat menjelang tengah malam WIB? Simak jadwalnya.',
    E'Setiap operator seluler dan sistem kelistrikan memiliki jendela pemeliharaan singkat (cut-off) biasanya antara pukul 23.45 hingga 00.15 WIB.\n\nDi NataGamestore, sistem secara otomatis mendeteksi jadwal cut-off WIB pada setiap produk dan menampilkannya sebelum Anda membayar sehingga dana Anda terlindungi dari antrean tertahan.',
    'Panduan',
    'PPOB & PLN',
    '#10B981',
    30
  ),
  (
    'cara-tukar-voucher-google-play-garena',
    'Cara Menukarkan Kode Voucher Google Play, Garena Shell & Roblox di Struk SN',
    'Langkah singkat menyalin kode SN resmi dari struk NataGamestore dan menukarkannya ke akun game.',
    E'Untuk produk berbasis voucher digital (Google Play, Garena Shell, Roblox, dan Steam Wallet), kode redeem akan langsung muncul pada kotak Nomor SN begitu pembayaran QRIS terverifikasi.\n\n1. Tekan tombol Salin SN di halaman invoice Anda.\n2. Buka halaman penukaran resmi penerbit (Play Store, Kiosgamer, atau Roblox Redeem).\n3. Tempel kode SN dan konfirmasi untuk langsung menambahkan saldo ke akun Anda.',
    'Tutorial',
    'Voucher',
    '#D97706',
    40
  )
ON CONFLICT (slug) DO NOTHING;

-- 4. Tabel Turnamen Komunitas & Pendaftaran Tim
CREATE TABLE IF NOT EXISTS public.nata_tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  title text NOT NULL,
  game_name text NOT NULL,
  game_slug text NOT NULL DEFAULT 'mlbb',
  prize_pool text NOT NULL DEFAULT 'Diamond & Saldo',
  max_teams integer NOT NULL DEFAULT 16 CHECK (max_teams >= 2 AND max_teams <= 512),
  registered_teams integer NOT NULL DEFAULT 0 CHECK (registered_teams >= 0),
  schedule_label text NOT NULL DEFAULT 'Segera diumumkan',
  cover_url text NOT NULL DEFAULT '',
  accent_hex text NOT NULL DEFAULT '#E11D48' CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ongoing', 'closed')),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nata_tournament_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.nata_tournaments(id) ON DELETE CASCADE,
  team_name text NOT NULL,
  captain_name text NOT NULL,
  whatsapp text NOT NULL,
  captain_game_id text NOT NULL,
  client_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_tourn_reg_tourn
  ON public.nata_tournament_registrations (tournament_id, created_at DESC);

INSERT INTO public.nata_tournaments (slug, title, game_name, game_slug, prize_pool, max_teams, registered_teams, schedule_label, accent_hex, status, sort_order)
VALUES
  ('nata-mlbb-community-cup-s1', 'NataGamestore Community Cup S1', 'Mobile Legends: Bang Bang', 'mlbb', 'Total 15.000 Diamond', 16, 0, 'Akhir Pekan · Online Bracket', '#E11D48', 'open', 10),
  ('nata-ff-squad-clash', 'Free Fire Squad Clash Weekend', 'Free Fire', 'free-fire', 'Total 10.000 Diamond', 12, 0, 'Minggu 19.30 WIB · Custom Room', '#F59E0B', 'open', 20),
  ('nata-pubgm-scrim-open', 'PUBG Mobile Open Scrim Night', 'PUBG Mobile', 'pubg-mobile', 'UC & Voucher Nata', 20, 0, 'Jumat 20.00 WIB · Erangel/Miramar', '#10B981', 'open', 30)
ON CONFLICT (slug) DO NOTHING;

-- 5. Tabel Livescore Esports
CREATE TABLE IF NOT EXISTS public.nata_livescores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_name text NOT NULL,
  game_name text NOT NULL,
  team_a text NOT NULL,
  team_b text NOT NULL,
  score_a integer NOT NULL DEFAULT 0 CHECK (score_a >= 0 AND score_a <= 99),
  score_b integer NOT NULL DEFAULT 0 CHECK (score_b >= 0 AND score_b <= 99),
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('live', 'upcoming', 'finished')),
  match_time_label text NOT NULL DEFAULT 'Hari ini',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.nata_livescores (league_name, game_name, team_a, team_b, score_a, score_b, status, match_time_label, sort_order)
SELECT v.league_name, v.game_name, v.team_a, v.team_b, v.score_a, v.score_b, v.status, v.match_time_label, v.sort_order
FROM (
  VALUES
    ('MPL Indonesia', 'MLBB', 'RRQ Hoshi', 'ONIC Esports', 2, 1, 'finished', 'BO3 · Selesai', 10),
    ('MPL Indonesia', 'MLBB', 'EVOS Glory', 'TLID', 1, 1, 'live', 'Game 3 · Sedang Berlangsung', 20),
    ('FFWS SEA', 'Free Fire', 'RRQ Kazu', 'Bigetron Delta', 0, 0, 'upcoming', 'Malam ini · 19.00 WIB', 30),
    ('VCT Pacific', 'Valorant', 'Paper Rex', 'RRQ Valorant', 0, 0, 'upcoming', 'Besok · 17.00 WIB', 40)
) AS v(league_name, game_name, team_a, team_b, score_a, score_b, status, match_time_label, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.nata_livescores);

-- 6. Member Ringan NataGamestore (Opsional untuk Benefit Member, Poin & Riwayat Lintas Perangkat)
CREATE TABLE IF NOT EXISTS public.nata_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  whatsapp text UNIQUE NOT NULL CHECK (whatsapp ~ '^08[0-9]{8,12}$'),
  email text UNIQUE,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nata_member_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.nata_members(id) ON DELETE CASCADE,
  token_hash text UNIQUE NOT NULL,
  ua_hash text NOT NULL,
  ip_address text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_member_sessions_member
  ON public.nata_member_sessions (member_id, expires_at DESC);

-- RLS & Least Privilege (OWASP A01 Fail-Closed)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'nata_articles',
    'nata_tournaments',
    'nata_tournament_registrations',
    'nata_livescores',
    'nata_members',
    'nata_member_sessions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
  END LOOP;
END $$;

-- Atomic RPC Pendaftaran Tim Turnamen (Anti Race-Condition Slot)
CREATE OR REPLACE FUNCTION public.nata_register_tournament_team(
  _tournament_id uuid,
  _team_name text,
  _captain_name text,
  _whatsapp text,
  _captain_game_id text,
  _client_ip text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_t public.nata_tournaments%ROWTYPE;
BEGIN
  SELECT *
    INTO v_t
    FROM public.nata_tournaments
   WHERE id = _tournament_id
     FOR UPDATE;

  IF NOT FOUND OR NOT v_t.is_active OR v_t.status <> 'open' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pendaftaran turnamen ini sedang ditutup.');
  END IF;

  IF v_t.registered_teams >= v_t.max_teams THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kuota tim untuk turnamen ini sudah penuh.');
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.nata_tournament_registrations
     WHERE tournament_id = _tournament_id
       AND (whatsapp = _whatsapp OR lower(team_name) = lower(btrim(_team_name)))
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tim atau nomor WhatsApp Anda sudah terdaftar pada turnamen ini.');
  END IF;

  INSERT INTO public.nata_tournament_registrations (
    tournament_id, team_name, captain_name, whatsapp, captain_game_id, client_ip
  )
  VALUES (
    _tournament_id, btrim(_team_name), btrim(_captain_name), _whatsapp, btrim(_captain_game_id), _client_ip
  );

  UPDATE public.nata_tournaments
     SET registered_teams = registered_teams + 1,
         updated_at = now()
   WHERE id = v_t.id;

  RETURN jsonb_build_object('ok', true, 'registered_teams', v_t.registered_teams + 1, 'max_teams', v_t.max_teams);
END;
$$;

REVOKE ALL ON FUNCTION public.nata_register_tournament_team(uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_register_tournament_team(uuid, text, text, text, text, text)
  TO service_role;
