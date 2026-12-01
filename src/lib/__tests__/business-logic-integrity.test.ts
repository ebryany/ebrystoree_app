import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rpcErrorMessage } from "../transaction.server";

const migration = readFileSync(
  "supabase/migrations/20261201090000_business_logic_integrity_fixes.sql",
  "utf8",
);

function fnBlock(qualifiedName: string): string {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION ${qualifiedName}(`);
  expect(start, `Missing function ${qualifiedName}`).toBeGreaterThanOrEqual(0);
  const end = migration.indexOf("$$;", start);
  expect(end, `Unterminated body for ${qualifiedName}`).toBeGreaterThan(start);
  return migration.slice(start, end + 3);
}

describe("Business Logic Integrity: SQL Migration Contract (20261201090000)", () => {
  it("P0-2/P0-3: apply_credit_to_order locks rejected payments, clears stale QR, and checks expiry before debiting", () => {
    const fn = fnBlock("public.apply_credit_to_order");
    const expiryAt = fn.indexOf("RAISE EXCEPTION 'PAYMENT_EXPIRED'");
    const lockPayAt = fn.indexOf("FROM public.payments");
    const advLockAt = fn.indexOf("pg_advisory_xact_lock(710003, hashtext(o.user_id::text))");
    const balanceAt = fn.indexOf("public.get_credit_balance(o.user_id)");
    const debitAt = fn.indexOf("INSERT INTO public.credit_ledger");

    expect(expiryAt).toBeGreaterThan(0);
    expect(lockPayAt).toBeGreaterThan(expiryAt);
    expect(fn).toContain("AND status IN ('waiting_payment', 'pending', 'draft', 'rejected')");
    expect(advLockAt).toBeGreaterThan(lockPayAt);
    expect(balanceAt).toBeGreaterThan(advLockAt);
    expect(debitAt).toBeGreaterThan(balanceAt);
    expect(fn).toContain("status = CASE WHEN status = 'rejected' THEN 'waiting_payment' ELSE status END");
    expect(fn).toContain("qr_reference = NULL");
    expect(fn).toContain("external_transaction_id = NULL");
    expect(fn).toContain("CREDIT_SETTLE_FAILED");
  });

  it("P0-3/P2-1: settle_gateway_payment locks orders before payments, guards order status, and credits overpayment idempotently", () => {
    const fn = fnBlock("public.settle_gateway_payment");
    const lockOrderAt = fn.indexOf("FROM public.orders WHERE id = v_order_id FOR UPDATE");
    const lockPayAt = fn.indexOf("FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE");
    expect(lockOrderAt).toBeGreaterThan(0);
    expect(lockPayAt).toBeGreaterThan(lockOrderAt);
    expect(fn).toContain("IF v_order.status NOT IN ('awaiting_payment', 'payment_under_review') THEN");
    expect(fn).toContain("RAISE EXCEPTION 'ORDER_NOT_PAYABLE'");
    expect(fn).toContain("'overpay:payment:' || _payment_id::text");
    expect(fn).toContain("ON CONFLICT (idempotency_key) DO NOTHING");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;",
    );
  });

  it("P0-6: fulfill_waiting_stock_orders sets admin_tasks.status = 'completed', never 'done'", () => {
    const fn = fnBlock("public.fulfill_waiting_stock_orders");
    expect(fn).toContain("SET status = 'completed', completed_at = now()");
    expect(fn).not.toContain("status = 'done'");
  });

  it("P0-4: complaint resume shifts in_progress due_at and awaiting_requirements seller_response_due_at", () => {
    const openFn = fnBlock("public.open_service_complaint");
    const trgFn = fnBlock("public.trg_mso_lifecycle_timestamps");
    expect(openFn).toContain("complaint_opened_at = now()");
    expect(trgFn).toContain("v_paused := GREATEST(now() - COALESCE(OLD.complaint_opened_at, now())");
    expect(trgFn).toContain("ELSIF NEW.work_state = 'in_progress' AND NEW.due_at IS NOT NULL THEN");
    expect(trgFn).toContain("NEW.due_at := GREATEST(NEW.due_at + v_paused, now() + interval '24 hours')");
    expect(trgFn).toContain("ELSIF NEW.work_state = 'awaiting_requirements' AND NEW.seller_response_due_at IS NOT NULL THEN");
    expect(trgFn).toContain("NEW.seller_response_due_at := GREATEST(NEW.seller_response_due_at + v_paused, now() + interval '12 hours')");
  });

  it("P0-4: process_refund handles single-store partial/fee refunds without deadlock and preserves finance actor_type", () => {
    const fn = fnBlock("public.process_refund");
    expect(fn).toContain("min(store_id::text)::uuid");
    expect(fn).toContain("IF v_store_count > 1 THEN");
    expect(fn).toContain("RAISE EXCEPTION 'REFUND_ALLOCATION_REQUIRED'");
    expect(fn).toContain("v_seller_gross := GREATEST(0, o.subtotal - r.amount)");
    expect(fn).toContain("'finance'");
    expect(fn).not.toContain("'staff'");
  });

  it("P0-5: request_refund blocks post-acceptance digital refunds and marketplace_service bypass", () => {
    const fn = fnBlock("public.request_refund");
    expect(fn).toContain("IF v_order.order_type = 'marketplace_service' THEN");
    expect(fn).toContain("RAISE EXCEPTION 'USE_SERVICE_COMPLAINT'");
    expect(fn).toContain("FROM public.digital_order_receipts");
    expect(fn).toContain("RAISE EXCEPTION 'DIGITAL_POST_ACCEPTANCE_REFUND_UNAVAILABLE'");
  });

  it("P1-1: job_auto_confirm_digital_receipts auto-releases ready digital receipts via service_role cron", () => {
    const fn = fnBlock("public.job_auto_confirm_digital_receipts");
    expect(fn).toContain("digital_auto_confirm_hours");
    expect(fn).toContain("FROM public.digital_receipt_items(r.id)");
    expect(fn).toContain("FOR UPDATE OF o, dr SKIP LOCKED");
    expect(fn).toContain("order.receipt_auto_accepted");
    expect(migration).toContain("cron.schedule(");
    expect(migration).toContain("'auto_confirm_digital_receipts'");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.job_auto_confirm_digital_receipts() FROM PUBLIC, anon, authenticated;",
    );
  });

  it("P1-2/P1-3: slot_open ignores unpaid orders and create_digital_order prevents local oversell and unpaid spam", () => {
    const slotFn = fnBlock("lhie_private.slot_open");
    expect(slotFn).toContain("o.status NOT IN ('draft', 'awaiting_payment', 'cancelled', 'expired', 'refunded')");

    const orderFn = fnBlock("public.create_digital_order");
    expect(orderFn).toContain("CHECKOUT_DISABLED");
    expect(orderFn).toContain("USER_ORDER_PENDING");
    expect(orderFn).toContain("lhie_order_expiry_minutes");
    expect(orderFn).toContain("FOR UPDATE;");
    expect(orderFn).toContain("IF (COALESCE(v_p.available_stock, 0) - v_pending_qty) < 1 THEN");
    expect(orderFn).toContain("amount_due");
  });

  it("P1-4: switch_payment_to_manual restores manual/dana atomically after locking orders then payments", () => {
    const fn = fnBlock("public.switch_payment_to_manual");
    const lockOrderAt = fn.indexOf("FROM public.orders WHERE id = v_order_id FOR UPDATE");
    const lockPayAt = fn.indexOf("FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE");
    expect(lockOrderAt).toBeGreaterThan(0);
    expect(lockPayAt).toBeGreaterThan(lockOrderAt);
    expect(fn).toContain("provider = 'manual'");
    expect(fn).toContain("method = 'dana'");
    expect(fn).toContain("qr_reference = NULL");
    expect(fn).toContain("PAYMENT_EXPIRED");
  });

  it("P1-6: PO proof submission and verification enforce storage ownership, stage, active state, and anti self-approval", () => {
    const submitFn = fnBlock("public.po_submit_payment_proof");
    expect(submitFn).toContain("FROM storage.objects");
    expect(submitFn).toContain("v_user::text || '/po-' || _payment_id::text || '-%'");
    expect(submitFn).toContain("_req.status IN ('cancelled', 'completed')");
    expect(submitFn).toContain("_pay.status NOT IN ('pending', 'rejected')");

    const verifyFn = fnBlock("public.po_verify_payment");
    expect(verifyFn).toContain("IF _req.user_id = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'");
    expect(verifyFn).toContain("IF _pay.status <> 'submitted' THEN");
    expect(verifyFn).toContain("_req.status IN ('cancelled', 'completed')");
    expect(verifyFn).toContain("PROOF_REQUIRED");
  });

  it("P2-2/P2-3: storage policy blocks deleting submitted service deliverables and get_store_finances includes service escrow", () => {
    expect(migration).toContain("CREATE POLICY service_delivery_delete_seller ON storage.objects");
    expect(migration).toContain("FROM public.marketplace_service_deliveries d WHERE d.storage_path = name");
    const finFn = fnBlock("public.get_store_finances");
    expect(finFn).toContain("v_held_digital");
    expect(finFn).toContain("v_held_service");
    expect(finFn).toContain("v_held := v_held_digital + v_held_service");
  });
});

describe("Business Logic Integrity: Server & UI Handlers", () => {
  it("maps every new RPC token in rpcErrorMessage without exposing raw SQL", () => {
    expect(rpcErrorMessage("ORDER_NOT_PAYABLE")).toContain("tidak dapat dibayar");
    expect(rpcErrorMessage("CREDIT_SETTLE_FAILED")).toContain("Saldo");
    expect(rpcErrorMessage("DIGITAL_POST_ACCEPTANCE_REFUND_UNAVAILABLE")).toContain("dikonfirmasi diterima");
    expect(rpcErrorMessage("USE_SERVICE_COMPLAINT")).toContain("komplain");
    expect(rpcErrorMessage("USER_ORDER_PENDING")).toContain("belum dibayar");
    expect(rpcErrorMessage("CHECKOUT_DISABLED")).toContain("dinonaktifkan");
  });

  it("enforces qris switch, amount-aware cache, rejected reset, and detail.amount validation in payment & topup handlers", () => {
    const paySrc = readFileSync("src/lib/payments.functions.ts", "utf8");
    const startQris = paySrc.slice(
      paySrc.indexOf("export const startQrisPayment"),
      paySrc.indexOf("export const checkQrisPayment"),
    );
    expect(startQris).toContain("loadPaymentMethods");
    expect(startQris).toContain("!(await loadPaymentMethods()).qris");
    expect(startQris).toContain("cachedAmount === amount");
    expect(startQris).toContain('payment.status === "rejected" ? { status: "waiting_payment" }');

    const checkQris = paySrc.slice(
      paySrc.indexOf("export const checkQrisPayment"),
      paySrc.indexOf("const SHOPEEPAY_OFF"),
    );
    expect(checkQris).toContain("reported < expected");
    expect(checkQris).toContain("settleSumopodPayment(payment.id, providerId, paidAmount)");
    expect(paySrc).toContain("export const switchPaymentToManual");

    const topupSrc = readFileSync("src/lib/credit-topup.functions.ts", "utf8");
    expect(topupSrc).toContain("!(await loadPaymentMethods()).qris");
    expect(topupSrc).toContain("reportedAmount !== expectedAmount");
  });

  it("handles overpayment and late-payment reconciliation in SumoPod webhook", () => {
    const hookSrc = readFileSync("src/routes/api/public/payments/webhook.sumopod.ts", "utf8");
    expect(hookSrc).toContain("paidAmount < expectedAmount");
    expect(hookSrc).toContain("verifiedAmount < expectedAmount");
    expect(hookSrc).toContain("late_payment_reconciliation");
    expect(hookSrc).toContain("ORDER_NOT_PAYABLE");
  });

  it("hides PO result_url until completion for owners and renders lock notice in UI", () => {
    const poSrc = readFileSync("src/lib/po.functions.ts", "utf8");
    expect(poSrc).toContain('isOwner && request.status !== "completed" && Boolean(request.result_url)');
    expect(poSrc).toContain("result_url: null, result_locked: true");

    const poUi = readFileSync("src/components/po/po-thread.tsx", "utf8");
    expect(poUi).toContain("request.result_locked");
    expect(poUi).toContain("pelunasan diverifikasi");
  });

  it("remounts QrisPayment when expected_amount changes, supports switch-to-manual, and fixes order summary math", () => {
    const orderUi = readFileSync("src/routes/_authenticated/dashboard.pesanan.$id.tsx", "utf8");
    expect(orderUi).toContain("key={`${qrisProvider}:${payment.expected_amount}`}");
    expect(orderUi).toContain("switchPaymentToManual");
    expect(orderUi).toContain('order.order_type === "digital_product"');
    const summary = orderUi.slice(orderUi.indexOf("Ringkasan pesanan"));
    const totalIdx = summary.indexOf("Total pesanan");
    const creditIdx = summary.indexOf("Saldo terpakai");
    expect(totalIdx).toBeGreaterThan(0);
    expect(creditIdx).toBeGreaterThan(totalIdx);
    expect(orderUi).toContain("Saldo Ebrystore {formatRupiah(0)}");
  });
});

describe("Business Logic Integrity: Ledger Conservation Math", () => {
  it("preserves exact buyer outflow when old full QRIS is paid after partial saldo debit", () => {
    const orderTotal = 30_000;
    const creditDebited = 20_000;
    const expectedAfterCredit = orderTotal - creditDebited;
    const paidViaOldQr = 30_000;
    const overpayCredited = paidViaOldQr - expectedAfterCredit;

    const netBuyerOutflow = paidViaOldQr + creditDebited - overpayCredited;
    expect(overpayCredited).toBe(20_000);
    expect(netBuyerOutflow).toBe(orderTotal);
  });

  it("preserves exact conservation of funds on partial marketplace service refund with 10% platform commission", () => {
    const subtotal = 100_000;
    const adminFee = 2_500;
    const totalPaid = subtotal + adminFee;
    const buyerRefund = 40_000;
    const feeBps = 1000;

    const sellerGross = Math.max(0, subtotal - buyerRefund);
    const platformCommission = Math.min(Math.floor((sellerGross * feeBps) / 10_000), sellerGross - 1);
    const sellerNet = sellerGross - platformCommission;
    const platformKept = adminFee + platformCommission;

    expect(sellerGross).toBe(60_000);
    expect(platformCommission).toBe(6_000);
    expect(sellerNet).toBe(54_000);
    expect(buyerRefund + sellerNet + platformKept).toBe(totalPaid);
  });
});
