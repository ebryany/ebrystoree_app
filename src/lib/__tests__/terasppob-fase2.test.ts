import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  detectIndonesianCarrier,
  formatPpobTargetPreview,
  matchesDetectedCarrier,
  normalizePpobTargetInput,
  parsePpobDenomination,
  PPOB_RECENT_SESSION_PREFIX,
  resolvePpobGroup,
  validatePpobCustomerNo,
} from "@/lib/terasppob";
import { renderWaOrderReceiptImage } from "@/lib/wa-order-receipt-image.server";

const FASE2_MIGRATION =
  "supabase/migrations/20261210160000_digiflazz_terasppob_storefront_checkout.sql";

describe("TerasPPOB Fase 2 (/terasppob, Checkout, Dispatch, Struk SN & WA)", () => {
  describe("SQL Migration Security & Isolation Contracts", () => {
    const sql = readFileSync(FASE2_MIGRATION, "utf8");

    it("keeps digiflazz_public_catalog safe without exposing modal cost or max_cost_idr", () => {
      const fnBody = sql.split("CREATE OR REPLACE FUNCTION public.digiflazz_public_catalog()")[1]
        ?.split("CREATE OR REPLACE FUNCTION public.digiflazz_create_ppob_order")[0] ?? "";
      expect(fnBody.length).toBeGreaterThan(100);
      expect(fnBody).toContain("'selling_price_idr'");
      expect(fnBody).not.toContain("'price_idr'");
      expect(fnBody).not.toContain("'max_cost_idr'");
      expect(fnBody).not.toContain("'seller_name'");
      expect(fnBody).toContain("GRANT EXECUTE ON FUNCTION public.digiflazz_public_catalog() TO anon, authenticated, service_role;");
    });

    it("enforces checkout permission, idempotency, cut-off check, and service_role-only execution", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.digiflazz_create_ppob_order");
      expect(sql).toContain("public.has_permission(_user_id, 'orders.create')");
      expect(sql).toContain("PPOB_SKU_IN_CUTOFF");
      expect(sql).toContain("PPOB_SERVICE_PAUSED");
      expect(sql).toContain("pg_advisory_xact_lock");
      expect(sql).toContain(
        "REVOKE ALL ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;",
      );
      expect(sql).toContain(
        "GRANT EXECUTE ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) TO service_role;",
      );
    });

    it("guards buyer job lookup against IDOR and locks dispatch atomically", () => {
      expect(sql).toContain("CREATE OR REPLACE FUNCTION public.digiflazz_claim_job_for_dispatch");
      expect(sql).toContain("WHERE order_id = o.id AND state = 'queued'");
      expect(sql).toContain("state = 'dispatching'");

      const buyerFn = sql.split("CREATE OR REPLACE FUNCTION public.digiflazz_get_buyer_order_job")[1]
        ?.split("CREATE OR REPLACE FUNCTION public.digiflazz_get_order_job_internal")[0] ?? "";
      expect(buyerFn).toContain("WHERE id = _order_id AND user_id = _user_id");
      expect(buyerFn).not.toContain("actual_cost_idr");
      expect(buyerFn).not.toContain("max_cost_idr");
      expect(buyerFn).not.toContain("buyer_last_saldo");
    });

    it("completes orders, sets digital_order_receipts.ready_at, and notifies buyer with SN on success", () => {
      expect(sql).toContain("SET status = 'completed', completed_at = COALESCE(completed_at, now())");
      expect(sql).toContain("INSERT INTO public.digital_order_receipts");
      expect(sql).toContain("'transitioned_to_succeeded', true");
    });

    it("enforces accepted_by = o.user_id on digital_order_receipts BEFORE completing orders and uses absolute https cb_url", async () => {
      const fixSql = readFileSync(
        "supabase/migrations/20261210170000_digiflazz_fix_receipt_accepted_by_and_completion.sql",
        "utf8",
      );
      const applyFn = fixSql
        .split("CREATE OR REPLACE FUNCTION public.digiflazz_apply_provider_update")[1]
        ?.split("CREATE OR REPLACE FUNCTION public.digiflazz_admin_job_action")[0] ?? "";
      const receiptIdx = applyFn.indexOf("INSERT INTO public.digital_order_receipts");
      const orderCompleteIdx = applyFn.indexOf("SET status = 'completed'");
      expect(receiptIdx).toBeGreaterThan(0);
      expect(orderCompleteIdx).toBeGreaterThan(receiptIdx);
      expect(applyFn).toContain("accepted_by, accepted_at");
      expect(applyFn).toContain("VALUES (o.id, now(), 'accepted', o.user_id, now())");

      const manualFn = fixSql
        .split("CREATE OR REPLACE FUNCTION public.digiflazz_admin_job_action")[1] ?? "";
      expect(manualFn).toContain("INSERT INTO public.digital_order_receipts");
      expect(manualFn).toContain("VALUES (o.id, now(), 'accepted', o.user_id, now())");

      const runtimeSrc = readFileSync("src/lib/digiflazz-runtime.server.ts", "utf8");
      expect(runtimeSrc).toContain("`https://${PORTAL_HOSTS.app}${DIGIFLAZZ_WEBHOOK_PUBLIC_PATH}`");
      expect(runtimeSrc).not.toContain("getPublicWebsiteHref(DIGIFLAZZ_WEBHOOK_PUBLIC_PATH)");
      expect(runtimeSrc).toContain("error: applyErr");

      const adminFnSrc = readFileSync("src/lib/digiflazz-admin.functions.ts", "utf8");
      expect(adminFnSrc).toContain("error: applyErr");

      const { createDigiflazzClient } = await import("@/lib/digiflazz.server");
      const capturedBodies: Array<Record<string, unknown>> = [];
      const client = createDigiflazzClient({
        username: "demo",
        apiKey: "secretkey",
        mode: "production",
        fetcher: (async (_url, init) => {
          capturedBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              data: { ref_id: "DFZ-1", status: "Pending", rc: "03", message: "Pending", sn: "" },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
      });

      await client.createPrepaidTransaction({
        buyerSkuCode: "pre36824181",
        customerNo: "087782462607",
        refId: "DFZ-1",
        cbUrl: "/api/public/suppliers/webhook/digiflazz",
      });
      await client.createPrepaidTransaction({
        buyerSkuCode: "pre36824181",
        customerNo: "087782462607",
        refId: "DFZ-2",
        cbUrl: "https://app.ebrystore.my.id/api/public/suppliers/webhook/digiflazz",
      });
      expect(capturedBodies[0]?.cb_url).toBeUndefined();
      expect(capturedBodies[1]?.cb_url).toBe(
        "https://app.ebrystore.my.id/api/public/suppliers/webhook/digiflazz",
      );
    });
  });

  describe("Carrier Auto-Detection, Category Grouping & Target Validation", () => {
    it("detects Indonesian mobile carriers and normalizes +62 prefix", () => {
      expect(normalizePpobTargetInput("pulsa", "+62 812-3456-7890")).toBe("081234567890");
      expect(normalizePpobTargetInput("pulsa", "628781234567")).toBe("08781234567");
      expect(normalizePpobTargetInput("pln", "5300 0000 0001")).toBe("530000000001");

      const tsel = detectIndonesianCarrier("081234567890");
      expect(tsel?.canonicalBrand).toBe("TELKOMSEL");
      expect(matchesDetectedCarrier("TELKOMSEL", tsel!)).toBe(true);
      expect(matchesDetectedCarrier("XL", tsel!)).toBe(false);

      expect(detectIndonesianCarrier("085156123456")?.canonicalBrand).toBe("by.U");
      expect(detectIndonesianCarrier("085712345678")?.canonicalBrand).toBe("INDOSAT");
      expect(detectIndonesianCarrier("087800001230")?.canonicalBrand).toBe("XL");
      expect(detectIndonesianCarrier("083812345678")?.canonicalBrand).toBe("AXIS");
      expect(detectIndonesianCarrier("089612345678")?.canonicalBrand).toBe("TRI");
      expect(detectIndonesianCarrier("088212345678")?.canonicalBrand).toBe("SMARTFREN");
      expect(detectIndonesianCarrier("021123456")).toBeNull();
    });

    it("maps Digiflazz categories and validates customer target numbers strictly", () => {
      expect(resolvePpobGroup("Pulsa")).toBe("pulsa");
      expect(resolvePpobGroup("Data")).toBe("data");
      expect(resolvePpobGroup("PLN")).toBe("pln");
      expect(resolvePpobGroup("E-Money")).toBe("ewallet");
      expect(resolvePpobGroup("Games")).toBe("games");

      expect(validatePpobCustomerNo("pulsa", "+6281234567890")).toEqual({
        ok: true,
        normalized: "081234567890",
      });
      expect(validatePpobCustomerNo("pulsa", "08123").ok).toBe(false);
      expect(validatePpobCustomerNo("pln", "530000000001")).toEqual({
        ok: true,
        normalized: "530000000001",
      });
      expect(validatePpobCustomerNo("pln", "12345").ok).toBe(false);
    });

    it("parses denomination headlines, formats target previews, and scopes recent storage under logout-cleared prefix", () => {
      expect(parsePpobDenomination("Telkomsel 10.000", "TELKOMSEL", "Pulsa", "Umum")).toEqual({
        headline: "10.000",
        subtitle: "Pulsa Reguler",
        faceValueIdr: 10000,
      });
      expect(parsePpobDenomination("Telkomsel 50000", "TELKOMSEL", "Pulsa", "Transfer")).toEqual({
        headline: "50.000",
        subtitle: "Pulsa Transfer",
        faceValueIdr: 50000,
      });
      expect(parsePpobDenomination("Token PLN 20.000", "PLN", "PLN", "Umum")).toEqual({
        headline: "20.000",
        subtitle: "Token Listrik Prabayar",
        faceValueIdr: 20000,
      });
      expect(parsePpobDenomination("GoPay 25.000", "GoPay", "E-Money", "Umum")).toEqual({
        headline: "25.000",
        subtitle: "E-Money",
        faceValueIdr: null,
      });

      expect(formatPpobTargetPreview("pulsa", "081234567890")).toBe("0812-3456-7890");
      expect(formatPpobTargetPreview("pln", "530000000001")).toBe("5300 0000 0001");
      expect(formatPpobTargetPreview("games", "123456789")).toBe("123456789");

      expect(PPOB_RECENT_SESSION_PREFIX.startsWith("ebrystore.checkout.")).toBe(true);
    });
  });

  describe("WhatsApp Receipt Image SN Rendering & Settlement Hook Order", () => {
    it("renders a valid JPEG WhatsApp receipt image with Nomor Tujuan and 20-digit Token PLN SN", async () => {
      const rendered = await renderWaOrderReceiptImage({
        variant: "paid",
        orderNumber: "EBS-PPOB-20261210",
        buyerName: "Budi Santoso",
        timestampIso: "2026-12-10T06:30:00Z",
        paymentMethodLabel: "Saldo Ebrystore",
        items: [{ name: "Token PLN 20.000 (530000000001)", quantity: 1, total: 21500 }],
        subtotal: 21500,
        adminFee: 0,
        totalPayable: 21500,
        ppobInfo: {
          customerNo: "530000000001",
          skuCode: "pln20",
          customerLabel: "BUDI SANTOSO (R1M/900VA)",
          serialNumber: "1234-5678-9012-3456-7890",
        },
      });
      expect(rendered.mimetype).toBe("image/jpeg");
      expect(rendered.filename).toBe("struk-lunas-EBS-PPOB-20261210.jpg");
      const buf = Buffer.from(rendered.base64, "base64");
      expect(buf.length).toBeGreaterThan(8000);
      // JPEG magic bytes FF D8 FF
      expect(buf[0]).toBe(0xff);
      expect(buf[1]).toBe(0xd8);
      expect(buf[2]).toBe(0xff);
    });

    it("triggers Digiflazz fulfillment before WA/Email dispatch inside runPostOrderSettlementHooks", () => {
      const src = readFileSync("src/lib/payment-reconciliation.server.ts", "utf8");
      const dfIdx = src.indexOf("triggerDigiflazzFulfillmentForOrder");
      const waIdx = src.indexOf("dispatchWhatsAppOrders");
      expect(dfIdx).toBeGreaterThan(0);
      expect(waIdx).toBeGreaterThan(dfIdx);
    });
  });

  describe("Storefront & Receipt UI Anti-Slop & Accessibility Contracts", () => {
    it("maintains zero em-dash, zero Sparkles, zero off-palette classes, dark-mode warning guard, and accessible ARIA/Choice-Card patterns", () => {
      const files = [
        "src/routes/terasppob.tsx",
        "src/components/terasppob/ppob-storefront.tsx",
        "src/components/terasppob/ppob-hero-strip.tsx",
        "src/components/terasppob/ppob-target-card.tsx",
        "src/components/terasppob/ppob-nominal-grid.tsx",
        "src/components/terasppob/ppob-checkout-ticket.tsx",
        "src/components/ebry/ppob-receipt-slot.tsx",
      ];
      for (const filePath of files) {
        const src = readFileSync(filePath, "utf8");
        expect(src, `${filePath} contains em dash`).not.toContain("\u2014");
        expect(src, `${filePath} contains Sparkles`).not.toContain("Sparkles");
        expect(src, `${filePath} contains off-palette color`).not.toMatch(
          /\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate|zinc|neutral|red)-[0-9]+\b/,
        );
        for (const line of src.split("\n")) {
          if (line.includes("text-warning-foreground")) {
            expect(
              line.includes("dark:text-warning") || line.includes("bg-warning "),
              `${filePath} missing dark-mode guard for text-warning-foreground: ${line.trim()}`,
            ).toBe(true);
          }
        }
      }

      const hero = readFileSync("src/components/terasppob/ppob-hero-strip.tsx", "utf8");
      expect(hero).toContain('role="tablist"');
      expect(hero).toContain('role="tab"');
      expect(hero).toContain("aria-selected=");
      expect(hero).not.toContain("bg-primary ");
      expect(hero).not.toContain("backdrop-blur");
      expect(hero).not.toContain("ArrowUpRight");

      const storefront = readFileSync("src/components/terasppob/ppob-storefront.tsx", "utf8");
      expect(storefront).toContain("overflow-x-clip");
      expect(storefront).toContain("w-full min-w-0 space-y-4 sm:space-y-5 lg:col-span-7");

      const pageShell = readFileSync("src/components/page-shell.tsx", "utf8");
      expect(pageShell).toContain("min-w-0 flex-1");

      const targetCard = readFileSync("src/components/terasppob/ppob-target-card.tsx", "utf8");
      expect(targetCard).toContain("aria-describedby={describedByIds}");
      expect(targetCard).toContain("aria-invalid=");
      expect(targetCard).toContain("lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-5");

      const nominalGrid = readFileSync("src/components/terasppob/ppob-nominal-grid.tsx", "utf8");
      expect(nominalGrid).toContain("<fieldset");
      expect(nominalGrid).toContain('type="radio"');
      expect(nominalGrid).toContain("has-[:checked]:border-primary");
      expect(nominalGrid).toContain("w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto");
      expect(nominalGrid).toContain('selected ? "text-primary" : "text-foreground"');
      expect(nominalGrid).toContain("line-through");
      expect(nominalGrid).toContain("<details");
      expect(nominalGrid).not.toContain("min-h-7");
      expect(nominalGrid).not.toContain("-mx-4");

      const ticket = readFileSync("src/components/terasppob/ppob-checkout-ticket.tsx", "utf8");
      expect(ticket).toContain('type="radio"');
      expect(ticket).toContain("aria-expanded=");
      expect(ticket).toContain("hidden space-y-4 lg:sticky lg:top-20 lg:col-span-5 lg:block");
      expect(ticket).toContain("<dialog");
      expect(ticket).toContain("teras-sheet-dialog");
      expect(ticket).toContain('closedby: "any"');
      expect(ticket).toContain("ppob_payment_mode_mobile");
      expect(ticket).not.toContain("backdrop-blur");

      const mobileNav = readFileSync("src/components/ebry/mobile-bottom-nav.tsx", "utf8");
      expect(mobileNav).toMatch(/WORKSPACE_ROUTE_RE[\s\S]*terasppob/);

      const slot = readFileSync("src/components/ebry/ppob-receipt-slot.tsx", "utf8");
      expect(slot).toContain('role="status"');
      expect(slot).toContain("\\u00A0");
    });
  });
});
