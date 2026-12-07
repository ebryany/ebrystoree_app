-- ============================================================================
-- OPENWA WHATSAPP GATEWAY V2: SIKLUS TRANSAKSI LENGKAP & VARIASI PESAN UNIK
--
-- Menambahkan 7 event transaksional baru di atas 3 event awal sehingga mencakup
-- siklus lengkap Pembeli & Seller:
--   1. order.awaiting_payment    (Pembeli: pesanan dibuat, menunggu pembayaran + link bayar)
--   2. order.paid                (Pembeli: pembayaran terverifikasi lunas)
--   3. digital.ready             (Pembeli: produk digital / kode / akun siap diakses)
--   4. service.delivered         (Pembeli: hasil jasa dikirim seller, mendukung revisi v2+)
--   5. seller.new_order          (Seller: pesanan lunas baru masuk ke toko)
--   6. service.revision_requested(Seller: pembeli meminta revisi hasil jasa)
--   7. order.completed           (Seller: pesanan selesai & dana Rekber cair ke Saldo Toko)
--   8. topup.paid                (Pembeli: isi saldo Ebrystore berhasil masuk)
--   9. po.quoted                 (Pembeli: penawaran harga Pre-Order Custom siap ditinjau)
--  10. refund.completed          (Pembeli: pengembalian dana selesai diproses)
--
-- Keamanan:
--   - Skema privat `wa_private` tetap tertutup penuh dari `PUBLIC`, `anon`, `authenticated`.
--   - Overload 12-argumen lama `public.wa_save_config` dihapus sebelum definisi baru dibuat
--     agar tidak menimbulkan ambiguitas PostgREST (`PGRST203`).
--   - `public.wa_dispatch_log` tetap tidak menyimpan plaintext password/kode lisensi.
-- ============================================================================

ALTER TABLE wa_private.config
  ADD COLUMN IF NOT EXISTS send_on_order_awaiting_payment boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_on_seller_new_order boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_on_service_revision boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_on_order_completed boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_on_topup_paid boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_on_po_quoted boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_on_refund_completed boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS template_order_awaiting_payment text NOT NULL DEFAULT E'*{Menunggu Pembayaran|Tagihan Pesanan Aktif|Segera Lunasi Pesanan|Pesanan Menunggu Pelunasan} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {pesanan *{{product_name}}* sudah kami kunci untuk akunmu dan tinggal menunggu pembayaran.|tagihan untuk *{{product_name}}* sudah siap dan saat ini menunggu pembayaran.|selangkah lagi untuk mengaktifkan *{{product_name}}*, pesananmu tercatat menunggu pembayaran.|kami sudah menyiapkan pesanan *{{product_name}}* milikmu dengan status menunggu pelunasan.}\n\nNominal tagihan: *{{amount_due}}*{{deadline_line}}\n\n{Segera lunasi sebelum batas waktu berakhir lewat tautan pesanan ini:|Segera selesaikan pembayaran langsung di halaman pesananmu:|Buka tautan berikut untuk langsung melunasi pesanan:|Lunasi pesananmu sekarang melalui tautan resmi di bawah ini:}\n{{order_url}}\n\n{Begitu pembayaran terverifikasi, pesananmu otomatis jalan.|Pembayaran QRIS maupun Saldo Ebrystore diproses otomatis detik itu juga setelah lunas.|Jangan lewatkan batas waktunya supaya slot produk atau antrean pengerjaan tetap aman untukmu.|Setelah lunas, akses produk atau progres layanan langsung terbuka di akun Ebrystore milikmu.}',
  ADD COLUMN IF NOT EXISTS template_seller_new_order text NOT NULL DEFAULT E'*{Pesanan Baru Lunas|Order Masuk ke Toko|Pesanan Siap Diproses} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {ada pesanan baru yang sudah lunas masuk ke tokomu.|pembayaran pembeli untuk *{{product_name}}* baru saja terkonfirmasi lunas.|tokomu menerima pesanan baru yang siap segera ditindaklanjuti.}\n\nItem: *{{product_name}}*\nNilai transaksi: *{{total}}*\n\n{{status_note}}\n\nBuka detail pesanan di Dashboard Seller:\n{{order_url}}',
  ADD COLUMN IF NOT EXISTS template_service_revision text NOT NULL DEFAULT E'*{Permintaan Revisi Jasa|Catatan Revisi Pembeli|Revisi Pengerjaan Masuk} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {pembeli mengirim catatan revisi untuk pengerjaan *{{product_name}}*.|ada permintaan penyesuaian baru pada pesanan jasa *{{product_name}}*.|hasil kiriman jasa *{{product_name}}* perlu direvisi sesuai catatan pembeli.}\n\n{{status_note}}\n\nCek rincian revisi dan unggah pembaruan hasil di:\n{{order_url}}',
  ADD COLUMN IF NOT EXISTS template_order_completed text NOT NULL DEFAULT E'*{Transaksi Selesai & Dana Cair|Dana Rekber Diteruskan|Pesanan Tuntas} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {pesanan *{{product_name}}* telah dinyatakan selesai dan dana Rekber sudah masuk ke Saldo Toko.|kabar baik, transaksi *{{product_name}}* resmi tuntas dan hasil penjualannya sudah cair ke saldo tokomu.|pembeli telah menerima pesanan *{{product_name}}* sehingga dana transaksi diteruskan ke Saldo Toko.}\n\nNilai pesanan: *{{total}}*\n\nCek mutasi dan saldo siap tarik di:\n{{order_url}}',
  ADD COLUMN IF NOT EXISTS template_topup_paid text NOT NULL DEFAULT E'*{Saldo Ebrystore Masuk|Isi Saldo Berhasil|Top-Up Terkonfirmasi} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {isi saldo sebesar *{{total}}* sudah masuk ke dompet Ebrystore milikmu.|top-up *{{total}}* berhasil diverifikasi dan langsung menambah saldo akunmu.|dana top-up *{{total}}* sudah aktif di Saldo Ebrystore dan siap dipakai belanja.}\n\nCek saldo dan riwayat mutasi lengkap di:\n{{order_url}}',
  ADD COLUMN IF NOT EXISTS template_po_quoted text NOT NULL DEFAULT E'*{Penawaran Harga PO Siap|Estimasi Pre-Order Keluar|Rincian Biaya PO Custom} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {tim Ebrystore sudah menyusun penawaran harga untuk permintaan *{{product_name}}*.|rincian biaya dan skema pengerjaan untuk Pre-Order *{{product_name}}* sudah tersedia.|penawaran resmi untuk pengajuan PO *{{product_name}}* sudah bisa kamu tinjau sekarang.}\n\nEstimasi biaya: *{{total}}*{{deadline_line}}\n\nTinjau rincian penawaran dan konfirmasi kelanjutannya di:\n{{order_url}}',
  ADD COLUMN IF NOT EXISTS template_refund_completed text NOT NULL DEFAULT E'*{Pengembalian Dana Selesai|Refund Telah Diproses|Dana Refund Dikembalikan} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {pengembalian dana sebesar *{{total}}* telah selesai kami proses.|refund *{{total}}* untuk pengajuanmu sudah tuntas dikembalikan.|dana refund senilai *{{total}}* sudah resmi selesai diproses oleh tim Ebrystore.}\n\n{{status_note}}\n\nLihat bukti status pengembalian dana di:\n{{order_url}}';

-- Perbarui 3 template bawaan lama ke format variasi unik HANYA bila admin belum pernah memodifikasinya
UPDATE wa_private.config
SET
  template_order_paid = CASE
    WHEN template_order_paid = E'*Pembayaran Diterima - Ebrystore*\n\nHalo {{buyer_name}},\nPembayaran untuk pesanan *{{order_number}}* sudah kami terima.\n\nProduk: {{product_name}}\nTotal: {{total}}\n\n{{status_note}}\n\nPantau pesanan Anda di:\n{{order_url}}'
    THEN E'*{Pembayaran Terkonfirmasi|Pembayaran Lunas|Dana Pesanan Diterima} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {pembayaran untuk *{{product_name}}* senilai *{{total}}* sudah masuk dengan aman.|terima kasih, pelunasan pesanan *{{product_name}}* (*{{total}}*) telah terverifikasi otomatis.|kami sudah menerima pembayaran *{{total}}* untuk pesanan *{{product_name}}* milikmu.}\n\n{{status_note}}\n\nPantau rincian pesananmu kapan saja di:\n{{order_url}}'
    ELSE template_order_paid
  END,
  template_digital_ready = CASE
    WHEN template_digital_ready = E'*Produk Siap Diakses - Ebrystore*\n\nHalo {{buyer_name}},\nPesanan *{{order_number}}* untuk *{{product_name}}* sudah siap digunakan.\n\n{{delivery_content}}\n\nBuka detail & unduhan resmi di:\n{{order_url}}\n\nTerima kasih sudah berbelanja di Ebrystore.'
    THEN E'*{Produk Digital Siap|Akses Produk Aktif|Pesanan Siap Digunakan} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {*{{product_name}}* pesananmu sudah aktif dan siap langsung dipakai.|akses untuk *{{product_name}}* sudah selesai disiapkan di akunmu.|pesanan *{{product_name}}* milikmu sudah tuntas diproses dan siap dibuka.}\n\n{{delivery_content}}\n\nBuka halaman akses & unduhan resmi di:\n{{order_url}}'
    ELSE template_digital_ready
  END,
  template_service_delivered = CASE
    WHEN template_service_delivered = E'*Hasil Jasa Sudah Dikirim - Ebrystore*\n\nHalo {{buyer_name}},\nSeller telah mengirim hasil pengerjaan untuk pesanan *{{order_number}}* (*{{product_name}}*).\n\nSilakan tinjau hasilnya di Dashboard Pesanan:\n{{order_url}}'
    THEN E'*{Hasil Pengerjaan Dikirim|Kiriman Jasa Siap Ditinjau|Seller Mengirim Hasil Jasa} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {seller baru saja mengunggah hasil pengerjaan untuk *{{product_name}}*.|hasil layanan *{{product_name}}* sudah diserahkan oleh seller dan menunggu tinjauanmu.|kiriman terbaru untuk pesanan jasa *{{product_name}}* sudah tersedia di ruang pesanan.}\n\nPeriksa berkas hasil, setujui penyelesaian, atau ajukan revisi melalui:\n{{order_url}}'
    ELSE template_service_delivered
  END
WHERE singleton = true;

CREATE OR REPLACE FUNCTION public.wa_read_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'schema_version', 2,
    'enabled', enabled,
    'activated_at', activated_at,
    'session_name', session_name,
    'session_id', session_id,
    'send_on_order_awaiting_payment', send_on_order_awaiting_payment,
    'send_on_order_paid', send_on_order_paid,
    'send_on_digital_ready', send_on_digital_ready,
    'send_on_service_delivered', send_on_service_delivered,
    'send_on_seller_new_order', send_on_seller_new_order,
    'send_on_service_revision', send_on_service_revision,
    'send_on_order_completed', send_on_order_completed,
    'send_on_topup_paid', send_on_topup_paid,
    'send_on_po_quoted', send_on_po_quoted,
    'send_on_refund_completed', send_on_refund_completed,
    'send_credentials_in_wa', send_credentials_in_wa,
    'template_order_awaiting_payment', template_order_awaiting_payment,
    'template_order_paid', template_order_paid,
    'template_digital_ready', template_digital_ready,
    'template_service_delivered', template_service_delivered,
    'template_seller_new_order', template_seller_new_order,
    'template_service_revision', template_service_revision,
    'template_order_completed', template_order_completed,
    'template_topup_paid', template_topup_paid,
    'template_po_quoted', template_po_quoted,
    'template_refund_completed', template_refund_completed,
    'updated_at', updated_at
  )
  FROM wa_private.config
  WHERE singleton = true;
$$;

REVOKE ALL ON FUNCTION public.wa_read_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_read_config() TO service_role;

-- Hapus signature 12-argumen lama terlebih dahulu agar tidak terjadi overload ambigu (PGRST203)
DROP FUNCTION IF EXISTS public.wa_save_config(
  uuid, boolean, text, text, boolean, boolean, boolean, boolean, boolean, text, text, text
);

CREATE OR REPLACE FUNCTION public.wa_save_config(
  _actor_id uuid,
  _enabled boolean DEFAULT NULL,
  _session_name text DEFAULT NULL,
  _session_id text DEFAULT NULL,
  _clear_session_id boolean DEFAULT false,
  _send_on_order_paid boolean DEFAULT NULL,
  _send_on_digital_ready boolean DEFAULT NULL,
  _send_on_service_delivered boolean DEFAULT NULL,
  _send_credentials_in_wa boolean DEFAULT NULL,
  _template_order_paid text DEFAULT NULL,
  _template_digital_ready text DEFAULT NULL,
  _template_service_delivered text DEFAULT NULL,
  _send_on_order_awaiting_payment boolean DEFAULT NULL,
  _send_on_seller_new_order boolean DEFAULT NULL,
  _send_on_service_revision boolean DEFAULT NULL,
  _send_on_order_completed boolean DEFAULT NULL,
  _send_on_topup_paid boolean DEFAULT NULL,
  _send_on_po_quoted boolean DEFAULT NULL,
  _send_on_refund_completed boolean DEFAULT NULL,
  _template_order_awaiting_payment text DEFAULT NULL,
  _template_seller_new_order text DEFAULT NULL,
  _template_service_revision text DEFAULT NULL,
  _template_order_completed text DEFAULT NULL,
  _template_topup_paid text DEFAULT NULL,
  _template_po_quoted text DEFAULT NULL,
  _template_refund_completed text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cur wa_private.config;
  next_enabled boolean;
  next_activated_at timestamptz;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO cur FROM wa_private.config WHERE singleton = true FOR UPDATE;

  next_enabled := COALESCE(_enabled, cur.enabled);
  IF NOT cur.enabled AND next_enabled THEN
    next_activated_at := now();
  ELSE
    next_activated_at := cur.activated_at;
  END IF;

  UPDATE wa_private.config
  SET
    enabled = next_enabled,
    activated_at = next_activated_at,
    session_name = COALESCE(NULLIF(trim(_session_name), ''), cur.session_name),
    session_id = CASE
      WHEN COALESCE(_clear_session_id, false) THEN NULL
      WHEN _session_id IS NOT NULL THEN NULLIF(trim(_session_id), '')
      ELSE cur.session_id
    END,
    send_on_order_awaiting_payment = COALESCE(_send_on_order_awaiting_payment, cur.send_on_order_awaiting_payment),
    send_on_order_paid = COALESCE(_send_on_order_paid, cur.send_on_order_paid),
    send_on_digital_ready = COALESCE(_send_on_digital_ready, cur.send_on_digital_ready),
    send_on_service_delivered = COALESCE(_send_on_service_delivered, cur.send_on_service_delivered),
    send_on_seller_new_order = COALESCE(_send_on_seller_new_order, cur.send_on_seller_new_order),
    send_on_service_revision = COALESCE(_send_on_service_revision, cur.send_on_service_revision),
    send_on_order_completed = COALESCE(_send_on_order_completed, cur.send_on_order_completed),
    send_on_topup_paid = COALESCE(_send_on_topup_paid, cur.send_on_topup_paid),
    send_on_po_quoted = COALESCE(_send_on_po_quoted, cur.send_on_po_quoted),
    send_on_refund_completed = COALESCE(_send_on_refund_completed, cur.send_on_refund_completed),
    send_credentials_in_wa = COALESCE(_send_credentials_in_wa, cur.send_credentials_in_wa),
    template_order_awaiting_payment = COALESCE(NULLIF(trim(_template_order_awaiting_payment), ''), cur.template_order_awaiting_payment),
    template_order_paid = COALESCE(NULLIF(trim(_template_order_paid), ''), cur.template_order_paid),
    template_digital_ready = COALESCE(NULLIF(trim(_template_digital_ready), ''), cur.template_digital_ready),
    template_service_delivered = COALESCE(NULLIF(trim(_template_service_delivered), ''), cur.template_service_delivered),
    template_seller_new_order = COALESCE(NULLIF(trim(_template_seller_new_order), ''), cur.template_seller_new_order),
    template_service_revision = COALESCE(NULLIF(trim(_template_service_revision), ''), cur.template_service_revision),
    template_order_completed = COALESCE(NULLIF(trim(_template_order_completed), ''), cur.template_order_completed),
    template_topup_paid = COALESCE(NULLIF(trim(_template_topup_paid), ''), cur.template_topup_paid),
    template_po_quoted = COALESCE(NULLIF(trim(_template_po_quoted), ''), cur.template_po_quoted),
    template_refund_completed = COALESCE(NULLIF(trim(_template_refund_completed), ''), cur.template_refund_completed),
    updated_at = now(),
    updated_by = _actor_id
  WHERE singleton = true;

  RETURN public.wa_read_config();
END;
$$;

REVOKE ALL ON FUNCTION public.wa_save_config(
  uuid, boolean, text, text, boolean,
  boolean, boolean, boolean, boolean,
  text, text, text,
  boolean, boolean, boolean, boolean, boolean, boolean, boolean,
  text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.wa_save_config(
  uuid, boolean, text, text, boolean,
  boolean, boolean, boolean, boolean,
  text, text, text,
  boolean, boolean, boolean, boolean, boolean, boolean, boolean,
  text, text, text, text, text, text, text
) TO service_role;

-- Perluas daftar event yang diizinkan di log idempoten WhatsApp
ALTER TABLE public.wa_dispatch_log
  DROP CONSTRAINT IF EXISTS wa_dispatch_log_event_check;

ALTER TABLE public.wa_dispatch_log
  ADD CONSTRAINT wa_dispatch_log_event_check CHECK (
    event IN (
      'order.awaiting_payment',
      'order.paid',
      'digital.ready',
      'service.delivered',
      'seller.new_order',
      'service.revision_requested',
      'order.completed',
      'topup.paid',
      'po.quoted',
      'refund.completed'
    )
  );
