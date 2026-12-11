import { safeExternalHref } from "./security";

/**
 * Format stok akun digital (`product_stock_codes.code` berformat JSON)
 * selaras 1:1 dengan `src/lib/account-stock.ts` di Website Ebrystore.
 */
export interface StockAccountDTO {
  login: string;
  password: string;
  note?: string;
}

export function decodeStockAccount(value: string | null | undefined): StockAccountDTO | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<StockAccountDTO>;
    if (typeof parsed.login !== "string" || typeof parsed.password !== "string") return null;
    return {
      login: parsed.login,
      password: parsed.password,
      note: typeof parsed.note === "string" && parsed.note.trim() ? parsed.note.trim() : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Ekstrak URL HTTPS aman bila kode stok adalah link akses langsung
 * (menolak javascript:, http:, atau kredensial embedded via `safeExternalHref`).
 */
export function extractStockCodeUrl(code: string | null | undefined): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (!/^https:\/\//i.test(trimmed) || /\s/.test(trimmed)) return null;
  return safeExternalHref(trimmed);
}

/**
 * Format Token Listrik PLN 20-digit menjadi 5 kelompok 4 angka (`1234 5678 9012 3456 7890`)
 * selaras 1:1 dengan `formatPlnTokenDisplay` pada Website TerasPPOB.
 */
export function formatPlnTokenDisplay(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const firstSegment = trimmed.split("/")[0]?.trim() ?? trimmed;
  const digitsOnly = firstSegment.replace(/[\s-]+/g, "");
  if (/^\d{20}$/.test(digitsOnly)) {
    const grouped = digitsOnly.replace(/(.{4})/g, "$1 ").trim();
    const rest = trimmed.includes("/") ? ` / ${trimmed.slice(trimmed.indexOf("/") + 1).trim()}` : "";
    return `${grouped}${rest}`;
  }
  return trimmed;
}

export interface ReceiptTicketState {
  label: string;
  subtitle: string;
  tone: "success" | "pending" | "danger";
}

/**
 * Penyelaras status Grup 1 Struk dengan state fulfillment TerasPPOB (`ppobState`)
 * agar status kartu struk tidak pernah kontradiktif (mis. `Berhasil` hijau di atas
 * status provider `review` atau `failed_refunded`).
 */
export function resolveReceiptTicketStateShared(
  status: string,
  paymentStatus?: string | null,
  ppobState?: string | null,
): ReceiptTicketState {
  const s = status.toLowerCase();
  const ps = (paymentStatus ?? "").toLowerCase();
  const pps = (ppobState ?? "").toLowerCase();

  if (pps && s !== "awaiting_payment" && s !== "cancelled" && s !== "expired") {
    if (pps === "failed_refunded") {
      return {
        label: "Gagal · Direfund",
        subtitle:
          "Pengisian ditolak operator. Dana telah dikembalikan otomatis ke Saldo Ebrystore Anda.",
        tone: "danger",
      };
    }
    if (pps === "review") {
      return {
        label: "Menunggu Verifikasi",
        subtitle:
          "Pembayaran diterima, namun pengisian provider sedang diverifikasi tim admin.",
        tone: "pending",
      };
    }
    if (pps === "queued" || pps === "dispatching" || pps === "pending") {
      return {
        label: "Diproses",
        subtitle:
          "Pembayaran diterima. Sistem sedang mengirim pengisian ke operator dan memperbarui SN otomatis.",
        tone: "pending",
      };
    }
    if (pps === "succeeded") {
      return {
        label: s === "completed" ? "Selesai" : "Berhasil",
        subtitle: "Pengisian TerasPPOB berhasil dan SN/Token resmi tersimpan di struk ini.",
        tone: "success",
      };
    }
  }

  if (s === "completed") {
    return {
      label: "Selesai",
      subtitle: "Transaksi tuntas dan struk resmi tersimpan di akun Anda.",
      tone: "success",
    };
  }
  if (s === "paid") {
    return {
      label: "Berhasil",
      subtitle: "Pembayaran terkonfirmasi lunas. Akses produk tersedia di halaman ini.",
      tone: "success",
    };
  }
  if (
    s === "in_progress" ||
    s === "processing" ||
    s === "delivered" ||
    s === "waiting_customer_review" ||
    s === "queued"
  ) {
    return {
      label: "Diproses",
      subtitle: "Pembayaran diterima dan pesanan sedang ditangani sesuai alur layanan.",
      tone: "success",
    };
  }
  if (s === "payment_under_review" || ps === "waiting_verification" || ps === "under_review") {
    return {
      label: "Diperiksa",
      subtitle: "Tim keuangan sedang memverifikasi bukti transfer Anda.",
      tone: "pending",
    };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return {
      label: s === "refunded" ? "Direfund" : "Proses Refund",
      subtitle:
        s === "refunded"
          ? "Dana refund telah dikembalikan ke Saldo Ebrystore akun Anda."
          : "Permintaan refund Anda sedang ditinjau oleh tim Ebrystore.",
      tone: "danger",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      label: s === "expired" ? "Kedaluwarsa" : "Dibatalkan",
      subtitle:
        s === "expired"
          ? "Batas waktu pembayaran berakhir. Buat pesanan baru kapan saja bila masih perlu."
          : "Pesanan ini dibatalkan dan tidak lagi menunggu pembayaran.",
      tone: "danger",
    };
  }
  return {
    label: "Menunggu Pembayaran",
    subtitle: "Selesaikan pembayaran sebelum batas waktu berakhir agar pesanan diproses.",
    tone: "pending",
  };
}
