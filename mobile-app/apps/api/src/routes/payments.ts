import crypto from "node:crypto";
import { Hono } from "hono";
import {
  createManualTopupSchema,
  createQrisTopupSchema,
  prepareTopupProofSchema,
  safeExternalHref,
  startOrderQrisSchema,
  submitTopupProofSchema,
  uuidSchema,
  type PendingTopupDTO,
  type QrisInvoiceDTO,
  type TopupMethodDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

const PROOF_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const PAYABLE = new Set(["waiting_payment", "pending", "rejected"]);
const DP_COOLDOWN_MS = 30_000;
const dpStatusCooldown = new Map<string, number>();

function parseStoredQr(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === "object") return raw as Record<string, any>;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, any>) : null;
  } catch {
    return null;
  }
}

function toQrisDto(payment: any, qr: Record<string, any> | null): QrisInvoiceDTO {
  const amount = Number(payment.expected_amount ?? qr?.amount ?? 0);
  const fee = Number(qr?.fee ?? 0);
  const uniqueCode = Number(qr?.uniqueCode ?? 0);
  const total = Number(qr?.totalPayment ?? qr?.total ?? amount + fee + uniqueCode);
  return {
    paymentId: String(payment.id),
    paymentNumber: String(payment.payment_number ?? ""),
    provider: String(payment.provider ?? qr?.provider ?? "qris"),
    status: String(payment.status ?? "waiting_payment"),
    amount,
    fee,
    uniqueCode,
    total,
    qrImageUrl: safeExternalHref(qr?.qrImageUrl ?? qr?.qr_image ?? null),
    qrString: typeof qr?.qrString === "string" ? qr.qrString : null,
    payUrl: safeExternalHref(qr?.payUrl ?? payment.payment_url ?? null),
    expiredAt: (qr?.expiredAt as string | null) ?? (payment.expired_at as string | null) ?? null,
  };
}

function parseTopupMethods(raw: unknown): TopupMethodDTO[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }
  return arr
    .filter((m: any) => m && typeof m === "object" && m.is_active && m.for_topup)
    .map((m: any) => ({
      id: String(m.id ?? ""),
      name: String(m.name ?? m.label ?? "Transfer Manual"),
      type: String(m.type ?? "bank"),
      accountNumber: String(m.account_number ?? ""),
      accountName: String(m.account_name ?? ""),
      instructions: typeof m.instructions === "string" ? m.instructions : null,
    }))
    .filter((m) => Boolean(m.id));
}

async function createDigitalpediaDeposit(amount: number): Promise<{
  id: string;
  amount: number;
  fee: number;
  uniqueCode: number;
  totalPayment: number;
  qrImageUrl: string;
  expiredAt: string;
} | null> {
  const apiKey = (process.env.DIGITALPEDIA_API_KEY ?? "").trim();
  const baseUrl = (process.env.DIGITALPEDIA_BASE_URL ?? "https://pay.digitalpedia.id")
    .trim()
    .replace(/\/+$/, "");
  if (!apiKey || !baseUrl.startsWith("https://")) return null;

  const res = await fetch(`${baseUrl}/api/deposit/create`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({ amount }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as any;
  const dep = json?.deposit;
  if (!json?.success || !dep?.id) return null;

  const totalPayment = Number(dep.total_payment ?? dep.amount ?? amount);
  const fee = Number(dep.fee ?? 0);
  const uniqueCode = Math.max(0, totalPayment - amount - fee);
  return {
    id: String(dep.id),
    amount,
    fee,
    uniqueCode,
    totalPayment,
    qrImageUrl: String(dep.qr_image ?? ""),
    expiredAt: String(dep.expired_at ?? new Date(Date.now() + 15 * 60_000).toISOString()),
  };
}

export function paymentRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  /** Daftar metode pembayaran & top-up aktif dari system_settings. */
  app.get("/methods", async (c) => {
    const admin = c.get("supabaseFactory").admin();
    const reader = admin ?? c.get("sb");

    const { data } = await reader
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "custom_payment_methods",
        "qris_enabled",
        "sennpayy_enabled",
        "sennpayy_topup_enabled",
        "digitalpedia_enabled",
        "digitalpedia_topup_enabled",
      ]);

    const map = new Map<string, unknown>((data ?? []).map((r: any) => [String(r.key), r.value]));
    const bool = (k: string) => map.get(k) === true || map.get(k) === "true";

    return ok(c, {
      qris: bool("qris_enabled") || bool("digitalpedia_enabled") || bool("sennpayy_enabled"),
      digitalpedia: bool("digitalpedia_enabled") || Boolean(process.env.DIGITALPEDIA_API_KEY),
      digitalpediaTopup:
        bool("digitalpedia_topup_enabled") || Boolean(process.env.DIGITALPEDIA_API_KEY),
      sennpayy: bool("sennpayy_enabled"),
      sennpayyTopup: bool("sennpayy_topup_enabled"),
      manualTopupMethods: parseTopupMethods(map.get("custom_payment_methods")),
    });
  });

  /** Ambil tagihan pembayaran aktif milik pesanan. */
  app.get("/order/:orderId", async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data: payment, error } = await sb
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, payment_url, external_transaction_id, order_id",
      )
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !payment) return fail(c, "NOT_FOUND", "Tagihan pembayaran belum tersedia.", 404);
    return ok(c, toQrisDto(payment, parseStoredQr(payment.qr_reference)));
  });

  /** Buat atau ambil QRIS aktif untuk pesanan. */
  app.post("/order/:orderId/qris", rateLimit("qris.create", 10, 60_000), async (c) => {
    const orderId = c.req.param("orderId");
    if (!uuidSchema.safeParse(orderId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, startOrderQrisSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: payment, error } = await sb
      .from("payments")
      .select(
        "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, payment_url, external_transaction_id, order_id",
      )
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !payment) return fail(c, "NOT_FOUND", "Pembayaran tidak ditemukan.", 404);
    if (payment.status === "paid") return ok(c, toQrisDto(payment, parseStoredQr(payment.qr_reference)));
    if (!PAYABLE.has(String(payment.status))) {
      return fail(c, "INVALID_STATE", "Status pembayaran tidak mengizinkan QRIS.", 400);
    }

    const existing = parseStoredQr(payment.qr_reference);
    const amount = Number(payment.expected_amount ?? 0);
    if (
      !body.data.refresh &&
      payment.status !== "rejected" &&
      existing &&
      (existing.qrImageUrl || existing.qrString || existing.payUrl) &&
      existing.expiredAt &&
      new Date(existing.expiredAt).getTime() > Date.now() + 60_000
    ) {
      return ok(c, toQrisDto(payment, existing));
    }

    if (!Number.isSafeInteger(amount) || amount < 500 || amount > 1_000_000) {
      return fail(c, "INVALID_AMOUNT", "Nominal QRIS harus antara Rp 500 hingga Rp 1.000.000.", 400);
    }

    const dep = await createDigitalpediaDeposit(amount);
    if (!dep) {
      return fail(
        c,
        "QRIS_UNAVAILABLE",
        "Layanan QRIS sedang belum aktif di server API. Gunakan saldo MyPay atau coba lagi nanti.",
        503,
      );
    }

    const stored = {
      provider: "digitalpedia",
      depositId: dep.id,
      references: [...(Array.isArray(existing?.references) ? existing.references : []), dep.id],
      amount: dep.amount,
      fee: dep.fee,
      uniqueCode: dep.uniqueCode,
      totalPayment: dep.totalPayment,
      total: dep.totalPayment,
      payUrl: "",
      qrImageUrl: safeExternalHref(dep.qrImageUrl) ?? "",
      expiredAt: dep.expiredAt,
    };

    const writer = admin ?? sb;
    const { data: updated, error: updErr } = await writer
      .from("payments")
      .update({
        ...(payment.status === "rejected" ? { status: "waiting_payment" } : {}),
        provider: "digitalpedia",
        method: "qris",
        qr_reference: JSON.stringify(stored),
        external_transaction_id: dep.id,
      })
      .eq("id", payment.id)
      .eq("status", payment.status)
      .eq("expected_amount", payment.expected_amount)
      .select("id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, payment_url")
      .maybeSingle();

    if (updErr || !updated) {
      return fail(c, "CONFLICT", "Status pembayaran berubah. Muat ulang pesanan sebelum melanjutkan.", 409);
    }

    return ok(c, toQrisDto(updated, stored));
  });

  /** Cek status pembayaran QRIS (mematuhi cooldown 30 detik & settlement memakai expected_amount). */
  app.post("/:paymentId/check", rateLimit("qris.check", 15, 60_000), async (c) => {
    const paymentId = c.req.param("paymentId");
    if (!uuidSchema.safeParse(paymentId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: payment } = await sb
      .from("payments")
      .select("id, status, provider, expected_amount, qr_reference, external_transaction_id")
      .eq("id", paymentId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!payment) return fail(c, "NOT_FOUND", "Pembayaran tidak ditemukan.", 404);
    if (payment.status === "paid") return ok(c, { status: "paid", cooldownSecondsLeft: 0 });

    const stored = parseStoredQr(payment.qr_reference);
    const depositId = String(stored?.depositId ?? payment.external_transaction_id ?? "");
    const apiKey = (process.env.DIGITALPEDIA_API_KEY ?? "").trim();
    const baseUrl = (process.env.DIGITALPEDIA_BASE_URL ?? "https://pay.digitalpedia.id")
      .trim()
      .replace(/\/+$/, "");

    if (payment.provider !== "digitalpedia" || !depositId || !apiKey) {
      return ok(c, { status: String(payment.status), cooldownSecondsLeft: 0 });
    }

    const lastPoll = dpStatusCooldown.get(depositId) ?? 0;
    const elapsed = Date.now() - lastPoll;
    if (elapsed < DP_COOLDOWN_MS) {
      return ok(c, {
        status: "pending",
        cooldownSecondsLeft: Math.ceil((DP_COOLDOWN_MS - elapsed) / 1000),
      });
    }
    dpStatusCooldown.set(depositId, Date.now());

    try {
      const res = await fetch(`${baseUrl}/api/deposit/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify({ deposit_id: depositId }),
      });
      if (!res.ok) return ok(c, { status: "pending", cooldownSecondsLeft: 30 });
      const json = (await res.json()) as any;
      const remoteStatus = String(json?.status ?? "pending").toLowerCase();

      if (remoteStatus === "success" && admin && Number(stored?.amount) === Number(payment.expected_amount)) {
        // Invariant baseline: teruskan expected_amount (BUKAN total_payment) agar fee tidak dikreditkan sebagai overpay.
        await admin.rpc("settle_gateway_payment", {
          _payment_id: payment.id,
          _provider: "digitalpedia",
          _external_id: depositId,
          _paid_amount: Number(payment.expected_amount),
        });
        return ok(c, { status: "paid", cooldownSecondsLeft: 0 });
      }
      return ok(c, { status: remoteStatus, cooldownSecondsLeft: 30 });
    } catch {
      return ok(c, { status: "pending", cooldownSecondsLeft: 30 });
    }
  });

  /** Ambil top-up MyPay yang masih menunggu pembayaran. */
  app.get("/topup/pending", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data } = await sb
      .from("credit_topups")
      .select("id, topup_number, provider, amount, status, expires_at, method_snapshot, proof_submitted_at, qr_reference")
      .eq("user_id", userId)
      .eq("status", "waiting_payment")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!data) return ok(c, null as PendingTopupDTO | null);
    const qr = parseStoredQr(data.qr_reference);
    const m = data.method_snapshot as any;

    const dto: PendingTopupDTO = {
      id: String(data.id),
      topupNumber: String(data.topup_number),
      provider: String(data.provider ?? "manual"),
      amount: Number(data.amount ?? 0),
      status: String(data.status),
      expiresAt: (data.expires_at as string | null) ?? null,
      proofSubmitted: Boolean(data.proof_submitted_at),
      method: m
        ? {
            id: String(m.id ?? ""),
            name: String(m.name ?? m.label ?? "Transfer Manual"),
            type: String(m.type ?? "bank"),
            accountNumber: String(m.account_number ?? ""),
            accountName: String(m.account_name ?? ""),
            instructions: typeof m.instructions === "string" ? m.instructions : null,
          }
        : null,
      qris: qr
        ? {
            qrImageUrl: safeExternalHref(qr.qrImageUrl ?? null),
            payUrl: safeExternalHref(qr.payUrl ?? null),
            total: Number(qr.totalPayment ?? qr.total ?? data.amount),
            fee: Number(qr.fee ?? 0),
          }
        : null,
    };

    return ok(c, dto);
  });

  /** Buat permintaan Top-Up MyPay manual (10rb - 1jt) via RPC `create_credit_topup`. */
  app.post("/topup/manual", rateLimit("topup.create", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, createManualTopupSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");
    const reader = admin ?? sb;

    const { data: settings } = await reader
      .from("system_settings")
      .select("key, value")
      .in("key", ["custom_payment_methods", "topup_manual_deadline_hours"]);
    const map = new Map<string, unknown>((settings ?? []).map((r: any) => [String(r.key), r.value]));
    const methods = parseTopupMethods(map.get("custom_payment_methods"));
    const method = methods.find((m) => m.id === body.data.methodId);
    if (!method) return fail(c, "METHOD_UNAVAILABLE", "Metode pembayaran tidak tersedia.", 400);

    const deadlineHours = Math.min(72, Math.max(1, Number(map.get("topup_manual_deadline_hours") ?? 24)));
    const { data: topup, error } = await sb.rpc("create_credit_topup", {
      _amount: body.data.amount,
    });
    if (error || !topup) return fail(c, "TOPUP_CREATE_FAILED", error?.message ?? "Isi saldo gagal dibuat.", 400);

    const expiresAt = new Date(Date.now() + deadlineHours * 3_600_000).toISOString();
    const writer = admin ?? sb;
    const { error: updErr } = await writer
      .from("credit_topups")
      .update({
        provider: "manual",
        method_snapshot: {
          id: method.id,
          name: method.name,
          type: method.type,
          account_number: method.accountNumber,
          account_name: method.accountName,
          instructions: method.instructions,
        },
        expires_at: expiresAt,
      })
      .eq("id", topup.id)
      .eq("user_id", userId)
      .eq("status", "waiting_payment");

    if (updErr) {
      await writer.from("credit_topups").update({ status: "cancelled" }).eq("id", topup.id);
      return fail(c, "TOPUP_PREPARE_FAILED", "Isi saldo gagal disiapkan. Coba lagi.", 500);
    }

    return ok(
      c,
      {
        id: String(topup.id),
        topupNumber: String(topup.topup_number),
        provider: "manual",
        amount: body.data.amount,
        status: "waiting_payment",
        expiresAt,
        proofSubmitted: false,
        method,
        qris: null,
      } satisfies PendingTopupDTO,
      undefined,
      201,
    );
  });

  /** Buat Top-Up MyPay QRIS instan via `create_credit_topup` + DigitalPedia H2H. */
  app.post("/topup/qris", rateLimit("topup.create", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, createQrisTopupSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: topup, error } = await sb.rpc("create_credit_topup", {
      _amount: body.data.amount,
    });
    if (error || !topup) return fail(c, "TOPUP_CREATE_FAILED", error?.message ?? "Isi saldo gagal dibuat.", 400);

    const dep = await createDigitalpediaDeposit(body.data.amount);
    if (!dep) {
      const writer = admin ?? sb;
      await writer.from("credit_topups").update({ status: "cancelled" }).eq("id", topup.id);
      return fail(c, "QRIS_UNAVAILABLE", "QRIS isi saldo sedang tidak aktif. Gunakan transfer manual.", 503);
    }

    const stored = {
      provider: "digitalpedia",
      depositId: dep.id,
      amount: dep.amount,
      fee: dep.fee,
      uniqueCode: dep.uniqueCode,
      totalPayment: dep.totalPayment,
      qrImageUrl: safeExternalHref(dep.qrImageUrl) ?? "",
      expiredAt: dep.expiredAt,
    };

    const writer = admin ?? sb;
    await writer
      .from("credit_topups")
      .update({
        provider: "digitalpedia",
        qr_reference: JSON.stringify(stored),
        expires_at: dep.expiredAt,
      })
      .eq("id", topup.id)
      .eq("user_id", userId);

    return ok(
      c,
      {
        id: String(topup.id),
        topupNumber: String(topup.topup_number),
        provider: "digitalpedia",
        amount: body.data.amount,
        status: "waiting_payment",
        expiresAt: dep.expiredAt,
        proofSubmitted: false,
        method: null,
        qris: {
          qrImageUrl: stored.qrImageUrl || null,
          payUrl: null,
          total: dep.totalPayment,
          fee: dep.fee,
        },
      } satisfies PendingTopupDTO,
      undefined,
      201,
    );
  });

  /** Siapkan signed upload URL untuk bukti transfer top-up di bucket `payment-proofs`. */
  app.post("/topup/:id/proof/prepare", rateLimit("payment.proof", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, prepareTopupProofSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const { data: topup } = await sb
      .from("credit_topups")
      .select("id, status, provider, expires_at, proof_submitted_at")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!topup || topup.provider !== "manual" || topup.status !== "waiting_payment") {
      return fail(c, "INVALID_STATE", "Isi saldo tidak menerima bukti transfer.", 400);
    }
    if (topup.proof_submitted_at) {
      return fail(c, "ALREADY_SUBMITTED", "Bukti transfer sudah dikirim dan menunggu verifikasi.", 400);
    }

    const ext = PROOF_EXT[body.data.mimeType];
    const path = `${userId}/topup-${topup.id}/${crypto.randomUUID()}.${ext}`;
    const signer = admin ?? sb;
    const { data: signed, error } = await signer.storage
      .from("payment-proofs")
      .createSignedUploadUrl(path);

    if (error || !signed) {
      return fail(c, "UPLOAD_PREPARE_FAILED", "Gagal menyiapkan unggahan bukti.", 500);
    }

    return ok(c, {
      bucket: "payment-proofs",
      path,
      token: String(signed.token),
      signedUrl: (signed as any).signedUrl ? String((signed as any).signedUrl) : null,
    });
  });

  /** Kirim bukti transfer top-up manual (validasi ketat prefix pemilik, tanpa traversal). */
  app.post("/topup/:id/proof/submit", rateLimit("payment.proof", 10, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, submitTopupProofSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");

    if (
      !body.data.filePath.startsWith(`${userId}/topup-${id}/`) ||
      body.data.filePath.includes("..") ||
      body.data.filePath.includes("\\")
    ) {
      return fail(c, "INVALID_PATH", "Berkas bukti tidak valid.", 400);
    }

    const { error } = await sb.rpc("submit_manual_topup_proof", {
      _topup_id: id,
      _file_path: body.data.filePath,
      _sender_name: body.data.senderName,
    });
    if (error) return fail(c, "PROOF_SUBMIT_FAILED", error.message, 400);
    return ok(c, { submitted: true });
  });

  return app;
}
