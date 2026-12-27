/**
 * Validasi nomor meter / ID pelanggan PLN Prabayar NataGamestore lewat endpoint
 * resmi Digiflazz `/inquiry-pln` dengan cache per nomor dan penggabungan request paralel.
 *
 * Dipakai di halaman Top-Up (tombol Cek ID) dan sebagai gerbang server sebelum
 * QRIS dibuat / saldo dipotong, agar pembeli tidak membayar untuk nomor yang ditolak
 * Digiflazz (RC 54 "Nomor Tujuan Salah").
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
const TTL_NOT_FOUND_MS = 30 * 60_000;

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
  // Error sementara (timeout / rate limit) tidak di-cache agar bisa dicoba lagi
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

/** Baca hasil cache saja tanpa memanggil Digiflazz. */
export function peekNataPlnCustomer(customerNoRaw: string): NataPlnInquiryResult | null {
  const customerNo = String(customerNoRaw ?? "").replace(/[^0-9]/g, "");
  if (!/^[0-9]{11,13}$/.test(customerNo)) return null;
  return readCache(customerNo);
}

/** Cek nama pelanggan PLN Prabayar (cache + gabung request paralel). */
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
      // Respons valid dari Digiflazz tetapi tanpa nama pelanggan = nomor tidak dikenali
      return { status: "not_found" };
    } catch (err) {
      // Hanya anggap "tidak ditemukan" bila Digiflazz tegas menolak nomornya; gangguan lain tetap dianggap error sementara
      if (
        err instanceof DigiflazzApiError &&
        err.code === "invalid_response" &&
        ((["14", "50", "54"].includes(String(err.rc ?? ""))) ||
          /salah|tidak\s+(ditemukan|terdaftar|valid|dikenal)|not\s+found|invalid/i.test(String(err.providerMessage ?? "")))
      ) {
        return { status: "not_found" };
      }
      return { status: "error" };
    }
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
