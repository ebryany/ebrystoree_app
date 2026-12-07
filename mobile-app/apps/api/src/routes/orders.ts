import { Hono } from "hono";
import {
  applyCreditPaymentSchema,
  BUYER_ORDER_FILTER_STATUSES,
  cancelOrderSchema,
  createDigitalOrderSchema,
  createPoRequestSchema,
  requestRefundSchema,
  uuidSchema,
  type BuyerOrderFilterKey,
  type EntitlementDTO,
  type OrderSummaryDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

export function orderRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const filter = (c.req.query("filter") ?? "all") as BuyerOrderFilterKey;
    const cursor = c.req.query("cursor");
    const limit = Math.min(40, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));

    let query = sb
      .from("orders")
      .select("id, order_number, order_type, status, total, paid_at, created_at, order_items(name_snapshot)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (filter !== "all" && filter in BUYER_ORDER_FILTER_STATUSES) {
      query = query.in("status", [...BUYER_ORDER_FILTER_STATUSES[filter]]);
    }
    if (cursor) query = query.lt("created_at", cursor);

    const { data, error } = await query.limit(limit + 1);
    if (error) return fail(c, "ORDERS_LOAD_FAILED", error.message, 500);

    const rows = (data ?? []) as any[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;

    const items: OrderSummaryDTO[] = slice.map((r) => ({
      id: String(r.id),
      orderNumber: String(r.order_number ?? ""),
      orderType: String(r.order_type ?? "digital_product"),
      status: String(r.status),
      paymentStatus: r.paid_at ? "paid" : null,
      totalAmount: Number(r.total ?? 0),
      title: String(r.order_items?.[0]?.name_snapshot ?? "Pesanan Ebrystore"),
      createdAt: String(r.created_at),
    }));

    return ok(c, items, { nextCursor });
  });

  app.get("/entitlements", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data, error } = await sb
      .from("digital_entitlements")
      .select(
        "id, order_id, download_limit, download_count, revoked_at, digital_products(name, slug, thumbnail_url, delivery_mode)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) return fail(c, "ENTITLEMENTS_LOAD_FAILED", error.message, 500);

    const items: EntitlementDTO[] = (data ?? []).map((row: any) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      productName: String(row.digital_products?.name ?? "Produk digital"),
      productSlug: (row.digital_products?.slug as string | null) ?? null,
      thumbnailUrl: (row.digital_products?.thumbnail_url as string | null) ?? null,
      deliveryMode: String(row.digital_products?.delivery_mode ?? "file"),
      downloadCount: Number(row.download_count ?? 0),
      downloadLimit: row.download_limit != null ? Number(row.download_limit) : null,
      revokedAt: (row.revoked_at as string | null) ?? null,
    }));

    return ok(c, items);
  });

  /**
   * Checkout produk digital:
   * Menegakkan invariant baseline `maxQty = 1` untuk produk `code`/`unique`
   * dan menghitung harga/stok 100% di server lewat RPC `create_digital_order`.
   */
  app.post("/checkout", rateLimit("order.create", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createDigitalOrderSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data: prod } = await sb
      .from("digital_products")
      .select("id, delivery_mode, status")
      .eq("id", body.data.productId)
      .maybeSingle();

    if (!prod || prod.status !== "published") {
      return fail(c, "PRODUCT_UNAVAILABLE", "Produk tidak tersedia saat ini.", 404);
    }

    if (
      (prod.delivery_mode === "code" || prod.delivery_mode === "unique") &&
      body.data.quantity > 1
    ) {
      return fail(
        c,
        "MAX_QTY_EXCEEDED",
        "Produk berkode atau file unik hanya dapat dibeli maksimal 1 unit per pesanan.",
        400,
      );
    }

    const { data: result, error } = await sb.rpc("create_digital_order", {
      _product_id: body.data.productId,
      _quantity: body.data.quantity,
      _idempotency_key: body.data.idempotencyKey,
      _customer_note: body.data.note ?? null,
      _variant_id: body.data.variantId ?? null,
    });

    if (error) return fail(c, "CHECKOUT_FAILED", error.message, 400);
    return ok(c, result, undefined, 201);
  });

  app.post("/pay-credit", rateLimit("order.pay", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, applyCreditPaymentSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data, error } = await sb.rpc("apply_credit_to_order", {
      _order_id: body.data.orderId,
    });
    if (error) return fail(c, "CREDIT_PAYMENT_FAILED", error.message, 400);
    return ok(c, data);
  });

  app.get("/service-orders", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const { data, error } = await sb
      .from("marketplace_service_orders")
      .select(
        "order_id, work_state, due_at, created_at, orders!inner(id, order_number, user_id, status, total), marketplace_services(name)",
      )
      .eq("orders.user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return fail(c, "SERVICE_ORDERS_LOAD_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((row) => ({
        id: String(row.order_id),
        order_number: String(row.orders?.order_number ?? ""),
        status: String(row.work_state ?? row.orders?.status ?? ""),
        total_amount: Number(row.orders?.total ?? 0),
        due_at: row.due_at ?? null,
        created_at: String(row.created_at),
        service_name: String(row.marketplace_services?.name ?? "Layanan Jasa"),
      })),
    );
  });

  app.get("/po", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const { data, error } = await sb
      .from("custom_orders")
      .select("id, request_number, title, status, quoted_total, budget_estimate, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return fail(c, "PO_LOAD_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((row) => ({
        id: String(row.id),
        request_number: String(row.request_number ?? ""),
        title: String(row.title ?? ""),
        status: String(row.status ?? "submitted"),
        quoted_price: row.quoted_total != null ? Number(row.quoted_total) : null,
        budget_estimate: row.budget_estimate != null ? Number(row.budget_estimate) : null,
        created_at: String(row.created_at),
      })),
    );
  });

  app.post("/po", rateLimit("po.create", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, createPoRequestSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");
    const deadlineAt = body.data.deadlineDays
      ? new Date(Date.now() + body.data.deadlineDays * 86_400_000).toISOString()
      : null;

    const { data, error } = await sb
      .from("custom_orders")
      .insert({
        user_id: userId,
        title: body.data.title,
        description: body.data.description,
        budget_estimate: body.data.budgetEstimate ?? null,
        deadline_at: deadlineAt,
      })
      .select("id, request_number, title, status, created_at")
      .single();

    if (error) return fail(c, "PO_CREATE_FAILED", error.message, 400);
    return ok(c, data, undefined, 201);
  });

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const userId = c.get("userId");

    const [orderRes, receiptRes, entRes] = await Promise.all([
      sb
        .from("orders")
        .select(
          "id, order_number, order_type, status, total, paid_at, created_at, order_items(id, name_snapshot, quantity, unit_price, product_id)",
        )
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle(),
      sb.rpc("get_my_digital_receipt", { _order_id: id }),
      sb
        .from("digital_entitlements")
        .select(
          "id, order_id, download_limit, download_count, revoked_at, digital_products(name, slug, thumbnail_url, delivery_mode)",
        )
        .eq("order_id", id)
        .eq("user_id", userId),
    ]);

    if (orderRes.error || !orderRes.data) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const rawOrder = orderRes.data as any;
    const normalizedOrder = {
      ...rawOrder,
      total_amount: Number(rawOrder.total ?? 0),
      payment_status: rawOrder.paid_at ? "paid" : null,
      order_items: ((rawOrder.order_items ?? []) as any[]).map((it) => ({
        ...it,
        title: String(it.name_snapshot ?? "Produk"),
      })),
    };
    const entitlements: EntitlementDTO[] = ((entRes.data ?? []) as any[]).map((row) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      productName: String(row.digital_products?.name ?? "Produk digital"),
      productSlug: (row.digital_products?.slug as string | null) ?? null,
      thumbnailUrl: (row.digital_products?.thumbnail_url as string | null) ?? null,
      deliveryMode: String(row.digital_products?.delivery_mode ?? "file"),
      downloadCount: Number(row.download_count ?? 0),
      downloadLimit: row.download_limit != null ? Number(row.download_limit) : null,
      revokedAt: (row.revoked_at as string | null) ?? null,
    }));

    return ok(c, {
      order: normalizedOrder,
      receipt: receiptRes.error ? null : receiptRes.data,
      entitlements,
    });
  });

  app.post("/:id/cancel", rateLimit("order.cancel", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, cancelOrderSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("cancel_own_order", {
      _order_id: id,
      _reason: body.data.reason,
    });
    if (error) return fail(c, "CANCEL_FAILED", error.message, 400);
    return ok(c, { cancelled: true });
  });

  app.post("/:id/confirm-receipt", rateLimit("order.confirm", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const { error } = await sb.rpc("confirm_digital_receipt", { _order_id: id });
    if (error) return fail(c, "CONFIRM_RECEIPT_FAILED", error.message, 400);
    return ok(c, { confirmed: true });
  });

  app.post("/:id/refund", rateLimit("refund.request", 5, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, requestRefundSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("request_refund", {
      _order_id: id,
      _reason: body.data.reason,
    });
    if (error) return fail(c, "REFUND_REQUEST_FAILED", error.message, 400);
    return ok(c, { requested: true });
  });

  app.post("/entitlements/:id/download", rateLimit("entitlement.download", 15, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const { data: result, error } = await sb.rpc("consume_download", {
      _entitlement_id: id,
      _ip: c.req.header("cf-connecting-ip") ?? null,
      _ua: c.req.header("user-agent") ?? null,
    });
    if (error || !result) return fail(c, "DOWNLOAD_DENIED", error?.message ?? "FORBIDDEN", 403);

    const payload = result as { storage_path: string; filename: string; remaining: number };
    const signer = admin ?? sb;
    const { data: signed, error: signErr } = await signer.storage
      .from("product-files")
      .createSignedUrl(payload.storage_path, 300, { download: payload.filename });

    if (signErr || !signed?.signedUrl) {
      return fail(c, "SIGNED_URL_FAILED", "Tautan unduhan gagal dibuat. Coba lagi.", 500);
    }

    c.header("Cache-Control", "private, no-store");
    return ok(c, {
      url: signed.signedUrl,
      filename: payload.filename,
      remaining: payload.remaining,
    });
  });

  app.post("/entitlements/:id/code", rateLimit("entitlement.code", 20, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const { data: result, error } = await sb.rpc("get_my_stock_code", {
      _entitlement_id: id,
    });
    if (error || !result) return fail(c, "CODE_UNAVAILABLE", error?.message ?? "NOT_FOUND", 400);

    c.header("Cache-Control", "private, no-store");
    return ok(c, { code: String((result as { code: string }).code) });
  });

  return app;
}
