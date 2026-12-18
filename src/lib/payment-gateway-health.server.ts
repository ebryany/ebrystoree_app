/**
 * Pelacak kesehatan gateway pembayaran QRIS (DigitalPedia, SennPayy, SumoPod, ShopeePay)
 * & helper urutan auto-failover server-side agar gangguan 1 gateway tidak menghentikan transaksi.
 */
import { logStructured, scrubSensitiveString } from "./observability.server";

export type QrisGatewayKey =
  | "shopeepay_qris"
  | "digitalpedia"
  | "sennpayy"
  | "sumopod"
  | "shopeepay";

export type TopupGatewayKey = "shopeepay_qris" | "digitalpedia" | "sennpayy" | "sumopod";

export type GatewayRuntimeSample = {
  provider: QrisGatewayKey;
  consecutiveFailures: number;
  successCount: number;
  failureCount: number;
  avgLatencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  degraded: boolean;
};

type InternalBucket = {
  consecutiveFailures: number;
  successCount: number;
  failureCount: number;
  totalLatencyMs: number;
  latencySamples: number;
  lastError: string | null;
  lastCheckedAt: number | null;
};

const buckets = new Map<QrisGatewayKey, InternalBucket>();
const DEGRADED_FAILURE_STREAK = 2;
const DEGRADED_WINDOW_MS = 5 * 60_000;

function getBucket(provider: QrisGatewayKey): InternalBucket {
  let b = buckets.get(provider);
  if (!b) {
    b = {
      consecutiveFailures: 0,
      successCount: 0,
      failureCount: 0,
      totalLatencyMs: 0,
      latencySamples: 0,
      lastError: null,
      lastCheckedAt: null,
    };
    buckets.set(provider, b);
  }
  return b;
}

/** Catat hasil panggilan upstream gateway (tanpa menyimpan PII atau kredensial). */
export function recordGatewayOutcome(
  provider: QrisGatewayKey,
  ok: boolean,
  latencyMs: number,
  errorReason?: string | null,
): void {
  const b = getBucket(provider);
  const safeLatency = Math.max(0, Math.min(Math.round(latencyMs), 60_000));
  b.lastCheckedAt = Date.now();
  b.totalLatencyMs += safeLatency;
  b.latencySamples += 1;
  if (ok) {
    b.successCount += 1;
    b.consecutiveFailures = 0;
    b.lastError = null;
  } else {
    b.failureCount += 1;
    b.consecutiveFailures += 1;
    b.lastError = errorReason ? scrubSensitiveString(errorReason).slice(0, 180) : "Upstream error";
    logStructured("warn", "payment_gateway_failure", {
      provider,
      consecutiveFailures: b.consecutiveFailures,
      latencyMs: safeLatency,
    });
  }
}

export function isGatewayDegraded(provider: QrisGatewayKey): boolean {
  const b = buckets.get(provider);
  if (!b || !b.lastCheckedAt) return false;
  if (Date.now() - b.lastCheckedAt > DEGRADED_WINDOW_MS) return false;
  return b.consecutiveFailures >= DEGRADED_FAILURE_STREAK;
}

/**
 * Susun urutan prioritas provider top-up QRIS dengan auto-failover:
 * 1. ShopeePay QRIS Mutasi (0% MDR UMI) diprioritaskan bila aktif & nominal <= batas (default Rp500.000)
 * 2. Provider pilihan awal user/sistem diletakkan pertama (kecuali sedang degraded / di atas batas)
 * 3. Provider cadangan yang aktif ditambahkan di belakang untuk fallback otomatis bila provider utama gagal.
 */
export function buildTopupFailoverOrder(params: {
  requested?: TopupGatewayKey;
  enabled: {
    shopeepayQris?: boolean;
    digitalpedia: boolean;
    sennpayy: boolean;
    sumopod: boolean;
  };
  amount?: number;
  shopeepayQrisMaxAmount?: number;
}): Array<TopupGatewayKey> {
  const maxSp = params.shopeepayQrisMaxAmount ?? 500_000;
  const spEligible =
    Boolean(params.enabled.shopeepayQris) &&
    (params.amount === undefined || params.amount <= maxSp);

  const allActive: Array<TopupGatewayKey> = [];
  if (spEligible) allActive.push("shopeepay_qris");
  if (params.enabled.digitalpedia) allActive.push("digitalpedia");
  if (params.enabled.sennpayy) allActive.push("sennpayy");
  if (params.enabled.sumopod) allActive.push("sumopod");
  if (allActive.length === 0) return [];

  const ordered: Array<TopupGatewayKey> = [];
  if (params.requested && allActive.includes(params.requested)) {
    ordered.push(params.requested);
  }
  for (const p of allActive) {
    if (!ordered.includes(p)) ordered.push(p);
  }

  // Jika provider pertama sedang degraded dan ada provider sehat lain, pindahkan degraded ke belakang
  if (ordered.length > 1 && isGatewayDegraded(ordered[0])) {
    const healthy = ordered.filter((p) => !isGatewayDegraded(p));
    const degraded = ordered.filter((p) => isGatewayDegraded(p));
    if (healthy.length > 0) return [...healthy, ...degraded];
  }
  return ordered;
}

/**
 * Susun urutan prioritas gateway QRIS checkout pesanan dengan auto-failover & batas UMI Rp500.000.
 */
export function buildOrderQrisFailoverOrder(params: {
  requested?: QrisGatewayKey;
  enabled: {
    shopeepayQris?: boolean;
    digitalpedia: boolean;
    sennpayy: boolean;
    sumopod: boolean;
    shopeepay?: boolean;
  };
  amount?: number;
  shopeepayQrisMaxAmount?: number;
}): Array<QrisGatewayKey> {
  const maxSp = params.shopeepayQrisMaxAmount ?? 500_000;
  const spEligible =
    Boolean(params.enabled.shopeepayQris) &&
    (params.amount === undefined || params.amount <= maxSp);

  const allActive: Array<QrisGatewayKey> = [];
  if (spEligible) allActive.push("shopeepay_qris");
  if (params.enabled.digitalpedia) allActive.push("digitalpedia");
  if (params.enabled.sennpayy) allActive.push("sennpayy");
  if (params.enabled.sumopod) allActive.push("sumopod");
  if (params.enabled.shopeepay) allActive.push("shopeepay");
  if (allActive.length === 0) return [];

  const ordered: Array<QrisGatewayKey> = [];
  if (params.requested && allActive.includes(params.requested)) {
    ordered.push(params.requested);
  }
  for (const p of allActive) {
    if (!ordered.includes(p)) ordered.push(p);
  }

  if (ordered.length > 1 && isGatewayDegraded(ordered[0])) {
    const healthy = ordered.filter((p) => !isGatewayDegraded(p));
    const degraded = ordered.filter((p) => isGatewayDegraded(p));
    if (healthy.length > 0) return [...healthy, ...degraded];
  }
  return ordered;
}

export function getInMemoryGatewaySnapshots(): GatewayRuntimeSample[] {
  const providers: QrisGatewayKey[] = [
    "shopeepay_qris",
    "digitalpedia",
    "sennpayy",
    "sumopod",
    "shopeepay",
  ];
  return providers.map((provider) => {
    const b = buckets.get(provider);
    const degraded = isGatewayDegraded(provider);
    return {
      provider,
      consecutiveFailures: b?.consecutiveFailures ?? 0,
      successCount: b?.successCount ?? 0,
      failureCount: b?.failureCount ?? 0,
      avgLatencyMs:
        b && b.latencySamples > 0 ? Math.round(b.totalLatencyMs / b.latencySamples) : null,
      lastError: b?.lastError ?? null,
      lastCheckedAt: b?.lastCheckedAt ? new Date(b.lastCheckedAt).toISOString() : null,
      degraded,
    };
  });
}

export function _resetGatewayHealthForTest(): void {
  buckets.clear();
}
