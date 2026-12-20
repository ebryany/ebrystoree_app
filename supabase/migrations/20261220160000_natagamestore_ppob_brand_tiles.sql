-- ============================================================================
-- NATAGAMESTORE - Seed 12 Tile Brand PPOB Resmi (7 Operator Seluler + 5 E-Wallet)
-- Idempoten (ON CONFLICT (slug) DO NOTHING) tanpa mengubah/menghapus tile umum.
-- ============================================================================

INSERT INTO public.nata_games (
  slug, name, publisher, category, digiflazz_brands, digiflazz_categories,
  accent_hex, input_mode, user_id_label, user_id_placeholder, zone_id_label, zone_id_placeholder,
  server_options, id_guide, description, is_popular, is_active, sort_order
)
VALUES
  -- 7 Operator Seluler Indonesia (mencakup Pulsa & Paket Data sekaligus)
  (
    'telkomsel', 'Telkomsel', 'PT Telekomunikasi Selular', 'pulsa',
    ARRAY['TELKOMSEL'], ARRAY['Pulsa', 'Data'],
    '#E11D48', 'phone_number', 'Nomor HP Telkomsel', '0812xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP Telkomsel aktif (SimPATI, AS, Loop) diawali 08.',
    'Isi pulsa reguler dan paket data Telkomsel otomatis 24 jam via QRIS 0% biaya admin.',
    true, true, 105
  ),
  (
    'indosat', 'Indosat IM3', 'PT Indosat Tbk', 'pulsa',
    ARRAY['INDOSAT'], ARRAY['Pulsa', 'Data'],
    '#F59E0B', 'phone_number', 'Nomor HP Indosat IM3', '0857xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP Indosat IM3 / Mentari aktif diawali 08.',
    'Pulsa dan kuota internet Indosat IM3 proses cepat hitungan detik.',
    false, true, 106
  ),
  (
    'xl', 'XL Axiata', 'PT XL Axiata Tbk', 'pulsa',
    ARRAY['XL'], ARRAY['Pulsa', 'Data'],
    '#10B981', 'phone_number', 'Nomor HP XL', '0818xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP XL aktif diawali 08.',
    'Isi pulsa dan paket data XL Axiata otomatis 24 jam tanpa login.',
    false, true, 107
  ),
  (
    'axis', 'AXIS', 'PT XL Axiata Tbk', 'pulsa',
    ARRAY['AXIS'], ARRAY['Pulsa', 'Data'],
    '#E11D48', 'phone_number', 'Nomor HP AXIS', '0838xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP AXIS aktif diawali 08.',
    'Pulsa dan paket Bronet / OWSEM AXIS langsung masuk ke nomor tujuan.',
    false, true, 108
  ),
  (
    'tri', 'Tri (3)', 'Indosat Ooredoo Hutchison', 'pulsa',
    ARRAY['TRI', 'THREE'], ARRAY['Pulsa', 'Data'],
    '#E11D48', 'phone_number', 'Nomor HP Tri (3)', '0896xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP Tri (3) aktif diawali 089.',
    'Isi pulsa dan paket data AlwaysOn / Happy Tri otomatis 24 jam.',
    false, true, 109
  ),
  (
    'smartfren', 'Smartfren', 'PT Smartfren Telecom Tbk', 'pulsa',
    ARRAY['SMARTFREN'], ARRAY['Pulsa', 'Data'],
    '#E11D48', 'phone_number', 'Nomor HP Smartfren', '0881xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP Smartfren aktif diawali 088.',
    'Pulsa dan paket kuota Unlimited / Nonstop Smartfren proses instan.',
    false, true, 110
  ),
  (
    'byu', 'by.U', 'PT Telekomunikasi Selular', 'pulsa',
    ARRAY['BY.U', 'BYU'], ARRAY['Pulsa', 'Data'],
    '#F59E0B', 'phone_number', 'Nomor HP by.U', '0851xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP by.U aktif diawali 0851.',
    'Top-up pulsa dan kuota data kartu digital by.U otomatis 24 jam.',
    false, true, 111
  ),

  -- 5 E-Wallet Populer Indonesia
  (
    'dana', 'DANA', 'PT Espay Debit Indonesia Koe', 'ewallet',
    ARRAY['DANA'], ARRAY['E-Money'],
    '#10B981', 'phone_number', 'Nomor HP Akun DANA', '0812xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP yang terdaftar di aplikasi DANA Anda.',
    'Top-up saldo DANA otomatis 24 jam dengan pembayaran QRIS tanpa login.',
    true, true, 125
  ),
  (
    'gopay', 'GoPay', 'PT GoTo Gojek Tokopedia Tbk', 'ewallet',
    ARRAY['GO PAY', 'GOPAY'], ARRAY['E-Money'],
    '#10B981', 'phone_number', 'Nomor HP Akun GoPay', '0812xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP terdaftar pada akun GoPay / Gojek Anda.',
    'Isi saldo GoPay Customer & Driver cepat dan transparan 24 jam.',
    true, true, 126
  ),
  (
    'ovo', 'OVO', 'PT Visionet Internasional', 'ewallet',
    ARRAY['OVO'], ARRAY['E-Money'],
    '#E11D48', 'phone_number', 'Nomor HP Akun OVO', '0812xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP yang terdaftar pada akun OVO aktif Anda.',
    'Top-up saldo OVO Cash otomatis hitungan detik dengan struk SN resmi.',
    false, true, 127
  ),
  (
    'shopeepay', 'ShopeePay', 'PT AirPay International Indonesia', 'ewallet',
    ARRAY['SHOPEE PAY', 'SHOPEEPAY'], ARRAY['E-Money'],
    '#F59E0B', 'phone_number', 'Nomor HP Akun ShopeePay', '0812xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP yang terdaftar pada akun Shopee / ShopeePay Anda.',
    'Isi saldo ShopeePay otomatis 24 jam tanpa biaya admin tambahan.',
    false, true, 128
  ),
  (
    'linkaja', 'LinkAja', 'PT Fintek Karya Nusantara', 'ewallet',
    ARRAY['LINKAJA', 'LINK AJA'], ARRAY['E-Money'],
    '#E11D48', 'phone_number', 'Nomor HP Akun LinkAja', '0812xxxxxxxx', '', '',
    '[]'::jsonb,
    'Masukkan nomor HP yang terdaftar pada akun LinkAja Anda.',
    'Top-up saldo LinkAja cepat, aman, dan otomatis 24 jam.',
    false, true, 129
  )
ON CONFLICT (slug) DO NOTHING;
