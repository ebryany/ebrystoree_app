import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { notificationHref } from "@/components/ebry/notification-meta";
import { adminNav, canAccessAdminNavItem, ROLE_LABELS } from "@/lib/admin-nav";
import {
  marketplaceServiceActionSchema,
  marketplaceServiceResolutionSchema,
} from "@/lib/marketplace-service";
import { FIELD_BY_KEY, validateField } from "@/lib/website-settings";
import { resolveWebPushTargetUrl } from "@/services/web-push/web-push-client.server";

const MIGRATION_PATH =
  "supabase/migrations/20261209180000_admin_dashboard_hardening_and_fixes.sql";

describe("Admin Dashboard Hardening 2026-12-09 (SQL + Batch A/B/C/D)", () => {
  describe("SQL Migration Hardening Contracts", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    it("seeds tasks.update permission and maps it to staff roles", () => {
      expect(sql).toContain("'tasks.update'");
      expect(sql).toContain("INSERT INTO public.permissions");
      expect(sql).toContain("INSERT INTO public.role_permissions");
    });

    it("revokes direct PostgREST SELECT on sensitive bank account columns", () => {
      expect(sql).toContain("REVOKE SELECT ON public.withdrawals FROM authenticated;");
      expect(sql).toContain("REVOKE SELECT ON public.seller_bank_accounts FROM authenticated;");
      const wdGrant = sql.match(/GRANT SELECT \([\s\S]*?\) ON public\.withdrawals TO authenticated;/i)?.[0] ?? "";
      expect(wdGrant.length).toBeGreaterThan(20);
      expect(wdGrant).not.toContain("bank_account_number");
      expect(wdGrant).not.toContain("bank_reference");
      const bankGrant =
        sql.match(/GRANT SELECT \([\s\S]*?\) ON public\.seller_bank_accounts TO authenticated;/i)?.[0] ?? "";
      expect(bankGrant.length).toBeGreaterThan(20);
      expect(bankGrant).not.toContain("account_number");
    });

    it("routes payout notifications to /seller/keuangan and backfills legacy /seller/penarikan", () => {
      expect(sql).toContain("/seller/keuangan");
      expect(sql).toContain("UPDATE public.notifications");
      expect(sql).toContain("'/seller/penarikan'");
      // RPC definitions after the backfill statement must not emit /seller/penarikan anymore
      const rpcPart = sql.split("CREATE OR REPLACE FUNCTION public.request_withdrawal")[1] ?? "";
      expect(rpcPart.length).toBeGreaterThan(100);
      expect(rpcPart).not.toContain("'/seller/penarikan'");
    });

    it("enforces dual-control on withdrawal cancellation reconciliation and closes orphan payout tasks", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.resolve_withdrawal_reconciliation");
      expect(sql).toContain("DUAL_CONTROL_REQUIRED");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.cancel_own_withdrawal");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_cancel_approved_withdrawal");
      expect(sql).toContain("review_payout");
    });

    it("excludes platform store from seller earnings, reverses commission on refund, and adds SQL report summary RPC", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.credit_seller_earnings");
      expect(sql).toContain("is_platform");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.process_refund");
      expect(sql).toContain("platform_revenue_ledger");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_transaction_report_summary");
      expect(sql).toContain("sellerHeldEscrowLiability");
      expect(sql).toContain("platformStoreBalance");
      expect(sql).toContain("'daily', v_daily");
      expect(sql).toContain("REVOKE ALL ON FUNCTION public.admin_transaction_report_summary(integer) FROM PUBLIC");
    });

    it("hardens service complaint moderation, takedown action, product/seller self-approval, and scheduled job logging", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.resolve_service_complaint");
      expect(sql).toContain("v_seller_owner = v_user");
      // Must NOT double-add v_pause_interval because trg_mso_lifecycle_timestamps already adds pause duration
      expect(sql).not.toContain("v_pause_interval");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.transition_marketplace_service");
      expect(sql).toContain("'suspend'");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.review_product");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.review_seller");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.set_seller_suspended");
      expect(sql).toContain("SELF_APPROVAL_FORBIDDEN");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_store_summary");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.lhie_toggle_mapping");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.update_admin_task");
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.job_expire_topups");
      expect(sql).toContain("INSERT INTO public.scheduled_job_runs");
    });

    it("keeps settings_write_admin RLS strictly locked to settings.manage / super_admin", () => {
      expect(sql).toContain("settings_write_admin");
      expect(sql).toContain("has_permission((SELECT auth.uid()), 'settings.manage')");
      expect(sql).toContain("is_super_admin((SELECT auth.uid()))");
    });
  });

  describe("Runtime Validation & Routing Fixes", () => {
    it("validates boolean settings strictly without turning 'false' into true", () => {
      const boolField = FIELD_BY_KEY.get("feature_checkout")!;
      expect(boolField).toBeDefined();
      expect(validateField(boolField, false)).toEqual({ ok: true, value: false });
      expect(validateField(boolField, "false")).toEqual({ ok: true, value: false });
      expect(validateField(boolField, "true")).toEqual({ ok: true, value: true });
      expect(validateField(boolField, "invalid_bool").ok).toBe(false);
    });

    it("does not seed literal 'REDACTED' into manual payment defaults", () => {
      expect(FIELD_BY_KEY.get("manual_payment_number")?.default).toBe("");
      expect(FIELD_BY_KEY.get("manual_payment_holder")?.default).toBe("");
    });

    it("routes legacy /seller/penarikan and seller payout notifications to /seller/keuangan", () => {
      expect(
        notificationHref(
          {
            type: "payout.approved",
            related_type: "payout",
            related_id: "wdr-1",
            action_url: "/seller/penarikan",
          },
          false,
        ),
      ).toEqual({ to: "/seller/keuangan" });

      expect(
        notificationHref(
          {
            type: "payout.completed",
            related_type: "payout",
            related_id: "wdr-2",
          },
          false,
        ),
      ).toEqual({ to: "/seller/keuangan" });

      expect(
        resolveWebPushTargetUrl({
          type: "payout.transferred",
          relatedType: "payout",
          relatedId: "wdr-3",
        }),
      ).toBe("/seller/keuangan");

      expect(
        resolveWebPushTargetUrl({
          actionUrl: "/seller/penarikan",
        }),
      ).toBe("/seller/keuangan");
    });

    it("supports admin 'suspend' takedown action and 1B partial refund cap on marketplace services", () => {
      const okSuspend = marketplaceServiceActionSchema.safeParse({
        id: "11111111-1111-4111-8111-111111111111",
        expectedVersion: 2,
        action: "suspend",
        reason: "Melanggar ketentuan layanan platform",
      });
      expect(okSuspend.success).toBe(true);

      const badSuspend = marketplaceServiceActionSchema.safeParse({
        id: "11111111-1111-4111-8111-111111111111",
        expectedVersion: 2,
        action: "suspend",
        reason: "no",
      });
      expect(badSuspend.success).toBe(false);

      const largePartial = marketplaceServiceResolutionSchema.safeParse({
        orderId: "11111111-1111-4111-8111-111111111111",
        decision: "partial_refund",
        reason: "Kesepakatan mediasi parsial",
        refundAmount: 250_000_000,
      });
      expect(largePartial.success).toBe(true);
    });

    it("enforces AND / OR nav permissions and defines seller role label", () => {
      expect(ROLE_LABELS.seller).toBe("Seller");

      const allItems = adminNav.flatMap((g) => g.items);
      const reseller = allItems.find((i) => i.to === "/admin/reseller")!;
      const supplier = allItems.find((i) => i.to === "/admin/settings/supplier")!;
      const security = allItems.find((i) => i.to === "/admin/settings/security")!;

      expect(
        canAccessAdminNavItem(reseller, { isSuperAdmin: false, permissions: ["settings.manage"] }),
      ).toBe(false);
      expect(
        canAccessAdminNavItem(reseller, {
          isSuperAdmin: false,
          permissions: ["settings.manage", "payments.verify"],
        }),
      ).toBe(true);
      expect(
        canAccessAdminNavItem(supplier, { isSuperAdmin: false, permissions: ["settings.manage"] }),
      ).toBe(false);
      expect(
        canAccessAdminNavItem(security, {
          isSuperAdmin: false,
          permissions: ["security.events.read"],
        }),
      ).toBe(true);
      expect(
        canAccessAdminNavItem(security, { isSuperAdmin: false, permissions: ["settings.view"] }),
      ).toBe(true);
    });
  });

  describe("Security, Anti-Slop & Regression Contracts Across Modules", () => {
    it("keeps catalog, product-files, and settings writes fail-closed without false success", () => {
      const adminFn = readFileSync("src/lib/admin.functions.ts", "utf8");
      expect(adminFn).toContain("short_description, description, thumbnail_url");
      expect(adminFn).toContain("before.store_id != null");
      expect(adminFn).toContain('.eq("service_id", data.serviceId)');
      expect(adminFn).toContain('"seller"');

      const productFiles = readFileSync("src/lib/product-files.functions.ts", "utf8");
      expect(productFiles).toContain("assertPlatformProductEditable");
      expect(productFiles).toContain("reseller_catalog_id");

      const txFn = readFileSync("src/lib/admin-transaction.functions.ts", "utf8");
      expect(txFn).toContain("FIELD_BY_KEY");
      expect(txFn).toContain("SECTION_BY_KEY");
      expect(txFn).toContain("redact(");
      expect(txFn).toContain("z.string().max(10000)");

      const webFn = readFileSync("src/lib/website-settings.functions.ts", "utf8");
      expect(webFn).toContain("section.permission");
      expect(webFn).toContain("supabaseAdmin");
    });

    it("fixes all 6 fulfillment bugs and removes double-h1 & blur-orb slop on /admin/pengerjaan", () => {
      const route = readFileSync("src/routes/_authenticated/admin/pengerjaan.index.tsx", "utf8");
      expect(route).toContain("hero={false}");

      const fn = readFileSync("src/lib/fulfillment.functions.ts", "utf8");
      expect(fn).toContain('r.status === "requested"');
      expect(fn).toContain("order_status_histories");
      expect(fn).toContain("isMine:");

      const ws = readFileSync("src/components/fulfillment/workspace.tsx", "utf8");
      expect(ws).not.toContain("bg-hero-gradient");
      expect(ws).not.toContain("blur-2xl");
      expect(ws).not.toContain("\u2014");
      expect(ws).toContain("histories={d.histories ?? []}");
      expect(ws).toContain("!isMine");

      const pq = readFileSync("src/components/fulfillment/pending-queue.tsx", "utf8");
      expect(pq).toContain("needs_clarification");
      expect(pq).toContain("rejected");
    });

    it("enforces fail-closed security posture, sanitized job errors, early pengguna gate, and accessible WA/Payout UI", () => {
      const secFn = readFileSync("src/lib/security.functions.ts", "utf8");
      expect(secFn).toContain("catalog.error ||");
      expect(secFn).toContain("before.resolution_note");

      const jobsFn = readFileSync("src/lib/jobs.functions.ts", "utf8");
      expect(jobsFn).toContain('typeof obj.error === "string"');
      expect(jobsFn).toContain("normalizeJobAffected");

      const pengguna = readFileSync("src/routes/_authenticated/admin/pengguna.tsx", "utf8");
      expect(pengguna).toContain('if (!canView) return <ForbiddenState permission="users.view" />');

      const wa = readFileSync("src/routes/_authenticated/admin/settings.whatsapp.tsx", "utf8");
      expect(wa).toContain("<AlertDialog");
      expect(wa).toContain("autoFocus");
      expect(wa).not.toMatch(/\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate)-[0-9]+\b/);

      const payoutDetail = readFileSync("src/routes/_authenticated/admin/payouts.$id.tsx", "utf8");
      expect(payoutDetail).toContain('role="status"');
      expect(payoutDetail).toContain("dualControlTransferBlocked");

      const payDetail = readFileSync("src/routes/_authenticated/admin/payments.$id.tsx", "utf8");
      expect(payDetail).toContain("<iframe");
      expect(payDetail).toContain("title=");
    });
  });
});
