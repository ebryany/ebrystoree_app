import { Hono } from "hono";
import {
  ingestStockCodesSchema,
  requestWithdrawalSchema,
  saveBankAccountSchema,
  saveSellerProductSchema,
  saveSellerServiceSchema,
  sellerDeliverServiceOrderSchema,
  sellerRejectServiceOrderSchema,
  transitionSellerServiceSchema,
  updateSellerStoreSchema,
  uploadBase64ImageSchema,
  uuidSchema,
  type SellerOverviewDTO,
  type WithdrawalPolicyDTO,
} from "@ebrystore/shared";
import {
  rateLimit,
  requireActiveStore,
  requireAuth,
  type ApiAppEnv,
} from "../middleware/auth.js";
import { invalidateHotCacheByPrefix } from "../lib/hot-cache.js";
import {
  normalizeCatalogImagePath,
  uploadValidatedImageToBucket,
} from "../lib/image-upload.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

function resolveServiceThumb(media: unknown): string | null {
  if (!Array.isArray(media) || media.length === 0) return null;
  const first = media[0];
  if (typeof first === "string") return resolvePublicMediaUrl(first);
  if (first && typeof first === "object") {
    const obj = first as Record<string, unknown>;
    if (typeof obj.url === "string") return resolvePublicMediaUrl(obj.url);
    if (typeof obj.path === "string") {
      const p = obj.path.trim();
      const rel = p.startsWith("service-media/") ? p.slice("service-media/".length) : p;
      if (rel && !rel.includes("..")) {
        return resolvePublicMediaUrl(`/api/public/service-media/${rel}`);
      }
    }
  }
  return null;
}

function mapSellerServiceRpcError(raw: string): string {
  if (raw.includes("STALE_LISTING"))
    return "Data jasa sudah berubah. Muat ulang halaman sebelum menyimpan.";
  if (raw.includes("NO_ACTIVE_STORE")) return "Toko harus aktif untuk mengelola jasa.";
  if (raw.includes("INVALID_CATEGORY"))
    return "Kategori jasa sudah tidak aktif. Pilih kategori lain.";
  if (raw.includes("INVALID_MEDIA"))
    return "Media jasa tidak valid. Periksa format dan ukuran gambar.";
  if (raw.includes("MEDIA_NOT_FOUND"))
    return "Berkas media belum selesai diunggah. Unggah ulang gambar jasa.";
  if (raw.includes("INVALID_STATE"))
    return "Status saat ini tidak mengizinkan aksi tersebut.";
  if (raw.includes("REASON_REQUIRED")) return "Alasan minimal 10 karakter.";
  if (raw.includes("REQUIREMENTS_NOT_APPROVED"))
    return "Setujui brief kebutuhan pembeli terlebih dahulu.";
  if (raw.includes("URL_REQUIRED"))
    return "Tautan hasil pekerjaan wajib memakai HTTPS yang valid.";
  return "Aksi gagal diproses. Periksa kembali isian Anda lalu coba lagi.";
}

export function sellerRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  /** Ringkasan Dashboard Seller: Vault Saldo + 3 Metrik + Antrean Kerja. */
  app.get("/overview", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const storeId = c.get("activeStoreId")!;

    const [
      storeRes,
      financesRes,
      ratingRes,
      invRes,
      ordersRes,
      unreadRes,
      prodCountRes,
      svcOrdersRes,
    ] = await Promise.all([
      reader
        .from("stores")
        .select("id, name, slug, description, status, logo_url, reseller_enabled")
        .eq("id", storeId)
        .single(),
      sb.rpc("get_store_finances", { _store_id: storeId }),
      sb.rpc("store_rating_summary", { _store_id: storeId }),
      sb.rpc("get_my_inventory_summary"),
      sb.rpc("list_my_store_orders", { _filter: "all" }),
      sb.rpc("unread_inquiry_counts"),
      sb
        .from("digital_products")
        .select("id, status, moderation_status")
        .eq("store_id", storeId)
        .is("deleted_at", null),
      sb
        .from("marketplace_service_orders")
        .select("order_id, work_state")
        .eq("store_id", storeId)
        .limit(60),
    ]);

    const fin = (financesRes.data ?? {}) as Record<string, unknown>;
    // Invariant baseline P0: baca key 'available' (fallback 'available_balance', default 0, dilarang NULL).
    const availableBalance = Math.max(0, Number(fin.available ?? fin.available_balance ?? 0) || 0);
    const heldBalance = Math.max(0, Number(fin.held ?? fin.held_balance ?? 0) || 0);
    const refundedTotal = Math.max(0, Number(fin.refunded ?? fin.refunded_total ?? 0) || 0);
    const releasedRevenue = Math.max(
      0,
      Number(fin.released ?? fin.total_released ?? availableBalance) || 0,
    );

    const inv = (invRes.data ?? {}) as Record<string, unknown>;
    const rating = (ratingRes.data ?? {}) as Record<string, unknown>;
    const products = (prodCountRes.data ?? []) as Array<{
      id: string;
      status: string;
      moderation_status?: string | null;
    }>;
    const activeProducts = products.filter((p) => p.status === "published").length;
    const pendingModeration = products.filter(
      (p) => p.moderation_status === "pending" || p.status === "pending_review",
    ).length;

    const orders = Array.isArray(ordersRes.data) ? (ordersRes.data as any[]) : [];
    const needDelivery = orders.filter(
      (o) => o.status === "paid" || o.status === "in_progress",
    ).length;
    const awaitingReceipt = orders.filter((o) => o.status === "waiting_customer_review").length;
    const refundActive = orders.filter(
      (o) => o.status === "refund_requested" || o.status === "refund_processing",
    ).length;

    const unreadChats = Array.isArray(unreadRes.data)
      ? (unreadRes.data as Array<{ unread: number }>).filter((r) => Number(r.unread) > 0).length
      : 0;

    const svcOrderRows = Array.isArray(svcOrdersRes.data) ? (svcOrdersRes.data as any[]) : [];
    const activeServiceOrders = svcOrderRows.filter(
      (r) => r.work_state && !["completed", "cancelled", "refunded"].includes(String(r.work_state)),
    ).length;

    // Bangun seri pendapatan 30 hari terakhir dari pesanan riil (tanpa angka fiktif).
    const trendBuckets = new Map<string, number>();
    const today = new Date();
    for (let i = 29; i >= 0; i -= 1) {
      const d = new Date(today.getTime() - i * 86_400_000);
      trendBuckets.set(d.toISOString().slice(0, 10), 0);
    }
    for (const o of orders) {
      if (o.status !== "completed" && !o.paid_at) continue;
      const rawDate = String(o.completed_at ?? o.paid_at ?? o.created_at ?? "").slice(0, 10);
      if (trendBuckets.has(rawDate)) {
        const amt = Math.max(0, Number(o.seller_net ?? o.subtotal ?? o.total ?? 0) || 0);
        trendBuckets.set(rawDate, (trendBuckets.get(rawDate) ?? 0) + amt);
      }
    }
    const trend = Array.from(trendBuckets.entries()).map(([date, total]) => ({ date, total }));

    const recentOrders = orders.slice(0, 4).map((o: any) => ({
      id: String(o.id ?? o.order_id ?? ""),
      orderNumber: String(o.order_number ?? ""),
      title: String(o.product_name ?? o.title ?? o.item_name ?? "Pesanan toko"),
      status: String(o.status ?? ""),
      totalAmount: Math.max(0, Number(o.total ?? o.subtotal ?? 0) || 0),
      buyerName: String(o.buyer_name ?? o.customer_name ?? "Pembeli"),
      orderType: String(o.order_type ?? "digital_product"),
      createdAt: String(o.created_at ?? ""),
    }));

    const dto: SellerOverviewDTO = {
      store: {
        id: String(storeRes.data?.id ?? storeId),
        name: String(storeRes.data?.name ?? "Toko Saya"),
        slug: String(storeRes.data?.slug ?? ""),
        description: String(storeRes.data?.description ?? ""),
        status: String(storeRes.data?.status ?? "active"),
        logoUrl: resolvePublicMediaUrl(storeRes.data?.logo_url),
        resellerEnabled: Boolean(storeRes.data?.reseller_enabled),
      },
      vault: {
        availableBalance,
        heldBalance,
        refundedTotal,
        releasedRevenue,
        soldCount: orders.filter((o) => o.status === "completed").length,
      },
      catalog: {
        activeProducts,
        totalProducts: products.length,
        pendingModeration,
        outOfStock: Number(inv.out_of_stock ?? 0),
        lowStock: Number(inv.low_stock ?? 0),
      },
      reputation: {
        averageRating: Number(rating.average_rating ?? rating.avg_rating ?? rating.average ?? 0),
        reviewCount: Number(rating.review_count ?? rating.total_reviews ?? rating.total ?? 0),
      },
      queue: {
        needDelivery,
        activeServiceOrders,
        unreadChats,
        lowStockAlerts: Number(inv.out_of_stock ?? 0) + Number(inv.low_stock ?? 0),
        refundActive,
        awaitingReceipt,
      },
      trend,
      recentOrders,
    };

    return ok(c, dto);
  });

  /** Daftar kategori aktif untuk form Tambah/Edit Produk & Jasa. */
  app.get("/categories", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const { data, error } = await reader
      .from("categories")
      .select("id, name, slug, kind")
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("sort_order")
      .order("name");

    if (error) return fail(c, "CATEGORIES_LOAD_FAILED", "Kategori gagal dimuat.", 500);
    const rows = (data ?? []) as Array<{ id: string; name: string; slug?: string; kind?: string }>;
    return ok(c, {
      productCategories: rows
        .filter((r) => !r.kind || r.kind === "product")
        .map((r) => ({ id: String(r.id), name: String(r.name) })),
      serviceCategories: rows
        .filter((r) => r.kind === "service")
        .map((r) => ({ id: String(r.id), name: String(r.name) })),
    });
  });

  /** Detail profil toko milik seller sendiri (untuk form Edit Profil Toko). */
  app.get("/store", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin() ?? sb;
    const storeId = c.get("activeStoreId")!;
    const userId = c.get("userId");

    const { data, error } = await admin
      .from("stores")
      .select(
        "id, name, slug, description, logo_url, banner_url, contact_phone, status, reseller_enabled",
      )
      .eq("id", storeId)
      .eq("owner_id", userId)
      .maybeSingle();

    if (error || !data) return fail(c, "STORE_LOAD_FAILED", "Profil toko tidak ditemukan.", 404);
    return ok(c, {
      id: String(data.id),
      name: String(data.name ?? ""),
      slug: String(data.slug ?? ""),
      description: String(data.description ?? ""),
      rawLogoUrl: data.logo_url ? String(data.logo_url) : "",
      logoUrl: resolvePublicMediaUrl(data.logo_url),
      rawBannerUrl: data.banner_url ? String(data.banner_url) : "",
      bannerUrl: resolvePublicMediaUrl(data.banner_url),
      contactPhone: data.contact_phone ? String(data.contact_phone) : "",
      status: String(data.status ?? "active"),
      resellerEnabled: Boolean(data.reseller_enabled),
    });
  });

  /** Unggah gambar katalog (thumbnail produk, logo toko, atau banner toko) ke bucket catalog-images. */
  app.post(
    "/upload/catalog-image",
    requireActiveStore(),
    rateLimit("seller.upload", 12, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, uploadBase64ImageSchema);
      if (!body.ok) return body.response;
      const admin = c.get("supabaseFactory").admin();
      const storeId = c.get("activeStoreId")!;
      const rawKind = (c.req.query("kind") ?? "product").trim();
      const prefix =
        rawKind === "logo"
          ? `stores/${storeId}/logo`
          : rawKind === "banner"
            ? `stores/${storeId}/banner`
            : `products/${storeId}`;

      const uploaded = await uploadValidatedImageToBucket({
        adminClient: admin,
        bucket: "catalog-images",
        pathPrefix: prefix,
        rawBase64: body.data.base64,
        maxBytes: 3 * 1024 * 1024,
      });
      if (!uploaded.ok) {
        return fail(c, "CATALOG_UPLOAD_FAILED", uploaded.error, 400);
      }

      const proxyPath = `/api/public/catalog-image/${uploaded.path}`;
      return ok(c, {
        path: proxyPath,
        url: resolvePublicMediaUrl(proxyPath),
      });
    },
  );

  /** Unggah gambar sampul jasa ke bucket privat service-media. */
  app.post(
    "/upload/service-media",
    requireActiveStore(),
    rateLimit("seller.upload", 12, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, uploadBase64ImageSchema);
      if (!body.ok) return body.response;
      const admin = c.get("supabaseFactory").admin();
      const storeId = c.get("activeStoreId")!;

      const uploaded = await uploadValidatedImageToBucket({
        adminClient: admin,
        bucket: "service-media",
        pathPrefix: `service-media/store/${storeId}`,
        rawBase64: body.data.base64,
        maxBytes: 5 * 1024 * 1024,
      });
      if (!uploaded.ok) {
        return fail(c, "SERVICE_MEDIA_UPLOAD_FAILED", uploaded.error, 400);
      }

      const rel = uploaded.path.startsWith("service-media/")
        ? uploaded.path.slice("service-media/".length)
        : uploaded.path;

      return ok(c, {
        kind: "image" as const,
        path: uploaded.path,
        alt: body.data.alt?.trim() || "Sampul layanan jasa",
        mime: uploaded.mime,
        size: uploaded.size,
        previewUrl: resolvePublicMediaUrl(`/api/public/service-media/${rel}`),
      });
    },
  );

  app.get("/products", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("digital_products")
      .select(
        "id, slug, name, short_description, price, discount_price, status, moderation_status, moderation_note, delivery_mode, available_stock, thumbnail_url, category_id, reseller_catalog_id, updated_at",
      )
      .eq("store_id", storeId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(60);

    if (error) return fail(c, "SELLER_PRODUCTS_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((p) => ({
        ...p,
        raw_thumbnail_url: p.thumbnail_url ?? null,
        thumbnail_url: resolvePublicMediaUrl(p.thumbnail_url),
        stock_count: p.available_stock != null ? Number(p.available_stock) : null,
      })),
    );
  });

  app.get("/products/:id", requireActiveStore(), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;

    const { data, error } = await sb
      .from("digital_products")
      .select(
        "id, slug, name, short_description, description, price, discount_price, status, moderation_status, moderation_note, delivery_mode, download_limit, validity_days, category_id, available_stock, thumbnail_url, reseller_catalog_id",
      )
      .eq("id", id)
      .eq("store_id", storeId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) return fail(c, "NOT_FOUND", "Produk tidak ditemukan.", 404);
    return ok(c, {
      ...data,
      raw_thumbnail_url: data.thumbnail_url ?? "",
      thumbnail_url: resolvePublicMediaUrl(data.thumbnail_url),
    });
  });

  /** Tambah produk digital baru milik toko sendiri (`saveMyProduct` di Web). */
  app.post(
    "/products",
    requireActiveStore(),
    rateLimit("seller.product", 15, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, saveSellerProductSchema);
      if (!body.ok) return body.response;

      if (
        body.data.discountPrice != null &&
        body.data.discountPrice > 0 &&
        body.data.discountPrice >= body.data.price
      ) {
        return fail(
          c,
          "INVALID_DISCOUNT",
          "Harga diskon harus lebih rendah dari harga normal.",
          400,
        );
      }

      const normalizedThumb =
        body.data.thumbnailUrl !== undefined && body.data.thumbnailUrl !== null && body.data.thumbnailUrl !== ""
          ? normalizeCatalogImagePath(body.data.thumbnailUrl)
          : null;
      if (body.data.thumbnailUrl && !normalizedThumb) {
        return fail(c, "INVALID_THUMBNAIL", "URL gambar sampul produk tidak valid.", 400);
      }

      const sb = c.get("sb");
      const storeId = c.get("activeStoreId")!;
      const slugBase =
        body.data.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 54) || "produk";
      const slug = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;

      const insertPayload: Record<string, unknown> = {
        store_id: storeId,
        name: body.data.name,
        slug,
        short_description: body.data.shortDescription || null,
        description: body.data.description || null,
        price: body.data.price,
        discount_price:
          body.data.discountPrice && body.data.discountPrice > 0
            ? body.data.discountPrice
            : null,
        thumbnail_url: normalizedThumb,
        delivery_mode: body.data.deliveryMode ?? "file",
        download_limit: body.data.downloadLimit,
        validity_days: body.data.validityDays,
        category_id: body.data.categoryId ?? null,
        status: "draft",
        moderation_status: "pending",
      };

      const { data: created, error } = await sb
        .from("digital_products")
        .insert(insertPayload)
        .select("id, slug, status, moderation_status")
        .maybeSingle();

      if (error || !created) {
        return fail(c, "PRODUCT_CREATE_FAILED", error?.message || "Produk gagal dibuat.", 400);
      }

      let submitted = false;
      let submitNote: string | null = null;
      if (body.data.submitForReview) {
        const sub = await sb.rpc("submit_product_for_review", { _product_id: created.id });
        if (!sub.error) {
          submitted = true;
        } else {
          submitNote =
            "Produk tersimpan sebagai draft. Lengkapi berkas/stok kode sebelum diajukan ke moderasi.";
        }
      }

      return ok(
        c,
        {
          id: String(created.id),
          slug: String(created.slug),
          submitted,
          submitNote,
        },
        undefined,
        201,
      );
    },
  );

  /** Edit produk digital milik toko sendiri (anti-wipe description & guard reseller). */
  app.patch(
    "/products/:id",
    requireActiveStore(),
    rateLimit("seller.product", 20, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, saveSellerProductSchema);
      if (!body.ok) return body.response;

      if (
        body.data.discountPrice != null &&
        body.data.discountPrice > 0 &&
        body.data.discountPrice >= body.data.price
      ) {
        return fail(
          c,
          "INVALID_DISCOUNT",
          "Harga diskon harus lebih rendah dari harga normal.",
          400,
        );
      }

      const sb = c.get("sb");
      const storeId = c.get("activeStoreId")!;

      const { data: existing } = await sb
        .from("digital_products")
        .select("id, store_id, reseller_catalog_id")
        .eq("id", id)
        .eq("store_id", storeId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!existing) {
        return fail(c, "NOT_FOUND", "Produk tidak ditemukan di toko Anda.", 404);
      }

      const patch: Record<string, unknown> = {
        name: body.data.name,
        price: body.data.price,
        discount_price:
          body.data.discountPrice && body.data.discountPrice > 0
            ? body.data.discountPrice
            : null,
        download_limit: body.data.downloadLimit,
        validity_days: body.data.validityDays,
      };

      // Invariant anti-wipe: jangan timpa kolom opsional dengan null bila tidak dikirim.
      if (body.data.shortDescription !== undefined) {
        patch.short_description = body.data.shortDescription || null;
      }
      if (body.data.description !== undefined) {
        patch.description = body.data.description || null;
      }
      if (body.data.categoryId !== undefined) {
        patch.category_id = body.data.categoryId ?? null;
      }
      if (body.data.deliveryMode !== undefined && existing.reseller_catalog_id == null) {
        patch.delivery_mode = body.data.deliveryMode;
      }
      if (body.data.thumbnailUrl !== undefined) {
        if (!body.data.thumbnailUrl) {
          patch.thumbnail_url = null;
        } else {
          const norm = normalizeCatalogImagePath(body.data.thumbnailUrl);
          if (!norm) {
            return fail(c, "INVALID_THUMBNAIL", "URL gambar sampul produk tidak valid.", 400);
          }
          patch.thumbnail_url = norm;
        }
      }

      const { error } = await sb
        .from("digital_products")
        .update(patch)
        .eq("id", id)
        .eq("store_id", storeId);

      if (error) {
        const clean = error.message.replace(/^.*?:\s*/, "").trim();
        if (clean === "RESELLER_PRICE_BELOW_COST") {
          return fail(
            c,
            "RESELLER_PRICE_BELOW_COST",
            "Harga jual produk reseller tidak boleh di bawah modal atau harga minimum.",
            400,
          );
        }
        return fail(c, "PRODUCT_UPDATE_FAILED", "Produk gagal diperbarui.", 400);
      }

      let submitted = false;
      if (body.data.submitForReview) {
        const sub = await sb.rpc("submit_product_for_review", { _product_id: id });
        if (!sub.error) submitted = true;
      }

      invalidateHotCacheByPrefix("catalog:");
      return ok(c, { id, updated: true, submitted });
    },
  );

  /** Ajukan produk draft/perbaikan ke antrean moderasi (`submit_product_for_review`). */
  app.post(
    "/products/:id/submit",
    requireActiveStore(),
    rateLimit("seller.product", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const sb = c.get("sb");
      const { error } = await sb.rpc("submit_product_for_review", { _product_id: id });
      if (error) {
        return fail(
          c,
          "PRODUCT_SUBMIT_FAILED",
          "Produk belum memenuhi syarat pengajuan moderasi (pastikan detail & berkas/kode stok terisi).",
          400,
        );
      }
      return ok(c, { submitted: true });
    },
  );

  /** Arsipkan / hapus lunak produk milik toko sendiri (`archiveMyProduct` di Web). */
  app.delete(
    "/products/:id",
    requireActiveStore(),
    rateLimit("seller.product", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const sb = c.get("sb");
      const admin = c.get("supabaseFactory").admin() ?? sb;
      const storeId = c.get("activeStoreId")!;

      const { data: prod } = await admin
        .from("digital_products")
        .select("id, store_id")
        .eq("id", id)
        .eq("store_id", storeId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!prod) {
        return fail(c, "NOT_FOUND", "Produk tidak ditemukan atau bukan milik toko Anda.", 404);
      }

      const { error } = await admin
        .from("digital_products")
        .update({ status: "archived", deleted_at: new Date().toISOString() })
        .eq("id", id)
        .eq("store_id", storeId);

      if (error) return fail(c, "PRODUCT_ARCHIVE_FAILED", "Produk gagal diarsipkan.", 400);
      invalidateHotCacheByPrefix("catalog:");
      return ok(c, { archived: true });
    },
  );

  app.get("/services", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("marketplace_services")
      .select(
        "id, category_id, name, price, agreement, media, status, version, moderation_note, created_at",
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(40);

    if (error) return fail(c, "SELLER_SERVICES_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((s) => {
        const agr =
          s.agreement && typeof s.agreement === "object"
            ? (s.agreement as Record<string, any>)
            : {};
        return {
          id: String(s.id),
          categoryId: s.category_id ? String(s.category_id) : null,
          name: String(s.name),
          price: Number(s.price ?? 0),
          status: String(s.status ?? "draft"),
          version: Number(s.version ?? 1),
          moderationNote: s.moderation_note ? String(s.moderation_note) : null,
          durationDays:
            (agr.duration_days ?? agr.durationDays ?? agr.estimated_days) != null
              ? Number(agr.duration_days ?? agr.durationDays ?? agr.estimated_days)
              : null,
          revisionLimit:
            (agr.revision_limit ?? agr.revisionLimit) != null
              ? Number(agr.revision_limit ?? agr.revisionLimit)
              : null,
          thumbnailUrl: resolveServiceThumb(s.media),
          createdAt: String(s.created_at),
        };
      }),
    );
  });

  app.get("/services/:id", requireActiveStore(), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;

    const { data, error } = await sb
      .from("marketplace_services")
      .select(
        "id, category_id, name, price, agreement, media, status, version, moderation_note, created_at",
      )
      .eq("id", id)
      .eq("store_id", storeId)
      .maybeSingle();

    if (error || !data) return fail(c, "NOT_FOUND", "Layanan jasa tidak ditemukan.", 404);
    const mediaList = Array.isArray(data.media)
      ? (data.media as any[]).map((m) => ({
          ...m,
          previewUrl: resolveServiceThumb([m]),
        }))
      : [];
    return ok(c, {
      id: String(data.id),
      categoryId: String(data.category_id ?? ""),
      name: String(data.name ?? ""),
      price: Number(data.price ?? 0),
      agreement: data.agreement ?? {},
      media: mediaList,
      status: String(data.status ?? "draft"),
      version: Number(data.version ?? 1),
      moderationNote: data.moderation_note ? String(data.moderation_note) : null,
    });
  });

  /** Buat atau perbarui draft layanan jasa seller (`save_marketplace_service_draft`). */
  app.post(
    "/services",
    requireActiveStore(),
    rateLimit("seller.service", 15, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, saveSellerServiceSchema);
      if (!body.ok) return body.response;

      const sb = c.get("sb");
      const storeId = c.get("activeStoreId")!;

      const { error } = await sb.rpc("save_marketplace_service_draft", {
        _id: body.data.id ?? null,
        _expected_version: body.data.expectedVersion ?? null,
        _name: body.data.name,
        _category_id: body.data.categoryId,
        _price: body.data.price,
        _agreement: body.data.agreement,
        _media: body.data.media,
      });

      if (error) {
        return fail(c, "SERVICE_SAVE_FAILED", mapSellerServiceRpcError(error.message), 400);
      }

      let submitted = false;
      if (body.data.submitForReview) {
        const targetQuery = body.data.id
          ? sb
              .from("marketplace_services")
              .select("id, version, status")
              .eq("id", body.data.id)
              .eq("store_id", storeId)
              .maybeSingle()
          : sb
              .from("marketplace_services")
              .select("id, version, status")
              .eq("store_id", storeId)
              .eq("name", body.data.name)
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle();

        const { data: savedRow } = await targetQuery;
        if (savedRow && savedRow.status === "draft") {
          const sub = await sb.rpc("transition_marketplace_service", {
            _id: savedRow.id,
            _expected_version: savedRow.version,
            _action: "submit",
            _reason: "",
          });
          if (!sub.error) submitted = true;
        }
      }

      return ok(c, { saved: true, submitted }, undefined, body.data.id ? 200 : 201);
    },
  );

  /** Ajukan moderasi atau arsipkan layanan jasa (`transition_marketplace_service`). */
  app.post(
    "/services/:id/transition",
    requireActiveStore(),
    rateLimit("seller.service", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, transitionSellerServiceSchema);
      if (!body.ok) return body.response;

      const sb = c.get("sb");
      const { error } = await sb.rpc("transition_marketplace_service", {
        _id: id,
        _expected_version: body.data.expectedVersion,
        _action: body.data.action,
        _reason: "",
      });

      if (error) {
        return fail(
          c,
          "SERVICE_TRANSITION_FAILED",
          mapSellerServiceRpcError(error.message),
          400,
        );
      }
      return ok(c, { transitioned: true, action: body.data.action });
    },
  );

  /**
   * Restock kode stok seller:
   * Menegakkan invariant baseline: toko wajib aktif + bukan produk reseller (`reseller_catalog_id IS NULL`)
   * + memakai RPC `seller_ingest_stock_codes` agar status produk `approved` tidak turun.
   */
  app.post(
    "/products/:id/stock-codes",
    requireActiveStore(),
    rateLimit("seller.stock", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, ingestStockCodesSchema);
      if (!body.ok) return body.response;

      const sb = c.get("sb");
      const storeId = c.get("activeStoreId")!;

      const { data: prod } = await sb
        .from("digital_products")
        .select("id, store_id, delivery_mode, reseller_catalog_id")
        .eq("id", id)
        .eq("store_id", storeId)
        .maybeSingle();

      if (!prod) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      if (prod.reseller_catalog_id != null) {
        return fail(
          c,
          "RESELLER_PRODUCT_LOCKED",
          "Stok produk reseller otomatis dikelola langsung oleh sistem.",
          403,
        );
      }

      const { data: res, error } = await sb.rpc("seller_ingest_stock_codes", {
        _product_id: id,
        _codes: body.data.codes,
      });

      if (error) return fail(c, "STOCK_INGEST_FAILED", error, 400);
      return ok(c, res);
    },
  );

  app.get("/orders", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const filter = c.req.query("filter") ?? "all";
    const { data, error } = await sb.rpc("list_my_store_orders", { _filter: filter });
    if (error) return fail(c, "SELLER_ORDERS_FAILED", error.message, 500);
    return ok(c, data ?? []);
  });

  app.get("/service-orders", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("marketplace_service_orders")
      .select(
        "order_id, work_state, requirements, requirements_approved_at, revision_used, revision_limit, due_at, created_at, orders(order_number, status, total), marketplace_services(name)",
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) return fail(c, "SELLER_SERVICE_ORDERS_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((row) => ({
        id: String(row.order_id),
        order_number: String(row.orders?.order_number ?? ""),
        order_status: String(row.orders?.status ?? ""),
        work_state: String(row.work_state ?? ""),
        status: String(row.work_state ?? row.orders?.status ?? ""),
        total_amount: Number(row.orders?.total ?? 0),
        requirements: row.requirements ?? null,
        requirements_approved_at: row.requirements_approved_at ?? null,
        revision_used: Number(row.revision_used ?? 0),
        revision_limit: Number(row.revision_limit ?? 0),
        due_at: row.due_at ?? null,
        created_at: String(row.created_at),
        service_name: String(row.marketplace_services?.name ?? "Layanan Jasa"),
      })),
    );
  });

  /** Detail lengkap pesanan jasa untuk seller (`get_my_service_order`). */
  app.get("/service-orders/:id", requireActiveStore(), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { data, error } = await sb.rpc("get_my_service_order", { _order_id: id });
    if (error || !data) {
      return fail(c, "NOT_FOUND", "Detail pesanan jasa tidak ditemukan.", 404);
    }
    return ok(c, data);
  });

  /** Seller menyetujui brief kebutuhan pembeli (`approve_service_requirements`). */
  app.post(
    "/service-orders/:id/approve-requirements",
    requireActiveStore(),
    rateLimit("seller.serviceOrder", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const sb = c.get("sb");
      const { error } = await sb.rpc("approve_service_requirements", { _order_id: id });
      if (error) {
        return fail(c, "APPROVE_REQ_FAILED", mapSellerServiceRpcError(error.message), 400);
      }
      return ok(c, { approved: true });
    },
  );

  /** Seller menolak brief kebutuhan pembeli; dana kembali ke pembeli (`reject_service_requirements`). */
  app.post(
    "/service-orders/:id/reject-requirements",
    requireActiveStore(),
    rateLimit("seller.serviceOrder", 10, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, sellerRejectServiceOrderSchema);
      if (!body.ok) return body.response;
      const sb = c.get("sb");
      const { error } = await sb.rpc("reject_service_requirements", {
        _order_id: id,
        _reason: body.data.reason,
      });
      if (error) {
        return fail(c, "REJECT_REQ_FAILED", mapSellerServiceRpcError(error.message), 400);
      }
      return ok(c, { rejected: true });
    },
  );

  /** Seller mengirim hasil pekerjaan jasa (`submit_service_delivery`). */
  app.post(
    "/service-orders/:id/deliver",
    requireActiveStore(),
    rateLimit("seller.serviceOrder", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, sellerDeliverServiceOrderSchema);
      if (!body.ok) return body.response;

      const cleanUrl = body.data.url?.trim() || null;
      if (cleanUrl && !cleanUrl.toLowerCase().startsWith("https://")) {
        return fail(c, "INVALID_DELIVERY_URL", "Tautan hasil pekerjaan wajib memakai HTTPS.", 400);
      }

      const sb = c.get("sb");
      const { error } = await sb.rpc("submit_service_delivery", {
        _order_id: id,
        _kind: cleanUrl ? "link" : "note",
        _url: cleanUrl,
        _note: body.data.note?.trim() || null,
        _summary: body.data.summary,
        _storage_path: null,
        _original_name: null,
        _mime_type: null,
        _file_size: null,
      });

      if (error) {
        return fail(c, "DELIVER_FAILED", mapSellerServiceRpcError(error.message), 400);
      }
      return ok(c, { delivered: true });
    },
  );

  app.get("/withdrawals/policy", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const [policyRes, financesRes] = await Promise.all([
      sb.rpc("get_my_withdrawal_policy"),
      sb.rpc("get_store_finances", { _store_id: storeId }),
    ]);

    if (policyRes.error) return fail(c, "POLICY_LOAD_FAILED", policyRes.error.message, 500);
    const p = (policyRes.data ?? {}) as Record<string, unknown>;
    const f = (financesRes.data ?? {}) as Record<string, unknown>;
    const bankObj =
      p.bank && typeof p.bank === "object" ? (p.bank as Record<string, unknown>) : null;

    const dto: WithdrawalPolicyDTO = {
      minAmount: Number(p.min_amount ?? p.min_payout ?? 50_000),
      feePercent: Number(p.fee_percent ?? (p.fee_bps ? Number(p.fee_bps) / 100 : 0)),
      feeFlatAmount: Number(p.fee_flat_amount ?? 0),
      availableBalance: Math.max(0, Number(f.available ?? f.available_balance ?? 0) || 0),
      bankAccount:
        p.bank_name || bankObj?.bank_name
          ? {
              bankName: String(p.bank_name ?? bankObj?.bank_name ?? ""),
              accountMasked: String(
                p.bank_account_masked ?? bankObj?.account_number_masked ?? "",
              ),
              accountHolderName: String(
                p.account_holder_name ?? bankObj?.account_holder_name ?? "",
              ),
            }
          : null,
    };
    return ok(c, dto);
  });

  app.get("/withdrawals", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("withdrawals")
      .select(
        "id, withdrawal_number, gross_amount, fee_amount, net_amount, status, bank_name, bank_account_number, decision_note, created_at, completed_at",
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return fail(c, "WITHDRAWALS_LOAD_FAILED", error.message, 500);
    return ok(
      c,
      (data ?? []).map((w: any) => ({
        id: String(w.id),
        withdrawalNumber: String(w.withdrawal_number),
        grossAmount: Number(w.gross_amount),
        feeAmount: Number(w.fee_amount),
        netAmount: Number(w.net_amount),
        status: String(w.status),
        bankName: String(w.bank_name),
        bankAccountMasked:
          "****" + String(w.bank_account_number ?? "").replace(/[ -]/g, "").slice(-4),
        decisionNote: w.decision_note ?? null,
        createdAt: String(w.created_at),
        completedAt: w.completed_at ?? null,
      })),
    );
  });

  app.post(
    "/withdrawals/bank",
    requireActiveStore(),
    rateLimit("seller.payout", 10, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, saveBankAccountSchema);
      if (!body.ok) return body.response;
      const sb = c.get("sb");
      const { data, error } = await sb.rpc("save_seller_bank_account", {
        _bank_name: body.data.bankName,
        _account_number: body.data.accountNumber,
        _account_holder_name: body.data.accountHolderName,
      });
      if (error) return fail(c, "BANK_SAVE_FAILED", error, 400);
      return ok(c, data);
    },
  );

  /** Fail-closed withdrawal melalui RPC produksi `request_withdrawal`. */
  app.post(
    "/withdrawals",
    requireActiveStore(),
    rateLimit("seller.payout", 5, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, requestWithdrawalSchema);
      if (!body.ok) return body.response;
      const sb = c.get("sb");
      const { data, error } = await sb.rpc("request_withdrawal", {
        _gross_amount: body.data.grossAmount,
        _idempotency_key: body.data.idempotencyKey,
      });
      if (error) return fail(c, "WITHDRAWAL_FAILED", error, 400);
      return ok(c, data, undefined, 201);
    },
  );

  app.post(
    "/withdrawals/:id/cancel",
    requireActiveStore(),
    rateLimit("seller.payout", 10, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const sb = c.get("sb");
      const { error } = await sb.rpc("cancel_own_withdrawal", { _withdrawal_id: id });
      if (error) return fail(c, "WITHDRAWAL_CANCEL_FAILED", error, 400);
      return ok(c, { cancelled: true });
    },
  );

  /** Perbarui profil toko milik seller sendiri (`updateMyStore` di Web). */
  app.patch("/store", requireActiveStore(), rateLimit("seller.store", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, updateSellerStoreSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin() ?? sb;
    const storeId = c.get("activeStoreId")!;
    const userId = c.get("userId");

    const patch: Record<string, unknown> = {
      name: body.data.name,
    };
    if (body.data.description !== undefined) {
      patch.description = body.data.description || null;
    }
    if (body.data.contactPhone !== undefined) {
      patch.contact_phone = body.data.contactPhone || null;
    }
    if (body.data.logoUrl !== undefined) {
      if (!body.data.logoUrl) {
        patch.logo_url = null;
      } else {
        const norm = normalizeCatalogImagePath(body.data.logoUrl);
        if (!norm) return fail(c, "INVALID_LOGO", "URL logo toko tidak valid.", 400);
        patch.logo_url = norm;
      }
    }
    if (body.data.bannerUrl !== undefined) {
      if (!body.data.bannerUrl) {
        patch.banner_url = null;
      } else {
        const norm = normalizeCatalogImagePath(body.data.bannerUrl);
        if (!norm) return fail(c, "INVALID_BANNER", "URL banner toko tidak valid.", 400);
        patch.banner_url = norm;
      }
    }

    const { error } = await admin
      .from("stores")
      .update(patch)
      .eq("id", storeId)
      .eq("owner_id", userId);

    if (error) return fail(c, "STORE_UPDATE_FAILED", "Profil toko gagal disimpan.", 400);
    invalidateHotCacheByPrefix("catalog:");
    return ok(c, { updated: true });
  });

  return app;
}
