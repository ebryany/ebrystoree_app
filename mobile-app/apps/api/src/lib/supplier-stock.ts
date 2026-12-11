import type { ProductCardDTO } from "@ebrystore/shared";

export interface SupplierStockResolution {
  /** null = bukan produk supplier LHIE (produk manual biasa); true/false = status supplier */
  supplierAvailable: boolean | null;
  /** Stok live dari supplier ketika supplierAvailable === true, atau null jika tidak tersedia */
  supplierStock: number | null;
}

const DEFAULT_WEB_ORIGIN = "https://app.ebrystore.my.id";

async function warmWebProductFreshness(slug: string): Promise<void> {
  if (!slug || slug.includes("/") || slug.includes("..")) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `${DEFAULT_WEB_ORIGIN}/produk/${encodeURIComponent(slug)}`;
    await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": "EbrystoreMobileApi/1.0",
        Accept: "text/html",
      },
      signal: controller.signal,
    });
  } catch {
    // Gagal warm-up jaringan tidak boleh menjatuhkan respons katalog
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mengevaluasi ketersediaan & stok live produk supplier/reseller LHIE (delivery_mode = 'code')
 * melalui RPC `lhie_product_available` & `lhie_product_stock` agar paritas 1:1 dengan Website.
 *
 * Jika `allowWarmup` aktif (untuk detail produk & checkout) dan mapping stale (> 5 menit),
 * memicu 1x refresh halaman produk web sehingga `ensureLhieProductFreshness` memperbarui cache.
 */
export async function resolveSupplierAvailability(
  anonSb: any,
  productId: string,
  slug: string | null,
  allowWarmup = false,
): Promise<SupplierStockResolution> {
  try {
    const availRes = await anonSb.rpc("lhie_product_available", { _product_id: productId });
    if (availRes?.error) {
      return { supplierAvailable: null, supplierStock: null };
    }

    let available: boolean | null =
      typeof availRes?.data === "boolean" ? availRes.data : null;

    if (available === false && allowWarmup && slug) {
      const staleRes = await anonSb.rpc("lhie_stale_mapping", { _product_id: productId });
      if (!staleRes?.error && staleRes?.data) {
        await warmWebProductFreshness(slug);
        const recheck = await anonSb.rpc("lhie_product_available", { _product_id: productId });
        if (!recheck?.error && typeof recheck?.data === "boolean") {
          available = recheck.data;
        }
      }
    }

    if (available === true) {
      const stockRes = await anonSb.rpc("lhie_product_stock", { _product_id: productId });
      const stockNum =
        !stockRes?.error && typeof stockRes?.data === "number" && Number.isFinite(stockRes.data)
          ? Math.max(0, Math.floor(stockRes.data))
          : null;
      return { supplierAvailable: true, supplierStock: stockNum };
    }

    return { supplierAvailable: available, supplierStock: null };
  } catch {
    return { supplierAvailable: null, supplierStock: null };
  }
}

/**
 * Menerapkan status ketersediaan & stok supplier ke DTO kartu produk.
 * Untuk produk supplier yang tersedia, `stockCount` diselaraskan dengan stok live (fallback 99)
 * sehingga UI lama maupun baru tidak pernah salah menampilkan "Stok habis".
 */
export function applySupplierStockToCard(
  card: ProductCardDTO,
  resolution: SupplierStockResolution,
): ProductCardDTO {
  if (resolution.supplierAvailable === null) {
    return card;
  }
  return {
    ...card,
    supplierAvailable: resolution.supplierAvailable,
    supplierStock: resolution.supplierStock,
    stockCount: resolution.supplierAvailable ? (resolution.supplierStock ?? 99) : 0,
  };
}

/**
 * Memperkaya batch kartu produk untuk produk bertipe `code` yang stok lokalnya 0
 * atau tertaut ke `reseller_catalog_id`.
 */
export async function enrichProductCardsWithSupplierStock(
  anonSb: any,
  cards: ProductCardDTO[],
): Promise<ProductCardDTO[]> {
  if (cards.length === 0) return cards;

  const candidateIndexes: number[] = [];
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i]!;
    if (
      c.deliveryMode === "code" &&
      (c.isResellerProduct || c.stockCount == null || c.stockCount < 1)
    ) {
      candidateIndexes.push(i);
    }
  }

  if (candidateIndexes.length === 0) return cards;

  // Batasi maksimal 32 evaluasi (mencakup 1 halaman penuh katalog 30 item).
  // Gunakan 1 batch RPC `lhie_products_stock_batch` untuk membasmi N+1 (hingga 64 RPC -> 1 RPC),
  // dengan fallback mulus ke evaluasi per-item bila migrasi SQL belum diterapkan.
  const bounded = candidateIndexes.slice(0, 32);
  const productIds = bounded.map((idx) => cards[idx]!.id);

  try {
    const batchRes = await anonSb.rpc("lhie_products_stock_batch", {
      _product_ids: productIds,
    });
    if (!batchRes?.error && Array.isArray(batchRes?.data)) {
      const byId = new Map<string, SupplierStockResolution>();
      for (const row of batchRes.data as Array<{
        product_id?: string;
        available?: boolean;
        stock_available?: number | null;
      }>) {
        if (!row?.product_id || typeof row.available !== "boolean") continue;
        const stockNum =
          row.available &&
          typeof row.stock_available === "number" &&
          Number.isFinite(row.stock_available)
            ? Math.max(0, Math.floor(row.stock_available))
            : null;
        byId.set(String(row.product_id), {
          supplierAvailable: row.available,
          supplierStock: stockNum,
        });
      }
      const next = [...cards];
      for (const idx of bounded) {
        const item = next[idx]!;
        const res = byId.get(item.id);
        if (res) {
          next[idx] = applySupplierStockToCard(item, res);
        }
      }
      return next;
    }
  } catch {
    // Fallback ke evaluasi per-item di bawah
  }

  const resolved = await Promise.all(
    bounded.map((idx) => {
      const item = cards[idx]!;
      return resolveSupplierAvailability(anonSb, item.id, item.slug, false);
    }),
  );

  const next = [...cards];
  for (let j = 0; j < bounded.length; j++) {
    const idx = bounded[j]!;
    next[idx] = applySupplierStockToCard(next[idx]!, resolved[j]!);
  }
  return next;
}
