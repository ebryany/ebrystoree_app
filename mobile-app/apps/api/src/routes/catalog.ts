import { Hono } from "hono";
import {
  catalogQuerySchema,
  createReviewSchema,
  uuidSchema,
  type CatalogStoreSummaryDTO,
  type ProductCardDTO,
  type ProductVariantDTO,
  type ServiceCardDTO,
} from "@ebrystore/shared";
import { optionalAuth, rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { getHotCacheAsync, setHotCache, withSingleflight } from "../lib/hot-cache.js";
import { loadMobileAiRuntimeConfig } from "../lib/ai-runtime.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import {
  applySupplierStockToCard,
  enrichProductCardsWithSupplierStock,
  resolveSupplierAvailability,
} from "../lib/supplier-stock.js";

function unwrapRelation<T = Record<string, any>>(rel: unknown): T | null {
  if (!rel) return null;
  if (Array.isArray(rel)) return (rel[0] as T | undefined) ?? null;
  return rel as T;
}

function mapProductCard(row: any): ProductCardDTO {
  const store = unwrapRelation<{ name?: string; slug?: string; logo_url?: string | null }>(row.stores);
  const isOfficial = !row.store_id || !store?.slug;
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    price: Number(row.price ?? 0),
    discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
    thumbnailUrl: resolvePublicMediaUrl(row.thumbnail_url),
    deliveryMode: String(row.delivery_mode ?? "file"),
    stockCount: row.available_stock != null ? Number(row.available_stock) : null,
    supplierAvailable: null,
    supplierStock: null,
    codeKind: row.code_kind ? String(row.code_kind) : null,
    isResellerProduct: Boolean(row.reseller_catalog_id),
    ratingAvg: Number(row.rating_avg ?? 0),
    soldCount: Number(row.sold_count ?? 0),
    storeName: String(store?.name ?? "Ebrystore"),
    storeSlug: (store?.slug as string | null) ?? null,
    storeLogoUrl: resolvePublicMediaUrl(store?.logo_url),
    isOfficial,
  };
}

function resolveServiceMediaPath(entry: unknown): string | null {
  if (!entry) return null;
  if (typeof entry === "string") {
    if (entry.startsWith("service-media/")) {
      return resolvePublicMediaUrl(`/api/public/service-media/${entry.slice("service-media/".length)}`);
    }
    return resolvePublicMediaUrl(entry);
  }
  if (typeof entry === "object") {
    const obj = entry as Record<string, unknown>;
    if (obj.kind === "video") return null;
    if (typeof obj.url === "string") return resolvePublicMediaUrl(obj.url);
    if (typeof obj.path === "string") {
      const rel = obj.path.startsWith("service-media/")
        ? obj.path.slice("service-media/".length)
        : obj.path;
      return resolvePublicMediaUrl(`/api/public/service-media/${rel}`);
    }
  }
  return null;
}

function extractServiceThumbnail(media: unknown): string | null {
  if (Array.isArray(media)) {
    for (const item of media) {
      const resolved = resolveServiceMediaPath(item);
      if (resolved) return resolved;
    }
  }
  return null;
}

function mapServiceCard(row: any): ServiceCardDTO {
  const store = unwrapRelation<{ name?: string; slug?: string; logo_url?: string | null }>(row.stores);
  const cat = unwrapRelation<{ name?: string }>(row.categories);
  const agr = (row.agreement && typeof row.agreement === "object" ? row.agreement : {}) as Record<string, any>;
  const duration = agr.duration_days ?? agr.durationDays ?? agr.estimated_days ?? null;
  const revisions = agr.revision_limit ?? agr.revisionLimit ?? null;

  return {
    id: String(row.id),
    name: String(row.name),
    price: Number(row.price ?? 0),
    durationDays: duration != null ? Number(duration) : null,
    revisionLimit: revisions != null ? Number(revisions) : null,
    thumbnailUrl: extractServiceThumbnail(row.media),
    storeId: row.store_id ? String(row.store_id) : null,
    storeName: String(store?.name ?? "Toko Seller"),
    storeSlug: (store?.slug as string | null) ?? null,
    storeLogoUrl: resolvePublicMediaUrl(store?.logo_url),
    categoryName: cat?.name ? String(cat.name) : "Jasa Seller",
  };
}

const PRODUCT_CARD_SELECT =
  "id, slug, name, price, discount_price, thumbnail_url, delivery_mode, code_kind, reseller_catalog_id, available_stock, sold_count, store_id, created_at, stores(name, slug, logo_url)";

const SERVICE_CARD_SELECT =
  "id, name, price, agreement, media, store_id, stores!inner(name, slug, logo_url, status), categories!inner(name, slug, is_active, deleted_at)";

export function catalogRoutes() {
  const app = new Hono<ApiAppEnv>();

  app.get("/home", async (c) => {
    const cacheKey = "catalog:home";
    const cached = await getHotCacheAsync<Record<string, unknown>>(cacheKey, 15_000);
    if (cached) {
      c.header("X-Cache", `HIT-${cached.layer}`);
      c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
      c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      return ok(c, cached.value);
    }

    const payload = await withSingleflight(cacheKey, async () => {
      const sb = c.get("supabaseFactory").anon();
      const reader = c.get("supabaseFactory").admin() ?? sb;
      const [
        catsRes,
        productsRes,
        bestSellersRes,
        servicesRes,
        brandRes,
        prodCountRes,
        svcCountRes,
        storeCountRes,
        threadCountRes,
        storesRes,
      ] = await Promise.all([
      sb
        .from("categories")
        .select("id, name, slug")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true })
        .limit(16),
      sb
        .from("digital_products")
        .select(PRODUCT_CARD_SELECT)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(12),
      sb
        .from("digital_products")
        .select(PRODUCT_CARD_SELECT)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .order("sold_count", { ascending: false })
        .limit(8),
      reader
        .from("marketplace_services")
        .select(SERVICE_CARD_SELECT)
        .eq("status", "approved")
        .eq("stores.status", "active")
        .eq("categories.is_active", true)
        .is("categories.deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(8),
      sb
        .from("system_settings")
        .select("key, value")
        .in("key", ["site_logo_url", "store_name"]),
      sb
        .from("digital_products")
        .select("id", { count: "exact", head: true })
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null),
      reader
        .from("marketplace_services")
        .select("id, stores!inner(status), categories!inner(is_active, deleted_at)", {
          count: "exact",
          head: true,
        })
        .eq("status", "approved")
        .eq("stores.status", "active")
        .eq("categories.is_active", true)
        .is("categories.deleted_at", null),
      sb
        .from("stores")
        .select("id", { count: "exact", head: true })
        .eq("status", "active"),
      reader
        .from("social_posts")
        .select("id", { count: "exact", head: true })
        .is("parent_id", null)
        .is("deleted_at", null),
      sb
        .from("stores")
        .select("id, name, slug, description, logo_url")
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    const rawStores = (storesRes.data ?? []) as any[];
    const storeIds = rawStores.map((s) => String(s.id));

    const [spRowsRes, featuredProducts, bestSellers] = await Promise.all([
      storeIds.length > 0
        ? sb
            .from("digital_products")
            .select("store_id")
            .in("store_id", storeIds)
            .eq("status", "published")
            .eq("moderation_status", "approved")
            .is("deleted_at", null)
        : Promise.resolve({ data: [] as any[] }),
      enrichProductCardsWithSupplierStock(sb, (productsRes.data ?? []).map(mapProductCard)),
      enrichProductCardsWithSupplierStock(sb, (bestSellersRes.data ?? []).map(mapProductCard)),
    ]);

    const storeProdCounts = new Map<string, number>();
    for (const r of (spRowsRes.data ?? []) as any[]) {
      const sid = String(r.store_id);
      storeProdCounts.set(sid, (storeProdCounts.get(sid) ?? 0) + 1);
    }

    const popularStores: CatalogStoreSummaryDTO[] = rawStores.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      slug: String(s.slug),
      description: String(s.description ?? ""),
      logoUrl: resolvePublicMediaUrl(s.logo_url),
      productCount: storeProdCounts.get(String(s.id)) ?? 0,
    }));

    const brandMap = new Map<string, unknown>(
      ((brandRes.data ?? []) as Array<{ key: string; value: unknown }>).map((r) => [r.key, r.value]),
    );
    const totalActiveListings = (prodCountRes.count ?? 0) + (svcCountRes.count ?? 0);

    return {
      branding: {
        storeName: String(brandMap.get("store_name") ?? "Ebrystore"),
        logoUrl: resolvePublicMediaUrl(brandMap.get("site_logo_url")),
      },
      stats: {
        activeProducts: prodCountRes.count ?? 0,
        activeServices: svcCountRes.count ?? 0,
        totalActiveListings,
        activeStores: storeCountRes.count ?? 0,
        publicThreads: threadCountRes.count ?? 0,
      },
      categories: (catsRes.data ?? []).map((cat: any) => ({
        id: String(cat.id),
        name: String(cat.name),
        slug: String(cat.slug),
      })),
      featuredProducts,
      bestSellers,
      featuredServices: (servicesRes.data ?? []).map(mapServiceCard),
      popularStores,
    };
    });
    setHotCache(cacheKey, payload, 15_000);
    c.header("X-Cache", "MISS");
    c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    return ok(c, payload);
  });

  app.get("/products", async (c) => {
    const parsed = catalogQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return fail(c, "VALIDATION_ERROR", "Parameter filter tidak valid.", 400);

    const { q, category, sort, limit, cursor, official, discount } = parsed.data;
    const cacheKey =
      !q && !cursor
        ? `catalog:products:${category ?? ""}:${official ?? ""}:${discount ?? ""}:${sort}:${limit}`
        : null;
    if (cacheKey) {
      const cached = await getHotCacheAsync<{ items: ProductCardDTO[]; nextCursor: string | null }>(
        cacheKey,
        15_000,
      );
      if (cached) {
        c.header("X-Cache", `HIT-${cached.layer}`);
        c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
        c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
        return ok(c, cached.value.items, { nextCursor: cached.value.nextCursor });
      }
    }
    const sb = c.get("supabaseFactory").anon();

    let categoryId: string | null = null;
    if (category) {
      const { data: catRow } = await sb
        .from("categories")
        .select("id")
        .eq("slug", category)
        .is("deleted_at", null)
        .maybeSingle();
      if (!catRow) return ok(c, [] as ProductCardDTO[], { nextCursor: null });
      categoryId = String(catRow.id);
    }

    let query = sb
      .from("digital_products")
      .select(PRODUCT_CARD_SELECT)
      .eq("status", "published")
      .eq("moderation_status", "approved")
      .is("deleted_at", null);

    if (q) query = query.ilike("name", `%${q}%`);
    if (categoryId) query = query.eq("category_id", categoryId);
    if (official === "true") query = query.is("store_id", null);
    if (discount === "true") query = query.not("discount_price", "is", null);
    if (cursor) query = query.lt("created_at", cursor);

    if (sort === "price_asc") query = query.order("price", { ascending: true });
    else if (sort === "price_desc") query = query.order("price", { ascending: false });
    else if (sort === "popular") query = query.order("sold_count", { ascending: false });
    else query = query.order("created_at", { ascending: false });

    const { data, error } = await query.limit(limit + 1);
    if (error) return fail(c, "CATALOG_LOAD_FAILED", error.message, 500);

    const rows = (data ?? []) as any[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;

    const enriched = await enrichProductCardsWithSupplierStock(sb, slice.map(mapProductCard));
    if (cacheKey) {
      setHotCache(cacheKey, { items: enriched, nextCursor }, 15_000);
      c.header("X-Cache", "MISS");
      c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
      c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    }
    return ok(c, enriched, { nextCursor });
  });

  app.get("/products/:slug", optionalAuth(), async (c) => {
    const slug = c.req.param("slug").trim();
    if (!slug || slug.length > 160) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const anonSb = c.get("supabaseFactory").anon();
    const reader = c.get("supabaseFactory").admin() ?? anonSb;
    const viewerId = c.get("userId") as string | undefined;
    const viewerSb = c.get("sb");

    const { data: product, error } = await anonSb
      .from("digital_products")
      .select(
        "id, slug, name, short_description, description, usage_notes, download_limit, validity_days, price, discount_price, thumbnail_url, delivery_mode, code_kind, reseller_catalog_id, available_stock, sold_count, store_id, stores(id, name, slug, logo_url, created_at), categories(name, slug), product_variants(id, name, price, discount_price, sort_order, is_active)",
      )
      .eq("slug", slug)
      .eq("status", "published")
      .eq("moderation_status", "approved")
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !product) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const storeId = (product.store_id as string | null) ?? null;
    const deliveryMode = String(product.delivery_mode ?? "shared");
    const adminSb = c.get("supabaseFactory").admin();
    const [
      reviewsRes,
      likesCountRes,
      likedByMeRes,
      storeRatingRes,
      storeProdsRes,
      supplierRes,
      sharedFileCountRes,
      storeOwnerRes,
    ] = await Promise.all([
      anonSb
        .from("product_reviews")
        .select("id, rating, body, reviewer_name, created_at")
        .eq("product_id", product.id)
        .eq("is_visible", true)
        .order("created_at", { ascending: false })
        .limit(15),
      reader
        .from("product_likes")
        .select("product_id", { count: "exact", head: true })
        .eq("product_id", product.id),
      viewerId
        ? viewerSb
            .from("product_likes")
            .select("product_id")
            .eq("user_id", viewerId)
            .eq("product_id", product.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      storeId
        ? anonSb.rpc("store_rating_summary", { _store_id: storeId })
        : Promise.resolve({ data: null }),
      storeId
        ? anonSb
            .from("digital_products")
            .select(PRODUCT_CARD_SELECT)
            .eq("store_id", storeId)
            .eq("status", "published")
            .eq("moderation_status", "approved")
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(25)
        : Promise.resolve({ data: [] }),
      deliveryMode === "code"
        ? resolveSupplierAvailability(anonSb, String(product.id), slug, true)
        : Promise.resolve({ supplierAvailable: null, supplierStock: null }),
      deliveryMode === "shared"
        ? reader
            .from("digital_product_files")
            .select("id", { count: "exact", head: true })
            .eq("product_id", product.id)
            .eq("is_active", true)
            .is("assigned_entitlement_id", null)
        : Promise.resolve({ count: null, error: null }),
      viewerId && storeId && adminSb
        ? adminSb.from("stores").select("owner_id").eq("id", storeId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const reviewList = (reviewsRes.data ?? []) as any[];
    const ratingAvg =
      reviewList.length > 0
        ? Number(
            (
              reviewList.reduce((acc, r) => acc + Number(r.rating ?? 0), 0) / reviewList.length
            ).toFixed(1),
          )
        : 0;
    const storeRel = unwrapRelation<{
      id?: string;
      name?: string;
      slug?: string;
      logo_url?: string | null;
      created_at?: string | null;
    }>(product.stores);
    const storeOwnerId = ((storeOwnerRes as any)?.data?.owner_id as string | null) ?? null;
    const catRel = unwrapRelation<{ name?: string | null; slug?: string | null }>(product.categories);

    const storeProdRows = Array.isArray(storeProdsRes.data) ? (storeProdsRes.data as any[]) : [];
    const storeTotalSold = storeProdRows.reduce((acc, r) => acc + Number(r.sold_count ?? 0), 0);
    const relatedProducts = storeProdRows
      .filter((r) => String(r.id) !== String(product.id))
      .slice(0, 6)
      .map(mapProductCard);
    const sr = (storeRatingRes.data ?? {}) as Record<string, any>;

    const rawVariants = Array.isArray((product as any).product_variants)
      ? ((product as any).product_variants as any[])
      : [];
    const variants: ProductVariantDTO[] =
      deliveryMode === "shared"
        ? rawVariants
            .filter((v) => v.is_active !== false)
            .map((v) => ({
              id: String(v.id),
              name: String(v.name),
              price: Number(v.price ?? 0),
              discountPrice: v.discount_price != null ? Number(v.discount_price) : null,
              sortOrder: Number(v.sort_order ?? 0),
            }))
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [];

    const hasActiveFile =
      deliveryMode !== "shared"
        ? true
        : (sharedFileCountRes as any)?.error
          ? true
          : Number((sharedFileCountRes as any)?.count ?? 0) > 0;
    const isOwnProduct = Boolean(viewerId && storeOwnerId && String(storeOwnerId) === viewerId);

    const baseProductCard = applySupplierStockToCard(
      mapProductCard({ ...product, rating_avg: ratingAvg }),
      supplierRes,
    );

    return ok(c, {
      ...baseProductCard,
      shortDescription: String(product.short_description ?? ""),
      description: String(product.description ?? product.short_description ?? ""),
      usageNotes: product.usage_notes ? String(product.usage_notes) : null,
      downloadLimit: product.download_limit != null ? Number(product.download_limit) : 5,
      validityDays: product.validity_days != null ? Number(product.validity_days) : 365,
      version: "v1",
      categoryName: catRel?.name ? String(catRel.name) : "Produk digital",
      categorySlug: catRel?.slug ? String(catRel.slug) : null,
      storeId,
      storeLogoUrl: resolvePublicMediaUrl(storeRel?.logo_url),
      storeJoinedAt: storeRel?.created_at ? String(storeRel.created_at) : null,
      isOwnProduct,
      hasActiveFile,
      sellerStats: storeId
        ? {
            ratingAverage: Number(sr.average_rating ?? sr.avg_rating ?? sr.average ?? 0),
            ratingCount: Number(sr.review_count ?? sr.total_reviews ?? sr.total ?? 0),
            productsCount: storeProdRows.length,
            soldCount: storeTotalSold,
            joinedAt: storeRel?.created_at ? String(storeRel.created_at) : null,
          }
        : null,
      likesCount: likesCountRes.count ?? 0,
      likedByMe: Boolean((likedByMeRes as any)?.data),
      variants,
      relatedProducts,
      maxQty: deliveryMode === "code" || deliveryMode === "unique" ? 1 : 10,
      reviews: reviewList.map((r) => ({
        id: String(r.id),
        rating: Number(r.rating ?? 5),
        comment: String(r.body ?? ""),
        authorName: String(r.reviewer_name ?? "Pembeli"),
        createdAt: String(r.created_at),
      })),
    });
  });

  app.post("/products/:id/like", requireAuth(), rateLimit("social.like", 40, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { data, error } = await sb.rpc("toggle_product_like", { _product_id: id });
    if (error) return fail(c, "LIKE_FAILED", error.message, 400);
    const row = (data ?? {}) as { liked?: boolean; likes?: number };
    return ok(c, { liked: Boolean(row.liked), likes: Number(row.likes ?? 0) });
  });

  app.get("/services", async (c) => {
    const anonSb = c.get("supabaseFactory").anon();
    const reader = c.get("supabaseFactory").admin() ?? anonSb;
    const q = (c.req.query("q") ?? "").trim();
    const cacheKey = !q ? "catalog:services:all" : null;
    if (cacheKey) {
      const cached = await getHotCacheAsync<ServiceCardDTO[]>(cacheKey, 15_000);
      if (cached) {
        c.header("X-Cache", `HIT-${cached.layer}`);
        c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
        c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
        return ok(c, cached.value);
      }
    }
    let query = reader
      .from("marketplace_services")
      .select(SERVICE_CARD_SELECT)
      .eq("status", "approved")
      .eq("stores.status", "active")
      .eq("categories.is_active", true)
      .is("categories.deleted_at", null)
      .order("created_at", { ascending: false });

    if (q) query = query.ilike("name", `%${q}%`);
    const { data, error } = await query.limit(24);
    if (error) return fail(c, "SERVICES_LOAD_FAILED", error.message, 500);
    const mapped = (data ?? []).map(mapServiceCard);
    if (cacheKey) {
      setHotCache(cacheKey, mapped, 15_000);
      c.header("X-Cache", "MISS");
      c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
      c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    }
    return ok(c, mapped);
  });

  app.get("/services/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const anonSb = c.get("supabaseFactory").anon();
    const reader = c.get("supabaseFactory").admin() ?? anonSb;
    const { data, error } = await reader
      .from("marketplace_services")
      .select(
        "id, name, price, agreement, media, version, store_id, stores!inner(id, name, slug, logo_url, created_at, status), categories!inner(name, slug, is_active, deleted_at)",
      )
      .eq("id", id)
      .eq("status", "approved")
      .eq("stores.status", "active")
      .eq("categories.is_active", true)
      .is("categories.deleted_at", null)
      .maybeSingle();

    if (error || !data) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const agr = (data.agreement && typeof data.agreement === "object" ? data.agreement : {}) as Record<string, any>;
    const storeRel = unwrapRelation<{ logo_url?: string | null; created_at?: string | null }>(
      data.stores,
    );
    const storeId = (data.store_id as string | null) ?? null;

    const [storeRatingRes, relatedSvcRes] = await Promise.all([
      storeId
        ? anonSb.rpc("store_rating_summary", { _store_id: storeId })
        : Promise.resolve({ data: null }),
      storeId
        ? reader
            .from("marketplace_services")
            .select(SERVICE_CARD_SELECT)
            .eq("store_id", storeId)
            .eq("status", "approved")
            .eq("stores.status", "active")
            .eq("categories.is_active", true)
            .is("categories.deleted_at", null)
            .limit(10)
        : Promise.resolve({ data: [] }),
    ]);

    const sr = (storeRatingRes.data ?? {}) as Record<string, any>;
    const storeSvcRows = (relatedSvcRes.data ?? []) as any[];
    const relatedServices = storeSvcRows
      .filter((r) => String(r.id) !== String(data.id))
      .slice(0, 6)
      .map(mapServiceCard);

    const mediaList: string[] = Array.isArray(data.media)
      ? (data.media as any[])
          .map((m) => resolveServiceMediaPath(m))
          .filter((u): u is string => Boolean(u))
      : [];

    const deliverablesList = Array.isArray(agr.deliverables)
      ? (agr.deliverables as any[]).map(String)
      : agr.deliverable
        ? [String(agr.deliverable)]
        : agr.deliverables
          ? [String(agr.deliverables)]
          : [];

    return ok(c, {
      ...mapServiceCard(data),
      version: Number((data as any).version ?? 1),
      description: String(agr.scope ?? agr.description ?? ""),
      agreementDetail: {
        scope: String(agr.scope ?? agr.description ?? "Sesuai deskripsi layanan."),
        deliverable: String(
          agr.deliverable ??
            (deliverablesList.length > 0
              ? deliverablesList.join(", ")
              : "Dikirim melalui halaman pesanan jasa."),
        ),
        exclusions: String(agr.exclusions ?? "Pekerjaan di luar lingkup kesepakatan awal."),
        requirements: String(
          agr.requirements ?? "Brief lengkap dan referensi yang dibutuhkan untuk pengerjaan.",
        ),
      },
      deliverables: deliverablesList,
      mediaUrls: mediaList,
      storeId,
      storeLogoUrl: resolvePublicMediaUrl(storeRel?.logo_url),
      storeJoinedAt: storeRel?.created_at ? String(storeRel.created_at) : null,
      sellerStats: storeId
        ? {
            ratingAverage: Number(sr.average_rating ?? sr.avg_rating ?? sr.average ?? 0),
            ratingCount: Number(sr.review_count ?? sr.total_reviews ?? sr.total ?? 0),
            servicesCount: storeSvcRows.length,
            joinedAt: storeRel?.created_at ? String(storeRel.created_at) : null,
          }
        : null,
      relatedServices,
    });
  });

  app.get("/stores/:slug", optionalAuth(), async (c) => {
    const slug = c.req.param("slug").trim();
    const anonSb = c.get("supabaseFactory").anon();
    const reader = c.get("supabaseFactory").admin() ?? anonSb;
    const viewerId = c.get("userId") as string | undefined;
    const viewerSb = c.get("sb");

    const { data: store, error } = await anonSb
      .from("stores")
      .select("id, name, slug, description, logo_url, banner_url, created_at, status, is_platform")
      .eq("slug", slug)
      .eq("status", "active")
      .maybeSingle();

    if (error || !store) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const [productsRes, servicesRes, ratingRes, followersRes, followedByMeRes, ownerCheckRes] =
      await Promise.all([
        anonSb
          .from("digital_products")
          .select(PRODUCT_CARD_SELECT)
          .eq("store_id", store.id)
          .eq("status", "published")
          .eq("moderation_status", "approved")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(48),
        reader
          .from("marketplace_services")
          .select(SERVICE_CARD_SELECT)
          .eq("store_id", store.id)
          .eq("status", "approved")
          .eq("stores.status", "active")
          .eq("categories.is_active", true)
          .is("categories.deleted_at", null)
          .limit(24),
        anonSb.rpc("store_rating_summary", { _store_id: store.id }),
        reader
          .from("store_follows")
          .select("store_id", { count: "exact", head: true })
          .eq("store_id", store.id),
        viewerId
          ? viewerSb
              .from("store_follows")
              .select("store_id")
              .eq("user_id", viewerId)
              .eq("store_id", store.id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        viewerId
          ? reader
              .from("stores")
              .select("id")
              .eq("id", store.id)
              .eq("owner_id", viewerId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

    const productRows = (productsRes.data ?? []) as any[];
    const soldCount = productRows.reduce((acc, r) => acc + Number(r.sold_count ?? 0), 0);

    const enrichedProducts = await enrichProductCardsWithSupplierStock(
      anonSb,
      productRows.map(mapProductCard),
    );

    return ok(c, {
      store: {
        id: String(store.id),
        name: String(store.name),
        slug: String(store.slug),
        description: String(store.description ?? ""),
        logoUrl: resolvePublicMediaUrl(store.logo_url),
        bannerUrl: resolvePublicMediaUrl((store as any).banner_url),
        createdAt: store.created_at ? String(store.created_at) : null,
        isPlatform: Boolean((store as any).is_platform),
        rating: ratingRes.data ?? null,
        soldCount,
        followersCount: followersRes.count ?? 0,
        followedByMe: Boolean((followedByMeRes as any)?.data),
        isOwner: Boolean((ownerCheckRes as any)?.data),
      },
      products: enrichedProducts,
      services: (servicesRes.data ?? []).map(mapServiceCard),
    });
  });

  app.post("/stores/:id/follow", requireAuth(), rateLimit("social.follow", 40, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { data, error } = await sb.rpc("toggle_store_follow", { _store_id: id });
    if (error) return fail(c, "FOLLOW_FAILED", error.message, 400);
    const row = (data ?? {}) as { following?: boolean; followers?: number };
    return ok(c, {
      following: Boolean(row.following),
      followers: Number(row.followers ?? 0),
    });
  });

  app.get("/search", rateLimit("catalog.search", 60, 60_000), async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 120);
    if (q.length < 2) return ok(c, { products: [], services: [], stores: [] });

    const cacheKey = `catalog:search:${q.toLowerCase()}`;
    const cached = await getHotCacheAsync<{
      products: ProductCardDTO[];
      services: ServiceCardDTO[];
      stores: Array<{ id: string; name: string; slug: string; logoUrl: string | null }>;
    }>(cacheKey, 15_000);
    if (cached) {
      c.header("X-Cache", `HIT-${cached.layer}`);
      return ok(c, cached.value);
    }

    const sb = c.get("supabaseFactory").anon();
    const admin = c.get("supabaseFactory").admin();
    const reader = admin ?? sb;
    const aiRuntime = await loadMobileAiRuntimeConfig(admin);

    // Path A: Gunakan search_products_fts (GIN tsvector Indonesian) lebih dulu, fallback aman ke ILIKE
    let ftsProductIds: string[] = [];
    if (aiRuntime.pathAFlags.ftsSearchUpgrade && typeof (sb as any).rpc === "function") {
      try {
        const ftsRes = await (sb as any).rpc("search_products_fts", {
          _query: q,
          _limit: 12,
          _offset: 0,
        });
        if (!ftsRes?.error && Array.isArray(ftsRes?.data) && ftsRes.data.length > 0) {
          ftsProductIds = ftsRes.data.map((r: any) => String(r.id)).filter(Boolean);
        }
      } catch {
        // Fallback aman ke pencarian ILIKE standar
      }
    }

    const productsPromise =
      ftsProductIds.length > 0
        ? sb
            .from("digital_products")
            .select(PRODUCT_CARD_SELECT)
            .in("id", ftsProductIds)
            .eq("status", "published")
            .eq("moderation_status", "approved")
            .is("deleted_at", null)
        : sb
            .from("digital_products")
            .select(PRODUCT_CARD_SELECT)
            .eq("status", "published")
            .eq("moderation_status", "approved")
            .is("deleted_at", null)
            .ilike("name", `%${q}%`)
            .limit(12);

    const [productsRes, servicesRes, storesRes] = await Promise.all([
      productsPromise,
      reader
        .from("marketplace_services")
        .select(SERVICE_CARD_SELECT)
        .eq("status", "approved")
        .eq("stores.status", "active")
        .eq("categories.is_active", true)
        .is("categories.deleted_at", null)
        .ilike("name", `%${q}%`)
        .limit(8),
      sb
        .from("stores")
        .select("id, name, slug, logo_url")
        .eq("status", "active")
        .ilike("name", `%${q}%`)
        .limit(6),
    ]);

    let productRows = (productsRes.data ?? []) as any[];
    if (ftsProductIds.length > 0 && productRows.length > 1) {
      const rankPos = new Map(ftsProductIds.map((id, idx) => [id, idx]));
      productRows = [...productRows].sort(
        (a, b) => (rankPos.get(String(a.id)) ?? 999) - (rankPos.get(String(b.id)) ?? 999),
      );
    }

    const enrichedSearchProducts = await enrichProductCardsWithSupplierStock(
      sb,
      productRows.map(mapProductCard),
    );

    const payload = {
      products: enrichedSearchProducts,
      services: (servicesRes.data ?? []).map(mapServiceCard),
      stores: (storesRes.data ?? []).map((s: any) => ({
        id: String(s.id),
        name: String(s.name),
        slug: String(s.slug),
        logoUrl: resolvePublicMediaUrl(s.logo_url),
      })),
    };

    setHotCache(cacheKey, payload, 60_000, 120_000);
    c.header("X-Cache", "MISS");
    return ok(c, payload);
  });

  app.post("/reviews", requireAuth(), rateLimit("review.create", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createReviewSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");

    // Verifikasi kepemilikan order selesai sebelum mengizinkan ulasan (anti-spoof review)
    const { data: order } = await sb
      .from("orders")
      .select("id, status")
      .eq("id", body.data.orderId)
      .eq("user_id", userId)
      .eq("status", "completed")
      .maybeSingle();

    if (!order) {
      return fail(c, "FORBIDDEN", "Ulasan hanya dapat ditulis untuk pesanan yang sudah selesai.", 403);
    }

    const { error: rpcErr } = await sb.rpc("submit_product_review", {
      _product_id: body.data.productId,
      _rating: body.data.rating,
      _title: null,
      _body: body.data.comment,
    });

    if (rpcErr) {
      return fail(c, "REVIEW_FAILED", rpcErr, 400, "Ulasan gagal dikirim.");
    }
    return ok(c, { created: true }, undefined, 201);
  });

  return app;
}
