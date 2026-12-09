import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  formatAuditAction,
  formatRelativePresence,
  normalizeSellerTab,
  SELLER_TAB_KEYS,
} from "@/components/admin/seller-detail/shared";

const SELLER_DETAIL_FILES = [
  "src/routes/_authenticated/admin/seller.$id.tsx",
  ...readdirSync("src/components/admin/seller-detail")
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => join("src/components/admin/seller-detail", f)),
];

describe("Admin Seller Detail Cockpit Redesign (/admin/seller/$id)", () => {
  it("normalizes tab query params safely and rejects unknown keys", () => {
    for (const key of SELLER_TAB_KEYS) {
      expect(normalizeSellerTab(key)).toBe(key);
    }
    expect(normalizeSellerTab("unknown")).toBe("ringkasan");
    expect(normalizeSellerTab("<script>")).toBe("ringkasan");
    expect(normalizeSellerTab(null)).toBe("ringkasan");
    expect(normalizeSellerTab(undefined)).toBe("ringkasan");
  });

  it("formats audit actions and store presence labels into clear Indonesian", () => {
    expect(formatAuditAction("seller.approved")).toBe("Pengajuan toko disetujui");
    expect(formatAuditAction("seller.admin_notice_sent")).toBe(
      "Notifikasi admin dikirim ke seller",
    );
    expect(formatAuditAction("custom.event_name")).toBe("custom event name");
    expect(formatRelativePresence(true, null)).toBe("Online sekarang");
    expect(formatRelativePresence(false, null)).toBe("Belum ada aktivitas");
  });

  it("passes anti-slop, dark contrast, and zero off-palette gates across all seller detail files", () => {
    expect(SELLER_DETAIL_FILES.length).toBeGreaterThanOrEqual(5);
    for (const filePath of SELLER_DETAIL_FILES) {
      const src = readFileSync(filePath, "utf8");
      expect(src, `${filePath} contains em dash`).not.toContain("\u2014");
      expect(src, `${filePath} contains Sparkles`).not.toContain("Sparkles");
      expect(src, `${filePath} contains animate-bounce`).not.toContain("animate-bounce");
      expect(src, `${filePath} contains shadow-xl`).not.toContain("shadow-xl");
      expect(src, `${filePath} contains off-palette Tailwind hue`).not.toMatch(
        /\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate|zinc|neutral|red)-[0-9]+\b/,
      );

      const lines = src.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].includes("text-warning-foreground")) continue;
        const ok = /\bbg-warning\b/.test(lines[i]) || lines[i].includes("dark:text-warning");
        expect(ok, `${filePath}:${i + 1} missing dark:text-warning`).toBe(true);
      }
    }
  });

  it("enforces Modern Web Guidance for tabs, responsive tables, copy button, and destructive dialogs", () => {
    const route = readFileSync("src/routes/_authenticated/admin/seller.$id.tsx", "utf8");
    expect(route).toContain('role="tablist"');
    expect(route).toContain('role="tab"');
    expect(route).toContain('role="tabpanel"');
    expect(route).toContain("after:border-b-2 after:border-primary");
    expect(route).toContain("overflow-x-auto");
    expect(route).toContain("validateSearch");

    const shared = readFileSync("src/components/admin/seller-detail/shared.tsx", "utf8");
    expect(shared).toContain('role="status"');
    expect(shared).toContain("\\u00A0");
    expect(shared).toContain('role="region"');
    expect(shared).toContain("tabIndex={0}");

    const gov = readFileSync(
      "src/components/admin/seller-detail/governance-and-audit.tsx",
      "utf8",
    );
    expect(gov).toContain("<AlertDialog");
    expect(gov).toContain("<AlertDialogCancel autoFocus");
    expect(gov).toContain('store.status === "active" || store.status === "suspended"');
    expect(gov).toContain("!store.is_platform");
  });

  it("enforces Security by Design RBAC, bank masking, rate limiting, and audit logging in server functions", () => {
    const fn = readFileSync("src/lib/admin-seller.functions.ts", "utf8");
    expect(fn).toContain("getStoreDetailWorkbench");
    expect(fn).toContain("listStoreCatalogForAdmin");
    expect(fn).toContain("listStoreFinanceOpsForAdmin");
    expect(fn).toContain("listStoreReviewsAndAuditForAdmin");
    expect(fn).toContain("sendSellerNoticeFromAdmin");
    expect(fn).toContain("maskBankNumber(bankRes.data.account_number)");
    expect(fn).toContain("maskBankNumber(w.bank_account_number)");
    expect(fn).toContain('access.permissions.includes("payouts.view")');
    expect(fn).toContain('access.permissions.includes("audit_logs.view")');
    expect(fn).toContain('enforceRateLimit(ctx.userId, "admin.seller.decision")');
    expect(fn).toContain('action_url: "/seller"');
    expect(fn).toContain('write_audit_log');
    expect(fn).toContain("seller.admin_notice_sent");
    expect(fn).not.toContain('"/seller/penarikan"');
  });
});
