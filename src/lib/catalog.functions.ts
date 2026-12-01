import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { StorePresence } from "./store-presence";

const listInput = z
  .object({
    q: z.string().trim().max(80).optional(),
    category: z.string().trim().max(80).optional(),
    page: z.number().int().min(0).max(500).optional(),
    pageSize: z.number().int().min(1).max(48).optional(),
  })
  .optional();

function pageRange(data: { page?: number; pageSize?: number } | undefined) {
  const pageSize = data?.pageSize ?? 48;
  const page = data?.page ?? 0;
  return { page, pageSize, from: page * pageSize, to: page * pageSize + pageSize - 1 };
}

function escapeLike(value: string) {
  return value.replace(/[%_,]/g, " ").trim();
}

export const listCatalogCategories = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ kind: z.string().trim().max(20) }).parse(data))
  .handler(async ({ data }) => {
    const { readCatalogCategories } = await import("./public-catalog.server");
    return readCatalogCategories(data);
  });

async function resolveCategoryId(
  supabase: { from: (t: "categories") => any },
  slug: string | undefined,
) {
  if (!slug) return null;
  const { data } = await supabase.from("categories").select("id").eq("slug", slug).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

const listInputExt = z
  .object({
    q: z.string().trim().max(80).optional(),
    category: z.string().trim().max(80).optional(),
    store: z.string().trim().max(80).optional(),
    page: z.number().int().min(0).max(500).optional(),
    pageSize: z.number().int().min(1).max(48).optional(),
  })
  .optional();

export const listProducts = createServerFn({ method: "GET" })
  .validator((data: unknown) => listInputExt.parse(data))
  .handler(async ({ data }) => {
    const { readCatalogProducts } = await import("./public-catalog.server");
    return readCatalogProducts(data);
  });

export type ShelfProduct = {
  id: string;
  name: string;
  slug: string;
  thumbnail_url: string | null;
  price: number;
  discount_price: number | null;
  sold_count: number;
  store_name: string | null;
  store_slug: string | null;
  store_logo_url: string | null;
  is_official: boolean;
  /** Rata-rata bintang toko dari ulasan yang tampil; null bila belum ada ulasan. */
  store_rating: number | null;
  store_presence: StorePresence;
};

/**
 * Rak produk untuk dashboard user: "Terlaris" + satu rak per kategori aktif.
 * Satu query produk lalu dikelompokkan di server agar klien cukup 1 request.
 */
export const listProductShelves = createServerFn({ method: "GET" }).handler(async () => {
  const { getOrLoad } = await import("./server-cache.server");
  return getOrLoad(
    "catalog:shelves",
    "default",
    20_000,
    async () => {
      const { createPublicClient } = await import("./supabase-public.server");
      const supabase = createPublicClient();

      const [productsRes, categoriesRes] = await Promise.all([
        supabase
          .from("digital_products")
          .select(
            "id, name, slug, thumbnail_url, price, discount_price, sold_count, category_id, store_id, stores(name, slug, logo_url, is_platform)",
          )
          .eq("status", "published")
          .eq("moderation_status", "approved")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("categories")
          .select("id, name, slug")
          .eq("kind", "product")
          .eq("is_active", true)
          .is("deleted_at", null)
          .order("sort_order", { ascending: true })
          .order("name", { ascending: true }),
      ]);

      if (productsRes.error) {
        console.error("[catalog] listProductShelves gagal:", productsRes.error.message);
        return {
          bestSellers: [] as ShelfProduct[],
          latest: [] as ShelfProduct[],
          shelves: [] as { slug: string; name: string; items: ShelfProduct[] }[],
          error: "Produk sedang tidak dapat dimuat." as const,
        };
      }

      // Rating per toko: satu query ulasan, dirata-rata di server.
      const storeIds = [
        ...new Set((productsRes.data ?? []).map((r: any) => r.store_id as string).filter(Boolean)),
      ];
      const ratingByStore = new Map<string, number>();
      const { readPresenceMap } = await import("./store-presence");
      const [presence, reviewsRes] = await Promise.all([
        readPresenceMap(supabase),
        storeIds.length
          ? supabase
              .from("product_reviews")
              .select("store_id, rating")
              .eq("is_visible", true)
              .eq("is_verified", true)
              .in("store_id", storeIds)
              .limit(3000)
          : Promise.resolve({ data: [] as { store_id: string; rating: number }[] }),
      ]);
      const agg = new Map<string, { sum: number; n: number }>();
      for (const r of reviewsRes.data ?? []) {
        const a = agg.get(r.store_id as string) ?? { sum: 0, n: 0 };
        a.sum += Number(r.rating);
        a.n += 1;
        agg.set(r.store_id as string, a);
      }
      for (const [id, a] of agg) ratingByStore.set(id, a.sum / a.n);

      const rows = (productsRes.data ?? []).map((r: any) => ({
        category_id: r.category_id as string | null,
        item: {
          id: r.id,
          name: r.name,
          slug: r.slug,
          thumbnail_url: r.thumbnail_url,
          price: Number(r.price),
          discount_price: r.discount_price == null ? null : Number(r.discount_price),
          sold_count: Number(r.sold_count ?? 0),
          // Produk tanpa toko = milik platform; tampil sebagai Ebrystore resmi.
          store_name: r.stores?.name ?? (r.store_id ? null : "Ebrystore"),
          store_slug: r.stores?.slug ?? null,
          store_logo_url: r.stores?.logo_url ?? null,
          is_official: !r.store_id || Boolean(r.stores?.is_platform),
          store_rating: ratingByStore.get(r.store_id) ?? null,
          store_presence: presence.get(r.store_id),
        } satisfies ShelfProduct,
      }));

      const bestSellers = rows
        .map((r) => r.item)
        .filter((p) => p.sold_count > 0)
        .sort((a, b) => b.sold_count - a.sold_count)
        .slice(0, 12);

      const shelves = (categoriesRes.data ?? [])
        .map((c) => ({
          slug: c.slug,
          name: c.name,
          items: rows
            .filter((r) => r.category_id === c.id)
            .map((r) => r.item)
            .slice(0, 12),
        }))
        .filter((s) => s.items.length > 0);

      // Query sudah diurutkan created_at desc, jadi 12 pertama = produk terbaru.
      const latest = rows.map((r) => r.item).slice(0, 12);

      return { bestSellers, latest, shelves, error: null };
    },
    { maxEntries: 4, shouldCache: (v) => v.error === null },
  );
});

export const listPublicMarketplaceServices = createServerFn({ method: "GET" })
  .validator((data: unknown) => listInput.parse(data))
  .handler(async ({ data }) => {
    const { readPublicMarketplaceServices } = await import("./marketplace-service-catalog.server");
    return readPublicMarketplaceServices(data);
  });

/** Detail publik satu jasa seller (halaman preview sebelum checkout). */
export const getPublicMarketplaceService = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const { readPublicMarketplaceService } = await import("./marketplace-service-catalog.server");
    return readPublicMarketplaceService(data.id);
  });

export const listServices = createServerFn({ method: "GET" })
  .validator((data: unknown) => listInput.parse(data))
  .handler(async ({ data }) => {
    const load = async () => {
      const { createPublicClient } = await import("./supabase-public.server");
      const supabase = createPublicClient();
      const { page, pageSize, from, to } = pageRange(data);
      const categoryId = await resolveCategoryId(supabase as never, data?.category);
      if (data?.category && !categoryId) {
        return { items: [], error: null, total: 0, page, nextPage: null };
      }

      let query = supabase
        .from("services")
        .select(
          "id, name, slug, short_description, thumbnail_url, category:categories!services_category_id_fkey(slug, name), service_packages(id, name, price, estimated_days, free_revisions, is_active)",
          { count: "exact" },
        )
        .eq("status", "published")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .range(from, to);

      const term = data?.q ? escapeLike(data.q) : "";
      if (term) query = query.or(`name.ilike.%${term}%,short_description.ilike.%${term}%`);
      if (categoryId)
        query = query.or(`academic_category_id.eq.${categoryId},category_id.eq.${categoryId}`);

      const { data: rows, error, count } = await query;
      if (error) {
        console.error("[catalog] listServices gagal:", error.message);
        return {
          items: [],
          error: "Katalog layanan sedang tidak dapat dimuat." as const,
          total: 0,
          page,
          nextPage: null,
        };
      }
      const items = rows ?? [];
      const total = count ?? items.length;
      return {
        items,
        error: null,
        total,
        page,
        nextPage: items.length === pageSize && (page + 1) * pageSize < total ? page + 1 : null,
      };
    };

    if (data?.q) return load();
    const { getOrLoad } = await import("./server-cache.server");
    const key = `${data?.category ?? ""}|${data?.page ?? 0}|${data?.pageSize ?? 48}`;
    return getOrLoad("catalog:platform-services", key, 20_000, load, {
      maxEntries: 32,
      shouldCache: (v) => v.error === null,
    });
  });

export type HomeEcosystemStats = {
  productCount: number;
  serviceCount: number;
  activeStoreCount: number;
  publicThreadCount: number;
  error: string | null;
};

/**
 * Statistik publik ringan untuk beranda SaaS Ebrystore.
 * Hanya mengembalikan agregat hitungan (head: true) yang di-cache 60 detik di server,
 * tanpa membuka baris data mentah atau PII apa pun.
 */
export const getHomeEcosystemStats = createServerFn({ method: "GET" }).handler(async () => {
  const { getOrLoad } = await import("./server-cache.server");
  return getOrLoad(
    "catalog:home-ecosystem-stats",
    "v1",
    60_000,
    async (): Promise<HomeEcosystemStats> => {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;

        const [productsRes, platformServicesRes, sellerServicesRes, storesRes, threadsRes] =
          await Promise.all([
            admin
              .from("digital_products")
              .select("id", { count: "exact", head: true })
              .eq("status", "published")
              .eq("moderation_status", "approved")
              .is("deleted_at", null),
            admin
              .from("services")
              .select("id", { count: "exact", head: true })
              .eq("status", "published")
              .is("deleted_at", null),
            admin
              .from("marketplace_services")
              .select(
                "id, store:stores!inner(status), category:categories!inner(kind, is_active, deleted_at)",
                { count: "exact", head: true },
              )
              .eq("status", "approved")
              .eq("store.status", "active")
              .eq("category.kind", "service")
              .eq("category.is_active", true)
              .is("category.deleted_at", null),
            admin
              .from("stores")
              .select("id", { count: "exact", head: true })
              .eq("status", "active"),
            admin
              .from("social_posts")
              .select("id", { count: "exact", head: true })
              .is("parent_id", null)
              .is("deleted_at", null),
          ]);

        const catalogFailed = Boolean(
          productsRes.error &&
            platformServicesRes.error &&
            sellerServicesRes.error &&
            storesRes.error,
        );
        return {
          productCount: Number(productsRes.count ?? 0),
          serviceCount:
            Number(platformServicesRes.count ?? 0) + Number(sellerServicesRes.count ?? 0),
          activeStoreCount: Number(storesRes.count ?? 0),
          publicThreadCount: threadsRes.error ? 0 : Number(threadsRes.count ?? 0),
          error: catalogFailed ? "Statistik ekosistem tidak dapat dimuat." : null,
        };
      } catch (err) {
        console.error("[catalog] getHomeEcosystemStats gagal:", err);
        return {
          productCount: 0,
          serviceCount: 0,
          activeStoreCount: 0,
          publicThreadCount: 0,
          error: "Statistik ekosistem tidak dapat dimuat.",
        };
      }
    },
    { maxEntries: 2, shouldCache: (v) => v.error === null },
  );
});

export const getStorefrontSummary = createServerFn({ method: "GET" }).handler(async () => {
  const { createPublicClient } = await import("./supabase-public.server");
  const supabase = createPublicClient();

  const [products, services] = await Promise.all([
    supabase
      .from("digital_products")
      .select("id", { count: "exact", head: true })
      .eq("status", "published")
      .is("deleted_at", null),
    supabase
      .from("services")
      .select("id", { count: "exact", head: true })
      .eq("status", "published")
      .is("deleted_at", null),
  ]);

  return {
    productCount: products.count ?? 0,
    serviceCount: services.count ?? 0,
    error:
      products.error || services.error ? ("Ringkasan katalog tidak dapat dimuat." as const) : null,
  };
});

const slugInput = z.object({ slug: z.string().trim().min(1).max(120) });

export const getServiceDetail = createServerFn({ method: "GET" })
  .validator((data: unknown) => slugInput.parse(data))
  .handler(async ({ data }) => {
    const { createPublicClient } = await import("./supabase-public.server");
    const supabase = createPublicClient();

    const { data: row, error } = await supabase
      .from("services")
      .select(
        "id, name, slug, short_description, description, thumbnail_url, requirements_note, order_capacity, supported_education_levels, supported_outputs, supported_citation_styles, requires_quality_review, allows_attachments, requires_rubric, requires_dataset, default_revision_limit, categories:academic_category_id(slug, name), category:categories!services_category_id_fkey(slug, name), service_packages(id, name, description, price, estimated_days, free_revisions, sla_hours, priority, is_active, sort_order, urgency_supported, quality_review_included, maximum_pages), service_addons(id, name, description, price, is_active, sort_order)",
      )
      .eq("slug", data.slug)
      .eq("status", "published")
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      console.error("[catalog] getServiceDetail gagal:", error.message);
      return { service: null, error: "Detail layanan sedang tidak dapat dimuat." as const };
    }
    if (!row) return { service: null, error: null };

    const packages = (row.service_packages ?? [])
      .filter((p) => p.is_active !== false)
      .sort(
        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || Number(a.price) - Number(b.price),
      );
    const addons = (row.service_addons ?? [])
      .filter((a) => a.is_active !== false)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

    // Jasa platform tidak punya store_id: penjualnya toko resmi Ebrystore.
    const { loadStoreCard } = await import("./store-card.server");
    const { seller, sellerStats } = await loadStoreCard(supabase, null).catch(() => ({
      seller: null,
      sellerStats: null,
    }));

    return {
      service: { ...row, service_packages: packages, service_addons: addons, seller, sellerStats },
      error: null,
    };
  });
