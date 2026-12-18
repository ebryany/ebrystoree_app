import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";
import { safeExternalHref } from "./utils";

function sanitizeProviderPayUrl(raw: string | null | undefined): string {
  const safe = safeExternalHref(raw);
  if (!safe) return "";
  if (process.env.NODE_ENV === "production" && !safe.startsWith("https://")) return "";
  return safe;
}

type Ctx = { supabase: any; userId: string };

const MIN_AMOUNT = 10_000;
const MAX_AMOUNT = 1_000_000;

export type CreditTopupQris = {
  payUrl: string;
  amount: number;
  fee: number;
  total: number;
  expiredAt: string;
  qrString?: string;
  qrImageUrl?: string;
  uniqueCode?: number;
  isSandbox?: boolean;
  provider?: "shopeepay_qris" | "sumopod" | "sennpayy" | "digitalpedia";
};

type StoredTopupQris = CreditTopupQris & { providerPaymentId: string };

/**
 * Buat permintaan isi saldo via QRIS otomatis (DigitalPedia, SennPayy, atau SumoPod).
 *
 * Alur: RPC create_credit_topup (nominal server-authoritative, batas 10rb-1jt)
 * -> buat QRIS/invoice ke provider -> simpan qr_reference via RPC service-role
 * attach_credit_topup_qris.
 */
export const createCreditTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        amount: z.number().int().min(MIN_AMOUNT).max(MAX_AMOUNT),
        provider: z.enum(["shopeepay_qris", "sumopod", "sennpayy", "digitalpedia"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const limited = await enforceRateLimit(context.userId, "topup.create");
    if (limited) return { ok: false as const, error: limited.error };

    const { loadPaymentMethods } = await import("./transaction.server");
    const { buildTopupFailoverOrder, recordGatewayOutcome } = await import(
      "./payment-gateway-health.server"
    );
    const methods = await loadPaymentMethods();
    const failoverOrder = buildTopupFailoverOrder({
      requested: data.provider,
      enabled: {
        shopeepayQris: Boolean(methods.shopeepayQrisTopup),
        digitalpedia: Boolean(methods.digitalpediaTopup),
        sennpayy: Boolean(methods.sennpayyTopup),
        sumopod: Boolean(methods.qris),
      },
      amount: data.amount,
      shopeepayQrisMaxAmount: methods.shopeepayQrisMaxAmount,
    });
    if (failoverOrder.length === 0) {
      return {
        ok: false as const,
        error: "Pembayaran isi saldo QRIS sedang tidak aktif. Pilih metode transfer manual.",
      };
    }

    const { data: topup, error: topupErr } = await (context as Ctx).supabase.rpc(
      "create_credit_topup",
      { _amount: data.amount },
    );
    if (topupErr || !topup) {
      const msg = topupErr?.message ?? "";
      if (msg.includes("AMOUNT_TOO_SMALL"))
        return { ok: false as const, error: "Minimal isi saldo Rp10.000." };
      if (msg.includes("AMOUNT_TOO_LARGE"))
        return { ok: false as const, error: "Maksimal isi saldo Rp1.000.000." };
      return { ok: false as const, error: "Isi saldo tidak dapat dibuat. Coba lagi." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let lastError = "QRIS sedang tidak dapat dibuat. Coba lagi sebentar lagi.";

    for (const provider of failoverOrder) {
      if (provider === "shopeepay_qris") {
        const sq = await import("./shopeepay-qris.server");
        const cfg = await sq.loadShopeepayQrisConfig();
        if (!cfg || !cfg.enabled || !cfg.topupEnabled) {
          lastError = "Pembayaran isi saldo ShopeePay QRIS sedang tidak aktif.";
          continue;
        }
        const issued = await sq.issueShopeepayQrisPayment({
          cfg,
          targetType: "credit_topup",
          targetId: String(topup.id),
          baseAmount: data.amount,
          ttlSeconds: Math.min(cfg.expiryMinutes * 60, 3600),
          verifyTokenBeforeIssue: true,
        });
        if (!issued.ok) {
          lastError = issued.message;
          continue;
        }

        const stored = issued.stored;
        const { error: attachError } = await supabaseAdmin.rpc("attach_credit_topup_qris", {
          _topup_id: topup.id,
          _provider: "shopeepay_qris",
          _provider_payment_id: stored.reservationId,
          _payment_url: "",
          _qr_reference: JSON.stringify(stored),
        });
        if (attachError) {
          console.error("[topup] attach shopeepay_qris gagal:", attachError.message);
          await sq.cancelShopeepayQrisReservation("credit_topup", String(topup.id));
          return { ok: false as const, error: "QRIS dibuat namun gagal disimpan. Coba lagi." };
        }

        const clientQris: CreditTopupQris = {
          payUrl: "",
          amount: stored.amount,
          fee: 0,
          total: stored.totalPayment,
          expiredAt: stored.expiredAt,
          qrString: stored.qrString,
          uniqueCode: stored.uniqueCode,
          provider: "shopeepay_qris",
        };
        return {
          ok: true as const,
          topupNumber: String(topup.topup_number),
          topupId: String(topup.id),
          qris: clientQris,
          error: null,
        };
      }

      if (provider === "digitalpedia") {
        const dp = await import("./digitalpedia.server");
        const cfg = await dp.loadDigitalpediaConfig();
        if (!cfg) {
          lastError = "Pembayaran isi saldo DigitalPedia belum dikonfigurasi.";
          continue;
        }
        const t0 = Date.now();
        const created = await dp.createDigitalpediaDeposit(cfg, data.amount);
        recordGatewayOutcome(
          "digitalpedia",
          created.ok,
          Date.now() - t0,
          created.ok ? null : created.message,
        );
        if (!created.ok) {
          lastError = created.message;
          continue;
        }

        const dep = created.deposit;
        const safeQrUrl = sanitizeProviderPayUrl(dep.qrImageUrl);
        const stored: import("./digitalpedia.server").DigitalpediaStoredPayment = {
          provider: "digitalpedia",
          depositId: dep.id,
          references: [dep.id],
          amount: dep.amount,
          fee: dep.fee,
          uniqueCode: dep.uniqueCode,
          totalPayment: dep.totalPayment,
          total: dep.totalPayment,
          payUrl: "",
          qrImageUrl: safeQrUrl,
          expiredAt: dep.expiredAt,
        };

        const { error: attachError } = await supabaseAdmin.rpc("attach_credit_topup_qris", {
          _topup_id: topup.id,
          _provider: "digitalpedia",
          _provider_payment_id: dep.id,
          _payment_url: "",
          _qr_reference: JSON.stringify(stored),
        });
        if (attachError) {
          console.error("[topup] attach digitalpedia gagal:", attachError.message);
          await dp.cancelDigitalpediaDeposit(cfg, dep.id).catch(() => {});
          return { ok: false as const, error: "QRIS dibuat namun gagal disimpan. Coba lagi." };
        }

        const clientQris: CreditTopupQris = {
          payUrl: "",
          amount: stored.amount,
          fee: stored.fee,
          total: stored.totalPayment,
          expiredAt: stored.expiredAt,
          ...(stored.qrImageUrl ? { qrImageUrl: stored.qrImageUrl } : {}),
          uniqueCode: stored.uniqueCode,
          provider: "digitalpedia",
        };
        return {
          ok: true as const,
          topupNumber: String(topup.topup_number),
          topupId: String(topup.id),
          qris: clientQris,
          error: null,
        };
      }

      if (provider === "sennpayy") {
        const sp = await import("./sennpayy.server");
        const cfg = await sp.loadSennpayyConfig();
        if (!cfg) {
          lastError = "Pembayaran isi saldo SennPayy belum dikonfigurasi.";
          continue;
        }
        const t0 = Date.now();
        const created = await sp.createSennpayyInvoice(cfg, {
          externalId: String(topup.topup_number),
          amount: data.amount,
          title: `Isi Saldo ${topup.topup_number}`,
          expiresInMinutes: Math.min(cfg.expiryMinutes, 60),
        });
        recordGatewayOutcome(
          "sennpayy",
          created.ok,
          Date.now() - t0,
          created.ok ? null : created.message,
        );
        if (!created.ok) {
          lastError = created.message;
          continue;
        }

        const inv = created.invoice;
        const safeInvPayUrl = sanitizeProviderPayUrl(inv.paymentUrl);
        const safeInvQrUrl = sanitizeProviderPayUrl(inv.qrImageUrl) || null;
        const stored: import("./sennpayy.server").SennpayyStoredPayment = {
          provider: "sennpayy",
          invoiceId: inv.id,
          externalId: inv.externalId,
          references: [{ invoiceId: inv.id, externalId: inv.externalId }],
          sennpayyProvider: inv.provider,
          amount: inv.amount,
          fee: inv.feeBearer === "customer" ? inv.feeAmount : 0,
          feeBearer: inv.feeBearer,
          payableAmount: inv.payableAmount,
          netAmount: inv.netAmount,
          uniqueCode: inv.uniqueCode,
          total: inv.payableAmount,
          payUrl: safeInvPayUrl,
          qrImageUrl: safeInvQrUrl,
          expiredAt: inv.providerExpiresAt ?? inv.expiresAt,
          invoiceExpiresAt: inv.expiresAt,
          isSandbox: cfg.mode === "sandbox",
        };

        const { error: attachError } = await supabaseAdmin.rpc("attach_credit_topup_qris", {
          _topup_id: topup.id,
          _provider: "sennpayy",
          _provider_payment_id: inv.id,
          _payment_url: safeInvPayUrl,
          _qr_reference: JSON.stringify(stored),
        });
        if (attachError) {
          console.error("[topup] attach sennpayy gagal:", attachError.message);
          await sp.cancelSennpayyInvoice(cfg, inv.id).catch(() => {});
          return { ok: false as const, error: "Invoice dibuat namun gagal disimpan. Coba lagi." };
        }

        const clientQris: CreditTopupQris = {
          payUrl: stored.payUrl,
          amount: stored.amount,
          fee: stored.fee,
          total: stored.payableAmount,
          expiredAt: stored.expiredAt,
          ...(stored.qrImageUrl ? { qrImageUrl: stored.qrImageUrl } : {}),
          uniqueCode: stored.uniqueCode,
          isSandbox: stored.isSandbox,
          provider: "sennpayy",
        };
        return {
          ok: true as const,
          topupNumber: String(topup.topup_number),
          topupId: String(topup.id),
          qris: clientQris,
          error: null,
        };
      }

      if (provider === "sumopod") {
        const sumopod = await import("./sumopod.server");
        const cfg = sumopod.sumopodConfig();
        if (!cfg) {
          lastError = "Pembayaran QRIS SumoPod belum dikonfigurasi.";
          continue;
        }
        const t0 = Date.now();
        const created = await sumopod.createQrisPayment(cfg, String(topup.topup_number), data.amount);
        recordGatewayOutcome(
          "sumopod",
          Boolean(created),
          Date.now() - t0,
          created ? null : "SumoPod createQrisPayment returned null",
        );
        if (!created) {
          lastError = "QRIS sedang tidak dapat dibuat. Muat ulang halaman ini untuk mencoba lagi.";
          continue;
        }

        const safeSumopodPayUrl = sanitizeProviderPayUrl(created.paymentLinkUrl);
        const qr = safeSumopodPayUrl ? await sumopod.fetchQrPayload(safeSumopodPayUrl) : null;
        const total = created.amount || data.amount;
        const qris: StoredTopupQris = {
          providerPaymentId: created.paymentId,
          payUrl: safeSumopodPayUrl,
          amount: created.netAmount || data.amount,
          fee: created.fee,
          total,
          expiredAt:
            qr?.expiresAt ?? created.expiresAt ?? new Date(Date.now() + 60 * 60_000).toISOString(),
          ...(qr?.qrString ? { qrString: qr.qrString } : {}),
          provider: "sumopod",
        };

        const { error: attachError } = await supabaseAdmin.rpc("attach_credit_topup_qris", {
          _topup_id: topup.id,
          _provider: "sumopod",
          _provider_payment_id: created.paymentId,
          _payment_url: qris.payUrl,
          _qr_reference: JSON.stringify(qris),
        });
        if (attachError) {
          console.error("[topup] attach qris gagal:", attachError.message);
          return { ok: false as const, error: "QRIS dibuat namun gagal disimpan. Coba lagi." };
        }

        return {
          ok: true as const,
          topupNumber: String(topup.topup_number),
          topupId: String(topup.id),
          qris,
          error: null,
        };
      }
    }

    return {
      ok: true as const,
      topupNumber: String(topup.topup_number),
      topupId: String(topup.id),
      qris: null,
      error: lastError,
    };
  });

/**
 * Cek status top-up ke provider; bila sudah dibayar, selesaikan (settle + kredit).
 * Idempoten: settle_credit_topup mengembalikan already_settled pada panggilan ulang.
 */
export const checkCreditTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ topupId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: topup } = await (context as Ctx).supabase
      .from("credit_topups")
      .select("id, topup_number, status, amount, provider, provider_payment_id, qr_reference")
      .eq("id", data.topupId)
      .eq("user_id", (context as Ctx).userId)
      .maybeSingle();

    if (!topup) return { ok: false as const, error: "Isi saldo tidak ditemukan." };
    if (topup.status === "paid") return { ok: true as const, status: "paid" as const };
    if (topup.status !== "waiting_payment")
      return { ok: true as const, status: String(topup.status) };

    const limited = await enforceRateLimit(context.userId, "qris.check");
    if (limited) return { ok: true as const, status: "waiting_payment" as const };

    if (topup.provider === "shopeepay_qris") {
      const sq = await import("./shopeepay-qris.server");
      const cfg = await sq.loadShopeepayQrisConfig();
      if (!cfg) {
        return { ok: false as const, error: "Pembayaran ShopeePay QRIS belum dikonfigurasi." };
      }
      const outcome = await sq.verifyAndSettleShopeepayQrisTopup(cfg, topup);
      if (outcome.status === "paid") return { ok: true as const, status: "paid" as const };
      if (outcome.status === "failed") {
        return {
          ok: false as const,
          error: outcome.error,
        };
      }
      if (outcome.status === "expired") return { ok: true as const, status: "expired" as const };
      if (outcome.status === "under_review") {
        return { ok: true as const, status: "under_review" as const };
      }
      return {
        ok: true as const,
        status: "waiting_payment" as const,
        ...(outcome.cooldownSecondsLeft ? { cooldownSecondsLeft: outcome.cooldownSecondsLeft } : {}),
      };
    }

    if (topup.provider === "digitalpedia") {
      const dp = await import("./digitalpedia.server");
      const cfg = await dp.loadDigitalpediaConfig();
      if (!cfg) {
        return { ok: false as const, error: "Pembayaran DigitalPedia belum dikonfigurasi." };
      }
      const outcome = await dp.verifyAndSettleDigitalpediaTopup(cfg, topup);
      if (outcome.status === "paid") return { ok: true as const, status: "paid" as const };
      if (outcome.status === "failed") {
        return {
          ok: false as const,
          error: "Nominal pembayaran tidak sesuai tagihan isi saldo. Hubungi admin.",
        };
      }
      if (outcome.status === "expired") return { ok: true as const, status: "expired" as const };
      return {
        ok: true as const,
        status: "waiting_payment" as const,
        ...(outcome.cooldownSecondsLeft ? { cooldownSecondsLeft: outcome.cooldownSecondsLeft } : {}),
      };
    }

    if (topup.provider === "sennpayy") {
      const sp = await import("./sennpayy.server");
      const cfg = await sp.loadSennpayyConfig();
      if (!cfg) return { ok: false as const, error: "Pembayaran SennPayy belum dikonfigurasi." };
      const outcome = await sp.verifyAndSettleSennpayyTopup(cfg, topup);
      if (outcome.status === "paid") return { ok: true as const, status: "paid" as const };
      if (outcome.status === "failed") {
        return {
          ok: false as const,
          error: "Nominal pembayaran tidak sesuai tagihan isi saldo. Hubungi admin.",
        };
      }
      if (outcome.status === "expired") return { ok: true as const, status: "expired" as const };
      if (outcome.status === "under_review") {
        return { ok: true as const, status: "under_review" as const };
      }
      return { ok: true as const, status: "waiting_payment" as const };
    }

    const sumopod = await import("./sumopod.server");
    const cfg = sumopod.sumopodConfig();
    if (!cfg) return { ok: false as const, error: "Pembayaran QRIS belum dikonfigurasi." };

    const stored = parseTopupQr(topup.qr_reference);
    const providerId = stored?.providerPaymentId ?? (topup.provider_payment_id as string | null);
    if (!providerId) return { ok: true as const, status: "waiting_payment" as const };

    const detail = await sumopod.getPaymentStatus(cfg, providerId);
    if (!detail) {
      const { data: fresh } = await (context as Ctx).supabase
        .from("credit_topups")
        .select("status")
        .eq("id", topup.id)
        .maybeSingle();
      if (fresh?.status === "paid") return { ok: true as const, status: "paid" as const };
      return { ok: true as const, status: "waiting_payment" as const };
    }
    if (!["completed", "paid", "success", "settled"].includes(detail.status.toLowerCase())) {
      return { ok: true as const, status: detail.status };
    }

    const expectedAmount = Number(topup.amount);
    const reportedAmount = Number(detail.amount);
    if (
      Number.isFinite(reportedAmount) &&
      reportedAmount > 0 &&
      reportedAmount !== expectedAmount
    ) {
      return {
        ok: false as const,
        error: "Nominal pembayaran tidak sesuai tagihan isi saldo. Hubungi admin.",
      };
    }

    const { settleCreditTopup } = await import("./credit-topup.server");
    const settled = await settleCreditTopup(
      String(topup.id),
      providerId,
      expectedAmount,
      "sumopod",
    );
    if (!settled.ok)
      return {
        ok: false as const,
        error: "Pembayaran terdeteksi, namun gagal diproses. Hubungi admin.",
      };
    return { ok: true as const, status: "paid" as const };
  });

function parseTopupQr(value: string | null): StoredTopupQris | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (
      parsed?.provider === "sennpayy" ||
      parsed?.provider === "digitalpedia" ||
      parsed?.provider === "shopeepay_qris"
    )
      return null;
    if (parsed && typeof parsed.payUrl === "string" && typeof parsed.expiredAt === "string")
      return parsed as StoredTopupQris;
  } catch {
    return null;
  }
  return null;
}
