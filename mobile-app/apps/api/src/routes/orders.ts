import { Hono } from "hono";
import {
  acceptServiceDeliveryMobileSchema,
  applyCreditPaymentSchema,
  BUYER_ORDER_FILTER_STATUSES,
  cancelOrderSchema,
  cancelOverdueServiceOrderSchema,
  createDigitalOrderSchema,
  createPoRequestSchema,
  createServiceOrderSchema,
  openServiceComplaintMobileSchema,
  requestRefundSchema,
  requestServiceRevisionMobileSchema,
  uuidSchema,
  type BuyerOrderFilterKey,
  type EntitlementDTO,
  type OrderSummaryDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { decryptSettingSecret } from "../lib/crypto.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import { resolveSupplierAvailability } from "../lib/supplier-stock.js";
import { loadBuyerPpobJob } from "../lib/digiflazz.js";
import {
  cancelActiveGatewayQr,
  DIGITALPEDIA_MIN_AMOUNT,
  loadDigitalpediaConfig,
  loadFeatureFlags,
  loadManualAccount,
  loadSennpayyConfig,
  runPostSettlementHooks,
  SENNPAYY_MIN_AMOUNT,
} from "../lib/payment-gateways.js";

function extractFirstServiceThumb(media: unknown): string | null {
  if (!Array.isArray(media)) return null;
  for (const entry of media) {
    if (
      entry &&
      typeof entry === "object" &&
      (entry as { kind?: unknown }).kind === "image" &&
      typeof (entry as { path?: unknown }).path === "string"
    ) {
      const p = String((entry as { path: string }).path);
      if (p.startsWith("service-media/") && !p.includes("..")) {
        return resolvePublicMediaUrl(`/api/public/media/${p}`);
      }
    }
  }
  return null;
}

export function orderRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const filter = (c.req.query("filter") ?? "all") as BuyerOrderFilterKey;
    const rawScope = (c.req.query("scope") ?? "marketplace").toLowerCase();
    const scope: "marketplace" | "ppob" | "all" =
      rawScope === "ppob" ? "ppob" : rawScope === "all" ? "all" : "marketplace";
    const cursor = c.req.query("cursor");
    const limit = Math.min(40, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));
    const fetchLimit = scope === "all" ? limit + 1 : Math.min(100, limit * 3 + 1);

    let query = sb
      .from("orders")
      .select(
        "id, order_number, order_type, status, total, paid_at, created_at, order_items(name_snapshot, store_name_snapshot, metadata)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (filter !== "all" && filter in BUYER_ORDER_FILTER_STATUSES) {
      query = query.in("status", [...BUYER_ORDER_FILTER_STATUSES[filter]]);
    }
    if (cursor) query = query.lt("created_at", cursor);

    const { data, error } = await query.limit(fetchLimit);
    if (error) return fail(c, "ORDERS_LOAD_FAILED", error, 500);

    const isPpobOrderRow = (row: any): boolean => {
      const items = Array.isArray(row?.order_items) ? row.order_items : [];
      return items.some((it: any) => {
        if (String(it?.store_name_snapshot ?? "").trim().toLowerCase() === "terasppob") {
          return true;
        }
        const meta = it?.metadata && typeof it.metadata === "object" ? it.metadata : null;
        return meta && String(meta.source ?? "").toLowerCase().includes("ppob");
      });
    };

    const allRows = (data ?? []) as any[];
    const scopedRows =
      scope === "all"
        ? allRows
        : scope === "ppob"
          ? allRows.filter(isPpobOrderRow)
          : allRows.filter((r) => !isPpobOrderRow(r));

    const hasMore = scopedRows.length > limit;
    const slice = hasMore ? scopedRows.slice(0, limit) : scopedRows;
    const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;

    const items: OrderSummaryDTO[] = slice.map((r) => {
      const firstItem = Array.isArray(r.order_items) ? r.order_items[0] : null;
      const storeName =
        typeof firstItem?.store_name_snapshot === "string" && firstItem.store_name_snapshot.trim()
          ? firstItem.store_name_snapshot.trim()
          : null;
      return {
        id: String(r.id),
        orderNumber: String(r.order_number ?? ""),
        orderType: String(r.order_type ?? "digital_product"),
        status: String(r.status),
        paymentStatus: r.paid_at ? "paid" : null,
        totalAmount: Number(r.total ?? 0),
        title: String(firstItem?.name_snapshot ?? "Pesanan Ebrystore"),
        storeName,
        isPpob: isPpobOrderRow(r),
        createdAt: String(r.created_at),
      };
    });

    return ok(c, items, { nextCursor, scope });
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

    if (error) return fail(c, "ENTITLEMENTS_LOAD_FAILED", error, 500);

    const items: EntitlementDTO[] = (data ?? []).map((row: any) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      productName: String(row.digital_products?.name ?? "Produk digital"),
      productSlug: (row.digital_products?.slug as string | null) ?? null,
      thumbnailUrl: resolvePublicMediaUrl(row.digital_products?.thumbnail_url),
      deliveryMode: String(row.digital_products?.delivery_mode ?? "file"),
      downloadCount: Number(row.download_count ?? 0),
      downloadLimit: row.download_limit != null ? Number(row.download_limit) : null,
      revokedAt: (row.revoked_at as string | null) ?? null,
    }));

    return ok(c, items);
  });

  /**
   * Checkout produk digital:
   * Memeriksa feature flag, menegakkan invariant `maxQty = 1` untuk produk `code`/`unique`,
   * menyegarkan cache ketersediaan supplier LHIE, dan menghitung harga/stok 100% di server via RPC.
   */
  app.post("/checkout", rateLimit("order.create", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createDigitalOrderSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const anonSb = c.get("supabaseFactory").anon();

    const flags = await loadFeatureFlags(admin);
    if (!flags.checkout || !flags.digitalProducts) {
      return fail(c, "CHECKOUT_DISABLED", "CHECKOUT_DISABLED", 403);
    }

    const { data: prod } = await sb
      .from("digital_products")
      .select("id, slug, delivery_mode, status, moderation_status, deleted_at")
      .eq("id", body.data.productId)
      .maybeSingle();

    if (
      !prod ||
      prod.status !== "published" ||
      (prod.moderation_status != null && prod.moderation_status !== "approved") ||
      prod.deleted_at != null
    ) {
      return fail(c, "PRODUCT_UNAVAILABLE", "Produk tidak tersedia saat ini.", 404);
    }

    const deliveryMode = String(prod.delivery_mode ?? "shared");
    if ((deliveryMode === "code" || deliveryMode === "unique") && body.data.quantity > 1) {
      return fail(
        c,
        "MAX_QTY_EXCEEDED",
        "Produk berkode atau file unik hanya dapat dibeli maksimal 1 unit per pesanan.",
        400,
      );
    }

    if (deliveryMode === "shared") {
      const fileReader = admin ?? anonSb;
      const { count: activeFileCount, error: fileErr } = await fileReader
        .from("digital_product_files")
        .select("id", { count: "exact", head: true })
        .eq("product_id", prod.id)
        .eq("is_active", true)
        .is("assigned_entitlement_id", null);

      if (!fileErr && activeFileCount !== null && activeFileCount < 1) {
        return fail(c, "FILE_UNAVAILABLE", "FILE_UNAVAILABLE", 400);
      }
    }

    if (deliveryMode === "code") {
      await resolveSupplierAvailability(
        anonSb,
        String(prod.id),
        prod.slug ? String(prod.slug) : null,
        true,
      );
    }

    const { data: result, error } = await sb.rpc("create_digital_order", {
      _product_id: body.data.productId,
      _quantity: body.data.quantity,
      _idempotency_key: body.data.idempotencyKey,
      _customer_note: body.data.note ?? null,
      _variant_id: body.data.variantId ?? null,
    });

    if (error) {
      const errCode = error.message?.includes("USER_ORDER_PENDING")
        ? "USER_ORDER_PENDING"
        : "CHECKOUT_FAILED";
      return fail(c, errCode, error, 400, "Checkout belum berhasil diproses.");
    }
    return ok(c, result, undefined, 201);
  });

  /** Terapkan Saldo MyPay (penuh atau parsial / split payment) + batalkan QR lama + post-settlement hooks. */
  app.post("/pay-credit", rateLimit("order.pay", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, applyCreditPaymentSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const [{ data: prevPay }, { data: targetOrder }, balRes, dpCfg, spCfg, manualAccount] =
      await Promise.all([
        sb
          .from("payments")
          .select("provider, qr_reference, external_transaction_id")
          .eq("order_id", body.data.orderId)
          .eq("user_id", userId)
          .in("status", ["waiting_payment", "pending", "rejected"])
          .maybeSingle(),
        sb
          .from("orders")
          .select("id, status, total, credit_used, amount_due")
          .eq("id", body.data.orderId)
          .eq("user_id", userId)
          .maybeSingle(),
        sb.rpc("get_my_credit_balance"),
        loadDigitalpediaConfig(admin),
        loadSennpayyConfig(admin),
        loadManualAccount(admin),
      ]);

    // Cegah split-payment meninggalkan sisa tagihan < minimal QRIS (mis. Rp 300) saat transfer manual nonaktif.
    let effectiveMaxCredit: number | null =
      body.data.maxCredit !== undefined ? body.data.maxCredit : null;
    const minRemainder = manualAccount.active
      ? 0
      : dpCfg?.enabled
        ? DIGITALPEDIA_MIN_AMOUNT
        : spCfg?.enabled
          ? SENNPAYY_MIN_AMOUNT
          : 0;

    if (
      minRemainder > 0 &&
      targetOrder &&
      targetOrder.status === "awaiting_payment" &&
      Number(targetOrder.credit_used ?? 0) === 0
    ) {
      const orderTotal = Number(targetOrder.total ?? 0);
      const balance = Math.max(0, Number(balRes?.data ?? 0));
      if (orderTotal > 0 && balance > 0) {
        const intendedUse = Math.min(effectiveMaxCredit ?? balance, balance, orderTotal);
        const remainder = orderTotal - intendedUse;
        if (remainder > 0 && remainder < minRemainder) {
          const cappedCredit = orderTotal - minRemainder;
          if (cappedCredit <= 0) {
            return fail(c, "MIN_QRIS_REMAINDER", "MIN_QRIS_REMAINDER", 400);
          }
          effectiveMaxCredit = cappedCredit;
        }
      }
    }

    // Penting: public.apply_credit_to_order(_order_id, _max_credit) tidak memiliki DEFAULT NULL di Postgres,
    // sehingga parameter `_max_credit` WAJIB selalu dikirim secara eksplisit (termasuk `null`).
    const { data, error } = await sb.rpc("apply_credit_to_order", {
      _order_id: body.data.orderId,
      _max_credit: effectiveMaxCredit,
    });
    if (error) return fail(c, "CREDIT_PAYMENT_FAILED", error, 400, "Pembayaran saldo belum berhasil.");

    const applied = (data ?? {}) as {
      credit_used?: number;
      amount_due?: number;
      duplicate?: boolean;
      settled?: boolean;
    };

    // Invariant baseline: batalkan QRIS lama saat saldo terpakai (penuh atau parsial) agar tidak terbayar ganda.
    if (!applied.duplicate && Number(applied.credit_used ?? 0) > 0 && prevPay) {
      await cancelActiveGatewayQr(
        admin,
        prevPay,
        applied.settled ? "order settled with wallet credit" : "amount updated by wallet credit",
      );
    }

    if (applied.settled || Number(applied.amount_due ?? 1) === 0) {
      if (!applied.duplicate) {
        await runPostSettlementHooks(admin, { orderId: body.data.orderId });
      }
    }

    return ok(c, data);
  });

  app.get("/service-quote/:serviceId", async (c) => {
    const serviceId = c.req.param("serviceId");
    if (!uuidSchema.safeParse(serviceId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { data, error } = await sb.rpc("quote_marketplace_service_order", {
      _service_id: serviceId,
    });
    if (error || !data) return fail(c, "SERVICE_QUOTE_FAILED", error ?? "NOT_FOUND", 400);
    return ok(c, data);
  });

  app.post("/service-checkout", rateLimit("order.create", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createServiceOrderSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const flags = await loadFeatureFlags(admin);
    if (!flags.checkout) {
      return fail(c, "CHECKOUT_DISABLED", "CHECKOUT_DISABLED", 403);
    }

    const { data, error } = await sb.rpc("create_marketplace_service_order", {
      _service_id: body.data.serviceId,
      _idempotency_key: body.data.idempotencyKey,
      _expected_version: body.data.expectedVersion,
      _expected_total: body.data.expectedTotal,
      _requirements: body.data.requirements,
      _agreement_accepted: body.data.agreementAccepted,
    });
    if (error) return fail(c, "SERVICE_CHECKOUT_FAILED", error, 400, "Checkout jasa belum berhasil.");
    return ok(c, data, undefined, 201);
  });

  app.get("/service-orders", async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");
    const { data, error } = await reader
      .from("marketplace_service_orders")
      .select(
        "order_id, work_state, due_at, created_at, orders!inner(id, order_number, user_id, status, total), marketplace_services(name)",
      )
      .eq("orders.user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return fail(c, "SERVICE_ORDERS_LOAD_FAILED", error, 500);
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

  app.get("/service-orders/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");

    const { data: order } = await sb
      .from("orders")
      .select("id, order_number, order_type, status, total, paid_at, completed_at, created_at")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!order || order.order_type !== "marketplace_service") {
      return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    }

    const [contractRes, deliveriesRes, eventsRes] = await Promise.all([
      reader
        .from("marketplace_service_orders")
        .select("*, marketplace_services(name, store_id, stores(name, slug))")
        .eq("order_id", order.id)
        .maybeSingle(),
      sb
        .from("marketplace_service_deliveries")
        .select(
          "id, order_id, version, kind, url, note, summary, storage_path, original_name, mime_type, file_size, created_at",
        )
        .eq("order_id", order.id)
        .order("version", { ascending: false }),
      sb
        .from("marketplace_service_events")
        .select("id, order_id, event_type, actor_role, payload, created_at")
        .eq("order_id", order.id)
        .order("id", { ascending: true }),
    ]);

    return ok(c, {
      order: {
        ...order,
        total_amount: Number(order.total ?? 0),
        payment_status: order.paid_at ? "paid" : null,
      },
      contract: contractRes.data ?? null,
      deliveries: deliveriesRes.data ?? [],
      events: eventsRes.data ?? [],
    });
  });

  app.post("/service-orders/:id/accept", rateLimit("order.confirm", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, acceptServiceDeliveryMobileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("accept_service_delivery", {
      _order_id: id,
      _delivery_id: body.data.deliveryId,
    });
    if (error) return fail(c, "SERVICE_ACCEPT_FAILED", error, 400);
    return ok(c, { accepted: true });
  });

  app.post("/service-orders/:id/revision", rateLimit("order.confirm", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, requestServiceRevisionMobileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("request_service_revision", {
      _order_id: id,
      _delivery_id: body.data.deliveryId,
      _reason: body.data.reason,
    });
    if (error) return fail(c, "SERVICE_REVISION_FAILED", error, 400);
    return ok(c, { requested: true });
  });

  app.post("/service-orders/:id/complaint", rateLimit("refund.request", 5, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, openServiceComplaintMobileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("open_service_complaint", {
      _order_id: id,
      _reason: body.data.reason,
      _delivery_id: body.data.deliveryId ?? null,
    });
    if (error) return fail(c, "SERVICE_COMPLAINT_FAILED", error, 400);
    return ok(c, { opened: true });
  });

  /** Pembeli membatalkan pesanan jasa yang melewati tenggat (termasuk state revision_requested). */
  app.post("/service-orders/:id/cancel-overdue", rateLimit("order.cancel", 8, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, cancelOverdueServiceOrderSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("cancel_overdue_service_order", {
      _order_id: id,
      _reason: body.data.reason || null,
    });
    if (error) return fail(c, "CANCEL_OVERDUE_FAILED", error, 400);
    return ok(c, { cancelled: true });
  });

  /** Unduh berkas hasil kerja pesanan jasa (`service-deliveries`, signed URL TTL 5 menit). */
  app.post(
    "/service-orders/:id/deliveries/:deliveryId/download",
    rateLimit("entitlement.download", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      const deliveryId = c.req.param("deliveryId");
      if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(deliveryId).success) {
        return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      }

      const sb = c.get("sb");
      const admin = c.get("supabaseFactory").admin();
      const userId = c.get("userId");

      const { data: order } = await sb
        .from("orders")
        .select("id")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();
      if (!order) return fail(c, "NOT_FOUND", "Pesanan jasa tidak ditemukan.", 404);

      const { data: delivery } = await sb
        .from("marketplace_service_deliveries")
        .select("id, order_id, kind, storage_path, original_name")
        .eq("id", deliveryId)
        .eq("order_id", id)
        .maybeSingle();

      if (!delivery || delivery.kind !== "file" || !delivery.storage_path) {
        return fail(c, "FILE_UNAVAILABLE", "Berkas hasil pengerjaan tidak tersedia.", 404);
      }

      const signer = admin ?? sb;
      const { data: signed, error: signErr } = await signer.storage
        .from("service-deliveries")
        .createSignedUrl(String(delivery.storage_path), 300, {
          download: delivery.original_name ? String(delivery.original_name) : true,
        });

      if (signErr || !signed?.signedUrl) {
        return fail(c, "SIGNED_URL_FAILED", "Tautan unduhan berkas jasa gagal dibuat.", 500);
      }

      c.header("Cache-Control", "private, no-store");
      return ok(c, {
        url: signed.signedUrl,
        filename: String(delivery.original_name ?? "hasil-jasa"),
      });
    },
  );

  app.get("/po", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const { data, error } = await sb
      .from("custom_orders")
      .select("id, request_number, title, status, quoted_total, budget_estimate, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return fail(c, "PO_LOAD_FAILED", error, 500);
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

    if (error || !data) {
      return fail(c, "PO_CREATE_FAILED", error, 400, "Permintaan PO gagal dibuat.");
    }

    await sb.from("po_messages").insert({
      request_id: data.id,
      sender_id: userId,
      sender_role: "customer",
      body: body.data.description,
    });

    return ok(c, data, undefined, 201);
  });

  /** Detail pesanan lengkap setara Website (`dashboard.pesanan.$id.tsx`). */
  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const reader = admin ?? sb;
    const userId = c.get("userId");

    const [
      orderRes,
      receiptRes,
      entRes,
      paymentsRes,
      historiesRes,
      refundsRes,
      dpCfg,
      spCfg,
      manualAccount,
    ] = await Promise.all([
      sb
        .from("orders")
        .select(
          "id, order_number, order_type, status, subtotal, discount_total, admin_fee, total, credit_used, amount_due, customer_note, expired_at, paid_at, completed_at, cancelled_at, cancellation_reason, created_at, order_items(id, name_snapshot, quantity, unit_price, total, item_type, product_id, marketplace_service_id, store_id, store_name_snapshot)",
        )
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle(),
      sb.rpc("get_my_digital_receipt", { _order_id: id }),
      sb
        .from("digital_entitlements")
        .select(
          "id, order_id, download_limit, download_count, valid_until, revoked_at, digital_products(name, slug, thumbnail_url, delivery_mode, code_kind)",
        )
        .eq("order_id", id)
        .eq("user_id", userId),
      sb
        .from("payments")
        .select(
          "id, payment_number, status, method, provider, expected_amount, paid_amount, expired_at, paid_at, reupload_count, qr_reference, payment_url, created_at",
        )
        .eq("order_id", id)
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      sb
        .from("order_status_histories")
        .select("previous_status, new_status, public_note, actor_type, created_at")
        .eq("order_id", id)
        .order("created_at", { ascending: true }),
      sb
        .from("refunds")
        .select("refund_number, amount, status, reason, created_at")
        .eq("order_id", id)
        .order("created_at", { ascending: false }),
      loadDigitalpediaConfig(admin),
      loadSennpayyConfig(admin),
      loadManualAccount(admin),
    ]);

    if (orderRes.error || !orderRes.data) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const rawOrder = orderRes.data as any;
    const rawItems = (rawOrder.order_items ?? []) as any[];

    const productIds = Array.from(
      new Set(rawItems.map((it) => it.product_id).filter((v): v is string => typeof v === "string")),
    );
    const serviceIds = Array.from(
      new Set(
        rawItems
          .map((it) => it.marketplace_service_id)
          .filter((v): v is string => typeof v === "string"),
      ),
    );

    const [prodMetaRes, svcMetaRes, supplierProgRes, ppobJob] = await Promise.all([
      productIds.length > 0
        ? reader
            .from("digital_products")
            .select("id, slug, thumbnail_url, store_id, stores(id, name, slug)")
            .in("id", productIds)
        : Promise.resolve({ data: [] }),
      serviceIds.length > 0
        ? reader
            .from("marketplace_services")
            .select("id, media, store_id, stores(id, name, slug)")
            .in("id", serviceIds)
        : Promise.resolve({ data: [] }),
      rawOrder.paid_at && rawOrder.order_type === "digital_product"
        ? sb.rpc("lhie_order_progress", { _order_id: id })
        : Promise.resolve({ data: null }),
      rawOrder.order_type === "digital_product"
        ? loadBuyerPpobJob(admin, id, userId)
        : Promise.resolve(null),
    ]);

    const prodMap = new Map<string, any>(
      ((prodMetaRes.data ?? []) as any[]).map((p) => [String(p.id), p]),
    );
    const svcMap = new Map<string, any>(
      ((svcMetaRes.data ?? []) as any[]).map((s) => [String(s.id), s]),
    );

    let storeInfo: { id: string; name: string; slug: string | null } | null = null;
    const enrichedItems = rawItems.map((it) => {
      const prod = it.product_id ? prodMap.get(String(it.product_id)) : null;
      const svc = it.marketplace_service_id ? svcMap.get(String(it.marketplace_service_id)) : null;
      const st = prod?.stores ?? svc?.stores ?? null;
      if (!storeInfo && (st?.id || it.store_id)) {
        storeInfo = {
          id: String(st?.id ?? it.store_id),
          name: String(st?.name ?? it.store_name_snapshot ?? "Ebrystore"),
          slug: st?.slug ? String(st.slug) : null,
        };
      }
      return {
        ...it,
        title: String(it.name_snapshot ?? "Produk"),
        unit_price: Number(it.unit_price ?? 0),
        total: Number(it.total ?? Number(it.unit_price ?? 0) * Number(it.quantity ?? 1)),
        slug: prod?.slug ? String(prod.slug) : null,
        thumbnailUrl: prod
          ? resolvePublicMediaUrl(prod.thumbnail_url)
          : svc
            ? extractFirstServiceThumb(svc.media)
            : null,
        storeName: st?.name
          ? String(st.name)
          : it.store_name_snapshot
            ? String(it.store_name_snapshot)
            : null,
        storeSlug: st?.slug ? String(st.slug) : null,
      };
    });

    const total = Number(rawOrder.total ?? 0);
    const creditUsed = Number(rawOrder.credit_used ?? 0);
    const amountDue =
      rawOrder.amount_due != null ? Number(rawOrder.amount_due) : Math.max(0, total - creditUsed);

    const normalizedOrder = {
      ...rawOrder,
      subtotal: Number(rawOrder.subtotal ?? total),
      discount_total: Number(rawOrder.discount_total ?? 0),
      admin_fee: Number(rawOrder.admin_fee ?? 0),
      total,
      total_amount: total,
      credit_used: creditUsed,
      amount_due: amountDue,
      payment_status: rawOrder.paid_at ? "paid" : null,
      order_items: enrichedItems,
    };

    const entitlements: EntitlementDTO[] = ((entRes.data ?? []) as any[]).map((row) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      productName: String(row.digital_products?.name ?? "Produk digital"),
      productSlug: (row.digital_products?.slug as string | null) ?? null,
      thumbnailUrl: resolvePublicMediaUrl(row.digital_products?.thumbnail_url),
      deliveryMode: String(row.digital_products?.delivery_mode ?? "file"),
      downloadCount: Number(row.download_count ?? 0),
      downloadLimit: row.download_limit != null ? Number(row.download_limit) : null,
      revokedAt: (row.revoked_at as string | null) ?? null,
    }));

    return ok(c, {
      order: normalizedOrder,
      receipt: receiptRes.error ? null : receiptRes.data,
      entitlements,
      payments: paymentsRes.data ?? [],
      histories: historiesRes.data ?? [],
      refunds: refundsRes.data ?? [],
      store: storeInfo,
      supplierProgress: (supplierProgRes as any)?.data ?? null,
      ppobJob,
      manualAccount,
      availableMethods: {
        qris: Boolean(dpCfg?.enabled || spCfg?.enabled),
        digitalpedia: Boolean(dpCfg?.enabled),
        sennpayy: Boolean(spCfg?.enabled),
        manual: manualAccount.active,
      },
    });
  });

  app.post("/:id/cancel", rateLimit("order.cancel", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, cancelOrderSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: openPay } = await sb
      .from("payments")
      .select("provider, qr_reference, external_transaction_id")
      .eq("order_id", id)
      .eq("user_id", userId)
      .in("status", ["waiting_payment", "pending", "rejected"])
      .maybeSingle();

    const { error } = await sb.rpc("cancel_own_order", {
      _order_id: id,
      _reason: body.data.reason,
    });
    if (error) return fail(c, "CANCEL_FAILED", error, 400);

    if (openPay) {
      await cancelActiveGatewayQr(admin, openPay, "order cancelled by customer");
    }

    return ok(c, { cancelled: true });
  });

  app.post("/:id/confirm-receipt", rateLimit("order.confirm", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const { error } = await sb.rpc("confirm_digital_receipt", { _order_id: id });
    if (error) return fail(c, "CONFIRM_RECEIPT_FAILED", error, 400);
    return ok(c, { confirmed: true });
  });

  app.post("/:id/refund", rateLimit("refund.request", 5, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, requestRefundSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const flags = await loadFeatureFlags(admin);
    if (!flags.refund) return fail(c, "FEATURE_DISABLED", "FEATURE_DISABLED", 403);

    const { error } = await sb.rpc("request_refund", {
      _order_id: id,
      _reason: body.data.reason,
    });
    if (error) return fail(c, "REFUND_REQUEST_FAILED", error, 400);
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
    if (error || !result) return fail(c, "DOWNLOAD_DENIED", error ?? "FORBIDDEN", 403);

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
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: result, error } = await sb.rpc("get_my_stock_code", {
      _entitlement_id: id,
    });

    // Paritas 1:1 dengan Web (`getMyStockCode`):
    // Jika produk berasal dari supplier/reseller LHIE, kredensial tersimpan terenkripsi di `lhie_private.jobs`.
    // Guard `REFUND_ACTIVE`, `REVOKED`, `EXPIRED`, `NOT_FOUND` sudah ditegakkan lebih dulu oleh `get_my_stock_code`.
    const errMsg = error?.message ?? "";
    if (
      admin &&
      (errMsg.includes("DELIVERY_NOT_READY") || errMsg.includes("INVALID_STATE"))
    ) {
      const { data: encrypted, error: lhieErr } = await admin.rpc("read_lhie_delivery", {
        _buyer_id: userId,
        _entitlement_id: id,
      });
      if (!lhieErr && typeof encrypted === "string" && encrypted.length > 0) {
        const decrypted = decryptSettingSecret(encrypted);
        if (decrypted) {
          c.header("Cache-Control", "private, no-store");
          return ok(c, { code: decrypted });
        }
        console.error("[mobile-api:orders] dekripsi kredensial LHIE gagal untuk entitlement:", id);
      }
    }

    if (error || !result) return fail(c, "CODE_UNAVAILABLE", error ?? "NOT_FOUND", 400);

    c.header("Cache-Control", "private, no-store");
    return ok(c, { code: String((result as { code: string }).code) });
  });

  return app;
}
