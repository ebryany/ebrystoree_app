/**
 * Validasi nomor meter / ID pelanggan PLN Prabayar NataGamestore lewat endpoint
 * resmi Digiflazz `/inquiry-pln` dengan cache per nomor dan penggabungan request paralel.
 *
 * Dipakai di halaman Top-Up (tombol Cek ID) dan sebagai gerbang server sebelum
 * QRIS dibuat / saldo dipotong, agar pembeli tidak membayar untuk nomor yang ditolak
 * Digiflazz (RC 54 "Nomor Tujuan Salah").
 *
 * Catatan lapangan (27 Des 2026): `/inquiry-pln` kadang membalas RC 02 "Transaksi Gagal"
 * sesaat untuk nomor yang VALID (nomor yang sama sukses beberapa detik kemudian).
 * Karena itu RC 02 dianggap gangguan sementara, bukan nomor salah.
 */
import { DigiflazzApiError } from "../digiflazz.server";

export type NataPlnInquiryResult =
  | { status: "found"; name: string; segmentPower: string }
  | { status: "not_found" }
  | { status: "error" };

type CacheEntry = { result: NataPlnInquiryResult; expiresAt: number };

const PLN_CACHE = new Map<string, CacheEntry>();
const IN_FLIGHT = new Map<string, Promise<NataPlnInquiryResult>>();
const PLN_CACHE_MAX = 3000;
const TTL_FOUND_MS = 6 * 60 * 60_000;
const TTL_NOT_FOUND_MS = 10 * 60_000;

function readCache(key: string): NataPlnInquiryResult | null {
  const hit = PLN_CACHE.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    PLN_CACHE.delete(key);
    return null;
  }
  return hit.result;
}

function writeCache(key: string, result: NataPlnInquiryResult): void {
  // Error sementara (RC 02 / timeout / rate limit) tidak di-cache agar bisa dicoba lagi
  if (result.status === "error") return;
  if (PLN_CACHE.size >= PLN_CACHE_MAX) {
    const oldestKey = PLN_CACHE.keys().next().value;
    if (oldestKey) PLN_CACHE.delete(oldestKey);
  }
  PLN_CACHE.set(key, {
    result,
    expiresAt: Date.now() + (result.status === "found" ? TTL_FOUND_MS : TTL_NOT_FOUND_MS),
  });
}

/** Nomor dianggap ditolak hanya bila Digiflazz tegas menyebut nomor salah / tidak dikenal. */
function isRejectedNumber(rc: string, message: string): boolean {
  return (
    ["14", "54"].includes(rc) ||
    /nomor\s+(tujuan|pelanggan|meter)?\s*salah|tidak\s+(ditemukan|terdaftar|dikenal)|not\s+found/i.test(message)
  );
}

/** Baca hasil cache saja tanpa memanggil Digiflazz. */
export function peekNataPlnCustomer(customerNoRaw: string): NataPlnInquiryResult | null {
  const customerNo = String(customerNoRaw ?? "").replace(/[^0-9]/g, "");
  if (!/^[0-9]{11,13}$/.test(customerNo)) return null;
  return readCache(customerNo);
}

/** Cek nama pelanggan PLN Prabayar (cache + gabung request paralel + 1x coba ulang RC 02). */
export async function resolveNataPlnCustomer(customerNoRaw: string): Promise<NataPlnInquiryResult> {
  const customerNo = String(customerNoRaw ?? "").replace(/[^0-9]/g, "");
  if (!/^[0-9]{11,13}$/.test(customerNo)) return { status: "not_found" };

  const cached = readCache(customerNo);
  if (cached) return cached;
  const existing = IN_FLIGHT.get(customerNo);
  if (existing) return existing;

  const job = (async (): Promise<NataPlnInquiryResult> => {
    const { resolveNataDigiflazzClient } = await import("./digiflazz.server");
    const conn = await resolveNataDigiflazzClient();
    if (!conn) return { status: "error" };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const pln = await conn.client.inquiryPln(customerNo);
        const name = String(pln.name ?? "").trim();
        if (name) {
          return {
            status: "found",
            name: name.slice(0, 80),
            segmentPower: String(pln.segment_power ?? "").trim().slice(0, 40),
          };
        }
        if (isRejectedNumber(String(pln.rc ?? ""), String(pln.message ?? ""))) {
          return { status: "not_found" };
        }
      } catch (err) {
        if (
          err instanceof DigiflazzApiError &&
          err.code === "invalid_response" &&
          isRejectedNumber(String(err.rc ?? ""), String(err.providerMessage ?? ""))
        ) {
          return { status: "not_found" };
        }
        if (err instanceof DigiflazzApiError && err.code === "rate_limited") {
          return { status: "error" };
        }
      }
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    // RC 02 / gangguan sementara: jangan blokir pembeli dan jangan di-cache
    return { status: "error" };
  })()
    .then((result) => {
      writeCache(customerNo, result);
      return result;
    })
    .catch(() => ({ status: "error" }) as NataPlnInquiryResult)
    .finally(() => {
      IN_FLIGHT.delete(customerNo);
    });

  IN_FLIGHT.set(customerNo, job);
  return job;
}
