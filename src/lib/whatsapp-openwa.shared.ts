/**
 * Helper isomorfik (aman untuk SSR, browser, dan unit test) untuk integrasi
 * WhatsApp Gateway OpenWA (`rmyndharis/OpenWA`).
 */

import { decodeAccount } from "./account-stock";

export type WaDispatchEvent = "order.paid" | "digital.ready" | "service.delivered";
export type WaDispatchStatus = "pending" | "sent" | "failed" | "skipped";

export type WaGatewayConfigDTO = {
  enabled: boolean;
  activated_at: string;
  session_name: string;
  session_id: string | null;
  send_on_order_paid: boolean;
  send_on_digital_ready: boolean;
  send_on_service_delivered: boolean;
  send_credentials_in_wa: boolean;
  template_order_paid: string;
  template_digital_ready: string;
  template_service_delivered: string;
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
  order_paid: [
    "*Pembayaran Diterima - Ebrystore*",
    "",
    "Halo {{buyer_name}},",
    "Pembayaran untuk pesanan *{{order_number}}* sudah kami terima.",
    "",
    "Produk: {{product_name}}",
    "Total: {{total}}",
    "",
    "{{status_note}}",
    "",
    "Pantau pesanan Anda di:",
    "{{order_url}}",
  ].join("\n"),
  digital_ready: [
    "*Produk Siap Diakses - Ebrystore*",
    "",
    "Halo {{buyer_name}},",
    "Pesanan *{{order_number}}* untuk *{{product_name}}* sudah siap digunakan.",
    "",
    "{{delivery_content}}",
    "",
    "Buka detail & unduhan resmi di:",
    "{{order_url}}",
    "",
    "Terima kasih sudah berbelanja di Ebrystore.",
  ].join("\n"),
  service_delivered: [
    "*Hasil Jasa Sudah Dikirim - Ebrystore*",
    "",
    "Halo {{buyer_name}},",
    "Seller telah mengirim hasil pengerjaan untuk pesanan *{{order_number}}* (*{{product_name}}*).",
    "",
    "Silakan tinjau hasilnya di Dashboard Pesanan:",
    "{{order_url}}",
  ].join("\n"),
} as const;

export const WA_TEMPLATE_VARIABLES = [
  { token: "{{buyer_name}}", label: "Nama pembeli" },
  { token: "{{order_number}}", label: "Nomor pesanan (EBS-...)" },
  { token: "{{product_name}}", label: "Nama produk/jasa" },
  { token: "{{total}}", label: "Total nominal (Rp...)" },
  { token: "{{status_note}}", label: "Catatan status (event bayar)" },
  { token: "{{delivery_content}}", label: "Isi kode/akun/ringkasan file" },
  { token: "{{order_url}}", label: "Tautan Dashboard Pesanan" },
] as const;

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
 * Render template pesan dengan penggantian literal aman dan batas 4.000 karakter
 * (di bawah batas maksimum OpenWA `SendTextMessageDto` 4.096 karakter).
 */
export function renderWhatsAppTemplate(
  template: string,
  vars: Record<string, string | null | undefined>,
): string {
  let rendered = template;
  for (const [key, val] of Object.entries(vars)) {
    const token = `{{${key}}}`;
    rendered = rendered.split(token).join((val ?? "").trim());
  }
  rendered = rendered.replace(/\n{3,}/g, "\n\n").trim();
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
    return "Produk digital Anda sudah aktif dan dapat dibuka melalui Dashboard Pesanan.";
  }

  const blocks = items.map((item, idx) => {
    const header = items.length > 1 ? `*${idx + 1}. ${item.productName}*` : `*Detail Produk*`;
    const lines: string[] = [header];

    if (item.deliveryMode === "code") {
      if (!includeCredentials) {
        lines.push("Kode / akses produk Anda sudah tersedia. Demi keamanan, silakan buka di Dashboard Pesanan.");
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
          lines.push(isLink ? `Tautan akses:\n${item.codeValue.trim()}` : `Kode / Lisensi:\n${item.codeValue.trim()}`);
        }
      }
    } else {
      if (item.fileName) {
        lines.push(`File: ${item.fileName}`);
      }
      if (item.quantity > 1) {
        lines.push(`Jumlah: ${item.quantity} unit`);
      }
      lines.push("File produk digital siap diunduh secara aman melalui tombol Unduh di Dashboard Pesanan.");
    }

    if (item.usageNotes && item.usageNotes.trim()) {
      const cleanNote = item.usageNotes.trim().slice(0, 480);
      lines.push(`Catatan pemakaian:\n${cleanNote}`);
    }
    return lines.join("\n");
  });

  return blocks.join("\n\n");
}
