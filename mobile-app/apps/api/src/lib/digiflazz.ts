import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { BuyerPpobJobDTO, PpobPlnInquiryDTO } from "@ebrystore/shared";
import { decryptSettingSecret } from "./crypto.js";

const DIGIFLAZZ_BASE_URL = "https://api.digiflazz.com/v1";
const DIGIFLAZZ_WEBHOOK_URL = "https://app.ebrystore.my.id/api/public/suppliers/webhook/digiflazz";

const PERMANENT_FAIL_RCS = new Set(["02", "43", "51", "54", "55", "60"]);
const AMBIGUOUS_RCS = new Set([
  "01",
  "40",
  "41",
  "42",
  "44",
  "45",
  "47",
  "49",
  "50",
  "52",
  "53",
  "99",
]);

export type DigiflazzOutcome =
  | "success"
  | "pending"
  | "permanent_fail"
  | "ambiguous_review"
  | "rate_limited";

export function classifyDigiflazzRc(
  rc: string | null | undefined,
  status: string | null | undefined,
): DigiflazzOutcome {
  const normRc = (rc ?? "").trim();
  const normStatus = (status ?? "").trim().toLowerCase();

  if (normRc === "00" && (normStatus === "sukses" || normStatus === "success")) {
    return "success";
  }
  if (normRc === "03" || (normStatus === "pending" && !AMBIGUOUS_RCS.has(normRc))) {
    return "pending";
  }
  if (normRc === "83" || normRc === "86") {
    return "rate_limited";
  }
  if (normStatus === "gagal" && PERMANENT_FAIL_RCS.has(normRc)) {
    return "permanent_fail";
  }
  return "ambiguous_review";
}

function md5Hex(input: string): string {
  return createHash("md5").update(input, "utf8").digest("hex");
}

const credentialsRowSchema = z.object({
  enabled: z.boolean(),
  paused: z.boolean(),
  mode: z.enum(["sandbox", "production"]),
  username: z.string().nullable(),
  dev_key_enc: z.string().nullable(),
  prod_key_enc: z.string().nullable(),
});

const claimedJobSchema = z.object({
  id: z.string().uuid(),
  order_id: z.string().uuid(),
  ref_id: z.string(),
  buyer_sku_code: z.string(),
  customer_no: z.string(),
  max_cost_idr: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0),
  selling_price_idr: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0),
  dispatched_at: z.string(),
});

const digiflazzTxDataSchema = z.object({
  ref_id: z.string().min(1),
  customer_no: z.string().optional().default(""),
  buyer_sku_code: z.string().optional().default(""),
  message: z.string().optional().default(""),
  status: z.string().optional().default(""),
  rc: z.string().optional().default(""),
  sn: z.string().optional().nullable().default(""),
  buyer_last_saldo: z.coerce.number().optional().nullable(),
  price: z.coerce.number().optional().nullable(),
});

const plnInquiryDataSchema = z.object({
  data: z.object({
    rc: z.string().optional().default(""),
    message: z.string().optional().default(""),
    customer_no: z.string().optional().default(""),
    meter_no: z.string().optional().nullable(),
    subscriber_id: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    segment_power: z.string().optional().nullable(),
  }),
});

const buyerJobRawSchema = z.object({
  ref_id: z.string(),
  buyer_sku_code: z.string(),
  customer_no: z.string(),
  display_name: z.string().nullable().optional(),
  brand: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  customer_label: z.string().nullable().optional(),
  state: z.enum(["queued", "dispatching", "pending", "succeeded", "failed_refunded", "review"]),
  provider_status: z.string().nullable().optional(),
  provider_rc: z.string().nullable().optional(),
  provider_message: z.string().nullable().optional(),
  provider_sn: z.string().nullable().optional(),
  dispatched_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  updated_at: z.string(),
});

const plnCache = new Map<string, { expiresAt: number; value: PpobPlnInquiryDTO }>();
const PLN_CACHE_TTL_MS = 10 * 60_000;

export function clearDigiflazzPlnCacheForTest(): void {
  plnCache.clear();
}

async function postDigiflazzJson(path: string, body: Record<string, unknown>): Promise<{
  status: number;
  json: unknown;
}> {
  const res = await fetch(`${DIGIFLAZZ_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function loadActiveDigiflazzConfig(admin: SupabaseClient | null): Promise<{
  username: string;
  apiKey: string;
  mode: "sandbox" | "production";
  paused: boolean;
} | null> {
  if (!admin) return null;
  const { data, error } = await admin.rpc("digiflazz_read_credentials");
  if (error || !data) return null;
  const parsed = credentialsRowSchema.safeParse(data);
  if (!parsed.success) return null;
  const creds = parsed.data;
  if (!creds.enabled || !creds.username?.trim()) return null;

  const cipher = creds.mode === "sandbox" ? creds.dev_key_enc : creds.prod_key_enc;
  const plainKey = decryptSettingSecret(cipher);
  if (!plainKey || plainKey !== plainKey.trim() || /\s/.test(plainKey)) return null;

  return {
    username: creds.username.trim(),
    apiKey: plainKey,
    mode: creds.mode,
    paused: creds.paused,
  };
}

/** Cek nama & daya pelanggan PLN Prabayar (rate-limited DB + cache 10 menit anti rc 86). */
export async function inquirePlnCustomerMobile(
  admin: SupabaseClient | null,
  customerNo: string,
  rateSubject: string,
): Promise<
  | { ok: true; data: PpobPlnInquiryDTO }
  | { ok: false; code: string; status: number; message: string }
> {
  const cleanNo = customerNo.trim();
  const cached = plnCache.get(cleanNo);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, data: cached.value };
  }
  if (cached) plnCache.delete(cleanNo);

  if (!admin) {
    return {
      ok: false,
      code: "PLN_UNAVAILABLE",
      status: 503,
      message: "Layanan cek ID PLN sedang tidak tersedia saat ini.",
    };
  }

  const rlRes = await admin.rpc("check_rate_limit", {
    _bucket: "supplier.digiflazz.pln_inquiry",
    _subject: rateSubject,
    _limit: 6,
    _window_seconds: 60,
  });
  if (rlRes.error || !(rlRes.data as { allowed?: boolean } | null)?.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      status: 429,
      message: "Terlalu banyak pengecekan ID PLN. Tunggu 1 menit lalu coba kembali.",
    };
  }

  const cfg = await loadActiveDigiflazzConfig(admin);
  if (!cfg || cfg.paused) {
    return {
      ok: false,
      code: "PLN_UNAVAILABLE",
      status: 503,
      message: "Layanan cek ID PLN sedang tidak tersedia saat ini.",
    };
  }

  try {
    const sign = md5Hex(`${cfg.username}${cfg.apiKey}${cleanNo}`);
    const { status, json } = await postDigiflazzJson("/inquiry-pln", {
      username: cfg.username,
      customer_no: cleanNo,
      sign,
    });
    if (status === 429) {
      return {
        ok: false,
        code: "RATE_LIMITED",
        status: 429,
        message: "Batas cek ID PLN dari provider sedang penuh. Coba beberapa saat lagi.",
      };
    }
    const parsed = plnInquiryDataSchema.safeParse(json);
    if (!parsed.success) {
      return {
        ok: false,
        code: "PLN_LOOKUP_FAILED",
        status: 502,
        message:
          "Gagal memeriksa ID Pelanggan PLN saat ini. Anda tetap bisa melanjutkan jika nomor sudah benar.",
      };
    }
    const d = parsed.data.data;
    if (d.rc === "86") {
      return {
        ok: false,
        code: "RATE_LIMITED",
        status: 429,
        message: "Batas cek ID PLN dari provider sedang penuh. Coba beberapa saat lagi.",
      };
    }
    if (!d.name || !d.name.trim()) {
      return {
        ok: false,
        code: "PLN_NOT_FOUND",
        status: 404,
        message: "ID Pelanggan / Nomor Meter PLN tidak ditemukan. Periksa kembali nomor Anda.",
      };
    }
    const dto: PpobPlnInquiryDTO = {
      customerNo: cleanNo,
      name: d.name.trim(),
      segmentPower: d.segment_power?.trim() || "",
      meterNo: d.meter_no?.trim() || cleanNo,
      subscriberId: d.subscriber_id?.trim() || cleanNo,
    };
    if (plnCache.size >= 500) plnCache.clear();
    plnCache.set(cleanNo, { expiresAt: Date.now() + PLN_CACHE_TTL_MS, value: dto });
    return { ok: true, data: dto };
  } catch {
    return {
      ok: false,
      code: "PLN_LOOKUP_FAILED",
      status: 502,
      message:
        "Gagal memeriksa ID Pelanggan PLN saat ini. Anda tetap bisa melanjutkan jika nomor sudah benar.",
    };
  }
}

/**
 * Picu pengiriman transaksi PPOB ke Digiflazz segera setelah pembayaran pesanan mobile lunas.
 * Aman dipanggil untuk semua pesanan: langsung skip jika bukan pesanan PPOB atau bukan `queued`.
 */
export async function triggerDigiflazzFulfillmentForOrder(
  admin: SupabaseClient | null,
  orderId: string,
): Promise<{ status: "skipped" | "disabled" | "dispatched" | "deferred" }> {
  if (!admin || !orderId) return { status: "skipped" };

  const cfg = await loadActiveDigiflazzConfig(admin);
  if (!cfg || cfg.paused) return { status: "disabled" };

  const { data: claimedRaw, error: claimErr } = await admin.rpc(
    "digiflazz_claim_job_for_dispatch",
    { _order_id: orderId },
  );
  if (claimErr || !claimedRaw) return { status: "skipped" };

  const claimed = claimedJobSchema.safeParse(claimedRaw);
  if (!claimed.success) return { status: "skipped" };

  const job = claimed.data;
  const sign = md5Hex(`${cfg.username}${cfg.apiKey}${job.ref_id}`);
  const payload: Record<string, unknown> = {
    username: cfg.username,
    buyer_sku_code: job.buyer_sku_code,
    customer_no: job.customer_no,
    ref_id: job.ref_id,
    sign,
    cb_url: DIGIFLAZZ_WEBHOOK_URL,
  };
  if (job.max_cost_idr > 0) {
    payload.max_price = Math.round(job.max_cost_idr);
  }
  if (cfg.mode === "sandbox") {
    payload.testing = true;
  }

  try {
    const { json } = await postDigiflazzJson("/transaction", payload);
    const parsed = z.object({ data: digiflazzTxDataSchema }).safeParse(json);
    if (!parsed.success) {
      await admin.rpc("digiflazz_apply_provider_update", {
        _ref_id: job.ref_id,
        _outcome: "ambiguous_review",
        _provider_status: "Pending",
        _provider_rc: "99",
        _provider_message: "Respons provider memerlukan verifikasi admin.",
        _provider_sn: null,
        _actual_cost_idr: null,
        _buyer_last_saldo: null,
        _source: "dispatch",
      });
      return { status: "deferred" };
    }

    const tx = parsed.data.data;
    const outcome = classifyDigiflazzRc(tx.rc, tx.status);
    const { error: applyErr } = await admin.rpc("digiflazz_apply_provider_update", {
      _ref_id: job.ref_id,
      _outcome: outcome,
      _provider_status: tx.status || null,
      _provider_rc: tx.rc || null,
      _provider_message: tx.message || null,
      _provider_sn: tx.sn || null,
      _actual_cost_idr: typeof tx.price === "number" ? Math.round(tx.price) : null,
      _buyer_last_saldo:
        typeof tx.buyer_last_saldo === "number" ? Math.round(tx.buyer_last_saldo) : null,
      _source: "dispatch",
    });
    if (applyErr) {
      console.error("[mobile-api:digiflazz] apply_provider_update failed:", {
        refId: job.ref_id,
        outcome,
        code: applyErr.code,
        message: applyErr.message,
      });
    }
    return { status: "dispatched" };
  } catch {
    // Gangguan sambungan: JANGAN auto-refund! Pindahkan ke pending agar cron rekonsiliasi memeriksa ref_id sama.
    await admin.rpc("digiflazz_apply_provider_update", {
      _ref_id: job.ref_id,
      _outcome: "pending",
      _provider_status: "Pending",
      _provider_rc: "01",
      _provider_message: "Menunggu rekonsiliasi status provider setelah gangguan sambungan.",
      _provider_sn: null,
      _actual_cost_idr: null,
      _buyer_last_saldo: null,
      _source: "dispatch",
    });
    return { status: "deferred" };
  }
}

/** Muat status & SN/Token pesanan TerasPPOB milik pembeli (tanpa pernah membocorkan modal). */
export async function loadBuyerPpobJob(
  admin: SupabaseClient | null,
  orderId: string,
  userId: string,
): Promise<BuyerPpobJobDTO | null> {
  if (!admin) return null;
  const { data, error } = await admin.rpc("digiflazz_get_buyer_order_job", {
    _order_id: orderId,
    _user_id: userId,
  });
  if (error || !data) return null;
  const parsed = buyerJobRawSchema.safeParse(data);
  if (!parsed.success) return null;
  const j = parsed.data;
  return {
    refId: j.ref_id,
    buyerSkuCode: j.buyer_sku_code,
    customerNo: j.customer_no,
    displayName: j.display_name || j.buyer_sku_code,
    brand: j.brand || "",
    category: j.category || "",
    customerLabel: j.customer_label ?? null,
    state: j.state,
    providerStatus: j.provider_status ?? null,
    providerRc: j.provider_rc ?? null,
    providerMessage: j.provider_message ?? null,
    providerSn: j.provider_sn ?? null,
    dispatchedAt: j.dispatched_at ?? null,
    completedAt: j.completed_at ?? null,
    updatedAt: j.updated_at,
  };
}
