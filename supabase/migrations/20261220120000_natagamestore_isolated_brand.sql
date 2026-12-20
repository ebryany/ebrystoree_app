-- ============================================================================
-- NATAGAMESTORE — Isolated White-Label Brand Co-Hosted on Ebrystore VPS
-- Domain target: natagamestore.com (+ /terasppob & /nata preview)
--
-- Prinsip Keamanan & Isolasi (Security by Design):
-- 1. Seluruh tabel memakai prefix `public.nata_*` agar kompatibel langsung
--    dengan Supabase PostgREST (`service_role`), sekaligus 100% terisolasi
--    dari `public.orders`, `public.payments`, `public.qris_mutation_reservations`,
--    dan seluruh Baseline 1-4 Ebrystore.
-- 2. Fail-closed: RLS aktif dan `REVOKE ALL FROM PUBLIC, anon, authenticated`
--    pada semua tabel `nata_*` serta semua fungsi RPC `nata_*`.
-- 3. Guest checkout murni tanpa `user_id`: keamanan akses invoice dijaga
--    oleh `access_token_hash` (SHA-256 token 256-bit) + verifikasi WhatsApp.
-- 4. QRIS ShopeePay Mutasi milik teman (sidecar port 3046) memakai pool kode
--    unik +Rp1..999 dan idempotensi `mutation_id` tersendiri pada
--    `public.nata_qris_reservations` (tidak pernah bercampur dengan Ebrystore).
-- 5. Admin NataGamestore menggunakan akun & sesi tersendiri (`nata_admins`,
--    `nata_admin_sessions`) tanpa akses apa pun ke `/admin` Ebrystore.
-- ============================================================================

-- 1. Pengaturan Brand & Storefront Lengkap (Singleton)
CREATE TABLE IF NOT EXISTS public.nata_brand_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  brand_name text NOT NULL DEFAULT 'NataGamestore',
  tagline text NOT NULL DEFAULT 'Top-Up Game Instan & PPOB 24 Jam - Proses Hitungan Detik',
  domain text NOT NULL DEFAULT 'natagamestore.com',
  logo_url text NOT NULL DEFAULT '',
  logo_dark_url text NOT NULL DEFAULT '',
  favicon_url text NOT NULL DEFAULT '',
  accent_color text NOT NULL DEFAULT '#38BDF8' CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_accent text NOT NULL DEFAULT '#F59E0B' CHECK (secondary_accent ~ '^#[0-9A-Fa-f]{6}$'),
  announcement_text text NOT NULL DEFAULT 'Proses otomatis 24 jam · QRIS 0% biaya admin · Tanpa perlu buat akun',
  announcement_active boolean NOT NULL DEFAULT true,
  whatsapp_cs text NOT NULL DEFAULT '',
  instagram_url text NOT NULL DEFAULT '',
  tiktok_url text NOT NULL DEFAULT '',
  discord_url text NOT NULL DEFAULT '',
  support_email text NOT NULL DEFAULT '',
  operational_hours text NOT NULL DEFAULT 'Sistem Otomatis 24 Jam · CS Aktif 08.00 - 23.00 WIB',
  seo_title text NOT NULL DEFAULT 'NataGamestore - Top-Up Game Instan, Diamond Murah & PPOB 24 Jam',
  seo_description text NOT NULL DEFAULT 'Top-up game populer, voucher game, pulsa, paket data, token PLN, dan e-wallet otomatis 24 jam tanpa login. Bayar QRIS cepat dengan struk SN resmi.',
  seo_keywords text NOT NULL DEFAULT 'natagamestore, top up game instan, diamond murah, top up qris tanpa login, pulsa, token pln, e-wallet',
  seo_og_image_url text NOT NULL DEFAULT '',
  terms_markdown text NOT NULL DEFAULT E'## Syarat & Ketentuan NataGamestore\n\n1. Pastikan User ID, Zone/Server ID, atau nomor tujuan sudah benar sebelum menyelesaikan pembayaran.\n2. Pembayaran QRIS diproses otomatis setelah mutasi nominal pas (termasuk kode unik) terdeteksi.\n3. Pengiriman item digital / voucher / pulsa / token PLN dilakukan otomatis melalui server penyedia resmi.\n4. Kesalahan pengisian User ID atau nomor tujuan oleh pembeli tidak dapat dibatalkan setelah transaksi berstatus berhasil.\n5. Apabila transaksi gagal diproses oleh server penyedia, tim CS NataGamestore akan membantu proses pengembalian dana sesuai bukti invoice.',
  privacy_markdown text NOT NULL DEFAULT E'## Kebijakan Privasi NataGamestore\n\n1. NataGamestore hanya mengumpulkan data minimal yang diperlukan untuk memproses pesanan (User ID/nomor tujuan, nomor WhatsApp untuk pengiriman struk & pelacakan, serta email opsional).\n2. Kami tidak pernah meminta kata sandi akun game maupun PIN dompet digital Anda.\n3. Data transaksi disimpan secara terenkripsi untuk keperluan pelacakan pesanan, bukti struk SN, dan dukungan pelanggan.',
  maintenance_mode boolean NOT NULL DEFAULT false,
  maintenance_message text NOT NULL DEFAULT 'NataGamestore sedang melakukan pemeliharaan singkat. Silakan kembali beberapa menit lagi.',
  show_ppob_categories boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.nata_brand_settings (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

-- 2. Konfigurasi Pembayaran ShopeePay QRIS Khusus Teman (Sidecar Port 3046, Singleton)
CREATE TABLE IF NOT EXISTS public.nata_payment_configs (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  merchant_label text NOT NULL DEFAULT 'NataGamestore QRIS',
  sidecar_base_url text NOT NULL DEFAULT 'http://127.0.0.1:3046',
  api_key_enc text,
  static_qris_enc text,
  min_amount_idr bigint NOT NULL DEFAULT 1000 CHECK (min_amount_idr >= 500 AND min_amount_idr <= 100000),
  max_amount_idr bigint NOT NULL DEFAULT 500000 CHECK (max_amount_idr >= 10000 AND max_amount_idr <= 10000000),
  expiry_minutes integer NOT NULL DEFAULT 15 CHECK (expiry_minutes >= 5 AND expiry_minutes <= 30),
  admin_fee_flat_idr bigint NOT NULL DEFAULT 0 CHECK (admin_fee_flat_idr >= 0 AND admin_fee_flat_idr <= 50000),
  admin_fee_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (admin_fee_percent >= 0 AND admin_fee_percent <= 10),
  last_token_check_at timestamptz,
  last_token_valid boolean,
  last_token_message text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.nata_payment_configs (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

-- 3. Konfigurasi Digiflazz NataGamestore (Fleksibel: Shared Ebrystore atau Akun Terpisah)
CREATE TABLE IF NOT EXISTS public.nata_digiflazz_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  source_mode text NOT NULL DEFAULT 'shared_ebrystore' CHECK (source_mode IN ('shared_ebrystore', 'dedicated_nata')),
  enabled boolean NOT NULL DEFAULT true,
  paused boolean NOT NULL DEFAULT false,
  mode text NOT NULL DEFAULT 'production' CHECK (mode IN ('sandbox', 'production')),
  username text,
  dev_key_enc text,
  prod_key_enc text,
  webhook_secret_enc text,
  default_margin_mode text NOT NULL DEFAULT 'percent' CHECK (default_margin_mode IN ('fixed', 'percent')),
  default_margin_value numeric(12,2) NOT NULL DEFAULT 4 CHECK (default_margin_value >= 0 AND default_margin_value <= 10000000),
  default_round_to integer NOT NULL DEFAULT 100 CHECK (default_round_to IN (1, 100, 500, 1000)),
  cost_buffer_percent numeric(5,2) NOT NULL DEFAULT 2 CHECK (cost_buffer_percent >= 0 AND cost_buffer_percent <= 50),
  enforce_deposit_guard boolean NOT NULL DEFAULT true,
  deposit_alert_threshold_idr bigint NOT NULL DEFAULT 200000 CHECK (deposit_alert_threshold_idr >= 0),
  deposit_critical_floor_idr bigint NOT NULL DEFAULT 50000 CHECK (deposit_critical_floor_idr >= 0),
  enforce_price_spike_guard boolean NOT NULL DEFAULT true,
  price_spike_threshold_percent numeric(5,2) NOT NULL DEFAULT 15 CHECK (price_spike_threshold_percent >= 1 AND price_spike_threshold_percent <= 200),
  last_deposit_idr bigint,
  last_deposit_checked_at timestamptz,
  last_catalog_synced_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.nata_digiflazz_config (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

-- 4. Cache Katalog Khusus bila `source_mode = 'dedicated_nata'`
CREATE TABLE IF NOT EXISTS public.nata_dedicated_catalog_cache (
  buyer_sku_code text PRIMARY KEY,
  product_name text NOT NULL,
  category text NOT NULL,
  brand text NOT NULL,
  type text NOT NULL DEFAULT 'Umum',
  price_idr bigint NOT NULL CHECK (price_idr >= 0),
  buyer_product_status boolean NOT NULL DEFAULT true,
  seller_product_status boolean NOT NULL DEFAULT true,
  unlimited_stock boolean NOT NULL DEFAULT true,
  stock integer NOT NULL DEFAULT 0,
  multi boolean NOT NULL DEFAULT true,
  start_cut_off text NOT NULL DEFAULT '',
  end_cut_off text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_ded_cat_brand
  ON public.nata_dedicated_catalog_cache (category, brand, price_idr);

-- 5. Override Harga, Nama, Sub-Grup & Status SKU Khusus NataGamestore
CREATE TABLE IF NOT EXISTS public.nata_sku_overrides (
  buyer_sku_code text PRIMARY KEY,
  game_slug text,
  display_name text,
  sub_group text,
  selling_price_idr bigint CHECK (selling_price_idr IS NULL OR selling_price_idr > 0),
  strike_price_idr bigint CHECK (strike_price_idr IS NULL OR strike_price_idr > 0),
  max_cost_idr bigint CHECK (max_cost_idr IS NULL OR max_cost_idr > 0),
  active boolean NOT NULL DEFAULT true,
  badge_text text,
  sort_order integer NOT NULL DEFAULT 100,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Katalog Game & Layanan PPOB NataGamestore (CRUD Penuh di Admin)
CREATE TABLE IF NOT EXISTS public.nata_games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  name text NOT NULL,
  publisher text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (category IN ('game', 'voucher', 'pulsa', 'data', 'pln', 'ewallet')),
  digiflazz_brands text[] NOT NULL DEFAULT '{}',
  digiflazz_categories text[] NOT NULL DEFAULT '{}',
  cover_url text NOT NULL DEFAULT '',
  banner_url text NOT NULL DEFAULT '',
  accent_hex text NOT NULL DEFAULT '#38BDF8' CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  input_mode text NOT NULL DEFAULT 'user_id_only' CHECK (
    input_mode IN ('user_id_only', 'user_id_and_zone', 'user_id_and_server', 'phone_number', 'pln_meter')
  ),
  user_id_label text NOT NULL DEFAULT 'User ID',
  user_id_placeholder text NOT NULL DEFAULT 'Masukkan User ID',
  zone_id_label text NOT NULL DEFAULT 'Zone ID',
  zone_id_placeholder text NOT NULL DEFAULT 'Masukkan Zone ID',
  server_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  id_guide text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  is_popular boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_games_active_sort
  ON public.nata_games (is_active, is_popular DESC, sort_order ASC, name ASC);

-- Seed awal katalog game populer & PPOB (dipetakan ke brand/category standar Digiflazz)
INSERT INTO public.nata_games (
  slug, name, publisher, category, digiflazz_brands, digiflazz_categories,
  accent_hex, input_mode, user_id_label, user_id_placeholder, zone_id_label, zone_id_placeholder,
  server_options, id_guide, description, is_popular, is_active, sort_order
)
VALUES
  (
    'mlbb', 'Mobile Legends: Bang Bang', 'Moonton', 'game',
    ARRAY['MOBILE LEGENDS', 'MOBILE LEGEND', 'MLBB'], ARRAY['Games'],
    '#38BDF8', 'user_id_and_zone', 'User ID', 'Contoh: 123456789', 'Zone ID', 'Contoh: 1234',
    '[]'::jsonb,
    'Buka aplikasi game, ketuk foto profil di pojok kiri atas. User ID dan Zone ID (di dalam tanda kurung) tertera di bawah nickname Anda.',
    'Top-up Diamond, Weekly Diamond Pass, dan Twilight Pass proses otomatis 24 jam via ID + Zone.',
    true, true, 10
  ),
  (
    'free-fire', 'Free Fire', 'Garena', 'game',
    ARRAY['FREE FIRE', 'GARENA FREE FIRE', 'FREE FIRE MAX'], ARRAY['Games'],
    '#F59E0B', 'user_id_only', 'Player ID', 'Contoh: 1234567890', '', '',
    '[]'::jsonb,
    'Buka aplikasi Free Fire, ketuk banner profil di pojok kiri atas untuk menyalin Player ID Anda.',
    'Top-up Diamond Free Fire dan Membership Mingguan/Bulanan masuk otomatis hitungan detik.',
    true, true, 20
  ),
  (
    'pubg-mobile', 'PUBG Mobile', 'Tencent Games', 'game',
    ARRAY['PUBG MOBILE', 'PUBGM'], ARRAY['Games'],
    '#EAB308', 'user_id_only', 'Character ID', 'Contoh: 5123456789', '', '',
    '[]'::jsonb,
    'Buka PUBG Mobile, ketuk ikon profil di pojok kanan atas. Character ID terlihat tepat di bawah nama karakter.',
    'Isi UC PUBG Mobile legal & otomatis 24 jam cukup dengan Character ID.',
    true, true, 30
  ),
  (
    'genshin-impact', 'Genshin Impact', 'HoYoverse', 'game',
    ARRAY['GENSHIN IMPACT', 'GENSHIN'], ARRAY['Games'],
    '#60A5FA', 'user_id_and_server', 'UID', 'Contoh: 801234567', 'Server', 'Pilih Server',
    '[{"label":"Asia","value":"os_asia"},{"label":"America","value":"os_usa"},{"label":"Europe","value":"os_euro"},{"label":"TW, HK, MO","value":"os_cht"}]'::jsonb,
    'UID tertera permanen di pojok kanan bawah layar game atau di menu Paimon.',
    'Top-up Genesis Crystal & Blessing of the Welkin Moon otomatis resmi.',
    true, true, 40
  ),
  (
    'valorant', 'Valorant', 'Riot Games', 'game',
    ARRAY['VALORANT'], ARRAY['Games'],
    '#F43F5E', 'user_id_only', 'Riot ID', 'Contoh: PlayerName#ID1', '', '',
    '[]'::jsonb,
    'Arahkan kursor ke kartu nama di pojok kanan atas klien Valorant untuk melihat Riot ID lengkap dengan tanda #Tag.',
    'Top-up Valorant Points (VP) Region Indonesia proses cepat 24 jam.',
    true, true, 50
  ),
  (
    'honor-of-kings', 'Honor of Kings', 'Level Infinite', 'game',
    ARRAY['HONOR OF KINGS', 'HOK'], ARRAY['Games'],
    '#F97316', 'user_id_only', 'Player ID (UID)', 'Contoh: 123456789012345', '', '',
    '[]'::jsonb,
    'Buka profil di pojok kiri atas, pilih Pengaturan -> Lihat UID untuk menyalin Player ID.',
    'Isi Token Honor of Kings & Weekly Card resmi hitungan detik.',
    true, true, 60
  ),
  (
    'call-of-duty-mobile', 'Call of Duty: Mobile', 'Garena', 'game',
    ARRAY['CALL OF DUTY MOBILE', 'CODM', 'CALL OF DUTY'], ARRAY['Games'],
    '#22C55E', 'user_id_only', 'Open ID', 'Contoh: 6789012345678901234', '', '',
    '[]'::jsonb,
    'Buka Pengaturan (ikon roda gigi) -> tab Legal & Privasi untuk menyalin Open ID Anda.',
    'Top-up CP Call of Duty Mobile Garena Indonesia otomatis.',
    false, true, 70
  ),
  (
    'roblox', 'Roblox', 'Roblox Corp', 'voucher',
    ARRAY['ROBLOX', 'ROBUX'], ARRAY['Games', 'Voucher'],
    '#94A3B8', 'user_id_only', 'Username / Nomor WA', 'Contoh: 081234567890', '', '',
    '[]'::jsonb,
    'Kode voucher Roblox dikirim langsung ke halaman struk & WhatsApp Anda untuk ditukar di roblox.com/redeem.',
    'Voucher Roblox Gift Card resmi dengan kode SN langsung muncul di struk.',
    true, true, 80
  ),
  (
    'steam-wallet', 'Steam Wallet Code', 'Valve', 'voucher',
    ARRAY['STEAM', 'STEAM WALLET'], ARRAY['Voucher', 'Games'],
    '#38BDF8', 'phone_number', 'Nomor WhatsApp Penerima Kode', '081234567890', '', '',
    '[]'::jsonb,
    'Kode Steam Wallet IDR akan muncul langsung pada struk transaksi setelah pembayaran berhasil.',
    'Kode voucher Steam Wallet Indonesia resmi otomatis 24 jam.',
    false, true, 90
  ),
  (
    'pulsa', 'Pulsa Semua Operator', 'Telkomsel · Indosat · XL · Axis · Tri · Smartfren', 'pulsa',
    ARRAY['TELKOMSEL', 'INDOSAT', 'XL', 'AXIS', 'TRI', 'SMARTFREN', 'BY.U'], ARRAY['Pulsa'],
    '#10B981', 'phone_number', 'Nomor HP Tujuan', '081234567890', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP Indonesia aktif diawali 08 (10-14 digit). Operator terdeteksi otomatis.',
    'Isi pulsa reguler semua operator Indonesia otomatis 24 jam dengan bukti SN resmi.',
    true, true, 100
  ),
  (
    'paket-data', 'Paket Data Internet', 'Kuota Harian, Mingguan & Bulanan', 'data',
    ARRAY['TELKOMSEL', 'INDOSAT', 'XL', 'AXIS', 'TRI', 'SMARTFREN', 'BY.U'], ARRAY['Data'],
    '#06B6D4', 'phone_number', 'Nomor HP Tujuan', '081234567890', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP aktif yang akan diisi paket internet.',
    'Paket kuota internet lengkap semua operator langsung masuk otomatis.',
    false, true, 110
  ),
  (
    'token-pln', 'Token Listrik PLN', 'PLN Prabayar', 'pln',
    ARRAY['PLN'], ARRAY['PLN'],
    '#FACC15', 'pln_meter', 'Nomor Meter / ID Pelanggan PLN', '530000000001', '', '',
    '[]'::jsonb,
    'Masukkan 11 sampai 13 digit Nomor Meter atau ID Pelanggan yang tertera di meteran listrik Anda.',
    'Beli token listrik PLN Prabayar lengkap dengan cek nama pelanggan & 20 digit kode stroom resmi.',
    true, true, 120
  ),
  (
    'ewallet', 'Saldo E-Wallet', 'DANA · GoPay · OVO · ShopeePay · LinkAja', 'ewallet',
    ARRAY['DANA', 'GO PAY', 'GOPAY', 'OVO', 'SHOPEE PAY', 'SHOPEEPAY', 'LINKAJA'], ARRAY['E-Money'],
    '#34D399', 'phone_number', 'Nomor HP E-Wallet', '081234567890', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP yang terdaftar pada akun DANA, GoPay, OVO, ShopeePay, atau LinkAja.',
    'Top-up saldo dompet digital cepat 24 jam langsung masuk dengan kode referensi resmi.',
    true, true, 130
  )
ON CONFLICT (slug) DO NOTHING;

-- 7. Banner Hero Carousel
CREATE TABLE IF NOT EXISTS public.nata_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  badge text NOT NULL DEFAULT '',
  cta_label text NOT NULL DEFAULT 'Top-Up Sekarang',
  target_url text NOT NULL DEFAULT '/topup/mlbb',
  image_url text NOT NULL DEFAULT '',
  accent_hex text NOT NULL DEFAULT '#38BDF8' CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 10,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.nata_banners (title, subtitle, badge, cta_label, target_url, accent_hex, sort_order)
SELECT
  'Top-Up Game Instan Tanpa Daftar Akun',
  'Masukkan User ID, scan QRIS 0% biaya admin, item langsung masuk hitungan detik lengkap dengan struk SN resmi.',
  'Otomatis 24 Jam',
  'Top-Up Sekarang',
  '/topup/mlbb',
  '#38BDF8',
  10
WHERE NOT EXISTS (SELECT 1 FROM public.nata_banners);

-- 8. Voucher Diskon
CREATE TABLE IF NOT EXISTS public.nata_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL CHECK (code = upper(btrim(code)) AND length(code) >= 3 AND length(code) <= 32),
  title text NOT NULL DEFAULT '',
  discount_type text NOT NULL CHECK (discount_type IN ('fixed', 'percent')),
  discount_value numeric(12,2) NOT NULL CHECK (discount_value > 0),
  max_discount_idr bigint NOT NULL DEFAULT 0 CHECK (max_discount_idr >= 0),
  min_order_idr bigint NOT NULL DEFAULT 0 CHECK (min_order_idr >= 0),
  quota_total integer NOT NULL DEFAULT 100 CHECK (quota_total >= 0),
  quota_used integer NOT NULL DEFAULT 0 CHECK (quota_used >= 0),
  game_slug text,
  is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Flash Sale Berjadwal
CREATE TABLE IF NOT EXISTS public.nata_flash_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_sku_code text NOT NULL,
  game_slug text NOT NULL,
  title text NOT NULL,
  promo_price_idr bigint NOT NULL CHECK (promo_price_idr > 0),
  original_price_idr bigint NOT NULL CHECK (original_price_idr > 0),
  quota_total integer NOT NULL DEFAULT 50 CHECK (quota_total > 0),
  quota_used integer NOT NULL DEFAULT 0 CHECK (quota_used >= 0),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_flash_sales_active
  ON public.nata_flash_sales (is_active, ends_at DESC);

-- 10. Pesanan Tamu & Transaksi NataGamestore (Guest-First, Anti-IDOR)
CREATE TABLE IF NOT EXISTS public.nata_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text UNIQUE NOT NULL,
  idempotency_key text UNIQUE NOT NULL,
  access_token_hash text NOT NULL,
  guest_whatsapp text NOT NULL,
  guest_email text,
  game_slug text NOT NULL,
  game_name text NOT NULL,
  buyer_sku_code text NOT NULL,
  product_name text NOT NULL,
  category text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '',
  target_user_id text NOT NULL,
  target_zone_id text NOT NULL DEFAULT '',
  target_combined text NOT NULL,
  target_nickname text,
  base_price_idr bigint NOT NULL CHECK (base_price_idr > 0),
  discount_idr bigint NOT NULL DEFAULT 0 CHECK (discount_idr >= 0),
  voucher_code text,
  flash_sale_id uuid REFERENCES public.nata_flash_sales(id) ON DELETE SET NULL,
  admin_fee_idr bigint NOT NULL DEFAULT 0 CHECK (admin_fee_idr >= 0),
  unique_code integer NOT NULL DEFAULT 0 CHECK (unique_code >= 0 AND unique_code <= 999),
  payable_amount_idr bigint NOT NULL CHECK (payable_amount_idr > 0),
  max_cost_idr bigint NOT NULL DEFAULT 0 CHECK (max_cost_idr >= 0),
  actual_cost_idr bigint,
  profit_idr bigint,
  payment_provider text NOT NULL DEFAULT 'nata_shopeepay_qris',
  payment_status text NOT NULL DEFAULT 'waiting_payment' CHECK (
    payment_status IN ('waiting_payment', 'paid', 'expired', 'cancelled')
  ),
  fulfillment_status text NOT NULL DEFAULT 'queued' CHECK (
    fulfillment_status IN ('queued', 'dispatching', 'pending', 'succeeded', 'failed', 'refunded', 'review')
  ),
  qr_reservation_id uuid,
  qr_payload text,
  payment_mutation_id text,
  payment_issuer text,
  digiflazz_ref_id text UNIQUE,
  provider_status text,
  provider_rc text,
  provider_sn text,
  provider_message text,
  admin_note text,
  client_ip text,
  paid_at timestamptz,
  dispatched_at timestamptz,
  completed_at timestamptz,
  expired_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_orders_created
  ON public.nata_orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_orders_payment_status
  ON public.nata_orders (payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_orders_fulfillment_status
  ON public.nata_orders (fulfillment_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_orders_whatsapp
  ON public.nata_orders (guest_whatsapp, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_orders_game_slug
  ON public.nata_orders (game_slug, created_at DESC);

-- 11. Reservasi Kode Unik QRIS Khusus Akun ShopeePay Teman (100% Terisolasi dari Ebrystore)
CREATE TABLE IF NOT EXISTS public.nata_qris_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.nata_orders(id) ON DELETE CASCADE,
  base_amount bigint NOT NULL CHECK (base_amount > 0),
  unique_code integer NOT NULL CHECK (unique_code >= 1 AND unique_code <= 999),
  payable_amount bigint NOT NULL CHECK (payable_amount = base_amount + unique_code),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled', 'expired', 'cancelled')),
  mutation_id text,
  issuer text,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT nata_qris_res_expiry_after_create CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_qris_active_amount
  ON public.nata_qris_reservations (payable_amount)
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_qris_mutation_id
  ON public.nata_qris_reservations (mutation_id)
  WHERE mutation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_nata_qris_order_id
  ON public.nata_qris_reservations (order_id, created_at DESC);

-- 12. Admin, Sesi & Audit Log Khusus NataGamestore (Zero Privilege Crossover ke Ebrystore)
CREATE TABLE IF NOT EXISTS public.nata_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email = lower(btrim(email))),
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'operator' CHECK (role IN ('owner', 'operator')),
  password_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nata_admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.nata_admins(id) ON DELETE CASCADE,
  token_hash text UNIQUE NOT NULL,
  ua_hash text NOT NULL,
  ip_address text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_admin_sessions_admin
  ON public.nata_admin_sessions (admin_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.nata_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  admin_email text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_audit_logs_created
  ON public.nata_audit_logs (created_at DESC);

-- ============================================================================
-- RLS & LEAST PRIVILEGE (FAIL-CLOSED): 100% service_role ONLY
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'nata_brand_settings',
    'nata_payment_configs',
    'nata_digiflazz_config',
    'nata_dedicated_catalog_cache',
    'nata_sku_overrides',
    'nata_games',
    'nata_banners',
    'nata_vouchers',
    'nata_flash_sales',
    'nata_orders',
    'nata_qris_reservations',
    'nata_admins',
    'nata_admin_sessions',
    'nata_audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
  END LOOP;
END $$;

-- ============================================================================
-- ATOMIC RPC 1: Alokasi Kode Unik QRIS +Rp1..999 Khusus NataGamestore
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_allocate_qris_reservation(
  _order_id uuid,
  _base_amount bigint,
  _max_amount bigint DEFAULT 500000,
  _ttl_seconds integer DEFAULT 900
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := now();
  v_ttl integer := LEAST(GREATEST(COALESCE(_ttl_seconds, 900), 180), 3600);
  v_max bigint := LEAST(GREATEST(COALESCE(_max_amount, 500000), 10000), 10000000);
  v_expires timestamptz := v_now + make_interval(secs => v_ttl);
  v_code integer;
  v_row public.nata_qris_reservations%ROWTYPE;
BEGIN
  IF _order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ORDER';
  END IF;
  IF _base_amount IS NULL OR _base_amount < 500 THEN
    RAISE EXCEPTION 'AMOUNT_TOO_SMALL';
  END IF;
  IF _base_amount > v_max THEN
    RAISE EXCEPTION 'AMOUNT_EXCEEDS_CAP';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nata_qris_mut_alloc:v1'));

  UPDATE public.nata_qris_reservations
     SET status = 'expired'
   WHERE status = 'pending'
     AND expires_at <= v_now;

  UPDATE public.nata_qris_reservations
     SET status = 'cancelled'
   WHERE order_id = _order_id
     AND status = 'pending';

  SELECT gs.c
    INTO v_code
    FROM generate_series(1, 999) AS gs(c)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.nata_qris_reservations r
      WHERE r.status = 'pending'
        AND r.payable_amount = (_base_amount + gs.c)
   )
   ORDER BY random()
   LIMIT 1;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'UNIQUE_CODE_POOL_EXHAUSTED';
  END IF;

  INSERT INTO public.nata_qris_reservations (
    order_id, base_amount, unique_code, payable_amount, status, created_at, expires_at
  )
  VALUES (
    _order_id, _base_amount, v_code, _base_amount + v_code, 'pending', v_now, v_expires
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'order_id', v_row.order_id,
    'base_amount', v_row.base_amount,
    'unique_code', v_row.unique_code,
    'payable_amount', v_row.payable_amount,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_allocate_qris_reservation(uuid, bigint, bigint, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_allocate_qris_reservation(uuid, bigint, bigint, integer)
  TO service_role;

-- ============================================================================
-- ATOMIC RPC 2: Klaim Mutasi ShopeePay Masuk & Lunasi Order NataGamestore
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_claim_qris_payment(
  _reservation_id uuid,
  _mutation_id text,
  _paid_payable_amount bigint,
  _issuer text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_res public.nata_qris_reservations%ROWTYPE;
  v_ord public.nata_orders%ROWTYPE;
  v_clean_mut text := NULLIF(btrim(_mutation_id), '');
  v_clean_issuer text := NULLIF(left(btrim(COALESCE(_issuer, '')), 80), '');
BEGIN
  IF _reservation_id IS NULL OR v_clean_mut IS NULL THEN
    RAISE EXCEPTION 'INVALID_CLAIM_INPUT';
  END IF;

  SELECT *
    INTO v_res
    FROM public.nata_qris_reservations
   WHERE id = _reservation_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESERVATION_NOT_FOUND';
  END IF;

  IF v_res.payable_amount <> _paid_payable_amount THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH';
  END IF;

  SELECT *
    INTO v_ord
    FROM public.nata_orders
   WHERE id = v_res.order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  IF v_res.status = 'settled' THEN
    IF v_res.mutation_id = v_clean_mut THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_paid', true,
        'order_id', v_ord.id,
        'invoice_number', v_ord.invoice_number,
        'payable_amount', v_res.payable_amount
      );
    END IF;
    RAISE EXCEPTION 'RESERVATION_ALREADY_CLAIMED_DIFFERENT_MUTATION';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.nata_qris_reservations
     WHERE mutation_id = v_clean_mut
       AND id <> v_res.id
  ) THEN
    RAISE EXCEPTION 'MUTATION_ALREADY_USED';
  END IF;

  UPDATE public.nata_qris_reservations
     SET status = 'settled',
         mutation_id = v_clean_mut,
         issuer = COALESCE(v_clean_issuer, issuer),
         matched_at = now()
   WHERE id = v_res.id;

  UPDATE public.nata_orders
     SET payment_status = 'paid',
         paid_at = COALESCE(paid_at, now()),
         payment_mutation_id = v_clean_mut,
         payment_issuer = COALESCE(v_clean_issuer, payment_issuer),
         updated_at = now()
   WHERE id = v_ord.id;

  RETURN jsonb_build_object(
    'ok', true,
    'already_paid', (v_ord.payment_status = 'paid'),
    'order_id', v_ord.id,
    'invoice_number', v_ord.invoice_number,
    'payable_amount', v_res.payable_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_claim_qris_payment(uuid, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_claim_qris_payment(uuid, text, bigint, text)
  TO service_role;

-- ============================================================================
-- ATOMIC RPC 3: Claim Dispatch Digiflazz (Anti Double-Topup pada Concurrency)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_claim_order_for_dispatch(
  _order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ord public.nata_orders%ROWTYPE;
  v_ref text;
BEGIN
  IF _order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ORDER_ID';
  END IF;

  SELECT *
    INTO v_ord
    FROM public.nata_orders
   WHERE id = _order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'NOT_FOUND');
  END IF;

  IF v_ord.payment_status <> 'paid' THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'NOT_PAID');
  END IF;

  IF v_ord.fulfillment_status <> 'queued' THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'ALREADY_IN_PROGRESS',
      'fulfillment_status', v_ord.fulfillment_status,
      'digiflazz_ref_id', v_ord.digiflazz_ref_id
    );
  END IF;

  v_ref := COALESCE(
    v_ord.digiflazz_ref_id,
    'NATA-' || upper(replace(left(v_ord.id::text, 13), '-', '')) || '-' || to_char(now(), 'YYMMDDHH24MISS')
  );

  UPDATE public.nata_orders
     SET fulfillment_status = 'dispatching',
         digiflazz_ref_id = v_ref,
         dispatched_at = now(),
         updated_at = now()
   WHERE id = v_ord.id;

  RETURN jsonb_build_object(
    'claimed', true,
    'order_id', v_ord.id,
    'invoice_number', v_ord.invoice_number,
    'digiflazz_ref_id', v_ref,
    'buyer_sku_code', v_ord.buyer_sku_code,
    'target_combined', v_ord.target_combined,
    'max_cost_idr', v_ord.max_cost_idr
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_claim_order_for_dispatch(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_claim_order_for_dispatch(uuid)
  TO service_role;

-- ============================================================================
-- ATOMIC RPC 4: Validasi & Klaim Kuota Voucher Promo (Anti Race Condition)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_redeem_voucher_atomic(
  _voucher_code text,
  _game_slug text,
  _order_amount bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text := upper(btrim(COALESCE(_voucher_code, '')));
  v_row public.nata_vouchers%ROWTYPE;
  v_discount bigint := 0;
BEGIN
  IF length(v_code) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kode voucher tidak valid.');
  END IF;

  SELECT *
    INTO v_row
    FROM public.nata_vouchers
   WHERE code = v_code
     FOR UPDATE;

  IF NOT FOUND OR NOT v_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kode voucher tidak ditemukan atau tidak aktif.');
  END IF;

  IF v_row.starts_at IS NOT NULL AND now() < v_row.starts_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Periode voucher belum dimulai.');
  END IF;

  IF v_row.ends_at IS NOT NULL AND now() > v_row.ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kode voucher sudah kedaluwarsa.');
  END IF;

  IF v_row.quota_total > 0 AND v_row.quota_used >= v_row.quota_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kuota kode voucher sudah habis.');
  END IF;

  IF v_row.game_slug IS NOT NULL AND btrim(v_row.game_slug) <> '' AND v_row.game_slug <> _game_slug THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kode voucher tidak berlaku untuk produk ini.');
  END IF;

  IF _order_amount < v_row.min_order_idr THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Minimal belanja untuk voucher ini Rp' || to_char(v_row.min_order_idr, 'FM999,999,999') || '.'
    );
  END IF;

  IF v_row.discount_type = 'percent' THEN
    v_discount := floor((_order_amount * v_row.discount_value) / 100.0);
    IF v_row.max_discount_idr > 0 THEN
      v_discount := LEAST(v_discount, v_row.max_discount_idr);
    END IF;
  ELSE
    v_discount := floor(v_row.discount_value);
  END IF;

  v_discount := LEAST(GREATEST(v_discount, 0), GREATEST(_order_amount - 1000, 0));

  UPDATE public.nata_vouchers
     SET quota_used = quota_used + 1,
         updated_at = now()
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_row.code,
    'discount_idr', v_discount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_redeem_voucher_atomic(text, text, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_redeem_voucher_atomic(text, text, bigint)
  TO service_role;

-- ============================================================================
-- ATOMIC RPC 5: Claim Kuota Flash Sale (Anti Oversell)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_claim_flash_sale_atomic(
  _flash_sale_id uuid,
  _buyer_sku_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fs public.nata_flash_sales%ROWTYPE;
BEGIN
  SELECT *
    INTO v_fs
    FROM public.nata_flash_sales
   WHERE id = _flash_sale_id
     AND buyer_sku_code = _buyer_sku_code
     FOR UPDATE;

  IF NOT FOUND OR NOT v_fs.is_active OR now() < v_fs.starts_at OR now() > v_fs.ends_at THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  IF v_fs.quota_used >= v_fs.quota_total THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  UPDATE public.nata_flash_sales
     SET quota_used = quota_used + 1,
         updated_at = now()
   WHERE id = v_fs.id;

  RETURN jsonb_build_object(
    'ok', true,
    'flash_sale_id', v_fs.id,
    'promo_price_idr', v_fs.promo_price_idr
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_claim_flash_sale_atomic(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_claim_flash_sale_atomic(uuid, text)
  TO service_role;
