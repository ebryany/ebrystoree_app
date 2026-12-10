import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compareSemver } from "@/lib/admin-mobile-release.functions";
import { adminNav, canAccessAdminNavItem } from "@/lib/admin-nav";
import { parseStorefrontConfig } from "@/lib/admin-terasppob.functions";
import {
  _resetGatewayHealthForTest,
  buildTopupFailoverOrder,
  isGatewayDegraded,
  recordGatewayOutcome,
} from "@/lib/payment-gateway-health.server";

describe("Admin Operations Expansion (Runtime/BullMQ, QRIS Failover, TerasPPOB Profit, Mobile Release)", () => {
  describe("QRIS Auto-Failover & Gateway Health Tracking", () => {
    it("orders requested gateway first when healthy and shifts degraded gateway behind healthy fallbacks", () => {
      _resetGatewayHealthForTest();

      const healthyOrder = buildTopupFailoverOrder({
        requested: "digitalpedia",
        enabled: { digitalpedia: true, sennpayy: true, sumopod: true },
      });
      expect(healthyOrder).toEqual(["digitalpedia", "sennpayy", "sumopod"]);

      recordGatewayOutcome("digitalpedia", false, 8200, "timeout");
      expect(isGatewayDegraded("digitalpedia")).toBe(false);
      recordGatewayOutcome("digitalpedia", false, 9100, "timeout");
      expect(isGatewayDegraded("digitalpedia")).toBe(true);

      const failoverOrder = buildTopupFailoverOrder({
        requested: "digitalpedia",
        enabled: { digitalpedia: true, sennpayy: true, sumopod: true },
      });
      expect(failoverOrder).toEqual(["sennpayy", "sumopod", "digitalpedia"]);

      // Recovery resets degraded state immediately
      recordGatewayOutcome("digitalpedia", true, 320);
      expect(isGatewayDegraded("digitalpedia")).toBe(false);
    });

    it("returns empty array when no QRIS gateway is enabled", () => {
      _resetGatewayHealthForTest();
      expect(
        buildTopupFailoverOrder({
          requested: "digitalpedia",
          enabled: { digitalpedia: false, sennpayy: false, sumopod: false },
        }),
      ).toEqual([]);
    });
  });

  describe("TerasPPOB Storefront Config & Mobile SemVer Validation", () => {
    it("sanitizes storefront config strictly without allowing unknown groups or negative thresholds", () => {
      const parsed = parseStorefrontConfig({
        hiddenGroups: ["games", "invalid_group", "games", "lainnya"],
        announcement: "  Cut-off PLN pukul 23.45 WIB  ",
        lowDepositThresholdIdr: -500,
      });
      expect(parsed.hiddenGroups).toEqual(["games", "lainnya"]);
      expect(parsed.announcement).toBe("Cut-off PLN pukul 23.45 WIB");
      expect(parsed.lowDepositThresholdIdr).toBe(100_000);
    });

    it("compares SemVer accurately for force-update validation", () => {
      expect(compareSemver("1.4.4", "1.4.4")).toBe(0);
      expect(compareSemver("1.0.0", "1.4.4")).toBeLessThan(0);
      expect(compareSemver("1.10.0", "1.4.4")).toBeGreaterThan(0);
    });
  });

  describe("RBAC Navigation, Security & Anti-Slop Contracts", () => {
    it("gates /admin/runtime, /admin/terasppob, and /admin/mobile-app with least-privilege permissions", () => {
      const all = adminNav.flatMap((g) => g.items);
      const runtime = all.find((i) => i.to === "/admin/runtime")!;
      const terasppob = all.find((i) => i.to === "/admin/terasppob")!;
      const mobileApp = all.find((i) => i.to === "/admin/mobile-app")!;

      expect(runtime).toBeDefined();
      expect(terasppob).toBeDefined();
      expect(mobileApp).toBeDefined();

      expect(canAccessAdminNavItem(runtime, { isSuperAdmin: false, permissions: [] })).toBe(false);
      expect(
        canAccessAdminNavItem(runtime, { isSuperAdmin: false, permissions: ["audit_logs.view"] }),
      ).toBe(true);

      // TerasPPOB business page requires BOTH settings.manage AND payments.verify
      expect(
        canAccessAdminNavItem(terasppob, { isSuperAdmin: false, permissions: ["settings.manage"] }),
      ).toBe(false);
      expect(
        canAccessAdminNavItem(terasppob, {
          isSuperAdmin: false,
          permissions: ["settings.manage", "payments.verify"],
        }),
      ).toBe(true);

      expect(
        canAccessAdminNavItem(mobileApp, { isSuperAdmin: false, permissions: ["settings.view"] }),
      ).toBe(true);
    });

    it("enforces assertPermission, Zod strict, write_audit_log, AlertDialogCancel autoFocus, and zero slop across all new admin modules", () => {
      const serverFiles = [
        "src/lib/admin-runtime.functions.ts",
        "src/lib/admin-terasppob.functions.ts",
        "src/lib/admin-mobile-release.functions.ts",
      ];
      for (const path of serverFiles) {
        const src = readFileSync(path, "utf8");
        expect(src, `${path} must check assertPermission`).toContain("assertPermission");
        expect(src, `${path} must use Zod .strict()`).toContain(".strict()");
        expect(src, `${path} must write audit log`).toContain("write_audit_log");
        expect(src, `${path} must enforce rate limit`).toContain("enforceRateLimit");
      }

      const routeFiles = [
        "src/routes/_authenticated/admin/runtime.tsx",
        "src/routes/_authenticated/admin/terasppob.tsx",
        "src/routes/_authenticated/admin/mobile-app.tsx",
      ];
      for (const path of routeFiles) {
        const src = readFileSync(path, "utf8");
        expect(src, `${path} contains em dash`).not.toContain("\u2014");
        expect(src, `${path} contains Sparkles`).not.toContain("Sparkles");
        expect(src, `${path} contains off-palette color`).not.toMatch(
          /\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate|zinc|neutral|red)-[0-9]+\b/,
        );
      }

      expect(readFileSync("src/routes/_authenticated/admin/runtime.tsx", "utf8")).toContain(
        "AlertDialogCancel autoFocus",
      );
      expect(readFileSync("src/routes/_authenticated/admin/mobile-app.tsx", "utf8")).toContain(
        "AlertDialogCancel autoFocus",
      );
      expect(readFileSync("src/lib/credit-topup.functions.ts", "utf8")).toContain(
        "buildTopupFailoverOrder",
      );
      expect(readFileSync("src/lib/credit-topup.functions.ts", "utf8")).toContain(
        "recordGatewayOutcome",
      );
    });
  });
});
