import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { notificationHref } from "@/components/ebry/notification-meta";
import { addToCart, clearCart, removePurchased, useCart } from "@/lib/cart-store";
import { rpcErrorMessage } from "@/lib/transaction.server";
import { withdrawalFee, withdrawalNet } from "@/lib/withdrawal";
import { resolveWebPushTargetUrl } from "@/services/web-push/web-push-client.server";

const migrationSql = readFileSync(
  "supabase/migrations/20261207100000_e2e_marketplace_rekber_notifications_hardening.sql",
  "utf8",
);

describe("Domain 1: Marketplace E2E Business Logic Fixes", () => {
  it("preserves approved seller listings on stock-code/unique-file restock and fulfills waiting orders", () => {
    expect(migrationSql).toContain("IF v_mod_status = 'approved' THEN");
    expect(migrationSql).toContain("IF TG_TABLE_NAME = 'product_stock_codes' AND TG_OP = 'INSERT' THEN");
    expect(migrationSql).toContain("v_fulfilled := public.fulfill_waiting_stock_orders(_product_id);");
    expect(migrationSql).toContain("IF v_store_status IS DISTINCT FROM 'active' THEN");
    expect(migrationSql).toContain("IF v_reseller_catalog_id IS NOT NULL THEN");
    expect(migrationSql).toContain("'digitalpedia'::text");
  });

  it("prevents head-of-line starvation in DigitalPedia, SennPayy, and ShopeePay reconcile jobs", () => {
    for (const file of [
      "src/routes/api/public/jobs/digitalpedia-reconcile.ts",
      "src/routes/api/public/jobs/sennpayy-reconcile.ts",
      "src/routes/api/public/jobs/shopeepay-reconcile.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src).toContain("sinceTerminal");
      expect(src).toMatch(/active(?:Payments|Data)/);
    }
    const dpJob = readFileSync("src/routes/api/public/jobs/digitalpedia-reconcile.ts", "utf8");
    expect(dpJob).toContain("deposit.issued");
  });

  it("cleans up previous provider QR on cross-provider switch, manual switch, and mobile cancel", () => {
    const paymentsFn = readFileSync("src/lib/payments.functions.ts", "utf8");
    expect(paymentsFn).toContain('cancelActiveGatewayQrForPayment(payment, "switched to manual")');
    expect(paymentsFn).toContain('cancelActiveGatewayQrForPayment(payment, "switched to sumopod")');
    expect(paymentsFn).toContain('cancelActiveGatewayQrForPayment(payment, "switched to shopeepay")');
    expect(paymentsFn).toContain('cancelActiveGatewayQrForPayment(payment, "switched to sennpayy")');
    expect(paymentsFn).toContain('cancelActiveGatewayQrForPayment(payment, "switched to digitalpedia")');

    const mobileCommerce = readFileSync("src/lib/mobile-commerce.server.ts", "utf8");
    expect(mobileCommerce).toContain('cancelActiveGatewayQrForPayment(activePayment, "order cancelled")');
    expect(mobileCommerce).toContain('payment.provider !== "sumopod"');
    expect(mobileCommerce).toContain("createLatePaymentReconciliationTask");
    expect(mobileCommerce).toContain("runPostOrderSettlementHooks");
  });

  it("fixes DigitalReceiptPanel file filter, QuickCheckoutSheet qty/variant/idempotency, and cart variant removal", () => {
    const receiptUi = readFileSync("src/components/ebry/digital-receipt.tsx", "utf8");
    expect(receiptUi).not.toContain('delivery_mode === "file"');
    expect(receiptUi).toContain('delivery_mode !== "code"');

    const quickCheckout = readFileSync("src/components/ebry/quick-checkout-sheet.tsx", "utf8");
    expect(quickCheckout).toContain('detail?.delivery_mode === "code" || detail?.delivery_mode === "unique"');
    expect(quickCheckout).toContain("idempotencyKeyRef");
    expect(quickCheckout).toContain("variantId: activeVariant?.id ?? null");
    expect(quickCheckout).toContain("removeFromCart(productId, activeVariant?.id ?? null)");

    // Runtime cart removal check: removing variant A must keep variant B of the same product.
    clearCart();
    addToCart({
      productId: "prod-1",
      variantId: "var-a",
      variantName: "Standard",
      slug: "ebook-a",
      name: "Ebook A",
      thumbnailUrl: null,
      storeId: "store-1",
      storeName: "Toko A",
      priceHint: 10000,
    });
    addToCart({
      productId: "prod-1",
      variantId: "var-b",
      variantName: "Pro",
      slug: "ebook-a",
      name: "Ebook A",
      thumbnailUrl: null,
      storeId: "store-1",
      storeName: "Toko A",
      priceHint: 25000,
    });
    removePurchased([{ productId: "prod-1", variantId: "var-a" }]);
    // Verify via store snapshot function indirectly by adding var-a back (should be "added") and var-b (should be "duplicate").
    expect(
      addToCart({
        productId: "prod-1",
        variantId: "var-b",
        variantName: "Pro",
        slug: "ebook-a",
        name: "Ebook A",
        thumbnailUrl: null,
        storeId: "store-1",
        storeName: "Toko A",
        priceHint: 25000,
      }),
    ).toBe("duplicate");
    expect(
      addToCart({
        productId: "prod-1",
        variantId: "var-a",
        variantName: "Standard",
        slug: "ebook-a",
        name: "Ebook A",
        thumbnailUrl: null,
        storeId: "store-1",
        storeName: "Toko A",
        priceHint: 10000,
      }),
    ).toBe("added");
    clearCart();
    expect(typeof useCart).toBe("function");
  });
});

describe("Domain 2: Rekber / Escrow & Financial Ledger Fixes", () => {
  it("fixes P0 get_store_balance NULL key mismatch and fail-closed withdrawal guard", () => {
    expect(migrationSql).toContain("(f->>'available')::bigint");
    expect(migrationSql).toContain("(f->>'available_balance')::bigint");
    expect(migrationSql).toContain("IF v_avail IS NULL OR v_avail < 0 OR v_gross > v_avail THEN");
    expect(migrationSql).toContain("'fee_flat_amount'");
  });

  it("enforces dual-control and withdrawal_fee revenue booking in resolve_withdrawal_reconciliation", () => {
    const start = migrationSql.indexOf("CREATE OR REPLACE FUNCTION public.resolve_withdrawal_reconciliation");
    const end = migrationSql.indexOf("CREATE OR REPLACE FUNCTION public.review_withdrawal");
    const fn = migrationSql.slice(start, end);
    expect(fn).toContain("w.transferred_by = v_user AND NOT public.is_super_admin(v_user)");
    expect(fn).toContain("DUAL_CONTROL_REQUIRED");
    expect(fn).toContain("platform_revenue_ledger");
    expect(fn).toContain("'withdrawal_fee'");
  });

  it("computes hybrid flat + bps withdrawal fee matching SQL RPC", () => {
    expect(withdrawalFee(100_000, 1500, 2500)).toBe(17_500);
    expect(withdrawalNet(100_000, 1500, 2500)).toBe(82_500);
    // Backward compatibility when feeFlat omitted
    expect(withdrawalFee(100_000, 1500)).toBe(15_000);
    expect(withdrawalNet(100_000, 1500)).toBe(85_000);
  });

  it("enables overdue cancellation for overdue service revisions and maps ORDER_BELOW_MINIMUM", () => {
    expect(migrationSql).toContain("public.cancel_overdue_service_order(\n  _order_id uuid,\n  _reason text DEFAULT NULL::text");
    const svcUi = readFileSync("src/components/ebry/marketplace-service-order.tsx", "utf8");
    expect(svcUi).toContain('contract.work_state === "revision_requested"');
    expect(rpcErrorMessage("ORDER_BELOW_MINIMUM")).toContain("minimum");
    expect(rpcErrorMessage("DUAL_CONTROL_REQUIRED")).toContain("dual-control");
    const mcpRefund = readFileSync("src/lib/mcp/tools/review-refund.ts", "utf8");
    expect(mcpRefund).toContain("reason.trim().length < 5");
  });
});

describe("Domain 3: Multi-User Marketplace Notifications & Routing", () => {
  it("routes in-app notifications cleanly by role, entity, and explicit action_url without portal leaks", () => {
    // Buyer service auto-accept & complaint resumed MUST go to buyer order page, NEVER /seller/jasa-pesanan.
    expect(
      notificationHref(
        { type: "service.auto_accepted", related_type: "order", related_id: "ord-1" },
        false,
      ),
    ).toEqual({ to: "/dashboard/pesanan/$id", params: { id: "ord-1" } });

    expect(
      notificationHref(
        { type: "service.complaint_resumed", related_type: "order", related_id: "ord-2" },
        false,
      ),
    ).toEqual({ to: "/dashboard/pesanan/$id", params: { id: "ord-2" } });

    // Buyer staff chat reply MUST go to /dashboard/chat/$id; Admin chat alert -> /admin/chat/$id; Seller -> /seller/chat/$id.
    expect(
      notificationHref(
        {
          type: "product_inquiry",
          title: "Balasan tim Ebrystore",
          related_type: "product_inquiry",
          related_id: "inq-1",
        },
        false,
      ),
    ).toEqual({ to: "/dashboard/chat/$id", params: { id: "inq-1" } });

    expect(
      notificationHref(
        {
          type: "product_inquiry",
          title: "Pesan baru di chat produk",
          related_type: "product_inquiry",
          related_id: "inq-2",
        },
        true,
      ),
    ).toEqual({ to: "/admin/chat/$id", params: { id: "inq-2" } });

    expect(
      notificationHref(
        {
          type: "product_inquiry",
          title: "Pesan baru di chat produk",
          related_type: "product_inquiry",
          related_id: "inq-3",
        },
        false,
      ),
    ).toEqual({ to: "/seller/chat/$id", params: { id: "inq-3" } });

    // Seller notifications route to Seller portal.
    expect(
      notificationHref(
        { type: "seller.earnings_released", related_type: "order", related_id: "ord-3" },
        false,
      ),
    ).toEqual({ to: "/seller/keuangan" });

    expect(
      notificationHref(
        { type: "seller.new_order", related_type: "order", related_id: "ord-4" },
        false,
      ),
    ).toEqual({ to: "/seller/pesanan" });

    expect(
      notificationHref(
        { type: "service.extension_approved", related_type: "order", related_id: "ord-5" },
        false,
      ),
    ).toEqual({ to: "/seller/jasa-pesanan" });

    // Operator vs Admin order fulfillment links.
    expect(
      notificationHref(
        { type: "assignment.created", related_type: "order", related_id: "ord-6" },
        false,
      ),
    ).toEqual({ to: "/operator/$id", params: { id: "ord-6" } });

    expect(
      notificationHref(
        { type: "assignment.created", related_type: "order", related_id: "ord-6" },
        true,
      ),
    ).toEqual({ to: "/admin/pengerjaan/$id", params: { id: "ord-6" } });

    // Buyer refunds, top-up rejections, PO messages, reseller products, admin tasks never dead-link.
    expect(
      notificationHref(
        {
          type: "refund_approved",
          related_type: "refund",
          related_id: "ref-1",
          metadata: { order_id: "ord-7" },
        },
        false,
      ),
    ).toEqual({ to: "/dashboard/pesanan/$id", params: { id: "ord-7" } });

    expect(
      notificationHref(
        { type: "payment.rejected", related_type: "credit_topups", related_id: "top-1" },
        false,
      ),
    ).toEqual({ to: "/dashboard/saldo" });

    expect(
      notificationHref(
        { type: "topup.proof_submitted", related_type: "credit_topups", related_id: "top-2" },
        true,
      ),
    ).toEqual({ to: "/admin/topups" });

    expect(
      notificationHref(
        { type: "po_message", related_type: "custom_order", related_id: "po-1" },
        false,
      ),
    ).toEqual({ to: "/dashboard/po/$id", params: { id: "po-1" } });

    expect(
      notificationHref(
        { type: "task.overdue", related_type: "admin_task", related_id: "task-1" },
        true,
      ),
    ).toEqual({ to: "/admin/tasks/$id", params: { id: "task-1" } });

    // Rejects open-redirect / protocol-relative action_url.
    expect(
      notificationHref(
        {
          type: "order.paid",
          related_type: "order",
          related_id: "ord-9",
          action_url: "//evil.example/phish",
        },
        false,
      ),
    ).toEqual({ to: "/dashboard/pesanan/$id", params: { id: "ord-9" } });
  });

  it("resolves Web Push target URLs by role & entity without 404s or portal leakage", () => {
    expect(
      resolveWebPushTargetUrl({
        type: "payment.proof_submitted",
        relatedType: "payment",
        relatedId: "pay_1234",
      }),
    ).toBe("/admin/payments/pay_1234");

    expect(
      resolveWebPushTargetUrl({
        type: "payment.rejected",
        relatedType: "credit_topups",
        relatedId: "topup_1234",
      }),
    ).toBe("/dashboard/saldo");

    expect(
      resolveWebPushTargetUrl({
        type: "refund.requested",
        relatedType: "refund",
        relatedId: "ref_1234",
      }),
    ).toBe("/admin/refunds/ref_1234");

    expect(
      resolveWebPushTargetUrl({
        kind: "chat",
        recipientRole: "seller",
        threadId: "thread_99",
      }),
    ).toBe("/seller/chat/thread_99");

    expect(
      resolveWebPushTargetUrl({
        kind: "chat",
        recipientRole: "admin",
        threadId: "thread_99",
      }),
    ).toBe("/admin/chat/thread_99");

    expect(
      resolveWebPushTargetUrl({
        type: "seller.earnings_released",
        relatedType: "order",
        relatedId: "ord_1234",
      }),
    ).toBe("/seller/keuangan");

    expect(
      resolveWebPushTargetUrl({
        type: "assignment.created",
        relatedType: "order",
        relatedId: "ord_1234",
      }),
    ).toBe("/operator/ord_1234");

    // Unsafe actionUrl falls back safely.
    expect(
      resolveWebPushTargetUrl({
        actionUrl: "//evil.example/steal",
        type: "order.paid",
        relatedType: "order",
        relatedId: "ord_1234",
      }),
    ).toBe("/dashboard/pesanan/ord_1234");
  });

  it("fixes credit_ledger enrichment, admin broadcast validation, least-privilege notifications UPDATE, and email v2+ delivery", () => {
    const notifFn = readFileSync("src/lib/notifications.functions.ts", "utf8");
    expect(notifFn).not.toContain("balance_after");
    expect(notifFn).toContain("source_type, source_id");

    const adminNotifFn = readFileSync("src/lib/notifications-admin.functions.ts", "utf8");
    expect(adminNotifFn).toContain('"maintenance"');
    expect(adminNotifFn).toContain('"info"');

    const adminNotifUi = readFileSync("src/routes/_authenticated/admin/notifikasi.tsx", "utf8");
    expect(adminNotifUi).toContain('"seller"');
    expect(adminNotifUi).toContain('["my-notifications-enriched"]');

    const emailDispatch = readFileSync("src/lib/email-dispatch.server.ts", "utf8");
    expect(emailDispatch).toContain('"waiting_assignment"');
    expect(emailDispatch).toContain('"academic_review"');
    expect(emailDispatch).toContain("entityId: row.latest_delivery_id || order.id");

    expect(migrationSql).toContain("REVOKE UPDATE ON public.notifications FROM authenticated;");
    expect(migrationSql).toContain("GRANT UPDATE (read_at) ON public.notifications TO authenticated;");
    expect(migrationSql).toContain("'seller.new_order'");
    expect(migrationSql).toContain("'seller.earnings_released'");
    expect(migrationSql).toContain("'seller.product_approved'");
    expect(migrationSql).toContain("'seller.service_approved'");
    expect(migrationSql).toContain("'topup.proof_submitted'");
  });
});

describe("Domain 4: Admin Dashboard Functional Wiring Fixes", () => {
  it("prevents silent description wipe on /admin/produk, guards seller products, and removes Sparkles", () => {
    const adminFn = readFileSync("src/lib/admin.functions.ts", "utf8");
    expect(adminFn).toContain("short_description, description, thumbnail_url");
    expect(adminFn).toContain('before.store_id != null');
    expect(adminFn).toContain('"waiting_assignment"');
    expect(adminFn).toContain('"academic_review"');

    const produkUi = readFileSync("src/routes/_authenticated/admin/produk.tsx", "utf8");
    expect(produkUi).toContain('description: p.description ?? ""');
    expect(produkUi).not.toContain("Sparkles");
  });

  it("fixes /admin/chat marketplace_services schema columns, email health guard, and audit actors", () => {
    const inquiriesFn = readFileSync("src/lib/inquiries.functions.ts", "utf8");
    expect(inquiriesFn).toContain('.select("id, name, price, agreement")');
    expect(inquiriesFn).toContain('.eq("status", "approved")');
    expect(inquiriesFn).not.toContain('.eq("moderation_status", "approved")');

    const emailHealth = readFileSync("src/components/admin/email-health-panel.tsx", "utf8");
    expect(emailHealth).toContain("if (!status || status?.forbidden) return null;");

    for (const file of [
      "src/lib/digitalpedia-admin.functions.ts",
      "src/lib/sennpayy-admin.functions.ts",
      "src/lib/email-admin.functions.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toContain('supabaseAdmin.rpc("write_audit_log"');
      expect(src).toContain('ctx.supabase.rpc("write_audit_log"');
    }

    const waAdmin = readFileSync("src/lib/wa-admin.functions.ts", "utf8");
    expect(waAdmin).not.toContain('entityId: "singleton"');
    expect(waAdmin).not.toContain('entityId: "sweep"');
  });

  it("fixes tasks status value & permission, portal gates, settings max length, and admin storefront links", () => {
    const adminTx = readFileSync("src/lib/admin-transaction.functions.ts", "utf8");
    expect(adminTx).toContain('guard(context as Ctx, "tasks.update"');
    expect(adminTx).toContain("z.string().max(10000)");

    const tasksUi = readFileSync("src/routes/_authenticated/admin/tasks.index.tsx", "utf8");
    expect(tasksUi).toContain('{ value: "completed", label: "Selesai" }');

    const monFn = readFileSync("src/lib/order-monitoring.functions.ts", "utf8");
    expect(monFn).toContain('assertPermission(context as { supabase: any; userId: string }, "orders.view"');

    for (const file of [
      "src/routes/_authenticated/admin/testimoni.tsx",
      "src/components/admin/admin-command-palette.tsx",
      "src/routes/_authenticated/admin/seller.$id.tsx",
      "src/routes/_authenticated/admin/artikel.tsx",
    ]) {
      expect(readFileSync(file, "utf8")).toContain("getPublicWebsiteHref");
    }
  });
});
