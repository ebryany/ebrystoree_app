import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";

type Ctx = { supabase: any; userId: string };

export type ServiceOfferStatus =
  | "brief_submitted"
  | "offer_sent"
  | "offer_rejected"
  | "accepted"
  | "expired"
  | "cancelled";

export type ServiceOfferPaymentScheme = "full" | "dp_50_50" | "custom_dp";

export type ServiceOfferDTO = {
  id: string;
  offer_number: string;
  provider_type: "platform" | "seller";
  store_id: string | null;
  store_name?: string | null;
  buyer_id: string;
  service_id: string | null;
  marketplace_service_id: string | null;
  inquiry_id: string | null;
  title: string;
  category_slug: string;
  brief_description: string;
  requested_deadline_at: string | null;
  budget_estimate: number | null;
  quoted_total: number | null;
  payment_scheme: ServiceOfferPaymentScheme;
  dp_percent: number;
  dp_amount: number | null;
  final_amount: number | null;
  estimated_days: number | null;
  revision_limit: number;
  agreement: Record<string, string | number | boolean | null>;
  offer_note: string | null;
  quoted_at: string | null;
  offer_expires_at: string | null;
  status: ServiceOfferStatus;
  reject_reason: string | null;
  order_id: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderPaymentStageDTO = {
  id: string;
  order_id: string;
  stage_no: number;
  stage_code: "full" | "dp" | "milestone" | "final";
  title: string;
  amount: number;
  credit_used: number;
  amount_due: number;
  status: "locked" | "payable" | "paid" | "refunded" | "cancelled";
  payment_id: string | null;
  paid_at: string | null;
  due_at: string | null;
};

export const BANTUAN_TUGAS_CATEGORIES = [
  {
    slug: "proposal",
    label: "Pembuatan Proposal",
    summary: "Proposal penelitian, bisnis, kegiatan, hingga rancangan proyek.",
    defaultDays: 3,
  },
  {
    slug: "makalah",
    label: "Makalah & Karya Tulis",
    summary: "Makalah kuliah, laporan praktikum, jurnal, dan sitasi rapi.",
    defaultDays: 2,
  },
  {
    slug: "website",
    label: "Project Website",
    summary: "Landing page, sistem informasi, toko online, hingga web app full-stack.",
    defaultDays: 7,
  },
  {
    slug: "android",
    label: "Aplikasi Android",
    summary: "Aplikasi mobile Android / React Native / Flutter siap bangun.",
    defaultDays: 10,
  },
  {
    slug: "aplikasi",
    label: "Pembuatan Aplikasi & Sistem",
    summary: "Backend API, integrasi database, dashboard admin, dan deployment.",
    defaultDays: 7,
  },
] as const;

function mapOfferError(message: string): string {
  if (/SELF_PURCHASE_DENIED/i.test(message)) {
    return "Kamu tidak dapat memesan atau menawar jasa dari toko milik sendiri.";
  }
  if (/OFFER_EXPIRED/i.test(message)) {
    return "Penawaran ini sudah kedaluwarsa. Minta penyedia mengirim penawaran baru.";
  }
  if (/STORE_NOT_FOUND/i.test(message)) {
    return "Toko tidak ditemukan atau sedang tidak aktif.";
  }
  if (/FORBIDDEN/i.test(message)) {
    return "Kamu tidak memiliki izin untuk memproses penawaran ini.";
  }
  if (/PRIOR_STAGE_UNPAID/i.test(message)) {
    return "Selesaikan pembayaran DP terlebih dahulu sebelum membuka pelunasan.";
  }
  if (/UNPAID_STAGES_EXIST/i.test(message)) {
    return "Masih ada termin pembayaran yang belum lunas.";
  }
  if (/relation .* does not exist|could not find the function/i.test(message)) {
    return "Fitur penawaran jasa & DP 50% menunggu aktivasi migrasi database.";
  }
  return "Aksi penawaran jasa belum dapat diproses. Coba lagi.";
}

const OFFER_SELECT =
  "id, offer_number, provider_type, store_id, buyer_id, service_id, marketplace_service_id, inquiry_id, title, category_slug, brief_description, requested_deadline_at, budget_estimate, quoted_total, payment_scheme, dp_percent, dp_amount, final_amount, estimated_days, revision_limit, agreement, offer_note, quoted_at, offer_expires_at, status, reject_reason, order_id, created_at, updated_at, stores(name)";

function normalizeOfferRow(row: any): ServiceOfferDTO {
  return {
    id: String(row.id),
    offer_number: String(row.offer_number),
    provider_type: row.provider_type === "seller" ? "seller" : "platform",
    store_id: row.store_id ? String(row.store_id) : null,
    store_name: row.stores?.name ? String(row.stores.name) : null,
    buyer_id: String(row.buyer_id),
    service_id: row.service_id ? String(row.service_id) : null,
    marketplace_service_id: row.marketplace_service_id ? String(row.marketplace_service_id) : null,
    inquiry_id: row.inquiry_id ? String(row.inquiry_id) : null,
    title: String(row.title),
    category_slug: String(row.category_slug ?? "umum"),
    brief_description: String(row.brief_description ?? ""),
    requested_deadline_at: row.requested_deadline_at ? String(row.requested_deadline_at) : null,
    budget_estimate: row.budget_estimate != null ? Number(row.budget_estimate) : null,
    quoted_total: row.quoted_total != null ? Number(row.quoted_total) : null,
    payment_scheme:
      row.payment_scheme === "full" || row.payment_scheme === "custom_dp"
        ? row.payment_scheme
        : "dp_50_50",
    dp_percent: Number(row.dp_percent ?? 50),
    dp_amount: row.dp_amount != null ? Number(row.dp_amount) : null,
    final_amount: row.final_amount != null ? Number(row.final_amount) : null,
    estimated_days: row.estimated_days != null ? Number(row.estimated_days) : null,
    revision_limit: Number(row.revision_limit ?? 2),
    agreement: Object.fromEntries(
      Object.entries(
        row.agreement && typeof row.agreement === "object" ? row.agreement : {},
      ).map(([k, v]) => [
        k,
        typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null
          ? v
          : String(v),
      ]),
    ),
    offer_note: row.offer_note ? String(row.offer_note) : null,
    quoted_at: row.quoted_at ? String(row.quoted_at) : null,
    offer_expires_at: row.offer_expires_at ? String(row.offer_expires_at) : null,
    status: (row.status as ServiceOfferStatus) ?? "brief_submitted",
    reject_reason: row.reject_reason ? String(row.reject_reason) : null,
    order_id: row.order_id ? String(row.order_id) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export const createServiceBrief = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        providerType: z.enum(["platform", "seller"]),
        title: z.string().trim().min(3, "Judul minimal 3 karakter.").max(160),
        categorySlug: z.string().trim().min(2).max(60).default("umum"),
        briefDescription: z
          .string()
          .trim()
          .min(10, "Jelaskan kebutuhan minimal 10 karakter.")
          .max(5000),
        storeId: z.string().uuid().optional().nullable(),
        serviceId: z.string().uuid().optional().nullable(),
        marketplaceServiceId: z.string().uuid().optional().nullable(),
        inquiryId: z.string().uuid().optional().nullable(),
        requestedDeadlineAt: z.string().datetime().optional().nullable(),
        budgetEstimate: z.number().int().min(10_000).max(500_000_000).optional().nullable(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "po.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: res, error } = await supabase.rpc("create_service_brief", {
      _provider_type: data.providerType,
      _title: data.title,
      _category_slug: data.categorySlug,
      _brief_description: data.briefDescription,
      _store_id: data.storeId ?? null,
      _service_id: data.serviceId ?? null,
      _marketplace_service_id: data.marketplaceServiceId ?? null,
      _inquiry_id: data.inquiryId ?? null,
      _requested_deadline_at: data.requestedDeadlineAt ?? null,
      _budget_estimate: data.budgetEstimate ?? null,
      _brief_attachments: [],
    });

    if (error || !res) {
      return { ok: false as const, error: mapOfferError(error?.message ?? "") };
    }
    return {
      ok: true as const,
      id: String(res.id),
      offerNumber: String(res.offer_number),
    };
  });

export const listMyServiceOffers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ items: ServiceOfferDTO[]; migrationPending: boolean }> => {
    const { supabase, userId } = context as Ctx;
    const { data, error } = await supabase
      .from("service_offers")
      .select(OFFER_SELECT)
      .eq("buyer_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return { items: [], migrationPending: /does not exist/i.test(error.message) };
    }
    return {
      items: (data ?? []).map(normalizeOfferRow),
      migrationPending: false,
    };
  });

export const listSellerServiceOffers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ items: ServiceOfferDTO[]; migrationPending: boolean }> => {
    const { supabase } = context as Ctx;
    const { data: storeId } = await supabase.rpc("my_store_id");
    if (!storeId) return { items: [], migrationPending: false };

    const { data, error } = await supabase
      .from("service_offers")
      .select(OFFER_SELECT)
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return { items: [], migrationPending: /does not exist/i.test(error.message) };
    }
    return {
      items: (data ?? []).map(normalizeOfferRow),
      migrationPending: false,
    };
  });

export const sendServiceOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        offerId: z.string().uuid(),
        quotedTotal: z.number().int().min(10_000).max(500_000_000),
        paymentScheme: z.enum(["full", "dp_50_50", "custom_dp"]).default("dp_50_50"),
        dpPercent: z.number().int().min(10).max(100).default(50),
        estimatedDays: z.number().int().min(1).max(180).default(3),
        revisionLimit: z.number().int().min(0).max(20).default(2),
        scope: z.string().trim().min(5).max(3000).optional(),
        deliverable: z.string().trim().min(3).max(1500).optional(),
        offerNote: z.string().trim().max(1500).optional(),
        expiresHours: z.number().int().min(6).max(336).default(72),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context as Ctx;
    const agreement: Record<string, string> = {};
    if (data.scope) agreement.scope = data.scope;
    if (data.deliverable) agreement.deliverable = data.deliverable;

    const { data: res, error } = await supabase.rpc("send_service_offer", {
      _offer_id: data.offerId,
      _quoted_total: data.quotedTotal,
      _payment_scheme: data.paymentScheme,
      _dp_percent: data.dpPercent,
      _estimated_days: data.estimatedDays,
      _revision_limit: data.revisionLimit,
      _agreement: agreement,
      _offer_note: data.offerNote ?? null,
      _expires_hours: data.expiresHours,
    });

    if (error || !res) {
      return { ok: false as const, error: mapOfferError(error?.message ?? "") };
    }
    return {
      ok: true as const,
      offer: {
        id: String((res as any).id ?? data.offerId),
        offerNumber: String((res as any).offer_number ?? ""),
        status: String((res as any).status ?? "offer_sent"),
        quotedTotal: Number((res as any).quoted_total ?? data.quotedTotal),
        dpPercent: Number((res as any).dp_percent ?? data.dpPercent),
        dpAmount: Number((res as any).dp_amount ?? 0),
        finalAmount: Number((res as any).final_amount ?? 0),
      },
    };
  });

export const respondServiceOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        offerId: z.string().uuid(),
        accept: z.boolean(),
        rejectReason: z.string().trim().max(500).optional(),
        idempotencyKey: z.string().trim().min(8).max(80).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context as Ctx;
    const { data: res, error } = await supabase.rpc("respond_service_offer", {
      _offer_id: data.offerId,
      _accept: data.accept,
      _reject_reason: data.rejectReason ?? null,
      _idempotency_key: data.idempotencyKey ?? null,
    });

    if (error || !res) {
      return { ok: false as const, error: mapOfferError(error?.message ?? "") };
    }
    return {
      ok: true as const,
      accepted: Boolean(res.accepted),
      orderId: res.order_id ? String(res.order_id) : null,
      orderNumber: res.order_number ? String(res.order_number) : null,
      paymentId: res.payment_id ? String(res.payment_id) : null,
      stageId: res.stage_id ? String(res.stage_id) : null,
      payableAmount: res.payable_amount != null ? Number(res.payable_amount) : null,
    };
  });

export const getOrderPaymentStages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ orderId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { supabase } = context as Ctx;
    const { data: rows, error } = await supabase
      .from("order_payment_stages")
      .select(
        "id, order_id, stage_no, stage_code, title, amount, credit_used, amount_due, status, payment_id, paid_at, due_at",
      )
      .eq("order_id", data.orderId)
      .order("stage_no", { ascending: true });

    if (error || !Array.isArray(rows)) {
      return { stages: [] as OrderPaymentStageDTO[] };
    }

    return {
      stages: rows.map((r: any) => ({
        id: String(r.id),
        order_id: String(r.order_id),
        stage_no: Number(r.stage_no),
        stage_code: r.stage_code as OrderPaymentStageDTO["stage_code"],
        title: String(r.title),
        amount: Number(r.amount),
        credit_used: Number(r.credit_used ?? 0),
        amount_due: Number(r.amount_due ?? 0),
        status: r.status as OrderPaymentStageDTO["status"],
        payment_id: r.payment_id ? String(r.payment_id) : null,
        paid_at: r.paid_at ? String(r.paid_at) : null,
        due_at: r.due_at ? String(r.due_at) : null,
      })),
    };
  });

export const approveServicePreviewAndUnlockFinal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ orderId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { supabase } = context as Ctx;
    const { data: res, error } = await supabase.rpc(
      "approve_service_preview_and_unlock_final",
      { _order_id: data.orderId },
    );

    if (error || !res) {
      return { ok: false as const, error: mapOfferError(error?.message ?? "") };
    }
    return {
      ok: true as const,
      stageId: res.stage_id ? String(res.stage_id) : null,
      paymentId: res.payment_id ? String(res.payment_id) : null,
      amountDue: res.amount_due != null ? Number(res.amount_due) : 0,
    };
  });

export const applyCreditToOrderStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        stageId: z.string().uuid(),
        maxCredit: z.number().int().min(1).max(500_000_000).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context as Ctx;
    const { data: res, error } = await supabase.rpc("apply_credit_to_order_stage", {
      _order_id: data.orderId,
      _stage_id: data.stageId,
      _max_credit: data.maxCredit ?? null,
    });

    if (error || !res) {
      return { ok: false as const, error: mapOfferError(error?.message ?? "") };
    }
    return {
      ok: true as const,
      creditUsed: Number(res.credit_used ?? 0),
      amountDue: Number(res.amount_due ?? 0),
      settled: Boolean(res.settled),
    };
  });
