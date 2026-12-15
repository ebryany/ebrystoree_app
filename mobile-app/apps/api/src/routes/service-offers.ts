import { Hono } from "hono";
import {
  createServiceBriefMobileSchema,
  respondServiceOfferMobileSchema,
  sendServiceOfferMobileSchema,
  uuidSchema,
  type OrderPaymentStageMobileDTO,
  type ServiceOfferMobileDTO,
} from "@ebrystore/shared";

import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

const OFFER_SELECT =
  "id, offer_number, provider_type, store_id, buyer_id, title, category_slug, brief_description, requested_deadline_at, budget_estimate, quoted_total, payment_scheme, dp_percent, dp_amount, final_amount, estimated_days, revision_limit, offer_note, status, reject_reason, order_id, created_at, stores(name)";

function normalizeOffer(row: any): ServiceOfferMobileDTO {
  return {
    id: String(row.id),
    offerNumber: String(row.offer_number),
    providerType: row.provider_type === "seller" ? "seller" : "platform",
    storeId: row.store_id ? String(row.store_id) : null,
    storeName: row.stores?.name ? String(row.stores.name) : null,
    buyerId: String(row.buyer_id),
    title: String(row.title),
    categorySlug: String(row.category_slug ?? "umum"),
    briefDescription: String(row.brief_description ?? ""),
    requestedDeadlineAt: row.requested_deadline_at ? String(row.requested_deadline_at) : null,
    budgetEstimate: row.budget_estimate != null ? Number(row.budget_estimate) : null,
    quotedTotal: row.quoted_total != null ? Number(row.quoted_total) : null,
    paymentScheme:
      row.payment_scheme === "full" || row.payment_scheme === "custom_dp"
        ? row.payment_scheme
        : "dp_50_50",
    dpPercent: Number(row.dp_percent ?? 50),
    dpAmount: row.dp_amount != null ? Number(row.dp_amount) : null,
    finalAmount: row.final_amount != null ? Number(row.final_amount) : null,
    estimatedDays: row.estimated_days != null ? Number(row.estimated_days) : null,
    revisionLimit: Number(row.revision_limit ?? 2),
    offerNote: row.offer_note ? String(row.offer_note) : null,
    status: (row.status as ServiceOfferMobileDTO["status"]) ?? "brief_submitted",
    rejectReason: row.reject_reason ? String(row.reject_reason) : null,
    orderId: row.order_id ? String(row.order_id) : null,
    createdAt: String(row.created_at),
  };
}

function mapOfferRpcError(raw: string): string {
  if (/SELF_PURCHASE_DENIED/i.test(raw)) {
    return "Kamu tidak dapat memesan atau menawar jasa dari toko milik sendiri.";
  }
  if (/OFFER_EXPIRED/i.test(raw)) {
    return "Penawaran ini sudah kedaluwarsa. Minta penyedia mengirim penawaran baru.";
  }
  if (/FORBIDDEN/i.test(raw)) return "Tidak berhak memproses penawaran ini.";
  if (/PRIOR_STAGE_UNPAID/i.test(raw)) return "Selesaikan pembayaran DP terlebih dahulu.";
  if (/does not exist|could not find the function/i.test(raw)) {
    return "Fitur penawaran jasa & DP 50% menunggu aktivasi migrasi database.";
  }
  return "Permintaan penawaran jasa belum dapat diproses. Coba lagi.";
}

export function serviceOfferRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const role = c.req.query("role") === "seller" ? "seller" : "buyer";

    if (role === "seller") {
      const storeRes = await sb.rpc("my_store_id");
      const storeId = (storeRes.data as string | null) ?? null;
      if (!storeId) return ok(c, [] as ServiceOfferMobileDTO[]);
      const { data, error } = await sb
        .from("service_offers")
        .select(OFFER_SELECT)
        .eq("store_id", storeId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return ok(c, [] as ServiceOfferMobileDTO[]);
      return ok(c, (data ?? []).map(normalizeOffer));
    }

    const { data, error } = await sb
      .from("service_offers")
      .select(OFFER_SELECT)
      .eq("buyer_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) return ok(c, [] as ServiceOfferMobileDTO[]);
    return ok(c, (data ?? []).map(normalizeOffer));
  });

  app.post("/brief", rateLimit("service_offer.brief", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createServiceBriefMobileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data, error } = await sb.rpc("create_service_brief", {
      _provider_type: body.data.providerType,
      _title: body.data.title,
      _category_slug: body.data.categorySlug,
      _brief_description: body.data.briefDescription,
      _store_id: body.data.storeId ?? null,
      _service_id: body.data.serviceId ?? null,
      _marketplace_service_id: body.data.marketplaceServiceId ?? null,
      _inquiry_id: body.data.inquiryId ?? null,
      _requested_deadline_at: body.data.requestedDeadlineAt ?? null,
      _budget_estimate: body.data.budgetEstimate ?? null,
      _brief_attachments: [],
    });

    if (error || !data) {
      return fail(c, "BRIEF_CREATE_FAILED", mapOfferRpcError(error?.message ?? ""), 400);
    }
    return ok(
      c,
      {
        id: String((data as any).id),
        offerNumber: String((data as any).offer_number),
        status: String((data as any).status ?? "brief_submitted"),
      },
      undefined,
      201,
    );
  });

  app.post("/:id/quote", rateLimit("service_offer.quote", 20, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, sendServiceOfferMobileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data, error } = await sb.rpc("send_service_offer", {
      _offer_id: id,
      _quoted_total: body.data.quotedTotal,
      _payment_scheme: body.data.paymentScheme,
      _dp_percent: body.data.dpPercent,
      _estimated_days: body.data.estimatedDays,
      _revision_limit: body.data.revisionLimit,
      _agreement: body.data.scope ? { scope: body.data.scope } : {},
      _offer_note: body.data.offerNote ?? null,
      _expires_hours: body.data.expiresHours,
    });

    if (error || !data) {
      return fail(c, "OFFER_QUOTE_FAILED", mapOfferRpcError(error?.message ?? ""), 400);
    }
    return ok(c, data);
  });

  app.post("/:id/respond", rateLimit("service_offer.respond", 20, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, respondServiceOfferMobileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data, error } = await sb.rpc("respond_service_offer", {
      _offer_id: id,
      _accept: body.data.accept,
      _reject_reason: body.data.rejectReason ?? null,
      _idempotency_key: body.data.idempotencyKey ?? null,
    });

    if (error || !data) {
      return fail(c, "OFFER_RESPOND_FAILED", mapOfferRpcError(error?.message ?? ""), 400);
    }
    const row = data as Record<string, any>;
    return ok(c, {
      accepted: Boolean(row.accepted),
      orderId: row.order_id ? String(row.order_id) : null,
      orderNumber: row.order_number ? String(row.order_number) : null,
      paymentId: row.payment_id ? String(row.payment_id) : null,
      stageId: row.stage_id ? String(row.stage_id) : null,
      payableAmount: row.payable_amount != null ? Number(row.payable_amount) : null,
    });
  });

  app.get("/order/:orderId/stages", async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { data, error } = await sb
      .from("order_payment_stages")
      .select("id, order_id, stage_no, stage_code, title, amount, credit_used, amount_due, status, payment_id, paid_at")
      .eq("order_id", orderId)
      .order("stage_no", { ascending: true });

    if (error || !Array.isArray(data)) return ok(c, [] as OrderPaymentStageMobileDTO[]);
    const stages: OrderPaymentStageMobileDTO[] = data.map((r: any) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      stageNo: Number(r.stage_no),
      stageCode: r.stage_code,
      title: String(r.title),
      amount: Number(r.amount),
      creditUsed: Number(r.credit_used ?? 0),
      amountDue: Number(r.amount_due ?? 0),
      status: r.status,
      paymentId: r.payment_id ? String(r.payment_id) : null,
      paidAt: r.paid_at ? String(r.paid_at) : null,
    }));
    return ok(c, stages);
  });

  app.post("/order/:orderId/unlock-final", rateLimit("service_offer.unlock", 15, 60_000), async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { data, error } = await sb.rpc("approve_service_preview_and_unlock_final", {
      _order_id: orderId,
    });
    if (error || !data) {
      return fail(c, "UNLOCK_FINAL_FAILED", mapOfferRpcError(error?.message ?? ""), 400);
    }
    const row = data as Record<string, any>;
    return ok(c, {
      stageId: row.stage_id ? String(row.stage_id) : null,
      paymentId: row.payment_id ? String(row.payment_id) : null,
      amountDue: row.amount_due != null ? Number(row.amount_due) : 0,
    });
  });

  return app;
}
