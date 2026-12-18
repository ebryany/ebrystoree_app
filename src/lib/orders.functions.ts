import { createServerFn } from "@tanstack/react-start";
import { enforceRateLimit } from "./rate-limit.server";
import { z } from "zod";
import { canSubmitManualProof, PROOF_MAX_BYTES, PROOF_MIME_TYPES } from "./manual-payment";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { DigitalReceipt } from "./digital-receipt";
import type { BuyerPpobJob } from "./terasppob";
import { serviceMediaUrl } from "./marketplace-service";
import { BUYER_ORDER_FILTER_STATUSES } from "./transaction-labels";
import { collapseRedundantOrderNotifications } from "./order-notification-dedup";
import { sanitizeSearchTerm } from "./utils";

const tx = () => import("./transaction.server");

type Ctx = { supabase: any; userId: string };

export type ProductVariant = {
  id: string;
  name: string;
  price: number;
  discount_price: number | null;
  sort_order: number;
};

/* ---------------- Katalog publik: detail produk ---------------- */

export const getProductDetail = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ slug: z.string().trim().min(1).max(120) }).parse(data))
  .handler(async ({ data }) => {
    const { readCatalogProduct } = await import("./public-catalog.server");
    return readCatalogProduct(data);
  });

/** Penegakan feature flag di server: checkout ditutup saat flag dimatikan. */
async function ensureFeature(keys: string[]) {
  const { isFeatureEnabled } = await import("./website-settings.server");
  for (const key of keys) {
    if (!(await isFeatureEnabled(key))) {
      return { ok: false as const, error: "Fitur ini sedang dinonaktifkan sementara oleh admin." };
    }
  }
  return null;
}

/* ---------------- Checkout ---------------- */

export const createDigitalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().optional(),
        quantity: z.number().int().min(1).max(10).default(1),
        idempotencyKey: z.string().min(8).max(64),
        note: z.string().trim().max(500).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const blocked = await ensureFeature(["feature_checkout", "feature_digital_products"]);
    if (blocked) return blocked;
    const limited = await enforceRateLimit(context.userId, "order.create");
    if (limited) return { ok: false as const, error: limited.error };
    if (!process.env.VITEST) {
      const { ensureLhieProductFreshness } = await import("./lhie-runtime.server");
      await ensureLhieProductFreshness(data.productId);
    }
    const helpers = await tx();
    const { data: result, error } = await (context as Ctx).supabase.rpc("create_digital_order", {
      _product_id: data.productId,
      _quantity: data.quantity,
      _idempotency_key: data.idempotencyKey,
      _customer_note: data.note ?? null,
      _variant_id: data.variantId ?? null,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };
    const created = result as { order_id: string; order_number: string; duplicate: boolean };
    if (!created.duplicate) {
      void import("./wa-dispatch.server")
        .then(({ scheduleOrderCreatedWhatsApp }) => scheduleOrderCreatedWhatsApp(created.order_id))
        .catch(() => { });
    }
    return {
      ok: true as const,
      ...created,
    };
  });

/* ---------------- Ringkasan & daftar order ---------------- */
export const createServiceOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        serviceId: z.string().uuid(),
        packageId: z.string().uuid(),
        addonIds: z.array(z.string().uuid()).max(20).default([]),
        requirements: z.record(z.string(), z.string().trim().max(300)).default({}),
        requirementsNote: z.string().trim().min(10).max(2000),
        idempotencyKey: z.string().min(8).max(64),
        note: z.string().trim().max(500).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const blocked = await ensureFeature(["feature_checkout", "feature_academic_services"]);
    if (blocked) return blocked;
    const limited = await enforceRateLimit((context as Ctx).userId, "order.create");
    if (limited) return { ok: false as const, error: limited.error };
    const helpers = await tx();
    const { data: result, error } = await (context as Ctx).supabase.rpc("create_service_order", {
      _service_id: data.serviceId,
      _package_id: data.packageId,
      _addon_ids: data.addonIds,
      _requirements: data.requirements,
      _requirements_note: data.requirementsNote,
      _idempotency_key: data.idempotencyKey,
      _customer_note: data.note ?? null,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };
    const created = result as { order_id: string; order_number: string; duplicate: boolean };
    if (!created.duplicate) {
      void import("./wa-dispatch.server")
        .then(({ scheduleOrderCreatedWhatsApp }) => scheduleOrderCreatedWhatsApp(created.order_id))
        .catch(() => { });
    }
    return {
      ok: true as const,
      ...created,
    };
  });

export const getCustomerSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as Ctx).supabase;
    const uid = (context as Ctx).userId;
    const count = (q: any) => q.select("id", { count: "exact", head: true });

    const [total, awaiting, review, active, done, entitlements, refunds, notifications, recentRes] =
      await Promise.all([
        count(sb.from("orders")).eq("user_id", uid),
        count(sb.from("orders")).eq("user_id", uid).eq("status", "awaiting_payment"),
        count(sb.from("orders")).eq("user_id", uid).eq("status", "payment_under_review"),
        count(sb.from("orders"))
          .eq("user_id", uid)
          .in("status", [...BUYER_ORDER_FILTER_STATUSES.active]),
        count(sb.from("orders")).eq("user_id", uid).eq("status", "completed"),
        count(sb.from("digital_entitlements")).eq("user_id", uid).is("revoked_at", null),
        count(sb.from("refunds"))
          .eq("customer_id", uid)
          .in("status", [
            "requested",
            "under_review",
            "information_requested",
            "approved",
            "processing",
          ]),
        sb
          .from("notifications")
          .select("id, title, message, created_at, read_at")
          .eq("recipient_id", uid)
          .order("created_at", { ascending: false })
          .limit(5),
        sb
          .from("orders")
          .select(
            "id, order_number, order_type, status, total, created_at, order_items(name_snapshot)",
          )
          .eq("user_id", uid)
          .not("status", "in", "(completed,cancelled,refunded)")
          .order("created_at", { ascending: false })
          .limit(5),
      ]);
    const recent = recentRes.data;

    return {
      totalOrders: total.count ?? 0,
      awaitingPayment: awaiting.count ?? 0,
      underReview: review.count ?? 0,
      activeOrders: active.count ?? 0,
      completedOrders: done.count ?? 0,
      entitlements: entitlements.count ?? 0,
      activeRefunds: refunds.count ?? 0,
      notifications: notifications.data ?? [],
      recentOrders: recent ?? [],
    };
  });

export type BuyerOrderCounts = {
  all: number;
  unpaid: number;
  active: number;
  completed: number;
  cancelled: number;
};

export type BuyerOrderListItem = {
  id: string;
  order_number: string;
  order_type: string;
  status: string;
  total: number;
  credit_used: number;
  amount_due: number;
  expired_at: string | null;
  paid_at: string | null;
  completed_at: string | null;
  created_at: string;
  preview_image: string | null;
  order_items: {
    name_snapshot: string;
    quantity: number;
    product_id: string | null;
    marketplace_service_id: string | null;
    store_name_snapshot: string | null;
  }[];
  payments: {
    id: string;
    status: string;
    method: string;
    expired_at: string | null;
    created_at: string;
  }[];
};

const EMPTY_BUYER_COUNTS: BuyerOrderCounts = {
  all: 0,
  unpaid: 0,
  active: 0,
  completed: 0,
  cancelled: 0,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractFirstServiceImage(media: unknown): string | null {
  if (!Array.isArray(media)) return null;
  for (const entry of media) {
    if (
      entry &&
      typeof entry === "object" &&
      (entry as { kind?: unknown }).kind === "image" &&
      typeof (entry as { path?: unknown }).path === "string"
    ) {
      const path = (entry as { path: string }).path;
      if (path.startsWith("service-media/") && !path.includes("..")) {
        return serviceMediaUrl(path);
      }
    }
  }
  return null;
}

export const listMyOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        filter: z.string().max(30).default("all"),
        page: z.number().int().min(1).default(1),
        q: z.string().trim().max(80).optional(),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    const sb = (context as Ctx).supabase;
    const uid = (context as Ctx).userId;
    const size = 10;
    const from = (data.page - 1) * size;
    const term = sanitizeSearchTerm(data.q ?? "");

    const countOf = () =>
      sb.from("orders").select("id", { count: "exact", head: true }).eq("user_id", uid);

    let matchedOrderIds: string[] = [];
    if (term) {
      const { data: matchedItems } = await sb
        .from("order_items")
        .select("order_id")
        .or(`name_snapshot.ilike.%${term}%,store_name_snapshot.ilike.%${term}%`)
        .limit(150);
      matchedOrderIds = Array.from(
        new Set(
          ((matchedItems ?? []) as { order_id: string | null }[])
            .map((r) => r.order_id)
            .filter((id): id is string => typeof id === "string" && UUID_RE.test(id)),
        ),
      );
    }

    let query = sb
      .from("orders")
      .select(
        "id, order_number, order_type, status, total, credit_used, amount_due, expired_at, paid_at, completed_at, created_at, order_items(name_snapshot, quantity, product_id, marketplace_service_id, store_name_snapshot), payments(id, status, method, expired_at, created_at)",
        { count: "exact" },
      )
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .range(from, from + size - 1);

    if (data.filter === "digital") query = query.eq("order_type", "digital_product");
    else if (data.filter === "service")
      query = query.in("order_type", ["service", "marketplace_service"]);
    else if (data.filter === "unpaid")
      query = query.in("status", [...BUYER_ORDER_FILTER_STATUSES.unpaid]);
    else if (data.filter === "active")
      query = query.in("status", [...BUYER_ORDER_FILTER_STATUSES.active]);
    else if (data.filter === "completed")
      query = query.in("status", [...BUYER_ORDER_FILTER_STATUSES.completed]);
    else if (data.filter === "cancelled")
      query = query.in("status", [...BUYER_ORDER_FILTER_STATUSES.cancelled]);

    if (term) {
      if (matchedOrderIds.length > 0) {
        query = query.or(`order_number.ilike.%${term}%,id.in.(${matchedOrderIds.join(",")})`);
      } else {
        query = query.ilike("order_number", `%${term}%`);
      }
    }

    const [listRes, allCount, unpaidCount, activeCount, completedCount, cancelledCount] =
      await Promise.all([
        query,
        countOf(),
        countOf().in("status", [...BUYER_ORDER_FILTER_STATUSES.unpaid]),
        countOf().in("status", [...BUYER_ORDER_FILTER_STATUSES.active]),
        countOf().in("status", [...BUYER_ORDER_FILTER_STATUSES.completed]),
        countOf().in("status", [...BUYER_ORDER_FILTER_STATUSES.cancelled]),
      ]);

    const { data: rows, count, error } = listRes;
    if (error) {
      console.error("[order] daftar order gagal:", error.message);
      return {
        items: [] as BuyerOrderListItem[],
        total: 0,
        counts: EMPTY_BUYER_COUNTS,
        error: "Daftar pesanan tidak dapat dimuat." as const,
      };
    }

    const counts: BuyerOrderCounts = {
      all: allCount.count ?? 0,
      unpaid: unpaidCount.count ?? 0,
      active: activeCount.count ?? 0,
      completed: completedCount.count ?? 0,
      cancelled: cancelledCount.count ?? 0,
    };

    type RawOrderItem = {
      name_snapshot?: unknown;
      quantity?: unknown;
      product_id?: unknown;
      marketplace_service_id?: unknown;
      store_name_snapshot?: unknown;
    };
    type RawPayment = {
      id?: unknown;
      status?: unknown;
      method?: unknown;
      expired_at?: unknown;
      created_at?: unknown;
    };
    type RawOrderRow = {
      id?: unknown;
      order_number?: unknown;
      order_type?: unknown;
      status?: unknown;
      total?: unknown;
      credit_used?: unknown;
      amount_due?: unknown;
      expired_at?: unknown;
      paid_at?: unknown;
      completed_at?: unknown;
      created_at?: unknown;
      order_items?: RawOrderItem[] | null;
      payments?: RawPayment[] | null;
    };

    const rawRows = (rows ?? []) as RawOrderRow[];
    const productIds = Array.from(
      new Set(
        rawRows.flatMap((row) =>
          (row.order_items ?? [])
            .map((item) => item.product_id)
            .filter((id): id is string => typeof id === "string" && UUID_RE.test(id)),
        ),
      ),
    );
    const serviceIds = Array.from(
      new Set(
        rawRows.flatMap((row) =>
          (row.order_items ?? [])
            .map((item) => item.marketplace_service_id)
            .filter((id): id is string => typeof id === "string" && UUID_RE.test(id)),
        ),
      ),
    );

    const productThumbMap = new Map<string, string>();
    const serviceThumbMap = new Map<string, string>();
    if (productIds.length > 0 || serviceIds.length > 0) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const [productsRes, servicesRes] = await Promise.all([
          productIds.length > 0
            ? supabaseAdmin
              .from("digital_products")
              .select("id, thumbnail_url")
              .in("id", productIds)
            : Promise.resolve({ data: null }),
          serviceIds.length > 0
            ? supabaseAdmin.from("marketplace_services").select("id, media").in("id", serviceIds)
            : Promise.resolve({ data: null }),
        ]);
        for (const p of (productsRes.data ?? []) as {
          id: string;
          thumbnail_url: string | null;
        }[]) {
          if (p.thumbnail_url) productThumbMap.set(p.id, p.thumbnail_url);
        }
        for (const s of (servicesRes.data ?? []) as { id: string; media: unknown }[]) {
          const img = extractFirstServiceImage(s.media);
          if (img) serviceThumbMap.set(s.id, img);
        }
      } catch (mediaErr) {
        console.warn(
          "[order] gagal memuat thumbnail pesanan:",
          mediaErr instanceof Error ? mediaErr.message : "unknown",
        );
      }
    }

    const items: BuyerOrderListItem[] = rawRows.map((row) => {
      const orderItems = (row.order_items ?? []).map((item) => ({
        name_snapshot: String(item.name_snapshot ?? ""),
        quantity: Number(item.quantity ?? 1),
        product_id: typeof item.product_id === "string" ? item.product_id : null,
        marketplace_service_id:
          typeof item.marketplace_service_id === "string" ? item.marketplace_service_id : null,
        store_name_snapshot:
          typeof item.store_name_snapshot === "string" ? item.store_name_snapshot : null,
      }));
      let previewImage: string | null = null;
      for (const item of orderItems) {
        if (item.product_id && productThumbMap.has(item.product_id)) {
          previewImage = productThumbMap.get(item.product_id) ?? null;
          break;
        }
        if (item.marketplace_service_id && serviceThumbMap.has(item.marketplace_service_id)) {
          previewImage = serviceThumbMap.get(item.marketplace_service_id) ?? null;
          break;
        }
      }
      const payments = (row.payments ?? [])
        .map((p) => ({
          id: String(p.id),
          status: String(p.status ?? ""),
          method: String(p.method ?? ""),
          expired_at: typeof p.expired_at === "string" ? p.expired_at : null,
          created_at: String(p.created_at ?? ""),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      return {
        id: String(row.id),
        order_number: String(row.order_number ?? ""),
        order_type: String(row.order_type ?? ""),
        status: String(row.status ?? ""),
        total: Number(row.total ?? 0),
        credit_used: Number(row.credit_used ?? 0),
        amount_due: Number(row.amount_due ?? row.total ?? 0),
        expired_at: typeof row.expired_at === "string" ? row.expired_at : null,
        paid_at: typeof row.paid_at === "string" ? row.paid_at : null,
        completed_at: typeof row.completed_at === "string" ? row.completed_at : null,
        created_at: String(row.created_at ?? ""),
        preview_image: previewImage,
        order_items: orderItems,
        payments,
      };
    });

    return { items, total: count ?? 0, counts, error: null };
  });

export const getMyOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const sb = (context as Ctx).supabase;
    const helpers = await tx();

    const { data: order, error } = await sb
      .from("orders")
      .select(
        "id, order_number, order_type, status, subtotal, discount_total, admin_fee, total, credit_used, amount_due, customer_note, expired_at, paid_at, completed_at, cancelled_at, cancellation_reason, created_at",
      )
      .eq("id", data.id)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();

    if (error || !order) {
      return {
        order: null,
        items: [] as any[],
        invoice: null as any,
        payments: [] as any[],
        histories: [] as any[],
        entitlements: [] as any[],
        refunds: [] as any[],
        manualAccount: { method: "", number: "", holder: "", active: false, reuploadLimit: 3 },
        instruction: "",
        qrisAvailable: false,
        shopeepayAvailable: false,
        shopeepayQrisAvailable: false,
        shopeepayQrisMaxAmount: 500_000,
        sennpayyAvailable: false,
        digitalpediaAvailable: false,
        ppobJob: null as BuyerPpobJob | null,
        error: "Pesanan tidak ditemukan." as const,
      };
    }

    const [
      items,
      invoice,
      payments,
      histories,
      entitlements,
      refunds,
      account,
      instruction,
      methods,
      ppobJobRow,
    ] = await Promise.all([
      sb
        .from("order_items")
        .select("id, name_snapshot, unit_price, quantity, total, item_type")
        .eq("order_id", order.id),
      sb
        .from("invoices")
        .select("invoice_number, status, issued_at, due_at, paid_at, total")
        .eq("order_id", order.id)
        .maybeSingle(),
      sb
        .from("payments")
        .select(
          "id, payment_number, status, method, provider, expected_amount, paid_amount, expired_at, paid_at, reupload_count, qr_reference, payment_url",
        )
        .eq("order_id", order.id)
        .order("created_at", { ascending: false }),
      sb
        .from("order_status_histories")
        .select("previous_status, new_status, public_note, actor_type, created_at")
        .eq("order_id", order.id)
        .order("created_at", { ascending: true }),
      sb
        .from("digital_entitlements")
        .select(
          "id, product_id, download_limit, download_count, valid_until, revoked_at, digital_products(delivery_mode, code_kind, name)",
        )
        .eq("order_id", order.id),
      sb
        .from("refunds")
        .select("refund_number, amount, status, reason, created_at")
        .eq("order_id", order.id),
      helpers.loadManualAccount(),
      helpers.loadPaymentInstruction(sb),
      // Satu sumber kebenaran: helper yang sama dipakai checkout dan admin,
      // sehingga saklar metode pembayaran di pengaturan benar-benar berlaku.
      helpers.loadPaymentMethods(),
      order.order_type === "digital_product"
        ? (async () => {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data: jobRow } = await (supabaseAdmin as any).rpc(
              "digiflazz_get_buyer_order_job",
              {
                _order_id: order.id,
                _user_id: (context as Ctx).userId,
              },
            );
            return jobRow && typeof jobRow === "object" && typeof jobRow.ref_id === "string"
              ? jobRow
              : null;
          } catch {
            return null;
          }
        })()
        : Promise.resolve(null),
    ]);

    let ppobJob: BuyerPpobJob | null = null;
    if (ppobJobRow) {
      const jobRow = ppobJobRow;
      ppobJob = {
        ref_id: String(jobRow.ref_id),
        buyer_sku_code: String(jobRow.buyer_sku_code ?? ""),
        customer_no: String(jobRow.customer_no ?? ""),
        display_name: String(jobRow.display_name ?? ""),
        brand: String(jobRow.brand ?? ""),
        category: String(jobRow.category ?? ""),
        customer_label: typeof jobRow.customer_label === "string" ? jobRow.customer_label : null,
        state: jobRow.state,
        provider_status:
          typeof jobRow.provider_status === "string" ? jobRow.provider_status : null,
        provider_rc: typeof jobRow.provider_rc === "string" ? jobRow.provider_rc : null,
        provider_message:
          typeof jobRow.provider_message === "string" ? jobRow.provider_message : null,
        provider_sn: typeof jobRow.provider_sn === "string" ? jobRow.provider_sn : null,
        dispatched_at: typeof jobRow.dispatched_at === "string" ? jobRow.dispatched_at : null,
        completed_at: typeof jobRow.completed_at === "string" ? jobRow.completed_at : null,
        updated_at: String(jobRow.updated_at ?? ""),
      };
    }

    return {
      order,
      items: items.data ?? [],
      invoice: invoice.data ?? null,
      payments: payments.data ?? [],
      histories: histories.data ?? [],
      entitlements: entitlements.data ?? [],
      refunds: refunds.data ?? [],
      manualAccount: account,
      instruction: instruction.instruction,
      qrisAvailable: methods.qris,
      shopeepayAvailable: methods.shopeepay,
      shopeepayQrisAvailable: methods.shopeepayQris,
      shopeepayQrisMaxAmount: methods.shopeepayQrisMaxAmount,
      sennpayyAvailable: methods.sennpayy,
      digitalpediaAvailable: methods.digitalpedia,
      manualAvailable: methods.manual,
      ppobJob,
      error: null,
    };
  });

/* ---------------- Aksi pelanggan ---------------- */

export const preparePaymentProofUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        paymentId: z.string().uuid(),
        mimeType: z.enum(PROOF_MIME_TYPES),
        sizeBytes: z.number().int().min(1).max(PROOF_MAX_BYTES),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "payment.proof");
    if (limited) return { ok: false as const, error: limited.error };
    const helpers = await tx();
    const account = await helpers.loadManualAccount();
    if (
      !account.active ||
      account.method.toLowerCase() !== "dana" ||
      !account.number.trim() ||
      !account.holder.trim()
    ) {
      return { ok: false as const, error: "Pembayaran manual sedang tidak tersedia." };
    }
    const { data: payment } = await supabase
      .from("payments")
      .select("id, provider, method, status, expired_at, reupload_count, orders!inner(status)")
      .eq("id", data.paymentId)
      .eq("user_id", userId)
      .maybeSingle();
    if (
      !payment ||
      !canSubmitManualProof(payment, payment.orders.status, Date.now(), account.reuploadLimit)
    ) {
      return { ok: false as const, error: "Pembayaran tidak mengizinkan unggah bukti manual." };
    }
    const extensions = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "application/pdf": "pdf",
    };
    const path = `${userId}/${data.paymentId}/${crypto.randomUUID()}.${extensions[data.mimeType]}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("payment-proofs")
      .createSignedUploadUrl(path);
    if (error || !signed)
      return { ok: false as const, error: "Gagal menyiapkan unggahan bukti. Coba lagi." };
    return { ok: true as const, path, token: signed.token };
  });

export const submitPaymentProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        paymentId: z.string().uuid(),
        filePath: z.string().min(3).max(300),
        originalFilename: z.string().min(1).max(200),
        mimeType: z.enum(PROOF_MIME_TYPES),
        sizeBytes: z.number().int().min(1).max(PROOF_MAX_BYTES),
        senderName: z.string().trim().min(2).max(100),
        amountClaimed: z.number().int().min(0),
        note: z.string().trim().max(300).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const limited = await enforceRateLimit(context.userId, "payment.proof");
    if (limited) return { ok: false as const, error: limited.error };
    const helpers = await tx();
    const { data: result, error } = await (context as Ctx).supabase.rpc("submit_payment_proof", {
      _payment_id: data.paymentId,
      _file_path: data.filePath,
      _original_filename: data.originalFilename,
      _mime_type: data.mimeType ?? null,
      _size_bytes: data.sizeBytes,
      _sender_name: data.senderName,
      _amount_claimed: data.amountClaimed,
      _note: data.note ?? null,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };
    return { ok: true as const, result };
  });

export const cancelMyOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ orderId: z.string().uuid(), reason: z.string().trim().min(5).max(300) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { data: openPay } = await ctx.supabase
      .from("payments")
      .select("provider, qr_reference, external_transaction_id")
      .eq("order_id", data.orderId)
      .eq("user_id", ctx.userId)
      .in("status", ["waiting_payment", "pending", "rejected"])
      .maybeSingle();

    const helpers = await tx();
    const { error } = await ctx.supabase.rpc("cancel_own_order", {
      _order_id: data.orderId,
      _reason: data.reason,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };

    if (openPay) {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(openPay, "order cancelled by customer");
    }
    void import("./email-dispatch.server")
      .then(({ dispatchEmails }) => dispatchEmails(5))
      .catch(() => { });
    void import("./wa-dispatch.server")
      .then(({ dispatchOrderCancelledWhatsAppNow }) =>
        dispatchOrderCancelledWhatsAppNow(data.orderId),
      )
      .catch(() => { });
    return { ok: true as const };
  });

export const requestMyRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ orderId: z.string().uuid(), reason: z.string().trim().min(10).max(500) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const blocked = await ensureFeature(["feature_refund"]);
    if (blocked) return blocked;
    const limited = await enforceRateLimit(context.userId, "refund.request");
    if (limited) return { ok: false as const, error: limited.error };
    const helpers = await tx();
    const { error } = await (context as Ctx).supabase.rpc("request_refund", {
      _order_id: data.orderId,
      _reason: data.reason,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };
    return { ok: true as const };
  });

export const getMyDigitalReceipt = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ orderId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const helpers = await tx();
    let { data: receipt, error } = await context.supabase.rpc("get_my_digital_receipt", {
      _order_id: data.orderId,
    });
    let { data: supplierProgress } =
      receipt && !error
        ? await context.supabase.rpc("lhie_order_progress", { _order_id: data.orderId })
        : { data: null };
    if (
      receipt &&
      !error &&
      (supplierProgress === "processing" ||
        supplierProgress === "approved" ||
        supplierProgress === "awaiting_approval")
    ) {
      const { triggerLhieAutoFulfillment } = await import("./lhie-runtime.server");
      const outcome = await triggerLhieAutoFulfillment({ orderId: data.orderId });
      if (outcome === "ready") {
        const [freshReceipt, freshProgress] = await Promise.all([
          context.supabase.rpc("get_my_digital_receipt", { _order_id: data.orderId }),
          context.supabase.rpc("lhie_order_progress", { _order_id: data.orderId }),
        ]);
        if (!freshReceipt.error && freshReceipt.data) {
          receipt = freshReceipt.data;
          error = null;
          supplierProgress = freshProgress.data ?? "ready";
        }
      }
    }
    return {
      receipt: error ? null : (receipt as DigitalReceipt | null),
      error: error ? helpers.rpcErrorMessage(error.message) : null,
      supplierProgress,
    };
  });

export const confirmDigitalReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ orderId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const helpers = await tx();
    const { error } = await (context as Ctx).supabase.rpc("confirm_digital_receipt", {
      _order_id: data.orderId,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };

    // Email & WhatsApp "pesanan selesai". Kegagalan pengiriman tidak membatalkan
    // konfirmasi yang sudah tercatat; cron akan mengirim ulang.
    try {
      const { dispatchEmails } = await import("./email-dispatch.server");
      await dispatchEmails(5);
    } catch (err) {
      console.error("[email] dispatch setelah penerimaan gagal:", err);
    }
    void import("./wa-dispatch.server")
      .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
      .catch(() => { });

    return { ok: true as const };
  });

export const getMyStockCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ entitlementId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const helpers = await tx();
    const { data: result, error } = await (context as Ctx).supabase.rpc("get_my_stock_code", {
      _entitlement_id: data.entitlementId,
    });
    if (error?.message === "DELIVERY_NOT_READY" || error?.message === "INVALID_STATE") {
      const { readLhieCode } = await import("./lhie-runtime.server");
      const code = await readLhieCode(context.userId, data.entitlementId);
      if (code) return { ok: true as const, code };
    }
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };
    return { ok: true as const, code: (result as { code: string }).code };
  });

/* ---------------- Pustaka produk digital ---------------- */

export const listMyEntitlements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as Ctx).supabase;
    const { data, error } = await sb
      .from("digital_entitlements")
      .select(
        "id, download_limit, download_count, valid_until, revoked_at, file_version, order_id, digital_products(name, thumbnail_url, slug, delivery_mode, code_kind)",
      )
      .eq("user_id", (context as Ctx).userId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[entitlement] gagal memuat pustaka:", error.message);
      return { items: [], error: "Pustaka produk tidak dapat dimuat." as const };
    }
    return { items: data ?? [], error: null };
  });

export const downloadEntitlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ entitlementId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const helpers = await tx();
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    let ip: string | null = null;
    let ua: string | null = null;
    try {
      const { clientIpFrom } = await import("./client-ip.server");
      ip = clientIpFrom((name) => getRequestHeader(name));
      ua = getRequestHeader("user-agent") ?? null;
    } catch {
      /* header opsional */
    }

    const { data: result, error } = await (context as Ctx).supabase.rpc("consume_download", {
      _entitlement_id: data.entitlementId,
      _ip: ip,
      _ua: ua,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };

    const payload = result as { storage_path: string; filename: string; remaining: number };
    const url = await helpers.signedUrl(
      "product-files",
      payload.storage_path,
      300,
      payload.filename,
    );
    if (!url) return { ok: false as const, error: "Tautan unduhan gagal dibuat. Coba lagi." };
    return { ok: true as const, url, filename: payload.filename, remaining: payload.remaining };
  });

/* ---------------- Notifikasi ---------------- */

export const listMyNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context as Ctx).supabase
      .from("notifications")
      .select("id, type, title, message, related_type, related_id, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return { items: [], error: "Notifikasi tidak dapat dimuat." as const };
    return {
      items: collapseRedundantOrderNotifications(
        (data ?? []) as Array<{
          id: string;
          type: string;
          title: string;
          message: string;
          related_type: string | null;
          related_id: string | null;
          read_at: string | null;
          created_at: string;
        }>,
      ),
      error: null,
    };
  });

export const markNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await (context as Ctx).supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", data.id);
    return { ok: !error };
  });
export const markAllNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    const { error } = await ctx.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("recipient_id", ctx.userId)
      .is("read_at", null);
    return { ok: !error };
  });

/* ---------------- Pengaturan akun ---------------- */

export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    const { data, error } = await ctx.supabase
      .from("profiles")
      .select(
        "id, full_name, phone, email, avatar_url, created_at, email_notifications_enabled, whatsapp_notifications_enabled",
      )
      .eq("id", ctx.userId)
      .maybeSingle();
    if (error) return { profile: null, error: "Profil tidak dapat dimuat." as const };
    return { profile: data, error: null };
  });

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        fullName: z.string().trim().min(2).max(120),
        phone: z
          .string()
          .trim()
          .max(24)
          .regex(/^[0-9+\-\s()]*$/, "Nomor telepon tidak valid")
          .optional()
          .or(z.literal("")),
        /** Preferensi email transaksional; tidak dikirim = tidak diubah. */
        emailNotificationsEnabled: z.boolean().optional(),
        /** Preferensi notifikasi & pengiriman produk via WhatsApp; tidak dikirim = tidak diubah. */
        whatsappNotificationsEnabled: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (ctx.supabase as any)
      .from("profiles")
      .update({
        full_name: data.fullName,
        phone: data.phone || null,
        ...(data.emailNotificationsEnabled === undefined
          ? {}
          : { email_notifications_enabled: data.emailNotificationsEnabled }),
        ...(data.whatsappNotificationsEnabled === undefined
          ? {}
          : { whatsapp_notifications_enabled: data.whatsappNotificationsEnabled }),
      })
      .eq("id", ctx.userId);
    if (error) return { ok: false, error: "Profil gagal disimpan." as const };
    return { ok: true, error: null };
  });

export const updateMyAvatar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        avatarUrl: z
          .string()
          .trim()
          .max(300)
          .refine((v) => !v.includes(".."), "URL avatar tidak valid")
          .regex(
            /^\/api\/public\/avatar\/[A-Za-z0-9/_-]+\.(?:png|jpe?g|webp|avif|gif)$/i,
            "URL avatar tidak valid",
          )
          .or(z.literal("")),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    // Pastikan path avatar berada di folder milik pengguna sendiri.
    if (data.avatarUrl && !data.avatarUrl.startsWith(`/api/public/avatar/${ctx.userId}/`)) {
      return { ok: false, error: "URL avatar tidak valid." as const };
    }
    const { error } = await ctx.supabase
      .from("profiles")
      .update({ avatar_url: data.avatarUrl || null })
      .eq("id", ctx.userId);
    if (error) return { ok: false, error: "Foto profil gagal disimpan." as const };
    return { ok: true, error: null };
  });

/* ---------------- Saldo Ebrystore (store credit) ---------------- */

/** Saldo aktif + riwayat ledger milik pemanggil. RLS memastikan hanya data sendiri. */
export const getMyCredit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = (context as Ctx).supabase;
    const [{ data: balance, error: balErr }, { data: entries, error: ledErr }] = await Promise.all([
      sb.rpc("get_my_credit_balance"),
      sb
        .from("credit_ledger")
        .select("id, direction, amount, source_type, reference, note, created_at")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    if (balErr || ledErr) {
      return { balance: 0, items: [], error: "Saldo tidak dapat dimuat." as const };
    }
    return { balance: Number(balance ?? 0), items: entries ?? [], error: null };
  });

/** Pakai saldo Ebrystore untuk membayar sebagian order. Idempoten per order. */
export const applyCreditToOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        maxCredit: z.number().int().min(0).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { data: prevPay } = await ctx.supabase
      .from("payments")
      .select("provider, qr_reference, external_transaction_id")
      .eq("order_id", data.orderId)
      .eq("user_id", ctx.userId)
      .in("status", ["waiting_payment", "pending", "rejected"])
      .maybeSingle();

    const helpers = await tx();
    const { data: result, error } = await ctx.supabase.rpc("apply_credit_to_order", {
      _order_id: data.orderId,
      _max_credit: data.maxCredit ?? null,
    });
    if (error) return { ok: false as const, error: helpers.rpcErrorMessage(error.message) };
    const applied = result as {
      credit_used: number;
      amount_due: number;
      duplicate: boolean;
      settled?: boolean;
    };

    // Batalkan QRIS gateway lama bila saldo dipakai (baik parsial maupun lunas penuh) agar QR lama tidak terbayar ganda.
    if (!applied.duplicate && Number(applied.credit_used) > 0 && prevPay) {
      const { cancelActiveGatewayQrForPayment } = await import("./payment-reconciliation.server");
      await cancelActiveGatewayQrForPayment(
        prevPay,
        applied.settled ? "order settled with wallet credit" : "amount updated by wallet credit",
      );
    }

    if (applied.settled || Number(applied.amount_due) === 0) {
      const { triggerLhieAutoFulfillment } = await import("./lhie-runtime.server");
      await triggerLhieAutoFulfillment({ orderId: data.orderId });
      if (!applied.duplicate) {
        const { runPostOrderSettlementHooks } = await import("./payment-reconciliation.server");
        await runPostOrderSettlementHooks({ orderId: data.orderId });
      }
    }
    return {
      ok: true as const,
      ...applied,
    };
  });
