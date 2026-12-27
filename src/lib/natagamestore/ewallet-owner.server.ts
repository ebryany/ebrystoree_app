/**
 * Cek nama pemilik akun E-Wallet (DANA, GoPay, dll.) lewat SKU inquiry Digiflazz
 * "Cek Nama Pengguna <Brand>" (biaya supplier sangat kecil per cek).
 *
 * Dipakai oleh:
 * - Halaman Top-Up (pratinjau nama pemilik sebelum bayar)
 * - Pembuatan pesanan (nama pemilik diambil dari cache server, bukan dari browser)
 * - Invoice (lazy lookup sekali untuk pesanan e-wallet yang belum punya nama)
 *
 * Seluruh hasil di-cache per proses (sukses, tidak ditemukan, gagal) dan permintaan
 * paralel untuk nomor yang sama digabung agar biaya supplier tidak berulang.
 */
import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type NataEwalletOwnerResult =
  | { status: "found"; name: string }
  | { status: "not_found" }
  | { status: "unsupported" }
  | { status: "error" };

type CacheEntry = { result: NataEwalletOwnerResult; expiresAt: number };

const OWNER_CACHE = new Map<string, CacheEntry>();
const IN_FLIGHT = new Map<string, Promise<NataEwalletOwnerResult>>();
const OWNER_CACHE_MAX = 3000;

const TTL_FOUND_MS = 6 * 60 * 60_000;
const TTL_NOT_FOUND_MS = 30 * 60_000;
const TTL_ERROR_MS = 2 * 60_000;

let inquirySkuMap: { value: Map<string, string>; expiresAt: number } | null = null;

/** Normalisasi brand agar "GO PAY", "GoPay", "gopay" dianggap sama. */
export function normalizeEwalletBrandKey(brand: string): string {
  return String(brand ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function normalizeCustomerNo(raw: string): string {
  return String(raw ?? "").replace(/[^0-9]/g, "");
}

function cacheKey(brandKey: string, customerNo: string): string {
  return `${brandKey}:${customerNo}`;
}

function writeCache(key: string, result: NataEwalletOwnerResult): void {
  const ttl =
    result.status === "found"
      ? TTL_FOUND_MS
      : result.status === "not_found"
        ? TTL_NOT_FOUND_MS
        : result.status === "unsupported"
          ? TTL_NOT_FOUND_MS
          : TTL_ERROR_MS;
  if (OWNER_CACHE.size >= OWNER_CACHE_MAX) {
    const oldestKey = OWNER_CACHE.keys().next().value;
    if (oldestKey) OWNER_CACHE.delete(oldestKey);
  }
  OWNER_CACHE.set(key, { result, expiresAt: Date.now() + ttl });
}

function readCache(key: string): NataEwalletOwnerResult | null {
  const hit = OWNER_CACHE.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    OWNER_CACHE.delete(key);
    return null;
  }
  return hit.result;
}

/** Peta brand ter-normalisasi -> buyer_sku_code SKU "Cek Nama Pengguna <Brand>" yang aktif. */
async function loadInquirySkuMap(): Promise<Map<string, string>> {
  const now = Date.now();
  if (inquirySkuMap && inquirySkuMap.expiresAt > now) return inquirySkuMap.value;

  const map = new Map<string, string>();
  try {
    const { data } = await (supabaseAdmin as any)
      .from("nata_dedicated_catalog_cache")
      .select("buyer_sku_code, product_name, brand, price_idr, buyer_product_status, seller_product_status")
      .ilike("product_name", "cek nama%")
      .eq("buyer_product_status", true)
      .eq("seller_product_status", true)
      .limit(50);
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const brandKey = normalizeEwalletBrandKey(String(row.brand ?? ""));
      const sku = String(row.buyer_sku_code ?? "").trim();
      const price = Number(row.price_idr ?? 0);
      // Pengaman biaya: hanya SKU inquiry murah (maks Rp100) yang boleh dipakai
      if (!brandKey || !sku || brandKey === "pln" || !(price >= 0 && price <= 100)) continue;
      if (!map.has(brandKey)) map.set(brandKey, sku);
    }
  } catch {
    // Gagal muat peta SKU: anggap belum didukung, coba lagi setelah TTL singkat
    inquirySkuMap = { value: map, expiresAt: now + 60_000 };
    return map;
  }
  inquirySkuMap = { value: map, expiresAt: now + 10 * 60_000 };
  return map;
}

export async function isNataEwalletOwnerCheckSupported(brand: string): Promise<boolean> {
  const map = await loadInquirySkuMap();
  return map.has(normalizeEwalletBrandKey(brand));
}

// Label di AWAL segmen saja (jangan buang kata di tengah nama, mis. "DANA PUTRI" atau "ANDI")
const LEADING_LABEL_RE =
  /^(?:\s*(?:nama\s+pelanggan|nama\s+pengguna|nama\s+pemilik|nama\s+akun|customer\s+name|account\s+name|nama|a\.?\s?\/?\s?n\.?|dnid|sn|transaksi\s+sukses|sukses)(?=[\s:=.-]|$)\s*[:=.-]?)+/i;

/** Ambil nama pemilik dari SN/pesan Digiflazz; kembalikan null bila hanya berisi angka/kode. */
export function parseEwalletOwnerName(sn: string | null | undefined, message?: string | null): string | null {
  const candidates = [String(sn ?? ""), String(message ?? "")];
  for (const raw of candidates) {
    if (!raw.trim()) continue;
    const segments = raw
      .split(/[|/;\n]+/)
      .map((seg) =>
        seg
          .replace(/[0-9]{3,}/g, " ")
          .trim()
          .replace(LEADING_LABEL_RE, " ")
          .replace(/[^\p{L}\s.'-]/gu, " ")
          .replace(/\s+/g, " ")
          .trim(),
      )
      .filter((seg) => (seg.match(/\p{L}/gu) ?? []).length >= 2);
    if (segments.length === 0) continue;
    const best = segments.sort(
      (a, b) => (b.match(/\p{L}/gu) ?? []).length - (a.match(/\p{L}/gu) ?? []).length,
    )[0];
    const clean = best.replace(/^[.'\s-]+|[.'\s-]+$/g, "").toUpperCase().slice(0, 60).trim();
    if (clean.length >= 2) return clean;
  }
  return null;
}

function isNotFoundSignal(rc: string, message: string): boolean {
  if (["02", "40", "41", "44", "47", "50", "51", "52", "57"].includes(rc)) {
    return /tidak\s+(terdaftar|ditemukan|valid|dikenal)|not\s+(found|registered)|invalid|salah/i.test(message) || rc === "50";
  }
  return /tidak\s+(terdaftar|ditemukan|dikenal)|not\s+(found|registered)|nomor\s+salah/i.test(message);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function performInquiry(customerNo: string, inquirySku: string): Promise<NataEwalletOwnerResult> {
  const { resolveNataDigiflazzClient } = await import("./digiflazz.server");
  const conn = await resolveNataDigiflazzClient();
  if (!conn) return { status: "error" };

  const refId = `NATA-CN-${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString("hex").toUpperCase()}`;
  const dispatchedAt = new Date();

  try {
    let tx = await conn.client.createPrepaidTransaction({
      buyerSkuCode: inquirySku,
      customerNo,
      refId,
      maxPrice: 100,
    });

    // Cek ulang ref_id yang sama bila masih Pending (maks ~6 detik)
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const status = String(tx.status ?? "").toLowerCase();
      if (status !== "pending") break;
      await sleep(2000);
      tx = await conn.client.checkPrepaidStatus({
        buyerSkuCode: inquirySku,
        customerNo,
        refId,
        dispatchedAt,
        maxPrice: 100,
      });
    }

    const status = String(tx.status ?? "").toLowerCase();
    const rc = String(tx.rc ?? "");
    const message = String(tx.message ?? "");

    if (status === "sukses" || rc === "00") {
      const name = parseEwalletOwnerName(tx.sn, message);
      return name ? { status: "found", name } : { status: "error" };
    }
    if (status === "gagal" && isNotFoundSignal(rc, message)) {
      return { status: "not_found" };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/** Baca hasil cache saja (tanpa memanggil supplier). Dipakai saat membuat pesanan. */
export function peekNataEwalletOwnerName(brand: string, customerNoRaw: string): string | null {
  const brandKey = normalizeEwalletBrandKey(brand);
  const customerNo = normalizeCustomerNo(customerNoRaw);
  if (!brandKey || customerNo.length < 9) return null;
  const hit = readCache(cacheKey(brandKey, customerNo));
  return hit?.status === "found" ? hit.name : null;
}

/** Cek nama pemilik akun e-wallet (cache + gabung permintaan paralel). */
export async function resolveNataEwalletOwnerName(
  brand: string,
  customerNoRaw: string,
): Promise<NataEwalletOwnerResult> {
  const brandKey = normalizeEwalletBrandKey(brand);
  const customerNo = normalizeCustomerNo(customerNoRaw);
  if (!brandKey || !/^0?8[0-9]{8,13}$/.test(customerNo)) return { status: "not_found" };

  const key = cacheKey(brandKey, customerNo);
  const cached = readCache(key);
  if (cached) return cached;

  const existing = IN_FLIGHT.get(key);
  if (existing) return existing;

  const job = (async (): Promise<NataEwalletOwnerResult> => {
    const map = await loadInquirySkuMap();
    const inquirySku = map.get(brandKey);
    if (!inquirySku) return { status: "unsupported" };
    return performInquiry(customerNo, inquirySku);
  })()
    .then((result) => {
      writeCache(key, result);
      return result;
    })
    .catch(() => {
      const result: NataEwalletOwnerResult = { status: "error" };
      writeCache(key, result);
      return result;
    })
    .finally(() => {
      IN_FLIGHT.delete(key);
    });

  IN_FLIGHT.set(key, job);
  return job;
}
