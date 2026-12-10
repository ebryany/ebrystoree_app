import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { adminNav, canAccessAdminNavItem } from "@/lib/admin-nav";
import {
  buildDigiflazzRefId,
  classifyDigiflazzRc,
  computeDigiflazzSkuPricing,
  DIGIFLAZZ_STATUS_MAX_AGE_DAYS,
  getPriceListCooldownRemainingSeconds,
  getStatusPollCooldownRemainingSeconds,
  isWithinDigiflazzCutOff,
  isWithinDigiflazzStatusWindow,
} from "@/lib/digiflazz";
import {
  createDigiflazzClient,
  DigiflazzApiError,
  md5Hex,
  verifyDigiflazzWebhookSignature,
} from "@/lib/digiflazz.server";

const MIGRATION_PATH =
  "supabase/migrations/20261210150000_digiflazz_supplier_pulsa_foundation.sql";

describe("Digiflazz Supplier Pulsa & PPOB (Fase 1) - Security, Domain & UI Contracts", () => {
  describe("SQL Migration & Least-Privilege Contracts", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    it("isolates Digiflazz tables inside digiflazz_private with RLS enabled and zero public access", () => {
      expect(sql).toContain("CREATE SCHEMA IF NOT EXISTS digiflazz_private;");
      expect(sql).toContain("REVOKE ALL ON SCHEMA digiflazz_private FROM PUBLIC, anon, authenticated;");
      expect(sql).toContain("ALTER TABLE digiflazz_private.control ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("ALTER TABLE digiflazz_private.catalog_cache ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("ALTER TABLE digiflazz_private.sku_offerings ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("ALTER TABLE digiflazz_private.jobs ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("ALTER TABLE digiflazz_private.webhook_events ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("ALTER TABLE digiflazz_private.sandbox_runs ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("REVOKE ALL ON ALL TABLES IN SCHEMA digiflazz_private FROM PUBLIC, anon, authenticated;");
    });

    it("configures /terasppob storefront target and enforces 85-day hard guard + 65s poll cooldown in SQL", () => {
      expect(sql).toContain("DEFAULT '/terasppob'");
      expect(sql).toContain("interval '85 days'");
      expect(sql).toContain("age_85d_guard_reached");
      expect(sql).toContain("interval '65 seconds'");
    });

    it("keeps auto-refund service_role-only, idempotent via credit_ledger, and reverses platform_revenue_ledger", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.digiflazz_auto_refund_order");
      expect(sql).toContain("digiflazz_auto_refund:");
      expect(sql).toContain("INSERT INTO public.credit_ledger");
      expect(sql).toContain("INSERT INTO public.platform_revenue_ledger");
      expect(sql).toContain("ON CONFLICT (idempotency_key) DO NOTHING");
      expect(sql).toContain(
        "REVOKE ALL ON FUNCTION public.digiflazz_auto_refund_order(uuid, text, uuid) FROM PUBLIC, anon, authenticated;",
      );
      expect(sql).toContain(
        "GRANT EXECUTE ON FUNCTION public.digiflazz_auto_refund_order(uuid, text, uuid) TO service_role;",
      );
    });

    it("requires paused state for credential rotation and verifies dual admin permissions", () => {
      expect(sql).toContain("SUPPLIER_PAUSE_REQUIRED");
      expect(sql).toContain("public.has_permission(_actor_id, 'settings.manage')");
      expect(sql).toContain("public.has_permission(_actor_id, 'payments.verify')");
      expect(sql).toContain("SET search_path = ''");
    });
  });

  describe("RC State Machine, Cut-Off WIB & 85-Day Double-Debit Guard", () => {
    it("classifies success, pending, rate_limited, permanent_fail, and ambiguous_review safely", () => {
      expect(classifyDigiflazzRc("00", "Sukses")).toBe("success");
      expect(classifyDigiflazzRc("03", "Pending")).toBe("pending");
      expect(classifyDigiflazzRc("83", "Gagal")).toBe("rate_limited");
      expect(classifyDigiflazzRc("86", "Gagal")).toBe("rate_limited");

      // Kegagalan permanen terkonfirmasi -> aman auto-refund
      for (const rc of ["02", "43", "51", "54", "55", "60"]) {
        expect(classifyDigiflazzRc(rc, "Gagal")).toBe("permanent_fail");
      }

      // RC ambigu / timeout / saldo kurang / IP whitelist -> DILARANG auto-refund!
      for (const rc of ["01", "41", "44", "45", "49", "50", "99"]) {
        expect(classifyDigiflazzRc(rc, "Gagal")).toBe("ambiguous_review");
        expect(classifyDigiflazzRc(rc, "Pending")).toBe("ambiguous_review");
      }
      // Status mismatch (rc 02 tapi status bukan Gagal) -> tetap ambiguous_review
      expect(classifyDigiflazzRc("02", "Sukses")).toBe("ambiguous_review");
    });

    it("evaluates normal and cross-midnight cut-off windows in WIB (UTC+7)", () => {
      // 2026-12-10T17:00:00Z = 00:00 WIB
      const midnightWib = new Date("2026-12-10T17:00:00Z");
      expect(isWithinDigiflazzCutOff("23:45", "00:15", midnightWib)).toBe(true);
      expect(isWithinDigiflazzCutOff("01:00", "02:00", midnightWib)).toBe(false);

      // 2026-12-10T16:50:00Z = 23:50 WIB
      const lateNightWib = new Date("2026-12-10T16:50:00Z");
      expect(isWithinDigiflazzCutOff("23:45", "00:15", lateNightWib)).toBe(true);

      // 2026-12-10T18:30:00Z = 01:30 WIB
      const earlyMorningWib = new Date("2026-12-10T18:30:00Z");
      expect(isWithinDigiflazzCutOff("01:00", "02:00", earlyMorningWib)).toBe(true);
      expect(isWithinDigiflazzCutOff("23:45", "00:15", earlyMorningWib)).toBe(false);
    });

    it("enforces 85-day status window hard-guard and cooldown calculators", () => {
      const now = new Date("2026-12-10T12:00:00Z");
      const safeDate = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
      const blockedDate = new Date(
        now.getTime() - DIGIFLAZZ_STATUS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000,
      );

      expect(isWithinDigiflazzStatusWindow(safeDate, now).safe).toBe(true);
      expect(isWithinDigiflazzStatusWindow(blockedDate, now)).toMatchObject({
        safe: false,
        reason: "AGE_85D_LIMIT",
      });
      expect(isWithinDigiflazzStatusWindow(null, now).safe).toBe(false);

      const twoMinAgo = new Date(now.getTime() - 120 * 1000).toISOString();
      expect(getPriceListCooldownRemainingSeconds(twoMinAgo, now)).toBe(185);
      const thirtySecAgo = new Date(now.getTime() - 30 * 1000).toISOString();
      expect(getStatusPollCooldownRemainingSeconds(thirtySecAgo, now)).toBe(35);
    });

    it("computes float-safe pricing and valid ref_id", () => {
      const m = computeDigiflazzSkuPricing({
        costIdr: 10_250,
        mode: "fixed",
        marginValue: 1500,
        roundTo: 100,
        costBufferPercent: 3,
      });
      expect(m.sellingPrice).toBe(11_800);
      expect(m.grossProfit).toBe(1_550);
      expect(m.recommendedMaxCost).toBeLessThanOrEqual(m.sellingPrice);
      expect(m.isLoss).toBe(false);

      const ref = buildDigiflazzRefId("SBX", "abc-123-xyz");
      expect(ref).toMatch(/^SBX-[A-Z0-9]+-[A-Z0-9]+$/);
    });
  });

  describe("API Client MD5 Sign, 85-Day Block & Webhook HMAC-SHA1 Fail-Closed", () => {
    it("verifies X-Hub-Signature sha1=<HMAC_SHA1_HEX> fail-closed", () => {
      const raw = Buffer.from('{"data":{"ref_id":"SBX-1","rc":"00","status":"Sukses"}}', "utf8");
      const secret = "super-secret-digiflazz-webhook";
      const validSig = `sha1=${createHmac("sha1", secret).update(raw).digest("hex")}`;

      expect(
        verifyDigiflazzWebhookSignature({ rawBody: raw, headerSignature: validSig, secret }).ok,
      ).toBe(true);

      // Fail-closed: empty secret
      expect(
        verifyDigiflazzWebhookSignature({ rawBody: raw, headerSignature: validSig, secret: "" }),
      ).toEqual({ ok: false, reason: "missing_secret" });

      // Fail-closed: missing or malformed header
      expect(
        verifyDigiflazzWebhookSignature({ rawBody: raw, headerSignature: null, secret }),
      ).toEqual({ ok: false, reason: "missing_signature" });
      expect(
        verifyDigiflazzWebhookSignature({ rawBody: raw, headerSignature: "sha256=deadbeef", secret }),
      ).toEqual({ ok: false, reason: "invalid_format" });

      // Fail-closed: tampered payload
      const tampered = Buffer.from('{"data":{"ref_id":"SBX-1","rc":"00","status":"Gagal"}}', "utf8");
      expect(
        verifyDigiflazzWebhookSignature({ rawBody: tampered, headerSignature: validSig, secret }),
      ).toEqual({ ok: false, reason: "mismatch" });
    });

    it("builds exact Digiflazz MD5 signatures and blocks status checks >= 85 days without network call", async () => {
      const fetcher = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: { deposit: 250000 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

      const client = createDigiflazzClient({
        username: "ebrybuyer",
        apiKey: "dev-synthetic-key",
        mode: "sandbox",
        fetcher: fetcher as unknown as typeof fetch,
      });

      const bal = await client.checkBalance();
      expect(bal.depositIdr).toBe(250000);
      expect(fetcher).toHaveBeenCalledTimes(1);
      const sentBody = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
      expect(sentBody).toEqual({
        cmd: "deposit",
        username: "ebrybuyer",
        sign: md5Hex("ebrybuyerdev-synthetic-keydepo"),
      });

      // Hard-guard 85 hari: WAJIB lempar DigiflazzApiError("age_85d_guard") dan 0 HTTP call tambahan!
      const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      await expect(
        client.checkPrepaidStatus({
          buyerSkuCode: "xld10",
          customerNo: "087800001230",
          refId: "DFZ-OLD-123",
          dispatchedAt: ninetyDaysAgo,
        }),
      ).rejects.toBeInstanceOf(DigiflazzApiError);
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
  });

  describe("Admin Navigation RBAC & Anti-Slop / Accessibility Contracts", () => {
    it("registers /admin/settings/digiflazz under Pengaturan with dual requiredPermissions", () => {
      const allItems = adminNav.flatMap((g) => g.items);
      const item = allItems.find((i) => i.to === "/admin/settings/digiflazz");
      expect(item).toBeDefined();
      expect(item?.requiredPermissions).toEqual(["settings.manage", "payments.verify"]);
      expect(
        canAccessAdminNavItem(item!, { isSuperAdmin: false, permissions: ["settings.manage"] }),
      ).toBe(false);
      expect(
        canAccessAdminNavItem(item!, {
          isSuperAdmin: false,
          permissions: ["settings.manage", "payments.verify"],
        }),
      ).toBe(true);
    });

    it("enforces anti-slop, dark contrast, AlertDialogCancel autoFocus, CopyInlineControl, and ResponsiveTableWrap across all Digiflazz UI files", () => {
      const dir = "src/components/admin/digiflazz";
      const files = [
        "src/routes/_authenticated/admin/settings.digiflazz.tsx",
        ...readdirSync(dir)
          .filter((name) => name.endsWith(".tsx"))
          .map((name) => join(dir, name)),
      ];

      let alertDialogCancelAutoFocusCount = 0;
      for (const filePath of files) {
        const src = readFileSync(filePath, "utf8");
        expect(src, `${filePath} contains em dash`).not.toContain("\u2014");
        expect(src, `${filePath} contains Sparkles`).not.toContain("Sparkles");
        expect(src, `${filePath} contains animate-bounce`).not.toContain("animate-bounce");
        expect(src, `${filePath} contains shadow-xl`).not.toContain("shadow-xl");
        expect(src, `${filePath} contains off-palette color`).not.toMatch(
          /\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate|zinc|neutral|red)-[0-9]+\b/,
        );

        const lines = src.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          if (!line.includes("text-warning-foreground")) continue;
          expect(
            /\bbg-warning\b/.test(line) || line.includes("dark:text-warning"),
            `${filePath}:${i + 1} missing dark:text-warning guard`,
          ).toBe(true);
        }

        if (src.includes("<AlertDialogCancel autoFocus>")) {
          alertDialogCancelAutoFocusCount += 1;
        }
      }

      expect(alertDialogCancelAutoFocusCount).toBeGreaterThanOrEqual(3);

      const routeSrc = readFileSync("src/routes/_authenticated/admin/settings.digiflazz.tsx", "utf8");
      expect(routeSrc).toContain('useCan("settings.manage")');
      expect(routeSrc).toContain('useCan("payments.verify")');
      expect(routeSrc).toContain("ForbiddenState");
      expect(routeSrc).toContain('role="tablist"');
      expect(routeSrc).toContain('role="tabpanel"');

      const sharedSrc = readFileSync("src/components/admin/digiflazz/shared.tsx", "utf8");
      expect(sharedSrc).toContain('role="status"');
      expect(sharedSrc).toContain("\\u00A0");
      expect(sharedSrc).toContain('role="region"');
      expect(sharedSrc).toContain("tabIndex={0}");
    });
  });
});
