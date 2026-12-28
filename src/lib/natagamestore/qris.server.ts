/**
 * Adapter ShopeePay QRIS Mutasi (0% MDR UMI) Khusus NataGamestore.
 *
 * Isolasi Penuh dari Ebrystore:
 * - Membaca konfigurasi HANYA dari `public.nata_payment_configs` (cache L1 `"nata-qris-cfg"`).
 * - Default sidecar mengarah ke `http://127.0.0.1:3046` (sidecar akun Shopee Partner teman,
 *   terpisah total dari sidecar Ebrystore di port `3045`).
 * - Alokasi kode unik +Rp1..999 dan klaim mutasi masuk diproses melalui RPC atomik
 *   `nata_allocate_qris_reservation` & `nata_claim_qris_payment` pada tabel tersendiri
 *   `public.nata_qris_reservations` sehingga uang & mutasi teman tidak pernah bercampur
 *   dengan order/saldo Ebrystore.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret } from "../crypto.server";
import { clearServerCache, getOrLoad } from "../server-cache.server";
import {
  buildDynamicQrisPayload,
  clampExpiryMinutes,
  clampMaxAmount,
  isValidStaticQrisString,
  maskSecretPreview,
  normalizeShopeepayQrisBaseUrl,
} from "../shopeepay-qris.server";
import { getRedisCacheClient } from "../redis.server";
import { nataPollMs, candidateAmounts } from "./payment-poll";

export const NATA_SHOPEEPAY_DEFAULT_BASE_URL = "http://127.0.0.1:3046";
const NATA_CFG_CACHE_NS = "nata-qris-cfg";
const NATA_CFG_TTL_MS = 20_000;
const REQUEST_TIMEOUT_MS = 12_000;

export interface NataQrisConfig {
  enabled: boolean;
  merchantLabel: string;
  baseUrl: string;
  apiKey: string;
  staticQris: string;
  minAmountIdr: number;
  maxAmountIdr: number;
  expiryMinutes: number;
  adminFeeFlatIdr: number;
  adminFeePercent: number;
  lastTokenCheckAt: string | null;
  lastTokenValid: boolean | null;
  lastTokenMessage: string | null;
}

export type NataQrisGatewayError = {
  ok: false;
  code: string;
  message: string;
  retryable: boolean;
  tokenInvalid?: boolean;
};

type CooldownEntry = { checkedAt: number; paid: boolean };
const nataCheckCooldown = new Map<string, CooldownEntry>();
const MAX_COOLDOWN_ENTRIES = 500;

const TOKEN_INVALID_PATTERN =
  /200020|login\s*timeout|please\s*login\s*again|token\s*(invalid|expired|empty|missing)|cookie|session\s*(expired|invalid|timeout)|unauthorized|not\s*logged\s*in/i;

const LIVE_PROBE_CACHE_TTL_MS = 45_000;
let liveProbeCache: { checkedAt: number; baseUrl: string; valid: boolean; message: string; latencyMs: number } | null = null;

export function isShopeepayTokenInvalidPayload(status: number, bodyText: string): boolean {
  if (status === 401 || status === 403) {
    return /token|cookie|session|expired|login|200020/i.test(bodyText);
  }
  return TOKEN_INVALID_PATTERN.test(bodyText);
}

async function persistNataTokenState(valid: boolean, message: string): Promise<void> {
  try {
    await sb()
      .from("nata_payment_configs")
      .update({
        last_token_check_at: new Date().toISOString(),
        last_token_valid: valid,
        last_token_message: message.slice(0, 180),
      })
      .eq("singleton", true);
    clearNataQrisConfigCache();
  } catch {
    // Abaikan bila DB sementara sibuk
  }
}

function sb() {
  return supabaseAdmin as any;
}

export function clearNataQrisConfigCache(): void {
  clearServerCache(NATA_CFG_CACHE_NS);
}

export async function loadNataQrisConfig(): Promise<NataQrisConfig | null> {
  const loader = async (): Promise<NataQrisConfig | null> => {
    try {
      const { data, error } = await sb()
        .from("nata_payment_configs")
        .select("*")
        .eq("singleton", true)
        .maybeSingle();

      if (error || !data) return null;

      const apiKey =
        (typeof data.api_key_enc === "string" && data.api_key_enc
          ? decryptSecret(data.api_key_enc)
          : null) ?? "";
      const staticQris =
        (typeof data.static_qris_enc === "string" && data.static_qris_enc
          ? decryptSecret(data.static_qris_enc)
          : null) ?? "";
      const baseUrl =
        normalizeShopeepayQrisBaseUrl(data.sidecar_base_url || NATA_SHOPEEPAY_DEFAULT_BASE_URL) ??
        NATA_SHOPEEPAY_DEFAULT_BASE_URL;

      return {
        enabled: Boolean(data.enabled),
        merchantLabel: String(data.merchant_label || "NataGamestore QRIS"),
        baseUrl,
        apiKey,
        staticQris,
        minAmountIdr: Math.max(500, Number(data.min_amount_idr ?? 1000)),
        maxAmountIdr: clampMaxAmount(data.max_amount_idr ?? 500_000),
        expiryMinutes: clampExpiryMinutes(data.expiry_minutes ?? 15),
        adminFeeFlatIdr: Math.max(0, Math.round(Number(data.admin_fee_flat_idr ?? 0))),
        adminFeePercent: Math.max(0, Math.min(10, Number(data.admin_fee_percent ?? 0))),
        lastTokenCheckAt: typeof data.last_token_check_at === "string" ? data.last_token_check_at : null,
        lastTokenValid: typeof data.last_token_valid === "boolean" ? data.last_token_valid : null,
        lastTokenMessage: typeof data.last_token_message === "string" ? data.last_token_message : null,
      };
    } catch (err) {
      console.error("[nata-qris] gagal memuat konfigurasi:", (err as Error)?.message);
      return null;
    }
  };

  if (process.env.VITEST) return loader();
  return getOrLoad(NATA_CFG_CACHE_NS, "active", NATA_CFG_TTL_MS, loader);
}

export function isNataQrisReady(cfg: NataQrisConfig | null): cfg is NataQrisConfig {
  return Boolean(
    cfg &&
      cfg.enabled &&
      cfg.apiKey.length >= 8 &&
      isValidStaticQrisString(cfg.staticQris) &&
      normalizeShopeepayQrisBaseUrl(cfg.baseUrl),
  );
}

export function computeNataAdminFee(cfg: NataQrisConfig, amountAfterDiscount: number): number {
  const flat = Math.max(0, Math.round(cfg.adminFeeFlatIdr));
  const pct =
    cfg.adminFeePercent > 0 ? Math.ceil((amountAfterDiscount * cfg.adminFeePercent) / 100) : 0;
  return flat + pct;
}

async function callNataSidecarJson<T>(
  cfg: Pick<NataQrisConfig, "baseUrl" | "apiKey">,
  path: string,
  init: { method: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<{ ok: true; data: T; latencyMs: number } | NataQrisGatewayError> {
  const safeBase = normalizeShopeepayQrisBaseUrl(cfg.baseUrl);
  if (!safeBase) {
    return {
      ok: false,
      code: "INVALID_GATEWAY_URL",
      message: "URL sidecar QRIS NataGamestore tidak valid.",
      retryable: false,
    };
  }
  const url = `${safeBase}${path.startsWith("/") ? path : `/${path}`}`;
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: init.method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-Key": cfg.apiKey,
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - t0;
    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    const detailStr = String(parsed?.message ?? parsed?.error ?? parsed?.data?.message ?? rawText ?? "");
    const tokenInvalid = isShopeepayTokenInvalidPayload(res.status, detailStr);

    if (tokenInvalid) {
      const msg =
        "Token sesi Shopee Partner NataGamestore kedaluwarsa (login timeout). Segera perbarui token di menu Pembayaran.";
      liveProbeCache = {
        checkedAt: Date.now(),
        baseUrl: safeBase,
        valid: false,
        message: msg,
        latencyMs,
      };
      void persistNataTokenState(false, msg);
      return {
        ok: false,
        code: "GATEWAY_TOKEN_INVALID",
        message: msg,
        retryable: false,
        tokenInvalid: true,
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        code: "GATEWAY_UNAUTHORIZED",
        message: "API Key sidecar QRIS NataGamestore ditolak. Periksa API Key di pengaturan QRIS.",
        retryable: false,
        tokenInvalid: false,
      };
    }

    if (!res.ok || !parsed || typeof parsed !== "object") {
      return {
        ok: false,
        code: `GATEWAY_HTTP_${res.status}`,
        message: "Sidecar QRIS NataGamestore sedang tidak merespons dengan baik.",
        retryable: res.status >= 500 || res.status === 429,
      };
    }

    if (parsed.success === false && TOKEN_INVALID_PATTERN.test(detailStr)) {
      const msg =
        "Token sesi Shopee Partner NataGamestore kedaluwarsa (login timeout). Segera perbarui token di menu Pembayaran.";
      liveProbeCache = {
        checkedAt: Date.now(),
        baseUrl: safeBase,
        valid: false,
        message: msg,
        latencyMs,
      };
      void persistNataTokenState(false, msg);
      return {
        ok: false,
        code: "GATEWAY_TOKEN_INVALID",
        message: msg,
        retryable: false,
        tokenInvalid: true,
      };
    }

    return { ok: true, data: parsed as T, latencyMs };
  } catch {
    return {
      ok: false,
      code: "GATEWAY_UNREACHABLE",
      message: "Sidecar QRIS NataGamestore tidak dapat dihubungi.",
      retryable: true,
    };
  }
}

export async function checkNataSidecarTokenStatus(
  cfg: Pick<NataQrisConfig, "baseUrl" | "apiKey">,
  opts?: { forceLive?: boolean },
): Promise<
  { ok: true; valid: boolean; message: string; latencyMs: number; liveVerified?: boolean } | NataQrisGatewayError
> {
  const safeBase = normalizeShopeepayQrisBaseUrl(cfg.baseUrl) ?? cfg.baseUrl;
  if (
    !opts?.forceLive &&
    !process.env.VITEST &&
    liveProbeCache &&
    liveProbeCache.baseUrl === safeBase &&
    Date.now() - liveProbeCache.checkedAt < LIVE_PROBE_CACHE_TTL_MS
  ) {
    return {
      ok: true,
      valid: liveProbeCache.valid,
      message: liveProbeCache.message,
      latencyMs: liveProbeCache.latencyMs,
      liveVerified: true,
    };
  }

  const res = await callNataSidecarJson<{
    success?: boolean;
    message?: string;
    data?: { token_status?: string; message?: string };
  }>(cfg, "/token-status", { method: "GET" });

  if (!res.ok) return res;
  const statusStr = String(res.data?.data?.token_status ?? "").trim().toLowerCase();
  let valid = res.data?.success === true && statusStr === "valid";
  let latencyMs = res.latencyMs;
  let message =
    String(res.data?.data?.message ?? res.data?.message ?? "").trim().slice(0, 180) ||
    (valid
      ? "Token Shopee Partner NataGamestore aktif dan siap menerima pembayaran."
      : "Token Shopee Partner tidak valid atau sudah kedaluwarsa.");

  // Sidecar `/token-status` sering menjawab dari cache RAM (~1 ms) tanpa menghubungi ShopeePay.
  // Lakukan live probe nyata via `POST /check-payment` nominal sentinel Rp1 agar nol false-positive!
  if (valid) {
    const probeRes = await callNataSidecarJson<{
      success?: boolean;
      paid?: boolean;
      message?: string;
      error?: string;
    }>(cfg, "/check-payment", {
      method: "POST",
      body: {
        amount: 1,
        startTime: Math.floor((Date.now() - 60_000) / 1000),
      },
    });
    if (!probeRes.ok) {
      if (probeRes.tokenInvalid || probeRes.code === "GATEWAY_TOKEN_INVALID") {
        valid = false;
        message = probeRes.message;
      } else {
        return probeRes;
      }
    } else {
      latencyMs = probeRes.latencyMs;
      const probeText = String(probeRes.data?.message ?? probeRes.data?.error ?? "");
      if (probeRes.data?.success === false && TOKEN_INVALID_PATTERN.test(probeText)) {
        valid = false;
        message =
          "Token sesi Shopee Partner kedaluwarsa (uji langsung ke ShopeePay mengembalikan login timeout). Perbarui token sekarang.";
      } else {
        message = "Token Shopee Partner terverifikasi aktif langsung ke server ShopeePay.";
      }
    }
  }

  liveProbeCache = {
    checkedAt: Date.now(),
    baseUrl: safeBase,
    valid,
    message,
    latencyMs,
  };

  await persistNataTokenState(valid, message);

  return { ok: true, valid, message, latencyMs, liveVerified: true };
}

export async function updateNataSidecarToken(
  cfg: Pick<NataQrisConfig, "baseUrl" | "apiKey">,
  nextToken: string,
): Promise<{ ok: true; message: string } | NataQrisGatewayError> {
  const clean = nextToken.trim();
  if (clean.length < 16 || clean.length > 4096) {
    return {
      ok: false,
      code: "INVALID_TOKEN_FORMAT",
      message: "Format token sesi Shopee Partner tidak valid.",
      retryable: false,
    };
  }

  const res = await callNataSidecarJson<{ success?: boolean; message?: string }>(
    cfg,
    "/update-token",
    { method: "POST", body: { token: clean } },
  );
  if (!res.ok) return res;
  if (res.data?.success === false) {
    return {
      ok: false,
      code: "TOKEN_UPDATE_REJECTED",
      message: String(res.data?.message ?? "Sidecar menolak pembaruan token.").slice(0, 180),
      retryable: false,
    };
  }
  liveProbeCache = null;
  return {
    ok: true,
    message: String(res.data?.message ?? "Token Shopee Partner NataGamestore berhasil diperbarui.").slice(0, 180),
  };
}

/** Alokasikan kode unik & bangun payload QRIS EMVCo dinamis untuk pesanan tamu NataGamestore. */
export async function issueNataDynamicQris(params: {
  cfg: NataQrisConfig;
  orderId: string;
  baseAmountIdr: number;
  verifyToken?: boolean;
}): Promise<
  | {
      ok: true;
      reservationId: string;
      uniqueCode: number;
      payableAmountIdr: number;
      qrPayload: string;
      expiredAt: string;
    }
  | { ok: false; code: string; message: string }
> {
  const { cfg, orderId, baseAmountIdr } = params;
  if (baseAmountIdr < cfg.minAmountIdr) {
    return {
      ok: false,
      code: "AMOUNT_TOO_SMALL",
      message: `Minimal transaksi QRIS NataGamestore Rp${cfg.minAmountIdr.toLocaleString("id-ID")}.`,
    };
  }
  if (baseAmountIdr > cfg.maxAmountIdr) {
    return {
      ok: false,
      code: "AMOUNT_EXCEEDS_CAP",
      message: `Nominal melebihi batas QRIS 0% biaya admin (maks Rp${cfg.maxAmountIdr.toLocaleString("id-ID")}).`,
    };
  }

  if (params.verifyToken !== false) {
    const probe = await checkNataSidecarTokenStatus(cfg);
    if (!probe.ok || !probe.valid) {
      return {
        ok: false,
        code: !probe.ok ? probe.code : "GATEWAY_TOKEN_INVALID",
        message: "Pembayaran QRIS NataGamestore sedang penyesuaian sesi merchant. Hubungi CS WhatsApp.",
      };
    }
  }

  const { data: alloc, error } = await sb().rpc("nata_allocate_qris_reservation", {
    _order_id: orderId,
    _base_amount: baseAmountIdr,
    _max_amount: cfg.maxAmountIdr,
    _ttl_seconds: cfg.expiryMinutes * 60,
  });

  if (error || !alloc) {
    return {
      ok: false,
      code: error?.message ?? "ALLOCATION_FAILED",
      message: "Antrean kode unik QRIS sedang penuh. Coba lagi beberapa detik.",
    };
  }

  const reservationId = String(alloc.id);
  const uniqueCode = Number(alloc.unique_code);
  const payableAmountIdr = Number(alloc.payable_amount);
  const expiredAt = String(alloc.expires_at);

  let qrPayload: string;
  try {
    qrPayload = buildDynamicQrisPayload(cfg.staticQris, payableAmountIdr);
  } catch {
    return {
      ok: false,
      code: "INVALID_STATIC_QRIS",
      message: "Konfigurasi QRIS statis merchant tidak valid.",
    };
  }

  return {
    ok: true,
    reservationId,
    uniqueCode,
    payableAmountIdr,
    qrPayload,
    expiredAt,
  };
}

function writeCooldown(reservationId: string, entry: CooldownEntry) {
  if (nataCheckCooldown.size >= MAX_COOLDOWN_ENTRIES) {
    const oldest = nataCheckCooldown.keys().next().value;
    if (oldest) nataCheckCooldown.delete(oldest);
  }
  nataCheckCooldown.set(reservationId, entry);
}

// /transactions lacks mutation IDs. A hit must still pass /check-payment and the atomic claim.
export async function loadNataCandidates(startMs: number) {
  const cfg = await loadNataQrisConfig();
  if (!isNataQrisReady(cfg)) return null;
  const result = await callNataSidecarJson<{ success: boolean; data?: { transactions?: unknown } }>(
    cfg, `/transactions?startTime=${Math.floor(startMs / 1000)}&pageSize=100`, { method: "GET" },
  );
  return result.ok && result.data?.success === true ? candidateAmounts(result.data.data?.transactions) : null;
}

const running = new Map<string, Promise<unknown>>();

type CheckResult = {
  checked: boolean;
  paid: boolean;
  alreadyPaid?: boolean;
  error?: string;
  balanceAfterIdr?: number;
  cooldownLeftSec?: number;
};

export async function singleCheck(
  key: string, run: () => Promise<CheckResult>, useScanHint = false,
): Promise<CheckResult> {
  const redis = getRedisCacheClient();
  if (useScanHint && redis?.status === "ready" &&
      await redis.get(`nata:qris:absent:${key}`).catch(() => null)) {
    return { checked: false, paid: false };
  }
  const active = running.get(key);
  if (active) return active as Promise<CheckResult>;
  const task = (async () => {
    const lock = `nata:qris:check:${key}`;
    const owner = crypto.randomUUID();
    const acquired = redis?.status === "ready"
      ? await redis.set(lock, owner, "PX", 20_000, "NX").catch(() => undefined)
      : undefined;
    if (acquired === null) return { checked: false, paid: false } as const;
    try {
      return await run();
    } finally {
      if (acquired && redis) {
        await redis.eval("if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) end return 0",
          1, lock, owner).catch(() => {});
      }
    }
  })().finally(() => running.delete(key));
  running.set(key, task);
  return task;
}

export function checkAndSettleNataOrderQris(params: Parameters<typeof settleOrder>[0], useScanHint = false) {
  return singleCheck(`order:${params.reservationId}`, () => settleOrder(params), useScanHint);
}

async function settleOrder(params: {
  orderId: string;
  reservationId: string;
  payableAmountIdr: number;
  createdAtIso: string;
  bypassCooldown?: boolean;
}): Promise<{
  checked: boolean;
  paid: boolean;
  alreadyPaid?: boolean;
  cooldownLeftSec?: number;
  error?: string;
}> {
  const cfg = await loadNataQrisConfig();
  if (!isNataQrisReady(cfg)) {
    return { checked: false, paid: false, error: "QRIS NataGamestore belum aktif." };
  }

  // Multi-worker guard (:3000 vs :3001 vs cron): cek status DB terbaru sebelum memukul sidecar
  try {
    const { data: freshOrder } = await sb()
      .from("nata_orders")
      .select("payment_status")
      .eq("id", params.orderId)
      .maybeSingle();
    if (freshOrder?.payment_status === "paid") {
      writeCooldown(params.reservationId, { checkedAt: Date.now(), paid: true });
      return { checked: false, paid: true, alreadyPaid: true };
    }
  } catch {
    // Lanjutkan pemeriksaan sidecar bila query gagal
  }

  const nowMs = Date.now();
  if (!params.bypassCooldown) {
    const cached = nataCheckCooldown.get(params.reservationId);
    if (cached && !cached.paid) {
      const elapsed = nowMs - cached.checkedAt;
      const interval = nataPollMs(nowMs - Date.parse(params.createdAtIso));
      if (elapsed < interval) {
        return {
          checked: false,
          paid: false,
          cooldownLeftSec: Math.max(1, Math.ceil((interval - elapsed) / 1000)),
        };
      }
    }
  }

  const createdMs = Date.parse(params.createdAtIso);
  const startTimeSec = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((createdMs - 120_000) / 1000))
    : Math.floor((nowMs - 3600_000) / 1000);

  const res = await callNataSidecarJson<{
    success?: boolean;
    paid?: boolean;
    message?: string;
    transaction?: {
      transactionId?: unknown;
      amount?: unknown;
      status?: unknown;
      issuer?: unknown;
    };
  }>(cfg, "/check-payment", {
    method: "POST",
    body: {
      amount: params.payableAmountIdr,
      startTime: startTimeSec,
    },
  });

  if (!res.ok) {
    return { checked: true, paid: false, error: res.message };
  }

  const tx = res.data?.transaction;
  const txId =
    typeof tx?.transactionId === "string" || typeof tx?.transactionId === "number"
      ? String(tx.transactionId).trim()
      : "";
  const txAmount = Number(tx?.amount);
  const txStatus = String(tx?.status ?? "").trim().toLowerCase();

  if (
    res.data?.paid === true &&
    txId.length >= 4 &&
    txId.length <= 128 &&
    Number.isFinite(txAmount) &&
    Math.round(txAmount) === params.payableAmountIdr &&
    (txStatus === "success" || txStatus === "paid" || txStatus === "completed" || txStatus === "")
  ) {
    const issuer = typeof tx?.issuer === "string" ? tx.issuer.trim().slice(0, 80) : null;
    const { data: claimed, error: claimErr } = await sb().rpc("nata_claim_qris_payment", {
      _reservation_id: params.reservationId,
      _mutation_id: txId,
      _paid_payable_amount: Math.round(txAmount),
      _issuer: issuer,
    });

    if (claimErr || !claimed?.ok) {
      return {
        checked: true,
        paid: false,
        error: "Mutasi terdeteksi tetapi gagal diklaim. Hubungi CS.",
      };
    }

    writeCooldown(params.reservationId, { checkedAt: nowMs, paid: true });
    return {
      checked: true,
      paid: true,
      alreadyPaid: Boolean(claimed.already_paid),
    };
  }

  writeCooldown(params.reservationId, { checkedAt: nowMs, paid: false });
  return { checked: true, paid: false };
}

/** Alokasikan kode unik + QRIS Dinamis untuk Top-Up Saldo Member NataGamestore. */
export async function issueNataMemberTopupQris(params: {
  cfg: NataQrisConfig;
  memberId: string;
  topupNumber: string;
  idempotencyKey: string;
  baseAmountIdr: number;
  clientIp?: string | null;
  verifyToken?: boolean;
}): Promise<
  | {
      ok: true;
      topupId: string;
      topupNumber: string;
      baseAmountIdr: number;
      uniqueCode: number;
      payableAmountIdr: number;
      qrPayload: string;
      expiredAt: string;
      createdAt: string;
    }
  | { ok: false; code: string; message: string }
> {
  const { cfg, memberId, topupNumber, idempotencyKey, baseAmountIdr } = params;
  const minTopup = Math.max(5000, cfg.minAmountIdr);
  if (baseAmountIdr < minTopup) {
    return {
      ok: false,
      code: "TOPUP_AMOUNT_TOO_SMALL",
      message: `Minimal isi saldo member Rp${minTopup.toLocaleString("id-ID")}.`,
    };
  }
  if (baseAmountIdr > cfg.maxAmountIdr) {
    return {
      ok: false,
      code: "TOPUP_AMOUNT_EXCEEDS_CAP",
      message: `Maksimal isi saldo per transaksi QRIS Rp${cfg.maxAmountIdr.toLocaleString("id-ID")}.`,
    };
  }

  if (params.verifyToken !== false) {
    const probe = await checkNataSidecarTokenStatus(cfg);
    if (!probe.ok || !probe.valid) {
      return {
        ok: false,
        code: !probe.ok ? probe.code : "GATEWAY_TOKEN_INVALID",
        message: "Pembayaran QRIS NataGamestore sedang penyesuaian sesi merchant. Hubungi CS WhatsApp.",
      };
    }
  }

  const { data: alloc, error } = await sb().rpc("nata_allocate_member_topup_qris", {
    _member_id: memberId,
    _topup_number: topupNumber,
    _idempotency_key: idempotencyKey,
    _base_amount: baseAmountIdr,
    _max_amount: cfg.maxAmountIdr,
    _ttl_seconds: cfg.expiryMinutes * 60,
    _client_ip: params.clientIp ?? null,
  });

  if (error || !alloc) {
    const msg = String(error?.message ?? "");
    if (/MEMBER_INACTIVE/i.test(msg)) {
      return { ok: false, code: "MEMBER_INACTIVE", message: "Akun member tidak aktif." };
    }
    if (/UNIQUE_CODE_POOL_EXHAUSTED/i.test(msg)) {
      return {
        ok: false,
        code: "UNIQUE_CODE_POOL_EXHAUSTED",
        message: "Antrean kode unik QRIS sedang penuh. Coba nominal lain atau ulangi sebentar lagi.",
      };
    }
    return {
      ok: false,
      code: msg || "ALLOCATION_FAILED",
      message: "Gagal membuat tagihan isi saldo QRIS. Pastikan migrasi dompet sudah aktif.",
    };
  }

  const topupId = String(alloc.id);
  const payableAmountIdr = Number(alloc.payable_amount_idr);
  let qrPayload = typeof alloc.qr_payload === "string" && alloc.qr_payload ? alloc.qr_payload : "";

  if (!qrPayload) {
    try {
      qrPayload = buildDynamicQrisPayload(cfg.staticQris, payableAmountIdr);
    } catch {
      await sb()
        .from("nata_member_topups")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", topupId);
      return {
        ok: false,
        code: "INVALID_STATIC_QRIS",
        message: "Konfigurasi QRIS statis merchant tidak valid.",
      };
    }

    await sb()
      .from("nata_member_topups")
      .update({ qr_payload: qrPayload, updated_at: new Date().toISOString() })
      .eq("id", topupId);
  }

  return {
    ok: true,
    topupId,
    topupNumber: String(alloc.topup_number),
    baseAmountIdr: Number(alloc.base_amount_idr),
    uniqueCode: Number(alloc.unique_code),
    payableAmountIdr,
    qrPayload,
    expiredAt: String(alloc.expires_at),
    createdAt: String(alloc.created_at),
  };
}

/** Cek mutasi ShopeePay milik teman & kreditkan Saldo Member secara atomik. */
export function checkAndSettleNataMemberTopupQris(params: Parameters<typeof settleTopup>[0], useScanHint = false) {
  return singleCheck(`topup:${params.topupId}`, () => settleTopup(params), useScanHint);
}

async function settleTopup(params: {
  topupId: string;
  payableAmountIdr: number;
  createdAtIso: string;
  bypassCooldown?: boolean;
}): Promise<{
  checked: boolean;
  paid: boolean;
  alreadyPaid?: boolean;
  balanceAfterIdr?: number;
  cooldownLeftSec?: number;
  error?: string;
}> {
  const cfg = await loadNataQrisConfig();
  if (!isNataQrisReady(cfg)) {
    return { checked: false, paid: false, error: "QRIS NataGamestore belum aktif." };
  }

  // Multi-worker guard: cek status DB terbaru sebelum memukul sidecar
  try {
    const { data: freshTopup } = await sb()
      .from("nata_member_topups")
      .select("status")
      .eq("id", params.topupId)
      .maybeSingle();
    if (freshTopup?.status === "paid") {
      writeCooldown(`topup:${params.topupId}`, { checkedAt: Date.now(), paid: true });
      return { checked: false, paid: true, alreadyPaid: true };
    }
  } catch {
    // Lanjutkan pemeriksaan sidecar
  }

  const cooldownKey = `topup:${params.topupId}`;
  const nowMs = Date.now();
  if (!params.bypassCooldown) {
    const cached = nataCheckCooldown.get(cooldownKey);
    if (cached && !cached.paid) {
      const elapsed = nowMs - cached.checkedAt;
      const interval = nataPollMs(nowMs - Date.parse(params.createdAtIso));
      if (elapsed < interval) {
        return {
          checked: false,
          paid: false,
          cooldownLeftSec: Math.max(1, Math.ceil((interval - elapsed) / 1000)),
        };
      }
    }
  }

  const createdMs = Date.parse(params.createdAtIso);
  const startTimeSec = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((createdMs - 120_000) / 1000))
    : Math.floor((nowMs - 3600_000) / 1000);

  const res = await callNataSidecarJson<{
    success?: boolean;
    paid?: boolean;
    message?: string;
    transaction?: {
      transactionId?: unknown;
      amount?: unknown;
      status?: unknown;
      issuer?: unknown;
    };
  }>(cfg, "/check-payment", {
    method: "POST",
    body: {
      amount: params.payableAmountIdr,
      startTime: startTimeSec,
    },
  });

  if (!res.ok) {
    return { checked: true, paid: false, error: res.message };
  }

  const tx = res.data?.transaction;
  const txId =
    typeof tx?.transactionId === "string" || typeof tx?.transactionId === "number"
      ? String(tx.transactionId).trim()
      : "";
  const txAmount = Number(tx?.amount);
  const txStatus = String(tx?.status ?? "").trim().toLowerCase();

  if (
    res.data?.paid === true &&
    txId.length >= 4 &&
    txId.length <= 128 &&
    Number.isFinite(txAmount) &&
    Math.round(txAmount) === params.payableAmountIdr &&
    (txStatus === "success" || txStatus === "paid" || txStatus === "completed" || txStatus === "")
  ) {
    const issuer = typeof tx?.issuer === "string" ? tx.issuer.trim().slice(0, 80) : null;
    const { data: claimed, error: claimErr } = await sb().rpc("nata_claim_member_topup_qris", {
      _topup_id: params.topupId,
      _mutation_id: txId,
      _paid_payable_amount: Math.round(txAmount),
      _issuer: issuer,
    });

    if (claimErr || !claimed?.ok) {
      return {
        checked: true,
        paid: false,
        error: "Mutasi terdeteksi tetapi gagal mengkreditkan saldo. Hubungi CS.",
      };
    }

    writeCooldown(cooldownKey, { checkedAt: nowMs, paid: true });
    return {
      checked: true,
      paid: true,
      alreadyPaid: Boolean(claimed.already_paid),
      balanceAfterIdr: Number(claimed.balance_after_idr ?? 0),
    };
  }

  writeCooldown(cooldownKey, { checkedAt: nowMs, paid: false });
  return { checked: true, paid: false };
}

export { isValidStaticQrisString, maskSecretPreview, normalizeShopeepayQrisBaseUrl };
