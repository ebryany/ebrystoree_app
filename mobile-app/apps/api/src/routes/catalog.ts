import { Hono } from "hono";
import {
  catalogQuerySchema,
  createReviewSchema,
  uuidSchema,
  type ProductCardDTO,
  type ServiceCardDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

function unwrapRelation<T = Record<string, any>>(rel: unknown): T | null {
  if (!rel) return null;
  if (Array.isArray(rel)) return (rel[0] as T | undefined) ?? null;
  return rel as T;
}

function mapProductCard(row: any): ProductCardDTO {
  const store = unwrapRelation<{ name?: string; slug?: string }>(row.stores);
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    price: Number(row.price ?? 0),
    discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
    thumbnailUrl: (row.thumbnail_url as string | null) ?? null,
    deliveryMode: String(row.delivery_mode ?? "file"),
    stockCount: row.available_stock != null ? Number(row.available_stock) : null,
    ratingAvg: Number(row.rating_avg ?? 0),
    soldCount: Number(row.sold_count ?? 0),
    storeName: String(store?.name ?? "Ebrystore"),
    storeSlug: (store?.slug as string | null) ?? null,
  };
}

function extractServiceThumbnail(media: unknown): string | null {
  if (Array.isArray(media) && media.length > 0) {
    const first = media[0] as any;
    if (typeof first === "string") return first;
    if (first && typeof first === "object" && typeof first.url === "string") return first.url;
  }
  return null;
}

function mapServiceCard(row: any): ServiceCardDTO {
  const store = unwrapRelation<{ name?: string; slug?: string }>(row.stores);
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
    storeName: String(store?.name ?? "Toko Seller"),
    storeSlug: (store?.slug as string | null) ?? null,
  };
}

const PRODUCT_CARD_SELECT =
  "id, slug, name, price, discount_price, thumbnail_url, delivery_mode, available_stock, sold_count, created_at, stores(name, slug)";

const SERVICE_CARD_SELECT =
  "id, name, price, agreement, media, stores(name, slug)";

export function catalogRoutes() {
  const app = new Hono<ApiAppEnv>();

  app.get("/home", async (c) => {
    const sb = c.get("supabaseFactory").anon();
    const [catsRes, productsRes, servicesRes] = await Promise.all([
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
        .from("marketplace_services")
        .select(SERVICE_CARD_SELECT)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    return ok(c, {
      categories: (catsRes.data ?? []).map((cat: any) => ({
        id: String(cat.id),
        name: String(cat.name),
        slug: String(cat.slug),
      })),
      featuredProducts: (productsRes.data ?? []).map(mapProductCard),
      featuredServices: (servicesRes.data ?? []).map(mapServiceCard),
    });
  });

  app.get("/products", async (c) => {
    const parsed = catalogQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return fail(c, "VALIDATION_ERROR", "Parameter filter tidak valid.", 400);

    const { q, category, sort, limit, cursor } = parsed.data;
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

    return ok(c, slice.map(mapProductCard), { nextCursor });
  });

  app.get("/products/:slug", async (c) => {
    const slug = c.req.param("slug").trim();
    if (!slug || slug.length > 160) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("supabaseFactory").anon();
    const { data: product, error } = await sb
      .from("digital_products")
      .select(
        "id, slug, name, short_description, description, price, discount_price, thumbnail_url, delivery_mode, available_stock, sold_count, store_id, stores(id, name, slug, logo_url)",
      )
      .eq("slug", slug)
      .eq("status", "published")
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !product) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const { data: reviews } = await sb
      .from("product_reviews")
      .select("id, rating, body, reviewer_name, created_at")
      .eq("product_id", product.id)
      .eq("is_visible", true)
      .order("created_at", { ascending: false })
      .limit(10);

    const reviewList = (reviews ?? []) as any[];
    const ratingAvg =
      reviewList.length > 0
        ? Number(
            (
              reviewList.reduce((acc, r) => acc + Number(r.rating ?? 0), 0) / reviewList.length
            ).toFixed(1),
          )
        : 0;
    const storeRel = unwrapRelation<{ logo_url?: string | null }>(product.stores);

    return ok(c, {
      ...mapProductCard({ ...product, rating_avg: ratingAvg }),
      description: String(product.description ?? product.short_description ?? ""),
      storeId: (product.store_id as string | null) ?? null,
      storeLogoUrl: (storeRel?.logo_url as string | null) ?? null,
      maxQty:
        product.delivery_mode === "code" || product.delivery_mode === "unique" ? 1 : 20,
      reviews: reviewList.map((r) => ({
        id: String(r.id),
        rating: Number(r.rating ?? 5),
        comment: String(r.body ?? ""),
        authorName: String(r.reviewer_name ?? "Pembeli"),
        createdAt: String(r.created_at),
      })),
    });
  });

  app.get("/services", async (c) => {
    const sb = c.get("supabaseFactory").anon();
    const q = (c.req.query("q") ?? "").trim();
    let query = sb
      .from("marketplace_services")
      .select(SERVICE_CARD_SELECT)
      .eq("status", "approved")
      .order("created_at", { ascending: false });

    if (q) query = query.ilike("name", `%${q}%`);
    const { data, error } = await query.limit(24);
    if (error) return fail(c, "SERVICES_LOAD_FAILED", error.message, 500);
    return ok(c, (data ?? []).map(mapServiceCard));
  });

  app.get("/services/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("supabaseFactory").anon();
    const { data, error } = await sb
      .from("marketplace_services")
      .select("id, name, price, agreement, media, store_id, stores(id, name, slug, logo_url)")
      .eq("id", id)
      .eq("status", "approved")
      .maybeSingle();

    if (error || !data) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const agr = (data.agreement && typeof data.agreement === "object" ? data.agreement : {}) as Record<string, any>;
    return ok(c, {
      ...mapServiceCard(data),
      description: String(agr.scope ?? agr.description ?? ""),
      storeId: (data.store_id as string | null) ?? null,
    });
  });

  app.get("/stores/:slug", async (c) => {
    const slug = c.req.param("slug").trim();
    const sb = c.get("supabaseFactory").anon();
    const { data: store, error } = await sb
      .from("stores")
      .select("id, name, slug, description, logo_url, status")
      .eq("slug", slug)
      .eq("status", "active")
      .maybeSingle();

    if (error || !store) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const [productsRes, servicesRes, ratingRes] = await Promise.all([
      sb
        .from("digital_products")
        .select(PRODUCT_CARD_SELECT)
        .eq("store_id", store.id)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(24),
      sb
        .from("marketplace_services")
        .select(SERVICE_CARD_SELECT)
        .eq("store_id", store.id)
        .eq("status", "approved")
        .limit(12),
      sb.rpc("store_rating_summary", { _store_id: store.id }),
    ]);

    return ok(c, {
      store: {
        id: String(store.id),
        name: String(store.name),
        slug: String(store.slug),
        description: String(store.description ?? ""),
        logoUrl: (store.logo_url as string | null) ?? null,
        rating: ratingRes.data ?? null,
      },
      products: (productsRes.data ?? []).map(mapProductCard),
      services: (servicesRes.data ?? []).map(mapServiceCard),
    });
  });

  app.get("/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2) return ok(c, { products: [], services: [], stores: [] });

    const sb = c.get("supabaseFactory").anon();
    const [productsRes, servicesRes, storesRes] = await Promise.all([
      sb
        .from("digital_products")
        .select(PRODUCT_CARD_SELECT)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .ilike("name", `%${q}%`)
        .limit(12),
      sb
        .from("marketplace_services")
        .select(SERVICE_CARD_SELECT)
        .eq("status", "approved")
        .ilike("name", `%${q}%`)
        .limit(8),
      sb
        .from("stores")
        .select("id, name, slug, logo_url")
        .eq("status", "active")
        .ilike("name", `%${q}%`)
        .limit(6),
    ]);

    return ok(c, {
      products: (productsRes.data ?? []).map(mapProductCard),
      services: (servicesRes.data ?? []).map(mapServiceCard),
      stores: (storesRes.data ?? []).map((s: any) => ({
        id: String(s.id),
        name: String(s.name),
        slug: String(s.slug),
        logoUrl: (s.logo_url as string | null) ?? null,
      })),
    });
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

    const { error } = await sb.from("product_reviews").insert({
      user_id: userId,
      product_id: body.data.productId,
      order_id: body.data.orderId,
      rating: body.data.rating,
      body: body.data.comment,
    });

    if (error) return fail(c, "REVIEW_FAILED", error.message, 400);
    return ok(c, { created: true }, undefined, 201);
  });

  return app;
}
