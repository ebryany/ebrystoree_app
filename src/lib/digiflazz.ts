import { calculateMarginMetrics, type MarginMode, type RoundStep } from "./lhie-margin";

export type DigiflazzMode = "sandbox" | "production";

export type DigiflazzOutcome =
  | "success"
  | "pending"
  | "permanent_fail"
  | "ambiguous_review"
  | "rate_limited";

export type DigiflazzJobState =
  | "queued"
  | "dispatching"
  | "pending"
  | "succeeded"
  | "failed_refunded"
  | "review";

/** Batas aman cek status prabayar: 85 hari (di bawah batas keras 90 hari Digiflazz). */
export const DIGIFLAZZ_STATUS_MAX_AGE_DAYS = 85;
export const DIGIFLAZZ_STATUS_MAX_AGE_MS = DIGIFLAZZ_STATUS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

/** Jeda minimum antar cek status prabayar untuk `ref_id` yang sama (Digiflazz min 1 menit). */
export const DIGIFLAZZ_STATUS_MIN_POLL_SECONDS = 65;

/** Cooldown sinkronisasi penuh `POST /v1/price-list` (Digiflazz maks 1x / 5 menit, `rc: 83`). */
export const DIGIFLAZZ_PRICELIST_COOLDOWN_SECONDS = 305;

/** IP statis outbound VPS produksi Ebrystore yang didaftarkan di Whitelist IP Digiflazz. */
export const DIGIFLAZZ_PRODUCTION_VPS_IP = "43.156.83.235";

/** Path endpoint webhook publik Digiflazz di domain utama `app.ebrystore.my.id`. */
export const DIGIFLAZZ_WEBHOOK_PUBLIC_PATH = "/api/public/suppliers/webhook/digiflazz";

/** Path target etalase pembeli PPOB yang ditetapkan pemilik untuk Fase 2. */
export const DIGIFLAZZ_STOREFRONT_PATH = "/terasppob";

/**
 * Daftar kode RC kegagalan permanen terkonfirmasi dari dokumentasi resmi Digiflazz.
 * Hanya kode-kode ini (dengan status eksplisit `Gagal`) yang aman untuk auto-refund.
 */
export const DIGIFLAZZ_PERMANENT_FAIL_RCS = new Set([
  "02", // Transaksi Gagal
  "43", // SKU tidak ditemukan / tidak aktif
  "51", // Nomor tujuan diblokir
  "54", // Nomor tujuan salah
  "55", // Gangguan produk / gangguan operator
  "60", // Tagihan sudah terbayar / tidak ditemukan
]);

/**
 * Kode RC ambigu atau gangguan konfigurasi/saldo.
 * DILARANG auto-refund buta (risiko kerugian ganda jika transaksi sebenarnya sukses di Digiflazz).
 */
export const DIGIFLAZZ_AMBIGUOUS_RCS = new Set([
  "01", // Timeout (transaksi sudah terbentuk di Digiflazz)
  "40", // Payload error
  "41", // Signature tidak valid
  "42", // Username tidak valid
  "44", // Saldo Digiflazz tidak mencukupi
  "45", // IP belum terdaftar di Whitelist Digiflazz
  "47", // Transaksi di luar jam operasional / dibatasi
  "49", // Ref ID tidak unik
  "50", // Transaksi tidak ditemukan
  "52", // Prefix tidak sesuai
  "53", // Produk sedang tidak tersedia sementara
  "99", // DF Router Issue / gangguan internal provider
]);

export const DIGIFLAZZ_RC_LABELS: Record<string, string> = {
  "00": "Transaksi sukses",
  "01": "Timeout di provider (perlu cek status, jangan refund buta)",
  "02": "Transaksi gagal permanen",
  "03": "Transaksi pending (menunggu callback)",
  "40": "Payload request tidak valid",
  "41": "Signature MD5 tidak valid",
  "42": "Username Digiflazz tidak valid",
  "43": "SKU tidak ditemukan atau tidak aktif",
  "44": "Saldo deposit Digiflazz tidak mencukupi",
  "45": "IP server belum terdaftar di Whitelist Digiflazz",
  "47": "Transaksi melebihi batas harian atau jam operasional",
  "49": "Ref ID duplikat",
  "50": "Transaksi tidak ditemukan di Digiflazz",
  "51": "Nomor tujuan diblokir oleh operator",
  "52": "Prefix nomor tujuan tidak sesuai operator",
  "53": "Produk sedang tidak tersedia",
  "54": "Nomor tujuan tidak valid / salah",
  "55": "Gangguan produk di sisi seller/operator",
  "60": "Tagihan tidak ditemukan atau sudah dibayar",
  "83": "Terkena rate-limit price-list (maks 1x / 5 menit)",
  "86": "Terkena rate-limit inquiry PLN",
  "99": "Gangguan router internal Digiflazz (perlu rekonsiliasi)",
};

export const DIGIFLAZZ_JOB_STATE_LABELS: Record<DigiflazzJobState, string> = {
  queued: "Dalam antrean",
  dispatching: "Sedang dikirim",
  pending: "Menunggu callback",
  succeeded: "Sukses",
  failed_refunded: "Gagal (saldo dikembalikan)",
  review: "Perlu tinjauan admin",
};

export interface DigiflazzSandboxPreset {
  id: string;
  label: string;
  customerNo: string;
  expected: string;
}

/** Nomor dummy resmi Digiflazz Sandbox Prabayar (nol rupiah). */
export const DIGIFLAZZ_SANDBOX_PRESETS: DigiflazzSandboxPreset[] = [
  {
    id: "instant_success",
    label: "Langsung Sukses",
    customerNo: "087800001230",
    expected: "rc 00 (Sukses + SN langsung)",
  },
  {
    id: "instant_fail",
    label: "Langsung Gagal",
    customerNo: "087800001232",
    expected: "rc 02 (Gagal permanen langsung)",
  },
  {
    id: "pending_webhook_success",
    label: "Pending -> Webhook Sukses",
    customerNo: "087800001233",
    expected: "rc 03 lalu callback webhook Sukses",
  },
  {
    id: "pending_webhook_fail",
    label: "Pending -> Webhook Gagal",
    customerNo: "087800001234",
    expected: "rc 03 lalu callback webhook Gagal",
  },
];

/**
 * Klasifikasi hasil respons/webhook Digiflazz menjadi transisi state machine yang aman.
 * Aturan keras:
 * - `rc === "00"` + status `Sukses` -> `success`
 * - `rc === "03"` -> `pending`
 * - `rc === "83"` atau `rc === "86"` -> `rate_limited`
 * - `status === "Gagal"` DAN `rc` ada di `DIGIFLAZZ_PERMANENT_FAIL_RCS` -> `permanent_fail`
 * - Semua kondisi lain (`rc: "01"`, `"44"`, `"45"`, `"99"`, mismatch status/rc) -> `ambiguous_review`
 */
export function classifyDigiflazzRc(
  rc: string | null | undefined,
  status: string | null | undefined,
): DigiflazzOutcome {
  const normRc = (rc ?? "").trim();
  const normStatus = (status ?? "").trim().toLowerCase();

  if (normRc === "00" && (normStatus === "sukses" || normStatus === "success")) {
    return "success";
  }
  if (normRc === "03" || (normStatus === "pending" && !DIGIFLAZZ_AMBIGUOUS_RCS.has(normRc))) {
    return "pending";
  }
  if (normRc === "83" || normRc === "86") {
    return "rate_limited";
  }
  if (normStatus === "gagal" && DIGIFLAZZ_PERMANENT_FAIL_RCS.has(normRc)) {
    return "permanent_fail";
  }
  return "ambiguous_review";
}

export function describeDigiflazzRc(rc: string | null | undefined): string {
  const clean = (rc ?? "").trim();
  if (!clean) return "Kode RC tidak tersedia";
  return DIGIFLAZZ_RC_LABELS[clean] ?? `Kode respons Digiflazz ${clean}`;
}

/**
 * Evaluasi apakah waktu saat ini (WIB / Asia/Jakarta) berada di dalam jendela cut-off SKU.
 * Mendukung rentang normal (mis. `01:00` - `02:00`) dan lintas tengah malam (mis. `23:45` - `00:15`).
 */
export function isWithinDigiflazzCutOff(
  startCutOff: string | null | undefined,
  endCutOff: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const start = parseClockMinutes(startCutOff);
  const end = parseClockMinutes(endCutOff);
  if (start === null || end === null || start === end) return false;

  const wibMinutes = getWibMinutesOfDay(now);
  if (start < end) {
    return wibMinutes >= start && wibMinutes < end;
  }
  // Lintas tengah malam, mis. 23:45 sampai 00:15
  return wibMinutes >= start || wibMinutes < end;
}

function parseClockMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getWibMinutesOfDay(date: Date): number {
  // WIB = UTC+7 tanpa DST. Perhitungan langsung dari UTC menghindari perbedaan locale ICU.
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return (utcMinutes + 7 * 60) % (24 * 60);
}

/**
 * Validasi hard-guard 85 hari sebelum memanggil cek status prabayar `/v1/transaction`.
 * Digiflazz akan memproses `ref_id` berumur > 90 hari sebagai transaksi baru (risiko double-debit).
 */
export function isWithinDigiflazzStatusWindow(
  dispatchedAt: string | Date | null | undefined,
  now: Date = new Date(),
): { safe: boolean; ageDays: number | null; reason?: string } {
  if (!dispatchedAt) {
    return { safe: false, ageDays: null, reason: "MISSING_DISPATCH_TIME" };
  }
  const ts = dispatchedAt instanceof Date ? dispatchedAt.getTime() : new Date(dispatchedAt).getTime();
  if (!Number.isFinite(ts)) {
    return { safe: false, ageDays: null, reason: "INVALID_DISPATCH_TIME" };
  }
  const ageMs = now.getTime() - ts;
  const ageDays = Math.max(0, Math.floor(ageMs / (24 * 60 * 60 * 1000)));
  if (ageMs >= DIGIFLAZZ_STATUS_MAX_AGE_MS) {
    return { safe: false, ageDays, reason: "AGE_85D_LIMIT" };
  }
  return { safe: true, ageDays };
}

/** Sisa detik cooldown sebelum sinkronisasi price-list penuh diizinkan lagi (maks 1x / 5 mnt). */
export function getPriceListCooldownRemainingSeconds(
  lastSyncedAt: string | null | undefined,
  now: Date = new Date(),
): number {
  if (!lastSyncedAt) return 0;
  const ts = new Date(lastSyncedAt).getTime();
  if (!Number.isFinite(ts)) return 0;
  const elapsedSec = Math.floor((now.getTime() - ts) / 1000);
  return Math.max(0, DIGIFLAZZ_PRICELIST_COOLDOWN_SECONDS - elapsedSec);
}

/** Sisa detik sebelum cek status manual boleh dipicu ulang (min 65 detik). */
export function getStatusPollCooldownRemainingSeconds(
  lastPolledAt: string | null | undefined,
  now: Date = new Date(),
): number {
  if (!lastPolledAt) return 0;
  const ts = new Date(lastPolledAt).getTime();
  if (!Number.isFinite(ts)) return 0;
  const elapsedSec = Math.floor((now.getTime() - ts) / 1000);
  return Math.max(0, DIGIFLAZZ_STATUS_MIN_POLL_SECONDS - elapsedSec);
}

/** Kalkulasi harga jual, batas `max_cost_idr`, dan estimasi laba bersih per SKU Digiflazz. */
export function computeDigiflazzSkuPricing(params: {
  costIdr: number;
  mode: MarginMode;
  marginValue: number;
  roundTo?: RoundStep;
  costBufferPercent?: number;
  gatewayFeePercent?: number;
}) {
  return calculateMarginMetrics({
    costIdr: params.costIdr,
    mode: params.mode,
    marginValue: params.marginValue,
    roundTo: params.roundTo ?? 100,
    costBufferPercent: params.costBufferPercent ?? 3,
    gatewayFeePercent: params.gatewayFeePercent ?? 0,
    quantity: 1,
  });
}

/** Bangun `ref_id` unik yang ramah audit (maks 64 karakter alfanumerik + strip). */
export function buildDigiflazzRefId(prefix: "DFZ" | "SBX", entropy: string): string {
  const safeEntropy = entropy.replace(/[^A-Za-z0-9]/g, "").slice(0, 24).toUpperCase();
  const stamp = Date.now().toString(36).toUpperCase();
  return `${prefix}-${stamp}-${safeEntropy}`.slice(0, 48);
}

export const DIGIFLAZZ_RESELLER_TIERS = ["bronze", "silver", "gold", "vip", "custom"] as const;
export type DigiflazzResellerTier = (typeof DIGIFLAZZ_RESELLER_TIERS)[number];

export const DIGIFLAZZ_RESELLER_DISCOUNT_MODES = ["fixed", "percent", "at_cost_plus"] as const;
export type DigiflazzResellerDiscountMode = (typeof DIGIFLAZZ_RESELLER_DISCOUNT_MODES)[number];

export const DIGIFLAZZ_RESELLER_TIER_LABELS: Record<DigiflazzResellerTier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  vip: "VIP",
  custom: "Custom",
};

export const DIGIFLAZZ_RESELLER_DISCOUNT_MODE_LABELS: Record<DigiflazzResellerDiscountMode, string> = {
  fixed: "Potongan Flat (Rp)",
  percent: "Diskon Persentase (%)",
  at_cost_plus: "Modal Digiflazz + Fee Flat (Rp)",
};

export const DIGIFLAZZ_RESELLER_TIER_PRESETS: Record<
  Exclude<DigiflazzResellerTier, "custom">,
  { discountMode: DigiflazzResellerDiscountMode; discountValue: number; dailyLimitIdr: number }
> = {
  bronze: { discountMode: "fixed", discountValue: 200, dailyLimitIdr: 2_000_000 },
  silver: { discountMode: "fixed", discountValue: 400, dailyLimitIdr: 5_000_000 },
  gold: { discountMode: "at_cost_plus", discountValue: 250, dailyLimitIdr: 15_000_000 },
  vip: { discountMode: "at_cost_plus", discountValue: 100, dailyLimitIdr: 0 },
};

/**
 * Simulasi harga Reseller Digiflazz di UI (cerminan 1:1 fungsi SQL `digiflazz_private.compute_reseller_price`).
 * Jaminan keras: harga reseller selalu berada di rentang `[min(retail, modal), retail]` agar owner tidak rugi.
 */
export function computeDigiflazzResellerPricePreview(params: {
  retailPriceIdr: number;
  costIdr: number;
  discountMode: DigiflazzResellerDiscountMode;
  discountValue: number;
}): {
  resellerPriceIdr: number;
  savingsIdr: number;
  ownerProfitIdr: number;
  flooredByCost: boolean;
} {
  const retail = Math.max(0, Math.round(params.retailPriceIdr));
  const cost = Math.max(0, Math.round(params.costIdr));
  const floor = Math.min(retail, cost);
  const val = Math.max(0, Math.round(params.discountValue));

  if (retail <= 0) {
    return { resellerPriceIdr: 0, savingsIdr: 0, ownerProfitIdr: 0, flooredByCost: false };
  }

  let candidate = retail;
  if (params.discountMode === "fixed") {
    candidate = retail - val;
  } else if (params.discountMode === "percent") {
    const pct = Math.min(100, val);
    candidate = retail - Math.floor((retail * pct) / 100);
  } else if (params.discountMode === "at_cost_plus") {
    candidate = cost + val;
  }

  const clamped = Math.min(retail, Math.max(floor, candidate));
  return {
    resellerPriceIdr: clamped,
    savingsIdr: Math.max(0, retail - clamped),
    ownerProfitIdr: Math.max(0, clamped - cost),
    flooredByCost: candidate < floor,
  };
}
