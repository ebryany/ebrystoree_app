import type { ProductVariant } from "./orders.functions";
import { getOrLoad } from "./server-cache.server";

function pageRange(data: { page?: number; pageSize?: number } | undefined) {
  const pageSize = data?.pageSize ?? 48;
  const page = data?.page ?? 0;
  return { page, pageSize };
}

export async function readCatalogCategories(data: { kind: string }) {
  const load = async () => {
    const { createPublicClient } = await import("./supabase-public.server");
    const supabase = createPublicClient();
    const query = (columns: string) =>
      supabase
        .from("categories")
        .select(columns)
        .eq("kind", data.kind)
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
    let { data: rows, error } = await query("id, name, slug, icon, tone, image_url");
    // Kolom image_url belum ada (migrasi belum diterapkan): tetap tampil dengan ikon bawaan.
    if (error && /image_url/.test(error.message)) {
      ({ data: rows, error } = await query("id, name, slug, icon, tone"));
    }

    if (error) {
      console.error("[catalog] listCatalogCategories gagal:", error.message);
      return {
        items: [] as {
          id: string;
          name: string;
          slug: string;
          icon: string | null;
          tone: string | null;
          image_url: string | null;
        }[],
        error: "Kategori sedang tidak dapat dimuat.",
      };
    }
    return {
      items: ((rows ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
        id: r.id as string,
        name: r.name as string,
        slug: r.slug as string,
        icon: (r.icon as string | null) ?? null,
        tone: (r.tone as string | null) ?? null,
        image_url: (r.image_url as string | null | undefined) ?? null,
      })),
      error: null,
    };
  };

  if (process.env.VITEST) return load();
  return getOrLoad("catalog:categories", data.kind, 30_000, load, {
    maxEntries: 16,
    shouldCache: (v) => v.error === null,
  });
}

export async function readCatalogProducts(
  data:
    { q?: string; category?: string; store?: string; page?: number; pageSize?: number } | undefined,
) {
  const { page, pageSize } = pageRange(data);
  const load = async () => {
    const { createPublicClient } = await import("./supabase-public.server");
    const supabase = createPublicClient();

    const { data: rows, error } = await supabase.rpc("search_products_fts", {
      _query: data?.q ?? "",
      _category_slug: data?.category ?? "",
      _store_slug: data?.store ?? "",
      _limit: pageSize,
      _offset: page * pageSize,
    });

    if (error) {
      console.error("[catalog] listProducts FTS gagal:", error.message);
      return {
        items: [],
        error: "Katalog produk sedang tidak dapat dimuat." as const,
        total: 0,
        page,
        nextPage: null,
      };
    }
    const items = (rows ?? []) as Array<{
      id: string;
      name: string;
      slug: string;
      short_description: string | null;
      thumbnail_url: string | null;
      price: number;
      discount_price: number | null;
      category_id: string | null;
      store_name: string | null;
      store_slug: string | null;
      is_official: boolean;
      rank: number;
    }>;
    // FTS tidak membawa jumlah terjual dan logo toko; ambil untuk id halaman ini saja.
    const extra = new Map<
      string,
      { sold_count: number; store_logo_url: string | null; store_id: string | null }
    >();
    const { readPresenceMap } = await import("./store-presence");
    const [, presence] = await Promise.all([
      items.length > 0
        ? supabase
            .from("digital_products")
            .select("id, sold_count, store_id, stores(logo_url)")
            .in(
              "id",
              items.map((i) => i.id),
            )
            .then(({ data: meta }) => {
              for (const m of (meta ?? []) as any[]) {
                extra.set(m.id, {
                  sold_count: Number(m.sold_count ?? 0),
                  store_logo_url: m.stores?.logo_url ?? null,
                  store_id: m.store_id ?? null,
                });
              }
            })
        : Promise.resolve(),
      readPresenceMap(supabase),
    ]);
    return {
      items: items.map((i) => {
        const meta = extra.get(i.id);
        const storeId = meta?.store_id ?? null;
        return {
          ...i,
          store_name: i.store_name ?? (storeId ? null : "Ebrystore"),
          is_official: !storeId || Boolean(i.is_official),
          sold_count: meta?.sold_count ?? 0,
          store_logo_url: meta?.store_logo_url ?? null,
          store_presence: presence.get(storeId),
        };
      }),
      error: null,
      total: items.length,
      page,
      nextPage: items.length === pageSize ? page + 1 : null,
    };
  };

  const qNorm = (data?.q ?? "").trim().toLowerCase();
  if (process.env.VITEST || qNorm.length > 40) return load();
  const cacheKey = `${qNorm}|${data?.category ?? ""}|${data?.store ?? ""}|${page}|${pageSize}`;
  return getOrLoad("catalog:products", cacheKey, 15_000, load, {
    maxEntries: 64,
    shouldCache: (v) => v.error === null,
  });
}

export async function readCatalogProduct(data: { slug: string }) {
  const load = async () => {
    const { createPublicClient } = await import("./supabase-public.server");
    const supabase = createPublicClient();
    const { data: row, error } = await supabase
      .from("digital_products")
      .select(
        "id, name, slug, short_description, description, thumbnail_url, price, discount_price, usage_notes, version, download_limit, validity_days, sold_count, delivery_mode, code_kind, available_stock, store_id, stores(name, slug, is_platform), categories(name, slug), product_variants(id, name, price, discount_price, sort_order)",
      )
      .eq("slug", data.slug)
      .eq("status", "published")
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      console.error("[katalog] detail produk gagal:", error.message);
      return { product: null, error: "Produk tidak dapat dimuat." as const };
    }
    if (!row) return { product: null, error: null };

    // RLS publik hanya mengembalikan variasi aktif; urutkan dan buang variasi
    // pada mode kirim yang tidak mendukungnya.
    const { product_variants: rawVariants, ...rest } = row as typeof row & {
      product_variants?: ProductVariant[] | null;
    };
    const variants =
      (rest.delivery_mode ?? "shared") === "shared"
        ? [...(rawVariants ?? [])].sort((a, b) => a.sort_order - b.sort_order)
        : [];

    // Produk tanpa store_id adalah produk platform: tampilkan sebagai toko resmi.
    const { loadStoreCard } = await import("./store-card.server");
    const { seller, sellerStats } = await loadStoreCard(supabase, rest.store_id ?? null);
    return {
      product: { ...rest, variants, seller, sellerStats },
      error: null,
    };
  };

  const detail = process.env.VITEST
    ? await load()
    : await getOrLoad("catalog:product", data.slug, 15_000, load, {
        maxEntries: 128,
        shouldCache: (v) => v.error === null && v.product !== null,
      });
  if (!detail.product) return { product: null, error: detail.error };
  let supplierAvailable: boolean | null = null;
  let supplierStock: number | null = null;
  if (detail.product.delivery_mode === "code") {
    if (!process.env.VITEST) {
      const { ensureLhieProductFreshness } = await import("./lhie-runtime.server");
      await ensureLhieProductFreshness(detail.product.id);
    }
    const { createPublicClient } = await import("./supabase-public.server");
    const pub = createPublicClient();
    const availability = await pub.rpc("lhie_product_available", {
      _product_id: detail.product.id,
    });
    supplierAvailable = availability.error ? null : availability.data;
    if (supplierAvailable === true) {
      const stockRes = await pub.rpc("lhie_product_stock", {
        _product_id: detail.product.id,
      });
      if (!stockRes.error && typeof stockRes.data === "number") {
        supplierStock = stockRes.data;
      }
    }
  }
  return { product: { ...detail.product, supplierAvailable, supplierStock }, error: null };
}
