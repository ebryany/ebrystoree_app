/**
 * Helper isomorfik (aman untuk SSR, browser, dan unit test) untuk integrasi
 * WhatsApp Gateway OpenWA (`rmyndharis/OpenWA`).
 *
 * Fitur utama:
 * - Mendukung 10 event siklus transaksi lengkap (Pembeli & Seller Toko).
 * - Mesin variasi frasa deterministik (`{opsi A|opsi B|opsi C}`) berbasis FNV-1a seed
 *   yang dijalankan SEBELUM substitusi variabel `{{token}}` agar kata-kata pesan WhatsApp
 *   unik di tiap transaksi (anti-monoton & anti-ban OpenWA), tanpa pernah mengubah
 *   data pengguna seperti password akun, kode voucher, atau nama produk.
 */

import { decodeAccount } from "./account-stock";

export const WA_DISPATCH_EVENTS = [
  "order.awaiting_payment",
  "order.cancelled",
  "order.paid",
  "digital.ready",
  "service.delivered",
  "seller.new_order",
  "service.revision_requested",
  "order.completed",
  "topup.paid",
  "po.quoted",
  "refund.completed",
] as const;

export type WaDispatchEvent = (typeof WA_DISPATCH_EVENTS)[number];
export type WaDispatchStatus = "pending" | "sent" | "failed" | "skipped";

export type WaGatewayConfigDTO = {
  schema_version?: number;
  enabled: boolean;
  activated_at: string;
  session_name: string;
  session_id: string | null;
  send_on_order_awaiting_payment: boolean;
  send_on_order_cancelled: boolean;
  send_on_order_paid: boolean;
  send_on_digital_ready: boolean;
  send_on_service_delivered: boolean;
  send_on_seller_new_order: boolean;
  send_on_service_revision: boolean;
  send_on_order_completed: boolean;
  send_on_topup_paid: boolean;
  send_on_po_quoted: boolean;
  send_on_refund_completed: boolean;
  send_credentials_in_wa: boolean;
  template_order_awaiting_payment: string;
  template_order_cancelled: string;
  template_order_paid: string;
  template_digital_ready: string;
  template_service_delivered: string;
  template_seller_new_order: string;
  template_service_revision: string;
  template_order_completed: string;
  template_topup_paid: string;
  template_po_quoted: string;
  template_refund_completed: string;
  updated_at: string;
};

export type WaDeliveryItemInput = {
  productName: string;
  quantity: number;
  deliveryMode: "shared" | "unique" | "code" | string;
  codeKind?: "code" | "account" | string | null;
  usageNotes?: string | null;
  fileName?: string | null;
  codeValue?: string | null;
};

export const DEFAULT_WA_TEMPLATES = {
  order_awaiting_payment: [
    "*{Menunggu Pembayaran|Tagihan Pesanan Aktif|Segera Lunasi Pesanan|Pesanan Menunggu Pelunasan} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {pesanan *{{product_name}}* sudah kami kunci untuk akunmu dan tinggal menunggu pembayaran.|tagihan untuk *{{product_name}}* sudah siap dan saat ini menunggu pembayaran.|selangkah lagi untuk mengaktifkan *{{product_name}}*, pesananmu tercatat menunggu pembayaran.|kami sudah menyiapkan pesanan *{{product_name}}* milikmu dengan status menunggu pelunasan.}",
    "",
    "Nominal tagihan: *{{amount_due}}*{{deadline_line}}",
    "",
    "{Segera lunasi sebelum batas waktu berakhir lewat tautan pesanan ini:|Segera selesaikan pembayaran langsung di halaman pesananmu:|Buka tautan berikut untuk langsung melunasi pesanan:|Lunasi pesananmu sekarang melalui tautan resmi di bawah ini:}",
    "{{order_url}}",
    "",
    "{Begitu pembayaran terverifikasi, pesananmu otomatis jalan.|Pembayaran QRIS maupun Saldo Ebrystore diproses otomatis detik itu juga setelah lunas.|Jangan lewatkan batas waktunya supaya slot produk atau antrean pengerjaan tetap aman untukmu.|Setelah lunas, akses produk atau progres layanan langsung terbuka di akun Ebrystore milikmu.}",
  ].join("\n"),
  order_cancelled: [
    "*{Pesanan Dibatalkan|Pembatalan Pesanan Tercatat|Tagihan Pesanan Ditutup|Status Pesanan: Dibatalkan} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {{cancel_intro}}",
    "",
    "{{status_note}}",
    "",
    "{Kalau kamu berubah pikiran atau ingin memilih produk lain, cek rinciannya kapan saja di:|Lihat detail riwayat pembatalan atau pesan kembali produk pilihanmu lewat tautan ini:|Detail status pesanan tetap tersimpan rapi di akunmu dan bisa dibuka melalui:|Jika tadi ingin mengganti pilihan varian dan memesan ulang, kamu bisa buka halaman pesanan di:}",
    "{{order_url}}",
  ].join("\n"),
  order_paid: [
    "*{Pembayaran Terkonfirmasi|Pembayaran Lunas|Dana Pesanan Diterima} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {pembayaran untuk *{{product_name}}* senilai *{{total}}* sudah masuk dengan aman.|terima kasih, pelunasan pesanan *{{product_name}}* (*{{total}}*) telah terverifikasi otomatis.|kami sudah menerima pembayaran *{{total}}* untuk pesanan *{{product_name}}* milikmu.}",
    "",
    "{{status_note}}",
    "",
    "Pantau rincian pesananmu kapan saja di:",
    "{{order_url}}",
  ].join("\n"),
  digital_ready: [
    "*{Produk Digital Siap|Akses Produk Aktif|Pesanan Siap Digunakan} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {*{{product_name}}* pesananmu sudah aktif dan siap langsung dipakai.|akses untuk *{{product_name}}* sudah selesai disiapkan di akunmu.|pesanan *{{product_name}}* milikmu sudah tuntas diproses dan siap dibuka.}",
    "",
    "{{delivery_content}}",
    "",
    "Buka halaman akses & unduhan resmi di:",
    "{{order_url}}",
  ].join("\n"),
  service_delivered: [
    "*{Hasil Pengerjaan Dikirim|Kiriman Jasa Siap Ditinjau|Seller Mengirim Hasil Jasa} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {seller baru saja mengunggah hasil pengerjaan untuk *{{product_name}}*.|hasil layanan *{{product_name}}* sudah diserahkan oleh seller dan menunggu tinjauanmu.|kiriman terbaru untuk pesanan jasa *{{product_name}}* sudah tersedia di ruang pesanan.}",
    "",
    "Periksa berkas hasil, setujui penyelesaian, atau ajukan revisi melalui:",
    "{{order_url}}",
  ].join("\n"),
  seller_new_order: [
    "*{Pesanan Baru Lunas|Order Masuk ke Toko|Pesanan Siap Diproses} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {ada pesanan baru yang sudah lunas masuk ke tokomu.|pembayaran pembeli untuk *{{product_name}}* baru saja terkonfirmasi lunas.|tokomu menerima pesanan baru yang siap segera ditindaklanjuti.}",
    "",
    "Item: *{{product_name}}*",
    "Nilai transaksi: *{{total}}*",
    "",
    "{{status_note}}",
    "",
    "Buka detail pesanan di Dashboard Seller:",
    "{{order_url}}",
  ].join("\n"),
  service_revision: [
    "*{Permintaan Revisi Jasa|Catatan Revisi Pembeli|Revisi Pengerjaan Masuk} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {pembeli mengirim catatan revisi untuk pengerjaan *{{product_name}}*.|ada permintaan penyesuaian baru pada pesanan jasa *{{product_name}}*.|hasil kiriman jasa *{{product_name}}* perlu direvisi sesuai catatan pembeli.}",
    "",
    "{{status_note}}",
    "",
    "Cek rincian revisi dan unggah pembaruan hasil di:",
    "{{order_url}}",
  ].join("\n"),
  order_completed: [
    "*{Transaksi Selesai & Dana Cair|Dana Rekber Diteruskan|Pesanan Tuntas} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {pesanan *{{product_name}}* telah dinyatakan selesai dan dana Rekber sudah masuk ke Saldo Toko.|kabar baik, transaksi *{{product_name}}* resmi tuntas dan hasil penjualannya sudah cair ke saldo tokomu.|pembeli telah menerima pesanan *{{product_name}}* sehingga dana transaksi diteruskan ke Saldo Toko.}",
    "",
    "Nilai pesanan: *{{total}}*",
    "",
    "Cek mutasi dan saldo siap tarik di:",
    "{{order_url}}",
  ].join("\n"),
  topup_paid: [
    "*{Saldo Ebrystore Masuk|Isi Saldo Berhasil|Top-Up Terkonfirmasi} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {isi saldo sebesar *{{total}}* sudah masuk ke dompet Ebrystore milikmu.|top-up *{{total}}* berhasil diverifikasi dan langsung menambah saldo akunmu.|dana top-up *{{total}}* sudah aktif di Saldo Ebrystore dan siap dipakai belanja.}",
    "",
    "Cek saldo dan riwayat mutasi lengkap di:",
    "{{order_url}}",
  ].join("\n"),
  po_quoted: [
    "*{Penawaran Harga PO Siap|Estimasi Pre-Order Keluar|Rincian Biaya PO Custom} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {tim Ebrystore sudah menyusun penawaran harga untuk permintaan *{{product_name}}*.|rincian biaya dan skema pengerjaan untuk Pre-Order *{{product_name}}* sudah tersedia.|penawaran resmi untuk pengajuan PO *{{product_name}}* sudah bisa kamu tinjau sekarang.}",
    "",
    "Estimasi biaya: *{{total}}*{{deadline_line}}",
    "",
    "Tinjau rincian penawaran dan konfirmasi kelanjutannya di:",
    "{{order_url}}",
  ].join("\n"),
  refund_completed: [
    "*{Pengembalian Dana Selesai|Refund Telah Diproses|Dana Refund Dikembalikan} · {{order_number}}*",
    "",
    "{Hai|Halo} {{buyer_name}}, {pengembalian dana sebesar *{{total}}* telah selesai kami proses.|refund *{{total}}* untuk pengajuanmu sudah tuntas dikembalikan.|dana refund senilai *{{total}}* sudah resmi selesai diproses oleh tim Ebrystore.}",
    "",
    "{{status_note}}",
    "",
    "Lihat bukti status pengembalian dana di:",
    "{{order_url}}",
  ].join("\n"),
} as const;

export type WaTemplateKey = keyof typeof DEFAULT_WA_TEMPLATES;

export const WA_EVENT_META: ReadonlyArray<{
  event: WaDispatchEvent;
  templateKey: WaTemplateKey;
  audience: "buyer" | "seller";
  label: string;
  shortDesc: string;
}> = [
  {
    event: "order.awaiting_payment",
    templateKey: "order_awaiting_payment",
    audience: "buyer",
    label: "Pesanan Dibuat (Menunggu Pembayaran)",
    shortDesc:
      "Terkirim otomatis sesaat setelah pembeli membuat pesanan yang belum lunas, lengkap dengan sisa tagihan, batas waktu, dan tautan bayar.",
  },
  {
    event: "order.cancelled",
    templateKey: "order_cancelled",
    audience: "buyer",
    label: "Pesanan Dibatalkan / Tagihan Ditutup",
    shortDesc:
      "Terkirim interaktif saat pembeli membatalkan pesanan (maupun saat tagihan ditutup kedaluwarsa), lengkap dengan info pengembalian saldo bila ada.",
  },
  {
    event: "order.paid",
    templateKey: "order_paid",
    audience: "buyer",
    label: "Konfirmasi Pembayaran Lunas",
    shortDesc:
      "Terkirim segera setelah pembayaran QRIS, Saldo Ebrystore, atau transfer manual diverifikasi sah.",
  },
  {
    event: "digital.ready",
    templateKey: "digital_ready",
    audience: "buyer",
    label: "Produk Digital Siap Diakses",
    shortDesc:
      "Menyertakan kode voucher/akun atau ringkasan berkas beserta tautan unduhan resmi Dashboard.",
  },
  {
    event: "service.delivered",
    templateKey: "service_delivered",
    audience: "buyer",
    label: "Hasil Jasa Dikirim Seller",
    shortDesc:
      "Mengabari pembeli jasa marketplace setiap kali seller mengirim hasil pengerjaan (termasuk kiriman revisi v2+).",
  },
  {
    event: "topup.paid",
    templateKey: "topup_paid",
    audience: "buyer",
    label: "Isi Saldo Ebrystore Berhasil",
    shortDesc:
      "Terkirim saat top-up saldo via QRIS otomatis maupun verifikasi transfer manual berhasil masuk ke dompet pembeli.",
  },
  {
    event: "po.quoted",
    templateKey: "po_quoted",
    audience: "buyer",
    label: "Penawaran Harga Pre-Order (PO) Keluar",
    shortDesc:
      "Mengabari pemohon PO Custom saat tim selesai menyusun estimasi biaya dan persentase DP beserta tautan konfirmasi.",
  },
  {
    event: "refund.completed",
    templateKey: "refund_completed",
    audience: "buyer",
    label: "Pengembalian Dana (Refund) Selesai",
    shortDesc:
      "Mengabari pembeli saat proses refund telah tuntas dikembalikan beserta nomor referensi pengembalian.",
  },
  {
    event: "seller.new_order",
    templateKey: "seller_new_order",
    audience: "seller",
    label: "Pesanan Baru Lunas Masuk ke Toko (Seller)",
    shortDesc:
      "Mengabari pemilik toko ketika ada pesanan produk atau jasa yang sudah lunas dan siap segera ditindaklanjuti.",
  },
  {
    event: "service.revision_requested",
    templateKey: "service_revision",
    audience: "seller",
    label: "Permintaan Revisi Jasa dari Pembeli (Seller)",
    shortDesc:
      "Mengabari seller jasa saat pembeli mengajukan catatan revisi agar tenggat pengerjaan ulang tetap terjaga.",
  },
  {
    event: "order.completed",
    templateKey: "order_completed",
    audience: "seller",
    label: "Transaksi Selesai & Dana Rekber Cair (Seller)",
    shortDesc:
      "Mengabari pemilik toko saat pesanan resmi tuntas diterima pembeli dan dana diteruskan ke Saldo Toko.",
  },
] as const;

export const WA_TEMPLATE_VARIABLES = [
  { token: "{{buyer_name}}", label: "Nama penerima (panggilan)" },
  { token: "{{order_number}}", label: "Nomor pesanan / topup / PO / refund" },
  { token: "{{product_name}}", label: "Nama produk / jasa / judul PO" },
  { token: "{{total}}", label: "Total nominal (Rp...)" },
  { token: "{{amount_due}}", label: "Tagihan yang harus dilunasi" },
  { token: "{{deadline_line}}", label: "Baris batas waktu bayar / DP" },
  { token: "{{cancel_intro}}", label: "Kalimat pembuka pembatalan" },
  { token: "{{status_note}}", label: "Catatan status kontekstual" },
  { token: "{{delivery_content}}", label: "Isi kode/akun/ringkasan file" },
  { token: "{{order_url}}", label: "Tautan langsung halaman transaksi" },
  { token: "{opsi A|opsi B}", label: "Variasi kata unik otomatis" },
] as const;

/** Ambil nama depan yang ramah dan ringkas untuk sapaan pesan WhatsApp. */
export function extractWaFirstName(
  fullName: string | null | undefined,
  fallback = "Kak",
): string {
  const cleaned = (fullName ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  const first = cleaned.split(" ")[0]?.replace(/^[@#]+/, "").trim() ?? "";
  if (first.length < 2) return cleaned.slice(0, 24);
  return first.slice(0, 24);
}

/** Format tenggat waktu ke zona WIB yang ringkas dan mudah dibaca di WhatsApp. */
export function formatWaDeadlineWib(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    const formatted = new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(ms));
    return `${formatted} WIB`;
  } catch {
    return null;
  }
}

/** Hash 32-bit deterministik (FNV-1a + Murmur3 fmix32 avalanche) agar variasi tersebar merata. */
export function hashWaSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Resolusi grup variasi `{opsi 1|opsi 2|opsi 3}` secara deterministik dari `seed`.
 * Token `{{variabel}}` di dalam opsi di-mask sementara agar cabang seperti
 * `{pesanan *{{product_name}}* siap|akses *{{product_name}}* aktif}` terproses penuh,
 * sementara nilai data pengguna baru disubstitusikan sesudahnya sehingga 100% kebal mutasi.
 */
export function resolveWaSpintax(template: string, seed = "ebrystore"): string {
  const safeTemplate = template.replace(/[\uE000\uE001]/g, "");
  const masked = safeTemplate.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, "\uE000$1\uE001");
  let groupIndex = 0;
  const spun = masked.replace(/\{([^{}\n]+\|[^{}\n]+)\}/g, (_full, inner: string) => {
    const options = inner
      .split("|")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (options.length === 0) return "";
    const h = hashWaSeed(`${seed}#${groupIndex}`);
    groupIndex += 1;
    return options[h % options.length]!;
  });
  return spun.replace(/\uE000([a-zA-Z0-9_]+)\uE001/g, "{{$1}}");
}

/**
 * Normalisasi nomor WhatsApp ke digit internasional tanpa `+` (contoh: `6281234567890`).
 * Mendukung format lokal Indonesia (`08...`, `8...`, `+628...`, `628...`) maupun internasional valid.
 */
export function normalizeWhatsAppDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasLeadingPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`;
  } else if (!hasLeadingPlus && digits.startsWith("8") && digits.length >= 9 && digits.length <= 13) {
    digits = `62${digits}`;
  }

  // Batas E.164 internasional yang diterima WhatsApp/OpenWA (8 - 15 digit)
  if (!/^[1-9][0-9]{7,14}$/.test(digits)) return null;
  // Khusus nomor Indonesia (62): minimal 10 digit total (mis. 6281234567)
  if (digits.startsWith("62") && digits.length < 10) return null;
  return digits;
}

/** Konversi nomor mentah ke format OpenWA individual chatId (`628...@c.us`). */
export function toOpenWaChatId(raw: string | null | undefined): string | null {
  const digits = normalizeWhatsAppDigits(raw);
  return digits ? `${digits}@c.us` : null;
}

/** Masking PII nomor WhatsApp untuk tabel log admin (`62812****7890`). */
export function maskWhatsAppPhone(raw: string | null | undefined): string {
  const digits = normalizeWhatsAppDigits(raw) ?? (raw ?? "").replace(/\D/g, "");
  if (!digits) return "-";
  if (digits.length <= 6) return `${digits.slice(0, 2)}****`;
  return `${digits.slice(0, 5)}****${digits.slice(-4)}`;
}

/** Format nominal rupiah tanpa simbol khusus yang mengganggu WhatsApp. */
export function formatWaRupiah(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  return `Rp${n.toLocaleString("id-ID")}`;
}

/**
 * Render template pesan dengan resolusi variasi `{opsi A|opsi B}` terlebih dahulu,
 * lalu penggantian literal aman `{{token}}` (sehingga nilai rahasia/user di dalam `vars`
 * tidak pernah terpengaruh spintax) dan batas aman 4.000 karakter.
 */
export function renderWhatsAppTemplate(
  template: string,
  vars: Record<string, string | null | undefined>,
  seed = "ebrystore-default",
): string {
  let rendered = resolveWaSpintax(template, seed);
  rendered = rendered.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (full, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) return full;
    const val = vars[key];
    return key.endsWith("_line")
      ? (val ?? "").replace(/[ \t]+$/g, "")
      : (val ?? "").trim();
  });
  rendered = rendered
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (rendered.length > 4000) {
    return `${rendered.slice(0, 3980)}\n\n(Dipotong, lihat detail lengkap di Dashboard)`;
  }
  return rendered;
}

/**
 * Susun ringkasan pengiriman produk digital untuk dikirim lewat WhatsApp.
 * - Produk `code`/`account`/Lhie: tampilkan detail langsung bila `includeCredentials=true`,
 *   atau arahkan ke Dashboard bila admin mematikan pengiriman kredensial di WA.
 * - Produk `shared`/`unique` (File): kirim ringkasan nama file + catatan pemakaian +
 *   arahan unduh aman di Dashboard (tidak pernah membakar kuota download atau link 5 menit).
 */
export function formatDigitalDeliverySnippet(
  items: WaDeliveryItemInput[],
  includeCredentials: boolean,
): string {
  if (items.length === 0) {
    return "Produk digitalmu sudah aktif dan dapat dibuka melalui Dashboard Pesanan.";
  }

  const blocks = items.map((item, idx) => {
    const header = items.length > 1 ? `*${idx + 1}. ${item.productName}*` : `*Detail Produk*`;
    const lines: string[] = [header];

    if (item.deliveryMode === "code") {
      if (!includeCredentials) {
        lines.push(
          "Kode atau akses produk sudah tersedia. Demi keamanan akunmu, silakan buka langsung di Dashboard Pesanan.",
        );
      } else if (!item.codeValue) {
        lines.push("Akses produk sedang disiapkan dan dapat dicek di Dashboard Pesanan.");
      } else {
        const account = item.codeKind === "account" ? decodeAccount(item.codeValue) : null;
        if (account) {
          lines.push(`Login: ${account.login}`);
          lines.push(`Password: ${account.password}`);
          if (account.note) lines.push(`Catatan akun: ${account.note}`);
        } else {
          const isLink = /^https?:\/\//i.test(item.codeValue.trim());
          lines.push(
            isLink
              ? `Tautan akses:\n${item.codeValue.trim()}`
              : `Kode / Lisensi:\n${item.codeValue.trim()}`,
          );
        }
      }
    } else {
      if (item.fileName) {
        lines.push(`File: ${item.fileName}`);
      }
      if (item.quantity > 1) {
        lines.push(`Jumlah: ${item.quantity} unit`);
      }
      lines.push(
        "Berkas produk digital siap diunduh secara aman lewat tombol Unduh di Dashboard Pesanan.",
      );
    }

    if (item.usageNotes && item.usageNotes.trim()) {
      const cleanNote = item.usageNotes.trim().slice(0, 480);
      lines.push(`Catatan pemakaian:\n${cleanNote}`);
    }
    return lines.join("\n");
  });

  return blocks.join("\n\n");
}
