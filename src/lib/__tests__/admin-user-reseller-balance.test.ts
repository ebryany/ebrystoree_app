import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  computeDigiflazzResellerPricePreview,
  DIGIFLAZZ_RESELLER_TIER_PRESETS,
} from "@/lib/digiflazz";
import { DIGIFLAZZ_TAB_KEYS, normalizeDigiflazzTab } from "@/components/admin/digiflazz/shared";

const MIGRATION_PATH =
  "supabase/migrations/20261210180000_admin_user_reseller_balance_and_digiflazz_resellers.sql";

describe("Owner User Edit (2 Opsi Reseller + Edit Saldo) & Tab Reseller Digiflazz", () => {
  describe("Reseller Digiflazz Anti-Loss Price Calculator", () => {
    it("computes fixed discount, percent discount, and at_cost_plus safely without ever selling below modal", () => {
      // Potongan flat normal
      expect(
        computeDigiflazzResellerPricePreview({
          retailPriceIdr: 11_500,
          costIdr: 10_200,
          discountMode: "fixed",
          discountValue: 500,
        }),
      ).toEqual({
        resellerPriceIdr: 11_000,
        savingsIdr: 500,
        ownerProfitIdr: 800,
        flooredByCost: false,
      });

      // Potongan flat melebihi margin -> ditahan di modal (owner 0 rugi)
      expect(
        computeDigiflazzResellerPricePreview({
          retailPriceIdr: 11_500,
          costIdr: 10_200,
          discountMode: "fixed",
          discountValue: 5_000,
        }),
      ).toEqual({
        resellerPriceIdr: 10_200,
        savingsIdr: 1_300,
        ownerProfitIdr: 0,
        flooredByCost: true,
      });

      // Diskon persentase -> tetap dijaga >= modal
      expect(
        computeDigiflazzResellerPricePreview({
          retailPriceIdr: 20_000,
          costIdr: 19_000,
          discountMode: "percent",
          discountValue: 10,
        }),
      ).toEqual({
        resellerPriceIdr: 19_000,
        savingsIdr: 1_000,
        ownerProfitIdr: 0,
        flooredByCost: true,
      });

      // Modal + fee flat (skema konter/agen pulsa)
      expect(
        computeDigiflazzResellerPricePreview({
          retailPriceIdr: 11_500,
          costIdr: 10_200,
          discountMode: "at_cost_plus",
          discountValue: 250,
        }),
      ).toEqual({
        resellerPriceIdr: 10_450,
        savingsIdr: 1_050,
        ownerProfitIdr: 250,
        flooredByCost: false,
      });

      // Modal + fee terlalu besar -> tidak melebihi harga retail
      expect(
        computeDigiflazzResellerPricePreview({
          retailPriceIdr: 11_500,
          costIdr: 10_200,
          discountMode: "at_cost_plus",
          discountValue: 5_000,
        }),
      ).toEqual({
        resellerPriceIdr: 11_500,
        savingsIdr: 0,
        ownerProfitIdr: 1_300,
        flooredByCost: false,
      });

      expect(DIGIFLAZZ_RESELLER_TIER_PRESETS.vip.discountMode).toBe("at_cost_plus");
    });
  });

  describe("SQL Migration Security, Least-Privilege & Ledger Integrity Contracts", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    it("isolates reseller tables inside private schemas with RLS enabled and zero public grants", () => {
      expect(sql).toContain("CREATE TABLE IF NOT EXISTS digiflazz_private.resellers");
      expect(sql).toContain("ALTER TABLE digiflazz_private.resellers ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("REVOKE ALL ON TABLE digiflazz_private.resellers FROM PUBLIC, anon, authenticated;");

      expect(sql).toContain("CREATE TABLE IF NOT EXISTS lhie_private.user_reseller_access");
      expect(sql).toContain("ALTER TABLE lhie_private.user_reseller_access ENABLE ROW LEVEL SECURITY;");
      expect(sql).toContain("REVOKE ALL ON TABLE lhie_private.user_reseller_access FROM PUBLIC, anon, authenticated;");
    });

    it("locks owner user edit and balance adjustment strictly to super_admin, append-only credit_ledger, advisory lock, and idempotency", () => {
      const updateFn =
        sql
          .split("CREATE OR REPLACE FUNCTION public.admin_owner_update_user")[1]
          ?.split("CREATE OR REPLACE FUNCTION public.admin_owner_adjust_user_balance")[0] ?? "";
      expect(updateFn).toContain("IF NOT public.is_super_admin(_actor_id) THEN");
      expect(updateFn).toContain("RAISE EXCEPTION 'OWNER_ONLY';");
      expect(updateFn).toContain("PERFORM set_config('ebry.reseller_write', 'on', true);");
      expect(updateFn).toContain("INSERT INTO public.audit_logs");

      const balFn =
        sql
          .split("CREATE OR REPLACE FUNCTION public.admin_owner_adjust_user_balance")[1]
          ?.split("CREATE OR REPLACE FUNCTION public.digiflazz_admin_resellers_overview")[0] ?? "";
      expect(balFn).toContain("IF NOT public.is_super_admin(_actor_id) THEN");
      expect(balFn).toContain("RAISE EXCEPTION 'OWNER_ONLY';");
      expect(balFn).toContain("pg_advisory_xact_lock");
      expect(balFn).toContain("INSUFFICIENT_BALANCE");
      expect(balFn).toContain("INSERT INTO public.credit_ledger");
      expect(balFn).toContain("'adjustment'");
      expect(balFn).toContain("'admin_bal:' || v_clean_idem");
      expect(balFn).toContain("INSERT INTO public.audit_logs");
      expect(balFn).toContain("GRANT EXECUTE ON FUNCTION public.admin_owner_adjust_user_balance");
      expect(balFn).toContain("TO service_role;");
    });

    it("wires reseller pricing and daily limit into digiflazz_create_ppob_order without leaking modal in digiflazz_catalog_for_user", () => {
      const catFn =
        sql
          .split("CREATE OR REPLACE FUNCTION public.digiflazz_catalog_for_user")[1]
          ?.split("CREATE OR REPLACE FUNCTION public.digiflazz_create_ppob_order")[0] ?? "";
      expect(catFn).toContain("digiflazz_private.compute_reseller_price");
      expect(catFn).not.toContain("'cost_idr'");
      expect(catFn).not.toContain("'max_cost_idr'");
      expect(catFn).not.toContain("'price_idr'");

      const createFn = sql.split("CREATE OR REPLACE FUNCTION public.digiflazz_create_ppob_order")[1] ?? "";
      expect(createFn).toContain("digiflazz_private.compute_reseller_price");
      expect(createFn).toContain("PPOB_RESELLER_DAILY_LIMIT");
      expect(createFn).toContain("reseller_discount_idr");
    });

    it("casts public.user_roles.role enum to text in digiflazz_admin_resellers_overview hotfix migration", () => {
      const hotfixSql = readFileSync(
        "supabase/migrations/20261210190000_fix_digiflazz_resellers_overview_role_cast.sql",
        "utf8",
      );
      expect(hotfixSql).toContain("COALESCE(array_agg(ur.role::text ORDER BY ur.role::text), ARRAY[]::text[])");
      expect(hotfixSql).not.toContain("array_agg(ur.role ORDER BY ur.role)");
      expect(hotfixSql).toContain("SECURITY DEFINER");
      expect(hotfixSql).toContain("SET search_path = ''");
      expect(hotfixSql).toContain(
        "REVOKE ALL ON FUNCTION public.digiflazz_admin_resellers_overview(uuid) FROM PUBLIC, anon, authenticated;",
      );
      expect(hotfixSql).toContain(
        "GRANT EXECUTE ON FUNCTION public.digiflazz_admin_resellers_overview(uuid) TO service_role;",
      );
    });
  });

  describe("Backend Guard, Digiflazz Tab Registration & UI Anti-Slop Contracts", () => {
    it("registers the reseller tab in /admin/settings/digiflazz", () => {
      expect(DIGIFLAZZ_TAB_KEYS).toContain("reseller");
      expect(normalizeDigiflazzTab("reseller")).toBe("reseller");
      expect(normalizeDigiflazzTab("unknown")).toBe("koneksi");
    });

    it("enforces super_admin, strict Zod validation, integer amount regex, and anti-slop across user & reseller UI", () => {
      const serverFnSrc = readFileSync("src/lib/admin-user-management.functions.ts", "utf8");
      expect(serverFnSrc).toContain("if (!access.isSuperAdmin)");
      expect(serverFnSrc).toContain(".strict()");
      expect(serverFnSrc).toContain("/^\\d+$/");
      expect(serverFnSrc).toContain("enforceRateLimit");

      const uiFiles = [
        "src/routes/_authenticated/admin/pengguna.tsx",
        "src/components/admin/users/user-edit-dialogs.tsx",
        "src/components/admin/digiflazz/resellers-tab.tsx",
        "src/routes/_authenticated/admin/settings.digiflazz.tsx",
      ];
      for (const filePath of uiFiles) {
        const src = readFileSync(filePath, "utf8");
        expect(src, `${filePath} contains em dash`).not.toContain("\u2014");
        expect(src, `${filePath} contains Sparkles`).not.toContain("Sparkles");
        expect(src, `${filePath} contains off-palette color`).not.toMatch(
          /\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate|zinc|neutral|red)-[0-9]+\b/,
        );
        for (const line of src.split(/\r?\n/)) {
          if (line.includes("text-warning-foreground")) {
            expect(
              line.includes("dark:text-warning") || /\bbg-warning\b/.test(line),
              `${filePath} missing dark:text-warning guard: ${line.trim()}`,
            ).toBe(true);
          }
        }
      }

      const pengguna = readFileSync("src/routes/_authenticated/admin/pengguna.tsx", "utf8");
      expect(pengguna).toContain('if (!canView) return <ForbiddenState permission="users.view" />');
      expect(pengguna).toContain("OwnerEditUserDialog");
      expect(pengguna).toContain("OwnerAdjustBalanceDialog");

      const dialogs = readFileSync("src/components/admin/users/user-edit-dialogs.tsx", "utf8");
      expect(dialogs).toContain("Reseller Produk Digital");
      expect(dialogs).toContain("Reseller Produk Digiflazz");
      expect(dialogs).toContain("<AlertDialogCancel autoFocus");
      expect(dialogs).toContain("overscroll-contain");

      const tab = readFileSync("src/components/admin/digiflazz/resellers-tab.tsx", "utf8");
      expect(tab).toContain("ResponsiveTableWrap");
      expect(tab).toContain("CopyInlineControl");
      expect(tab).toContain("<AlertDialogCancel autoFocus");
    });
  });
});
