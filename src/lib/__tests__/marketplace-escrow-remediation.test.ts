import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { marketplaceServiceResolutionSchema } from "../marketplace-service";
import { rpcErrorMessage } from "../transaction.server";

const migration = readFileSync(
  "supabase/migrations/20261205070000_marketplace_escrow_business_logic_hardening.sql",
  "utf8",
);

function fnBlock(qualifiedName: string): string {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION ${qualifiedName}(`);
  expect(start, `Missing function ${qualifiedName}`).toBeGreaterThanOrEqual(0);
  const end = migration.indexOf("$$;", start);
  expect(end, `Unterminated body for ${qualifiedName}`).toBeGreaterThan(start);
  return migration.slice(start, end + 3);
}

describe("Batch 1-3 SQL Migration Contract (20261205070000)", () => {
  it("enforces consistent orders -> payments lock order in submit_payment_proof and verify_manual_payment", () => {
    for (const fnName of ["public.submit_payment_proof", "public.verify_manual_payment"]) {
      const fn = fnBlock(fnName);
      const lockOrderAt = fn.indexOf("FROM public.orders WHERE id = v_order_id FOR UPDATE");
      const lockPayAt = fn.indexOf(
        "FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE",
      );
      expect(lockOrderAt, `${fnName} must lock orders`).toBeGreaterThan(0);
      expect(lockPayAt, `${fnName} must lock payments after orders`).toBeGreaterThan(lockOrderAt);
    }

    const verifyFn = fnBlock("public.verify_manual_payment");
    expect(verifyFn).toContain("manual_payment_deadline_hours");
    expect(verifyFn).toContain("COALESCE(dp.download_limit, 5) * GREATEST(oi.quantity, 1)");

    const settleFn = fnBlock("public.settle_gateway_payment");
    expect(settleFn).toContain("COALESCE(dp.download_limit, 5) * GREATEST(oi.quantity, 1)");
    expect(settleFn).toContain("platform_revenue_ledger");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;",
    );
  });

  it("blocks digital downloads and stock code reads during active refund", () => {
    const dlFn = fnBlock("public.consume_download");
    expect(dlFn).toContain("RAISE EXCEPTION 'REFUND_ACTIVE'");
    expect(dlFn).toContain("'refund_requested', 'refund_processing', 'refunded', 'cancelled'");

    const codeFn = fnBlock("public.get_my_stock_code");
    expect(codeFn).toContain("RAISE EXCEPTION 'REFUND_ACTIVE'");
    expect(codeFn).toContain("FROM public.refunds rf");
  });

  it("tracks digital_order_receipts.ready_at and auto-confirms only after delivery-ready window", () => {
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS ready_at timestamptz");

    const autoConfirm = fnBlock("public.job_auto_confirm_digital_receipts");
    expect(autoConfirm).toContain("dr.ready_at");
    expect(autoConfirm).toContain("SET ready_at = now()");
    expect(autoConfirm).toContain("COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0)");

    const stockFulfill = fnBlock("public.fulfill_waiting_stock_orders");
    expect(stockFulfill).toContain("SET ready_at = COALESCE(ready_at, now())");

    const uniqueFulfill = fnBlock("public.fulfill_waiting_unique_file_orders");
    expect(uniqueFulfill).toContain("public.assign_unique_file(e.id)");
    expect(uniqueFulfill).toContain("SET ready_at = COALESCE(ready_at, now())");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.fulfill_waiting_unique_file_orders(uuid) FROM PUBLIC, anon, authenticated;",
    );

    const finishLhie = fnBlock("public.finish_lhie_job");
    expect(finishLhie).toContain("public.digital_order_receipts");
    expect(finishLhie).toContain("SET ready_at = COALESCE(ready_at, now())");
  });

  it("serializes refund vs withdrawal with advisory lock 710006, adds dual-control, and guards negative seller balance", () => {
    const reqRefund = fnBlock("public.request_refund");
    expect(reqRefund).toContain("pg_advisory_xact_lock(710006, hashtext(v_sid::text))");
    expect(reqRefund).toContain("'academic_review', 'waiting_customer_data'");

    const resolveComp = fnBlock("public.resolve_service_complaint");
    expect(resolveComp).toContain("pg_advisory_xact_lock(710006, hashtext(v_mso.store_id::text))");
    expect(resolveComp).toContain("SET status = 'refund_requested'");
    expect(resolveComp).not.toContain("work_state = 'refunded'");

    const procRefund = fnBlock("public.process_refund");
    expect(procRefund).toContain("pg_advisory_xact_lock(710006, hashtext(v_sid::text))");
    expect(procRefund).toContain("DUAL_CONTROL_REQUIRED");
    expect(procRefund).toContain("public.is_super_admin(auth.uid())");
    expect(procRefund).toContain("UPDATE public.invoices SET status = 'refunded'");
    expect(procRefund).toContain("seller_negative_balance");
    expect(procRefund).not.toContain("'staff'");

    const creditRefund = fnBlock("public.credit_refund_to_balance");
    expect(creditRefund).toContain("public._ledger_balance(r.customer_id)");
    expect(creditRefund).not.toContain("public.get_credit_balance");
  });

  it("deducts service commission in get_store_finances held_service and reseller cost in order_monitoring_rows", () => {
    const storeFin = fnBlock("public.get_store_finances");
    expect(storeFin).toContain("marketplace_service_fee_bps");
    expect(storeFin).toContain("(oi.total * v_fee_bps) / 10000");

    const monitor = fnBlock("public.order_monitoring_rows");
    expect(monitor).toContain("LEAST(oi.total, j.reseller_cost_idr)");
  });

  it("fixes stuck states: approved payout cancel, revision SLA overdue cancel, Lhie inactive jobs, and PO DP refund", () => {
    const cancelPayout = fnBlock("public.admin_cancel_approved_withdrawal");
    expect(cancelPayout).toContain("IF w.status <> 'approved' THEN RAISE EXCEPTION 'INVALID_STATE'");
    expect(cancelPayout).toContain("'payout:' || w.id::text || ':reversal'");
    expect(cancelPayout).toContain("payouts.approve");

    const transferFn = fnBlock("public.record_withdrawal_transfer");
    expect(transferFn).toContain("DUAL_CONTROL_REQUIRED");

    const completeFn = fnBlock("public.complete_withdrawal");
    expect(completeFn).toContain("DUAL_CONTROL_REQUIRED");
    expect(completeFn).toContain("platform_revenue_ledger");
    expect(completeFn).toContain("'withdrawal_fee'");

    const trgMso = fnBlock("public.trg_mso_lifecycle_timestamps");
    expect(trgMso).toContain("IF NEW.work_state = 'revision_requested' THEN");
    expect(trgMso).toContain("now() + interval '72 hours'");

    const cancelOverdue = fnBlock("public.cancel_overdue_service_order");
    expect(cancelOverdue).toContain("OR m.work_state = 'revision_requested'");

    const resellerCreate = fnBlock("public.seller_create_reseller_product");
    expect(resellerCreate).toContain("o.status NOT IN ('cancelled', 'refunded', 'expired')");

    const poCancel = fnBlock("public.po_cancel_request");
    expect(poCancel).toContain("po_payments");
    expect(poCancel).toContain("'po_refund:' || _request_id::text");
    expect(poCancel).toContain("_req.request_number");
    expect(migration).toContain("CHECK (status IN ('pending', 'submitted', 'verified', 'rejected', 'refunded'))");
  });

  it("adds platform_revenue_ledger, RBAC refund parity, order creation hardening, and hides bank_account_number from realtime", () => {
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS public.platform_revenue_ledger");
    expect(migration).toContain("REVOKE ALL ON TABLE public.platform_revenue_ledger FROM PUBLIC, anon, authenticated;");
    expect(migration).toContain("('finance', 'refunds.reject')");
    expect(migration).toContain("('admin', 'refunds.approve')");

    const realtimeSection = migration.slice(
      migration.indexOf("ALTER PUBLICATION supabase_realtime ADD TABLE public.withdrawals"),
      migration.indexOf("END;\n$$;") + 10,
    );
    expect(realtimeSection).toContain("withdrawal_number");
    expect(realtimeSection).not.toContain("bank_account_number");
    expect(realtimeSection).not.toContain("bank_reference");

    const digitalOrder = fnBlock("public.create_digital_order");
    expect(digitalOrder).toContain("pg_advisory_xact_lock(710004, hashtext(_idempotency_key))");
    expect(digitalOrder).toContain("v_store.status IS DISTINCT FROM 'active'");
    expect(digitalOrder).toContain("o.status IN ('awaiting_payment', 'payment_under_review')");

    const academicOrder = fnBlock("public.create_academic_order");
    expect(academicOrder).toContain("amount_due");
    expect(academicOrder).toContain("feature_checkout");
    expect(academicOrder).toContain("feature_academic_services");

    const topupFn = fnBlock("public.create_credit_topup");
    expect(topupFn).toContain("feature_checkout");
    expect(topupFn).toContain("feature_topup");
  });
});

describe("Batch 1-3 Server, Webhook, Mobile & UI Remediation Contracts", () => {
  it("validates partial_refund schema cleanly and maps new RPC errors", () => {
    expect(
      marketplaceServiceResolutionSchema.safeParse({
        orderId: "00000000-0000-4000-8000-000000000001",
        decision: "partial_refund",
        reason: "Pekerjaan hanya selesai 50 persen",
        refundAmount: 50_000,
      }).success,
    ).toBe(true);

    expect(
      marketplaceServiceResolutionSchema.safeParse({
        orderId: "00000000-0000-4000-8000-000000000001",
        decision: "partial_refund",
        reason: "Pekerjaan hanya selesai 50 persen",
      }).success,
    ).toBe(false);

    expect(rpcErrorMessage("DUAL_CONTROL_REQUIRED")).toContain("dual-control");
    expect(rpcErrorMessage("REFUND_ACTIVE")).toContain("ditangguhkan");
  });

  it("fixes Batch 1 operational hotfixes (service deliveries, PO settings, PO badge, receipt copy)", () => {
    const svcFn = readFileSync("src/lib/marketplace-service.functions.ts", "utf8");
    expect(svcFn).toContain("storage_path, original_name, mime_type, file_size");
    expect(svcFn).toContain('["refunded", "cancelled", "refund_processing"]');

    const poFn = readFileSync("src/lib/po.functions.ts", "utf8");
    expect(poFn).not.toContain('.from("site_settings")');
    expect(poFn).toContain('.from("system_settings")');

    const adminFn = readFileSync("src/lib/admin.functions.ts", "utf8");
    expect(adminFn).toContain('.eq("status", "submitted")');

    const receiptUi = readFileSync("src/components/ebry/digital-receipt.tsx", "utf8");
    expect(receiptUi).toContain("Saldo Ebrystore");
    expect(receiptUi).not.toContain("masih bisa mengajukan refund");
  });

  it("hardens webhooks, SumoPod constant-time digest, reconciliation, and mobile payment guards", () => {
    const sumopod = readFileSync("src/lib/sumopod.server.ts", "utf8");
    expect(sumopod).toContain("timingSafeEqual");
    expect(sumopod).toContain('createHash("sha256")');

    const sumopodHook = readFileSync("src/routes/api/public/payments/webhook.sumopod.ts", "utf8");
    expect(sumopodHook).toContain("createLatePaymentReconciliationTask");
    expect(sumopodHook).toContain("verifiedAmount");

    const sennpayyHook = readFileSync("src/routes/api/public/payments/webhook.sennpayy.ts", "utf8");
    expect(sennpayyHook).toContain("createLatePaymentReconciliationTask");
    expect(sennpayyHook).toContain('prevEv?.processing_status !== "failed"');

    const shopeepayHook = readFileSync("src/routes/api/public/payments/webhook.shopeepay.ts", "utf8");
    expect(shopeepayHook).toContain("createLatePaymentReconciliationTask");

    const mobile = readFileSync("src/lib/mobile-commerce.server.ts", "utf8");
    expect(mobile).toContain('PAYABLE_SHOPEEPAY = ["waiting_payment", "pending", "rejected"]');
    expect(mobile).toContain('parsed?.provider === "sennpayy"');
    expect(mobile).toContain("cancelActiveGatewayQrForPayment");
    expect(mobile).toContain("runPostOrderSettlementHooks");

    const mobileSlice3 = readFileSync("src/lib/mobile-slice3.server.ts", "utf8");
    const refundGuardMatches = mobileSlice3.match(/Akses berkas hasil tidak tersedia/g) ?? [];
    expect(refundGuardMatches).toHaveLength(1);
  });

  it("upgrades payout, refund, complaint, seller finance, jobs, and financial report flows", () => {
    const payoutFn = readFileSync("src/lib/admin-payout.functions.ts", "utf8");
    expect(payoutFn).toContain("export const cancelApprovedPayout");
    expect(payoutFn).toContain("status: data.outcome");

    const withdrawalUi = readFileSync("src/components/ebry/withdrawal-panel.tsx", "utf8");
    expect(withdrawalUi).toContain('const cancellable = w.status === "requested";');

    const refundDetailUi = readFileSync("src/routes/_authenticated/admin/refunds.$id.tsx", "utf8");
    expect(refundDetailUi).toContain('"information_requested"');
    expect(refundDetailUi).toContain("Saldo Ebrystore");
    expect(refundDetailUi).toContain("Bukti konsumsi");

    const sellerFinanceUi = readFileSync("src/routes/_authenticated/seller.keuangan.tsx", "utf8");
    expect(sellerFinanceUi).toContain("releasedTotal");

    const jobsFn = readFileSync("src/lib/jobs.functions.ts", "utf8");
    expect(jobsFn).toContain("service_lifecycle");
    expect(jobsFn).toContain("auto_confirm_digital_receipts");

    const reportUi = readFileSync("src/routes/_authenticated/admin/reports.tsx", "utf8");
    expect(reportUi).toContain("Nilai transaksi (GMV)");
    expect(reportUi).toContain("Pendapatan platform");
    expect(reportUi).toContain("Liabilitas Saldo Ebrystore pembeli");
  });
});
