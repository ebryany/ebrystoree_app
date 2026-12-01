import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "../crypto.server";
import { runLhieJob, type LhieJob, type LhieJobStore } from "../lhie-fulfillment.server";
import { createLhieStoreClient } from "../lhie-store.server";

const modulePath = process.env["EBRY_PGLITE_MODULE"];
const buyer = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const approver = "10000000-0000-4000-8000-000000000003";
const sku = "10000000-0000-4000-8000-000000000004";
const skuLocal = "10000000-0000-4000-8000-000000000005";
const supplierOrder = "10000000-0000-4000-8000-000000000006";

interface FixtureDb {
  exec(sql: string): Promise<unknown>;
  query<T = unknown>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

function definition(file: string, name: string) {
  const text = readFileSync(`supabase/migrations/${file}`, "utf8");
  const start = text.indexOf(`FUNCTION public.${name}(`);
  const tag = text.slice(start).match(/\bAS (\$\w*\$)/)?.[1];
  if (!tag || start < 0) throw new Error(`SQL fixture cannot find ${name}`);
  const body = text.indexOf(`AS ${tag}`, start) + 3 + tag.length;
  return `CREATE ${text.slice(start, text.indexOf(`${tag};`, body) + tag.length + 1)}`;
}

describe.skipIf(!modulePath)("Lhie pilot PostgreSQL fixture", () => {
  it("runs checkout, all settlement paths, approval, persisted worker replay and owner-only delivery", async () => {
    const { PGlite } = createRequire(import.meta.url)(modulePath!) as {
      PGlite: new () => FixtureDb;
    };
    const db = new PGlite();
    const scalar = async <T>(sql: string, args?: unknown[]) =>
      (await db.query<{ r: T }>(sql, args)).rows[0]?.r;
    const act = async (role: "fixture" | "authenticated" | "service_role", actor = "") => {
      await db.exec(role === "fixture" ? "RESET ROLE" : `RESET ROLE; SET ROLE ${role}`);
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [actor]);
    };
    try {
      vi.stubEnv("SETTINGS_ENCRYPTION_KEY", Buffer.alloc(32, 17).toString("base64"));
      await db.exec(readFileSync("supabase/tests/lhie_pilot_fixture.sql", "utf8"));
      await db.exec(
        readFileSync("supabase/migrations/20261130120000_lhie_supplier_pilot.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201060000_lhie_admin_credentials.sql", "utf8"),
      );
      for (const [file, name] of [
        ["20261003120000_marketplace_service_finance_dispatch.sql", "settle_gateway_payment"],
        ["20261124120000_backend_security_hardening.sql", "verify_manual_payment"],
        ["20261004170000_credit_autopay.sql", "apply_credit_to_order"],
        ["20261002120000_digital_order_receipt.sql", "get_my_digital_receipt"],
        ["20261002120000_digital_order_receipt.sql", "confirm_digital_receipt"],
      ]) {
        await db.exec(definition(file, name));
      }
      await db.query("INSERT INTO auth.users VALUES ($1),($2),($3)", [buyer, other, approver]);
      await db.query("INSERT INTO profiles(id) VALUES ($1),($2)", [buyer, other]);
      await db.query(
        "INSERT INTO digital_products(id,name,slug) VALUES ($1,'Lhie','lhie'),($2,'Local','local')",
        [sku, skuLocal],
      );
      const available = (id = sku) => scalar("SELECT public.lhie_product_available($1) AS r", [id]);
      const credential = "a".repeat(64);
      const replacement = "b".repeat(64);
      const generation = () =>
        scalar<string>("SELECT public.lhie_admin_state($1)->>'generation' AS r", [approver]);
      const quote = (orderId: string, version: string | undefined) =>
        scalar("SELECT public.lhie_record_quote($1,22000,$2,$3) AS r", [
          orderId,
          credential,
          version,
        ]);
      const pause = (paused: boolean, actor = approver) =>
        scalar("SELECT public.lhie_admin_config($1,$2) AS r", [actor, paused]);
      const approve = (orderId: string, actor = approver, key = credential) =>
        scalar("SELECT public.approve_lhie_purchase($1,$2,22000,$3) AS r", [actor, orderId, key]);
      const claim = (orderId: string, key = credential) =>
        scalar<LhieJob>("SELECT public.claim_lhie_job($1,$2) AS r", [orderId, key]);
      const quoteAndApprove = async (orderId: string) => {
        await act("service_role");
        expect(await quote(orderId, await generation())).toBe(true);
        await approve(orderId);
      };
      const saveCreds = (
        actor: string,
        keyEnc: string | null = null,
        enabled: boolean | null = null,
        clearKey = false,
      ) =>
        scalar("SELECT public.lhie_save_credentials($1,$2,$3,$4) AS r", [
          actor,
          keyEnc,
          enabled,
          clearKey,
        ]);
      await act("authenticated", buyer);
      await expect(pause(false)).rejects.toMatchObject({ code: "42501" });
      await expect(saveCreds(buyer, encryptSecret("synthetic-lhie-key"))).rejects.toMatchObject({
        code: "42501",
      });
      await expect(scalar("SELECT public.lhie_read_credentials() AS r")).rejects.toMatchObject({
        code: "42501",
      });
      await act("service_role");
      await expect(pause(false, buyer)).rejects.toThrow("FORBIDDEN");
      await expect(saveCreds(buyer, encryptSecret("synthetic-lhie-key"))).rejects.toThrow(
        "FORBIDDEN",
      );
      await expect(scalar("SELECT public.lhie_admin_state($1) AS r", [buyer])).rejects.toThrow(
        "FORBIDDEN",
      );
      await expect(pause(false)).rejects.toThrow("SUPPLIER_KEY_REQUIRED");
      await expect(saveCreds(approver, "plaintext-key", true)).rejects.toThrow(
        "INVALID_SUPPLIER_CREDENTIALS",
      );
      await expect(saveCreds(approver, null, true)).rejects.toThrow("SUPPLIER_KEY_REQUIRED");
      const encryptedKey = encryptSecret("synthetic-lhie-key")!;
      await saveCreds(approver, encryptedKey, true);
      const readCreds = await scalar<{ enabled: boolean; has_key: boolean; api_key_enc: string }>(
        "SELECT public.lhie_read_credentials() AS r",
      );
      expect(readCreds).toMatchObject({ enabled: true, has_key: true, api_key_enc: encryptedKey });
      expect(decryptSecret(readCreds!.api_key_enc)).toBe("synthetic-lhie-key");
      const adminSnap = await scalar<Record<string, unknown>>(
        "SELECT public.lhie_admin_state($1) AS r",
        [approver],
      );
      expect(adminSnap).toMatchObject({ enabled: true, has_key: true });
      expect(JSON.stringify(adminSnap)).not.toContain(encryptedKey);
      expect(JSON.stringify(adminSnap)).not.toContain("synthetic-lhie-key");
      await expect(pause(false)).rejects.toThrow("SUPPLIER_UNAVAILABLE");
      await scalar("SELECT public.lhie_admin_config($1,NULL,$2,'1234567',24000) AS r", [
        approver,
        sku,
      ]);
      expect(await available()).toBe(false);
      expect(await available(skuLocal)).toBeNull();
      await act("service_role");
      await scalar(
        "SELECT public.lhie_record_availability($1,'1234567',24000,true,now() - interval '6 minutes') AS r",
        [sku],
      );
      await expect(pause(false)).rejects.toThrow("SUPPLIER_UNAVAILABLE");
      await act("service_role");
      await scalar("SELECT public.lhie_record_availability($1,'1234567',24000,true,now()) AS r", [
        sku,
      ]);
      await pause(false);
      await act("authenticated", buyer);
      const checkout = (key: string, product = sku, qty = 1) =>
        scalar<{ order_id: string; duplicate: boolean }>(
          "SELECT public.create_digital_order($1,$2,$3) AS r",
          [product, qty, key],
        );
      await expect(checkout("local-order", skuLocal)).rejects.toThrow("OUT_OF_STOCK");
      await expect(checkout("multi-order", sku, 2)).rejects.toThrow("INVALID_SUPPLIER_QUANTITY");
      const primary = (await checkout("gateway-fixture"))!.order_id;
      await expect(checkout("second-order-blocked")).rejects.toThrow("SUPPLIER_UNAVAILABLE");
      const setStatus = async (id: string, status: string) => {
        await act("fixture");
        await db.query("UPDATE orders SET status=$2 WHERE id=$1", [id, status]);
        await act("authenticated", buyer);
      };
      // Release the single slot between fixture orders so each settlement path can be exercised below.
      await setStatus(primary, "cancelled");
      const saldo = (await checkout("balance-fixture"))!.order_id;
      await setStatus(saldo, "cancelled");
      const manual = (await checkout("manual-fixture"))!.order_id;
      await setStatus(manual, "cancelled");
      const inFlight = (await checkout("refund-race-fixture"))!.order_id;
      expect(await checkout("gateway-fixture")).toEqual({
        order_id: primary,
        order_number: expect.any(String),
        duplicate: true,
      });
      await expect(quote(primary, supplierOrder)).rejects.toMatchObject({ code: "42501" });
      await expect(claim(primary)).rejects.toMatchObject({ code: "42501" });
      await expect(db.exec("SELECT * FROM lhie_private.jobs")).rejects.toMatchObject({
        code: "42501",
      });

      await act("fixture");
      await db.query("UPDATE orders SET status='awaiting_payment' WHERE id IN ($1,$2,$3)", [
        primary,
        saldo,
        manual,
      ]);
      await db.query(
        "UPDATE lhie_private.product_mapping SET lhie_product_id = '8888888' WHERE product_id = $1",
        [sku],
      );
      await db.query(
        "INSERT INTO product_stock_codes(product_id,status,code) VALUES ($1,'available','synthetic-local')",
        [sku],
      );
      await act("service_role");
      expect(await claim(primary)).toBeNull();
      await act("fixture");
      const pay = `SELECT public.settle_gateway_payment(id,'gateway','synthetic-reference',expected_amount,'qris') AS r
        FROM payments WHERE order_id = $1`;
      expect(await scalar(pay, [primary])).toMatchObject({
        payment_status: "paid",
        stock_missing: 0,
      });
      expect(await scalar(pay, [primary])).toMatchObject({ already_settled: true });
      expect(await scalar(pay, [inFlight])).toMatchObject({ payment_status: "paid" });
      await db.query(
        "INSERT INTO credit_ledger(user_id,direction,amount) VALUES ($1,'credit',30000)",
        [buyer],
      );
      await act("authenticated", buyer);
      expect(
        await scalar("SELECT public.apply_credit_to_order($1,30000) AS r", [saldo]),
      ).toMatchObject({ settled: true });

      await act("fixture");
      await db.query("UPDATE orders SET status='payment_under_review' WHERE id=$1", [manual]);
      const paymentId = await scalar<string>(
        "UPDATE payments SET status='waiting_verification' WHERE order_id=$1 RETURNING id AS r",
        [manual],
      );
      await db.query(
        'INSERT INTO storage.objects VALUES (\'payment-proofs\',$1,\'{"size":100,"mimetype":"image/png"}\')',
        [`${buyer}/synthetic.png`],
      );
      await db.query(
        "INSERT INTO manual_payment_proofs(payment_id,customer_id,status,amount_claimed,file_path) VALUES ($1,$2,'submitted',30000,$3)",
        [paymentId, buyer, `${buyer}/synthetic.png`],
      );
      await act("authenticated", approver);
      expect(
        await scalar("SELECT public.verify_manual_payment($1,'approved') AS r", [paymentId]),
      ).toMatchObject({ payment_status: "paid" });
      await act("fixture");
      expect(
        await scalar(
          "SELECT count(*)::int AS r FROM lhie_private.jobs WHERE state='awaiting_approval' AND lhie_product_id='1234567'",
        ),
      ).toBe(4);
      expect(
        await scalar("SELECT status AS r FROM product_stock_codes WHERE product_id=$1", [sku]),
      ).toBe("available");
      expect(await scalar("SELECT public.stock_code_demand() AS r")).toEqual(
        expect.arrayContaining([expect.objectContaining({ product_id: sku, waiting: 0 })]),
      );
      const entitlement = await scalar<string>(
        "SELECT id AS r FROM digital_entitlements WHERE order_id=$1",
        [primary],
      );

      await act("authenticated", buyer);
      await expect(approve(primary)).rejects.toMatchObject({ code: "42501" });
      await expect(
        scalar("SELECT public.confirm_digital_receipt($1) AS r", [primary]),
      ).rejects.toThrow("DELIVERY_NOT_READY");
      expect(await scalar("SELECT public.lhie_order_progress($1) AS r", [primary])).toBe(
        "awaiting_approval",
      );
      await act("authenticated", other);
      expect(await scalar("SELECT public.lhie_order_progress($1) AS r", [primary])).toBeNull();
      await act("service_role");
      await expect(approve(primary, buyer)).rejects.toThrow("FORBIDDEN");
      await expect(
        scalar("SELECT public.approve_lhie_purchase($1,$2,25000,$3) AS r", [
          approver,
          primary,
          credential,
        ]),
      ).rejects.toThrow("SUPPLIER_COST_LIMIT");
      await expect(approve(primary)).rejects.toThrow("SUPPLIER_QUOTE_REQUIRED");
      expect(await quote(primary, await generation())).toBe(true);
      await expect(approve(primary, approver, replacement)).rejects.toThrow(
        "SUPPLIER_QUOTE_REQUIRED",
      );
      await quoteAndApprove(primary);
      await expect(approve(primary)).rejects.toThrow("INVALID_STATE");

      const store: LhieJobStore = {
        claim: async (id) => {
          await act("service_role");
          return (await claim(id)) ?? null;
        },
        beginPurchase: async (id, lease) =>
          Boolean(await scalar("SELECT public.begin_lhie_purchase($1,$2) AS r", [id, lease])),
        finish: async (args) =>
          Boolean(
            await scalar("SELECT public.finish_lhie_job($1,$2,$3,$4,$5,$6,$7,$8,$9) AS r", [
              args._order_id,
              args._lease,
              args._result,
              "_supplier_order_id" in args ? args._supplier_order_id : null,
              "_invoice" in args ? args._invoice : null,
              "_unit_id" in args ? args._unit_id : null,
              "_ciphertext" in args ? args._ciphertext : null,
              "_retry_after" in args ? args._retry_after : null,
              "_reason" in args ? args._reason : null,
            ]),
          ),
      };
      const abandoned = await store.claim(primary);
      expect(abandoned?.state).toBe("approved");
      expect(await store.claim(primary)).toBeNull();
      const oldGeneration = await generation();
      await pause(true);
      await act("authenticated", buyer);
      expect(await available()).toBe(false);
      await expect(checkout("paused-checkout")).rejects.toThrow("SUPPLIER_UNAVAILABLE");
      await act("service_role");
      expect(await scalar("SELECT public.lhie_next_work() AS r")).toMatchObject({ order_id: null });
      expect(await store.beginPurchase(primary, abandoned!.lease)).toBe(false);
      await pause(false);
      const staleQuote = await store.claim(primary);
      expect(await store.beginPurchase(primary, staleQuote!.lease)).toBe(false);
      expect(await quote(primary, oldGeneration)).toBe(false);
      await quoteAndApprove(primary);
      const renewed = await store.claim(primary);
      await act("fixture");
      await db.query("UPDATE lhie_private.jobs SET next_attempt_at=now() WHERE order_id=$1", [
        primary,
      ]);

      const http = vi.fn<typeof fetch>();
      http.mockRejectedValueOnce(new Error("fixture lost response"));
      http.mockResolvedValueOnce(
        Response.json({
          data: {
            id: supplierOrder,
            invoice_number: "TEST",
            currency: "IDR",
            amount: "22000",
            quantity: 1,
            product: { id: "1234567" },
          },
          idempotent_replay: true,
        }),
      );
      const run = (id = primary) =>
        runLhieJob(id, store, createLhieStoreClient("synthetic-key", http));
      expect(await run()).toBe("retry");
      await act("fixture");
      await db.query("UPDATE lhie_private.jobs SET next_attempt_at=now() WHERE order_id=$1", [
        primary,
      ]);
      expect(await run()).toBe("purchased");
      expect(http.mock.calls[1]?.[1]?.body).toBe(http.mock.calls[0]?.[1]?.body);
      expect(new Headers(http.mock.calls[1]?.[1]?.headers).get("Idempotency-Key")).toBe(
        renewed?.state === "approved" ? renewed.purchase_key : "invalid",
      );
      await pause(true);
      await act("service_role");
      expect(await scalar("SELECT public.lhie_next_work() AS r")).toMatchObject({
        order_id: primary,
      });

      const progress = {
        state: "complete",
        review_required: false,
        ordered_units: 1,
        released_units: 1,
      };
      http.mockResolvedValueOnce(
        Response.json({
          data: {
            id: supplierOrder,
            payment_status: "paid",
            fulfillment: progress,
            delivery: { available: true, state: "ready" },
            refund: { state: "none" },
          },
        }),
      );
      http.mockResolvedValueOnce(
        Response.json({
          data: {
            id: supplierOrder,
            state: "ready",
            progress,
            units: [{ id: "700", product_id: "1234567", text: "synthetic-unit" }],
            pagination: { has_more: false, next_cursor: null },
          },
        }),
      );
      expect(await run()).toBe("ready");
      expect(await run()).toBe("skipped");
      const read = (actor: string) =>
        scalar<string>("SELECT public.read_lhie_delivery($1,$2) AS r", [actor, entitlement]);
      expect(await read(other)).toBeNull();
      const cipher = await read(buyer);
      expect(cipher).not.toContain("synthetic-unit");
      expect(decryptSecret(cipher)).toBe("synthetic-unit");
      await act("authenticated", buyer);
      expect(await scalar("SELECT public.lhie_order_progress($1) AS r", [primary])).toBe("ready");
      await expect(read(buyer)).rejects.toMatchObject({ code: "42501" });
      expect(
        await scalar("SELECT public.get_my_digital_receipt($1) AS r", [primary]),
      ).toMatchObject({ status: "pending", can_confirm: true });
      expect(
        await scalar("SELECT public.confirm_digital_receipt($1) AS r", [primary]),
      ).toMatchObject({ status: "accepted" });
      await act("fixture");
      await db.query("INSERT INTO refunds VALUES ($1,'requested')", [primary]);
      await act("service_role");
      expect(await read(buyer)).toBeNull();

      await pause(false);
      await quoteAndApprove(saldo);
      const reserved = await store.claim(saldo);
      expect(await store.beginPurchase(saldo, reserved!.lease)).toBe(true);
      const second = "10000000-0000-4000-8000-000000000007";
      expect(
        await store.finish({
          _order_id: saldo,
          _lease: reserved!.lease,
          _result: "purchased",
          _invoice: "TEST-2",
          _supplier_order_id: second,
        }),
      ).toBe(true);
      const release = await store.claim(saldo);
      await act("fixture");
      await db.query("INSERT INTO refunds VALUES ($1,'requested')", [saldo]);
      await act("service_role");
      expect(
        await store.finish({
          _order_id: saldo,
          _lease: release!.lease,
          _result: "ready",
          _supplier_order_id: second,
          _unit_id: "701",
          _ciphertext: cipher!,
        }),
      ).toBe(false);
      await act("fixture");
      expect(
        await scalar("SELECT state AS r FROM lhie_private.jobs WHERE order_id=$1", [saldo]),
      ).toBe("review");
      await db.query("UPDATE refunds SET status='rejected' WHERE order_id=$1", [saldo]);
      await act("service_role");
      const readyToResume = await scalar("SELECT public.lhie_next_work() AS r");
      expect(readyToResume).toMatchObject({ order_id: saldo });
      expect(await claim(saldo, replacement)).toBeNull();
      await act("fixture");
      expect(
        await scalar("SELECT reason AS r FROM lhie_private.jobs WHERE order_id=$1", [saldo]),
      ).toBe("credential_changed");
      await quoteAndApprove(manual);
      const expired = await store.claim(manual);
      await act("fixture");
      await db.query("UPDATE digital_entitlements SET valid_until=now() WHERE order_id=$1", [
        manual,
      ]);
      await act("service_role");
      expect(await store.beginPurchase(manual, expired!.lease)).toBe(false);

      await quoteAndApprove(inFlight);
      const pending = await store.claim(inFlight);
      expect(await store.beginPurchase(inFlight, pending!.lease)).toBe(true);
      await act("fixture");
      await db.query("INSERT INTO refunds VALUES ($1,'requested')", [inFlight]);
      await act("service_role");
      const accepted = "10000000-0000-4000-8000-000000000008";
      expect(
        await store.finish({
          _order_id: inFlight,
          _lease: pending!.lease,
          _result: "purchased",
          _invoice: "TEST-3",
          _supplier_order_id: accepted,
        }),
      ).toBe(false);
      await act("fixture");
      expect(
        await scalar("SELECT to_jsonb(j) AS r FROM lhie_private.jobs j WHERE order_id=$1", [
          inFlight,
        ]),
      ).toMatchObject({
        state: "review",
        supplier_order_id: accepted,
        reason: "local_access_hold",
      });

      await act("service_role");
      await expect(saveCreds(approver, encryptSecret("rotated-key"), true)).rejects.toThrow(
        "SUPPLIER_PAUSE_REQUIRED",
      );
      await expect(saveCreds(approver, null, null, true)).rejects.toThrow(
        "SUPPLIER_PAUSE_REQUIRED",
      );
      await saveCreds(approver, null, false);
      expect(await scalar("SELECT public.lhie_admin_state($1) AS r", [approver])).toMatchObject({
        paused: true,
        enabled: false,
        has_key: true,
      });
      await act("authenticated", buyer);
      expect(await available()).toBe(false);
      await act("service_role");
      await saveCreds(approver, null, true);
      expect(await scalar("SELECT public.lhie_admin_state($1) AS r", [approver])).toMatchObject({
        paused: true,
        enabled: true,
        has_key: true,
      });
      await saveCreds(approver, null, null, true);
      expect(await scalar("SELECT public.lhie_admin_state($1) AS r", [approver])).toMatchObject({
        paused: true,
        enabled: false,
        has_key: false,
      });
      await act("fixture");
      await expect(
        db.query("UPDATE lhie_private.control SET api_key_enc='plaintext'"),
      ).rejects.toThrow();
      await expect(db.query("UPDATE lhie_private.control SET enabled=true")).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
      await db.close();
    }
  }, 20_000);

  it("runs 20261201070000 multi-product catalog sync, publish, toggle, remove guard, and profit metrics", async () => {
    const { PGlite } = createRequire(import.meta.url)(modulePath!) as {
      PGlite: new () => FixtureDb;
    };
    const db = new PGlite();
    const scalar = async <T>(sql: string, args?: unknown[]) =>
      (await db.query<{ r: T }>(sql, args)).rows[0]?.r;
    const act = async (role: "fixture" | "authenticated" | "service_role", actor = "") => {
      await db.exec(role === "fixture" ? "RESET ROLE" : `RESET ROLE; SET ROLE ${role}`);
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [actor]);
    };

    try {
      vi.stubEnv("SETTINGS_ENCRYPTION_KEY", Buffer.alloc(32, 23).toString("base64"));
      await db.exec(readFileSync("supabase/tests/lhie_pilot_fixture.sql", "utf8"));
      await db.exec(
        readFileSync("supabase/migrations/20261130120000_lhie_supplier_pilot.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201060000_lhie_admin_credentials.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201070000_lhie_multi_product_catalog.sql", "utf8"),
      );
      await db.exec(
        readFileSync(
          "supabase/migrations/20261201071000_lhie_publish_trigger_search_path.sql",
          "utf8",
        ),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201072000_lhie_publish_thumbnail.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201073000_lhie_live_stock_display.sql", "utf8"),
      );
      await db.query("INSERT INTO auth.users VALUES ($1),($2)", [buyer, approver]);
      await db.query("INSERT INTO profiles(id) VALUES ($1)", [buyer]);
      const catId = "10000000-0000-4000-8000-000000000099";
      await db.query("INSERT INTO categories(id,name,slug) VALUES ($1,'Akun AI','akun-ai')", [
        catId,
      ]);
      await db.query(
        "INSERT INTO digital_products(id,category_id,name,slug,price,status,delivery_mode,store_id) VALUES ($1,$2,'Produk Existing','produk-existing',40000,'published','code',NULL)",
        [skuLocal, catId],
      );

      // Verify privilege isolation
      await act("authenticated", buyer);
      await expect(
        scalar("SELECT public.lhie_save_catalog_snapshot($1,'[]'::jsonb,true) AS r", [buyer]),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(db.exec("SELECT * FROM lhie_private.catalog_cache")).rejects.toMatchObject({
        code: "42501",
      });

      await act("service_role");
      const encryptedKey = encryptSecret("synthetic-lhie-multi-key")!;
      await scalar("SELECT public.lhie_save_credentials($1,$2,true,false) AS r", [
        approver,
        encryptedKey,
      ]);

      // Non-admin actor rejected
      await expect(
        scalar("SELECT public.lhie_save_catalog_snapshot($1,'[]'::jsonb,true) AS r", [buyer]),
      ).rejects.toThrow("FORBIDDEN");

      // Sync 3 catalog items (2 IDR available, 1 non-IDR)
      const snapshot = [
        {
          lhie_product_id: "101",
          name: "ChatGPT Plus 1 Bulan",
          plan_label: "Private",
          stock_available: 12,
          is_available: true,
          quantity_available: true,
          idr_eligible: true,
          idr_total: "25000",
          usd_total: null,
        },
        {
          lhie_product_id: "102",
          name: "ChatGPT Plus 1 Bulan",
          plan_label: "Sharing",
          stock_available: 7,
          is_available: true,
          quantity_available: true,
          idr_eligible: true,
          idr_total: "12000",
          usd_total: null,
        },
        {
          lhie_product_id: "103",
          name: "Global Pass USD",
          plan_label: null,
          stock_available: 0,
          is_available: false,
          quantity_available: false,
          idr_eligible: false,
          idr_total: null,
          usd_total: "5.00",
        },
      ];
      const savedCount = await scalar<number>(
        "SELECT public.lhie_save_catalog_snapshot($1,$2::jsonb,true) AS r",
        [approver, JSON.stringify(snapshot)],
      );
      expect(savedCount).toBe(3);

      // Publish 2 new products with identical base name (verifies unique slug fallback, thumbnail & multi-SKU)
      const pub1 = await scalar<{ product_id: string; slug: string; available: boolean }>(
        "SELECT public.lhie_publish_product($1,'101','ChatGPT Plus 1 Bulan',35000,26500,'percent',40,$2,NULL,true,'Kode instan','/api/public/catalog-image/products/demo.png') AS r",
        [approver, catId],
      );
      expect(pub1?.available).toBe(true);
      expect(pub1?.slug).toBe("chatgpt-plus-1-bulan");
      await act("fixture");
      expect(
        await scalar("SELECT thumbnail_url AS r FROM digital_products WHERE id=$1", [
          pub1!.product_id,
        ]),
      ).toBe("/api/public/catalog-image/products/demo.png");
      await act("service_role");

      // Preserve existing thumbnail when _thumbnail_url is omitted/null
      await scalar(
        "SELECT public.lhie_publish_product($1,'101','ChatGPT Plus 1 Bulan',36000,26500,'custom',36000,$2,$3,true,NULL,NULL) AS r",
        [approver, catId, pub1!.product_id],
      );
      await act("fixture");
      expect(
        await scalar("SELECT thumbnail_url AS r FROM digital_products WHERE id=$1", [
          pub1!.product_id,
        ]),
      ).toBe("/api/public/catalog-image/products/demo.png");
      await act("service_role");

      // Reject unsafe image URL schemes
      await expect(
        scalar(
          "SELECT public.lhie_publish_product($1,'101','ChatGPT Plus 1 Bulan',36000,26500,'custom',36000,$2,$3,true,NULL,'javascript:alert(1)') AS r",
          [approver, catId, pub1!.product_id],
        ),
      ).rejects.toThrow("INVALID_SUPPLIER_MAPPING");

      const pub2 = await scalar<{ product_id: string; slug: string; available: boolean }>(
        "SELECT public.lhie_publish_product($1,'102','ChatGPT Plus 1 Bulan',18000,13000,'fixed',6000,$2,NULL,true,'Sharing hemat') AS r",
        [approver, catId],
      );
      expect(pub2?.available).toBe(true);
      expect(pub2?.slug).toBe("chatgpt-plus-1-bulan-102");

      // Prevent max_cost_idr > selling_price
      await expect(
        scalar(
          "SELECT public.lhie_publish_product($1,'103','Global Pass USD',20000,25000,'custom',20000,NULL,NULL,true,NULL) AS r",
          [approver],
        ),
      ).rejects.toThrow("INVALID_SUPPLIER_MAPPING");

      // Prevent mapping SKU 101 to a different existing product
      await expect(
        scalar(
          "SELECT public.lhie_publish_product($1,'101','Produk Existing',40000,26000,'custom',40000,$2,$3,true,NULL) AS r",
          [approver, catId, skuLocal],
        ),
      ).rejects.toThrow("SUPPLIER_SKU_ALREADY_MAPPED");

      // While paused, lhie_stale_mapping must stay null
      expect(
        await scalar("SELECT public.lhie_stale_mapping($1) AS r", [pub1!.product_id]),
      ).toBeNull();

      // Unpause now succeeds because active mapped SKU is available in catalog_cache
      await scalar("SELECT public.lhie_admin_config($1,false) AS r", [approver]);
      expect(
        await scalar("SELECT public.lhie_stale_mapping($1) AS r", [pub1!.product_id]),
      ).toBeNull();

      // Make checked_at stale (>4 minutes) -> lhie_stale_mapping surfaces it for on-demand refresh
      await act("fixture");
      await db.query(
        "UPDATE lhie_private.product_mapping SET checked_at = now() - interval '5 minutes' WHERE product_id = $1",
        [pub1!.product_id],
      );
      await act("service_role");
      expect(
        await scalar("SELECT public.lhie_stale_mapping($1) AS r", [pub1!.product_id]),
      ).toMatchObject({
        product_id: pub1!.product_id,
        lhie_product_id: "101",
      });
      // Restore fresh check for remaining assertions
      await act("fixture");
      await db.query(
        "UPDATE lhie_private.product_mapping SET checked_at = now() WHERE product_id = $1",
        [pub1!.product_id],
      );
      await act("service_role");
      await act("authenticated", buyer);
      expect(
        await scalar("SELECT public.lhie_product_available($1) AS r", [pub1!.product_id]),
      ).toBe(true);
      expect(await scalar("SELECT public.lhie_product_stock($1) AS r", [pub1!.product_id])).toBe(
        12,
      );
      expect(
        await scalar("SELECT public.lhie_product_available($1) AS r", [pub2!.product_id]),
      ).toBe(true);

      // Recording live availability also updates catalog_cache stock_available cleanly
      await act("service_role");
      await scalar(
        "SELECT public.lhie_record_availability($1,'101',26500,true,now() + interval '1 second',99) AS r",
        [pub1!.product_id],
      );
      await act("authenticated", buyer);
      expect(await scalar("SELECT public.lhie_product_stock($1) AS r", [pub1!.product_id])).toBe(
        99,
      );

      // Pause/deactivate SKU 2 mapping -> product_available becomes false & product_stock becomes null
      await act("service_role");
      await scalar("SELECT public.lhie_toggle_mapping($1,$2,false,false) AS r", [
        approver,
        pub2!.product_id,
      ]);
      await act("authenticated", buyer);
      expect(
        await scalar("SELECT public.lhie_product_available($1) AS r", [pub2!.product_id]),
      ).toBe(false);
      expect(
        await scalar("SELECT public.lhie_product_stock($1) AS r", [pub2!.product_id]),
      ).toBeNull();

      await act("service_role");
      const work = await scalar<{ mappings: Array<{ lhie_product_id: string }> }>(
        "SELECT public.lhie_next_work() AS r",
      );
      expect(work?.mappings).toHaveLength(1);
      expect(work?.mappings[0]?.lhie_product_id).toBe("101");

      // Simulate an active non-ready job blocking mapping removal
      await act("fixture");
      const ordId = "10000000-0000-4000-8000-000000000081";
      const itemId = "10000000-0000-4000-8000-000000000082";
      await db.query(
        "INSERT INTO orders(id,order_number,user_id,order_type,status,subtotal,admin_fee,total) VALUES ($1,'EBR-M-01',$2,'digital','paid',35000,2500,37500)",
        [ordId, buyer],
      );
      await db.query(
        "INSERT INTO order_items(id,order_id,item_type,product_id,name_snapshot,unit_price,quantity,total) VALUES ($1,$2,'digital',$3,'ChatGPT Plus 1 Bulan',35000,1,35000)",
        [itemId, ordId, pub1!.product_id],
      );
      await db.query(
        "INSERT INTO lhie_private.jobs(order_id,order_item_id,lhie_product_id,max_cost_idr,state,approved_amount,supplier_order_id,delivery_unit_id,encrypted_delivery) VALUES ($1,$2,'101',26500,'ready',25000,'10000000-0000-4000-8000-000000000085','unit-1','v1:enc')",
        [ordId, itemId],
      );

      const pendingOrdId = "10000000-0000-4000-8000-000000000083";
      const pendingItemId = "10000000-0000-4000-8000-000000000084";
      await db.query(
        "INSERT INTO orders(id,order_number,user_id,order_type,status,subtotal,admin_fee,total) VALUES ($1,'EBR-M-02',$2,'digital','paid',18000,2500,20500)",
        [pendingOrdId, buyer],
      );
      await db.query(
        "INSERT INTO order_items(id,order_id,item_type,product_id,name_snapshot,unit_price,quantity,total) VALUES ($1,$2,'digital',$3,'ChatGPT Plus 1 Bulan Sharing',18000,1,18000)",
        [pendingItemId, pendingOrdId, pub2!.product_id],
      );
      await db.query(
        "INSERT INTO lhie_private.jobs(order_id,order_item_id,lhie_product_id,max_cost_idr,state) VALUES ($1,$2,'102',13000,'awaiting_approval')",
        [pendingOrdId, pendingItemId],
      );

      await act("service_role");
      await expect(
        scalar("SELECT public.lhie_toggle_mapping($1,$2,NULL,true) AS r", [
          approver,
          pub2!.product_id,
        ]),
      ).rejects.toThrow("SUPPLIER_ACTIVE_JOBS_EXIST");

      // pub1 job is 'ready', so removing pub1 succeeds and drafts the auto-created product
      await scalar("SELECT public.lhie_toggle_mapping($1,$2,NULL,true) AS r", [
        approver,
        pub1!.product_id,
      ]);
      await act("fixture");
      expect(
        await scalar("SELECT status AS r FROM digital_products WHERE id=$1", [pub1!.product_id]),
      ).toBe("draft");

      await act("service_role");
      const fullState = await scalar<{
        admin_fee: number;
        categories: unknown[];
        platform_products: unknown[];
        catalog: unknown[];
        mappings: unknown[];
        metrics: {
          total_orders: number;
          ready_orders: number;
          pending_orders: number;
          gross_revenue_idr: string;
          realized_profit_idr: string;
        };
      }>("SELECT public.lhie_admin_state($1) AS r", [approver]);
      expect(fullState?.catalog).toHaveLength(3);
      expect(fullState?.categories).toHaveLength(1);
      expect(fullState?.platform_products).toHaveLength(2);
      expect(fullState?.mappings).toHaveLength(1);
      expect(fullState?.metrics).toMatchObject({
        total_orders: 2,
        ready_orders: 1,
        pending_orders: 1,
        gross_revenue_idr: "53000",
        realized_profit_idr: "10000",
      });
    } finally {
      vi.unstubAllEnvs();
      await db.close();
    }
  }, 20_000);

  it("runs full-auto fulfillment end-to-end without manual admin approval while enforcing price, cap, pause, and permission guards", async () => {
    const { PGlite } = createRequire(import.meta.url)(modulePath!) as {
      PGlite: new () => FixtureDb;
    };
    const db = new PGlite();
    const scalar = async <T>(sql: string, args?: unknown[]) =>
      (await db.query<{ r: T }>(sql, args)).rows[0]?.r;
    const act = async (role: "fixture" | "authenticated" | "service_role", actor = "") => {
      await db.exec(role === "fixture" ? "RESET ROLE" : `RESET ROLE; SET ROLE ${role}`);
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [actor]);
    };
    try {
      vi.stubEnv("SETTINGS_ENCRYPTION_KEY", Buffer.alloc(32, 31).toString("base64"));
      await db.exec(readFileSync("supabase/tests/lhie_pilot_fixture.sql", "utf8"));
      await db.exec(
        readFileSync("supabase/migrations/20261130120000_lhie_supplier_pilot.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201060000_lhie_admin_credentials.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201070000_lhie_multi_product_catalog.sql", "utf8"),
      );
      await db.exec(
        readFileSync(
          "supabase/migrations/20261201071000_lhie_publish_trigger_search_path.sql",
          "utf8",
        ),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201072000_lhie_publish_thumbnail.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201073000_lhie_live_stock_display.sql", "utf8"),
      );
      await db.exec(
        readFileSync("supabase/migrations/20261201080000_lhie_auto_fulfillment.sql", "utf8"),
      );
      for (const [file, name] of [
        ["20261003120000_marketplace_service_finance_dispatch.sql", "settle_gateway_payment"],
        ["20261004170000_credit_autopay.sql", "apply_credit_to_order"],
        ["20261002120000_digital_order_receipt.sql", "get_my_digital_receipt"],
      ]) {
        await db.exec(definition(file, name));
      }

      await db.query("INSERT INTO auth.users VALUES ($1),($2),($3)", [buyer, other, approver]);
      await db.query("INSERT INTO profiles(id) VALUES ($1),($2)", [buyer, other]);
      await db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'admin')", [approver]);

      const credential = "c".repeat(64);
      const encryptedKey = encryptSecret("synthetic-lhie-auto-key")!;

      // Permission boundaries: authenticated user cannot call auto-approve RPCs
      await act("authenticated", buyer);
      await expect(
        scalar("SELECT public.lhie_set_auto_approve($1,true,NULL,false) AS r", [buyer]),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        scalar("SELECT public.lhie_get_auto_candidate($1,NULL) AS r", [supplierOrder]),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        scalar("SELECT public.lhie_auto_approve_purchase($1,1000,$2,$3) AS r", [
          supplierOrder,
          credential,
          supplierOrder,
        ]),
      ).rejects.toMatchObject({ code: "42501" });

      // Service role enforcing admin RBAC on lhie_set_auto_approve
      await act("service_role");
      await expect(
        scalar("SELECT public.lhie_set_auto_approve($1,false,NULL,false) AS r", [buyer]),
      ).rejects.toThrow("FORBIDDEN");

      await scalar("SELECT public.lhie_save_credentials($1,$2,true,false) AS r", [
        approver,
        encryptedKey,
      ]);
      await scalar("SELECT public.lhie_save_catalog_snapshot($1,$2::jsonb,true) AS r", [
        approver,
        JSON.stringify([
          {
            lhie_product_id: "501",
            name: "Hotmail Fresh",
            plan_label: "Auto",
            stock_available: 120,
            is_available: true,
            quantity_available: true,
            idr_eligible: true,
            idr_total: "20000",
            usd_total: "1.20",
          },
        ]),
      ]);
      const published = await scalar<{ product_id: string }>(
        "SELECT public.lhie_publish_product($1,'501','Hotmail Fresh',30000,24000,'custom',30000,NULL,NULL,true,'Akun instan',NULL) AS r",
        [approver],
      );
      await scalar("SELECT public.lhie_admin_config($1,false) AS r", [approver]);

      // Default auto_approve is true with no extra cap
      const initialAdmin = await scalar<{
        auto_approve: boolean;
        auto_approve_max_idr: string | null;
        generation: string;
      }>("SELECT public.lhie_admin_state($1) AS r", [approver]);
      expect(initialAdmin?.auto_approve).toBe(true);
      expect(initialAdmin?.auto_approve_max_idr).toBeNull();

      // Buyer purchases and settles via saldo (credit)
      await act("fixture");
      await db.query(
        "INSERT INTO credit_ledger(user_id,direction,amount) VALUES ($1,'credit',50000)",
        [buyer],
      );
      await act("authenticated", buyer);
      const created = await scalar<{ order_id: string }>(
        "SELECT public.create_digital_order($1,1,'auto-saldo-order') AS r",
        [published!.product_id],
      );
      const orderId = created!.order_id;
      expect(
        await scalar("SELECT public.apply_credit_to_order($1,50000) AS r", [orderId]),
      ).toMatchObject({ settled: true });

      // lhie_next_work and lhie_get_auto_candidate both pick awaiting_approval automatically
      await act("service_role");
      const work1 = await scalar<{ order_id: string | null; order_state: string | null }>(
        "SELECT public.lhie_next_work() AS r",
      );
      expect(work1).toMatchObject({ order_id: orderId, order_state: "awaiting_approval" });

      const candidate = await scalar<{
        order_id: string;
        state: string;
        lhie_product_id: string;
        max_cost_idr: string;
        auto_approve: boolean;
        generation: string;
      }>("SELECT public.lhie_get_auto_candidate($1,NULL) AS r", [orderId]);
      expect(candidate).toMatchObject({
        order_id: orderId,
        state: "awaiting_approval",
        lhie_product_id: "501",
        max_cost_idr: "24000",
        auto_approve: true,
      });

      // Guard 1: reject price exceeding max_cost_idr (24000)
      expect(
        await scalar("SELECT public.lhie_auto_approve_purchase($1,25000,$2,$3) AS r", [
          orderId,
          credential,
          candidate!.generation,
        ]),
      ).toBe(false);

      // Guard 2: enforce optional auto_approve_max_idr cap (15000)
      await scalar("SELECT public.lhie_set_auto_approve($1,true,15000,false) AS r", [approver]);
      expect(
        await scalar("SELECT public.lhie_auto_approve_purchase($1,20000,$2,$3) AS r", [
          orderId,
          credential,
          candidate!.generation,
        ]),
      ).toBe(false);
      await scalar(
        "SELECT public.lhie_defer_auto_approve($1,'auto_approve_cap_exceeded',3600) AS r",
        [orderId],
      );
      expect(await scalar("SELECT public.lhie_next_work() AS r")).toMatchObject({ order_id: null });

      // Clearing cap unlocks held job immediately
      await scalar("SELECT public.lhie_set_auto_approve($1,true,NULL,true) AS r", [approver]);
      expect(await scalar("SELECT public.lhie_next_work() AS r")).toMatchObject({
        order_id: orderId,
        order_state: "awaiting_approval",
      });

      // Guard 3: manual mode (auto_approve = false) blocks auto-approve and next_work pick
      await scalar("SELECT public.lhie_set_auto_approve($1,false,NULL,false) AS r", [approver]);
      expect(await scalar("SELECT public.lhie_next_work() AS r")).toMatchObject({ order_id: null });
      expect(
        await scalar("SELECT public.lhie_auto_approve_purchase($1,20000,$2,$3) AS r", [
          orderId,
          credential,
          candidate!.generation,
        ]),
      ).toBe(false);

      // Re-enable full auto and approve automatically without manual admin action
      await scalar("SELECT public.lhie_set_auto_approve($1,true,NULL,true) AS r", [approver]);
      const freshGen = await scalar<string>(
        "SELECT public.lhie_admin_state($1)->>'generation' AS r",
        [approver],
      );
      expect(
        await scalar("SELECT public.lhie_auto_approve_purchase($1,20000,$2,$3) AS r", [
          orderId,
          credential,
          freshGen,
        ]),
      ).toBe(true);

      // Execute purchase + delivery through runLhieJob
      const store: LhieJobStore = {
        claim: async (id) =>
          (await scalar<LhieJob>("SELECT public.claim_lhie_job($1,$2) AS r", [id, credential])) ??
          null,
        beginPurchase: async (id, lease) =>
          Boolean(await scalar("SELECT public.begin_lhie_purchase($1,$2) AS r", [id, lease])),
        finish: async (args) =>
          Boolean(
            await scalar("SELECT public.finish_lhie_job($1,$2,$3,$4,$5,$6,$7,$8,$9) AS r", [
              args._order_id,
              args._lease,
              args._result,
              "_supplier_order_id" in args ? args._supplier_order_id : null,
              "_invoice" in args ? args._invoice : null,
              "_unit_id" in args ? args._unit_id : null,
              "_ciphertext" in args ? args._ciphertext : null,
              "_retry_after" in args ? args._retry_after : null,
              "_reason" in args ? args._reason : null,
            ]),
          ),
      };
      const http = vi.fn<typeof fetch>();
      http.mockResolvedValueOnce(
        Response.json({
          data: {
            id: supplierOrder,
            invoice_number: "AUTO-INV-1",
            currency: "IDR",
            amount: "20000",
            quantity: 1,
            product: { id: "501" },
          },
          idempotent_replay: false,
        }),
      );
      const doneProgress = {
        state: "complete",
        review_required: false,
        ordered_units: 1,
        released_units: 1,
      };
      http.mockResolvedValueOnce(
        Response.json({
          data: {
            id: supplierOrder,
            payment_status: "paid",
            fulfillment: doneProgress,
            delivery: { available: true, state: "ready" },
            refund: { state: "none" },
          },
        }),
      );
      http.mockResolvedValueOnce(
        Response.json({
          data: {
            id: supplierOrder,
            state: "ready",
            progress: doneProgress,
            units: [{ id: "9001", product_id: "501", text: "hotmail-user:pass-auto" }],
            pagination: { has_more: false, next_cursor: null },
          },
        }),
      );

      const client = createLhieStoreClient("synthetic-key", http);
      expect(await runLhieJob(orderId, store, client)).toBe("purchased");
      expect(await runLhieJob(orderId, store, client)).toBe("ready");

      // Verify buyer receives decrypted delivery, notification, and auto-approve audit trail
      await act("fixture");
      const entId = await scalar<string>(
        "SELECT id AS r FROM digital_entitlements WHERE order_id=$1",
        [orderId],
      );
      expect(
        await scalar<number>(
          "SELECT count(*)::int AS r FROM audit_logs WHERE action='supplier.lhie.auto_approve' AND entity_id=$1",
          [orderId],
        ),
      ).toBe(1);
      expect(
        await scalar<number>(
          "SELECT count(*)::int AS r FROM notifications WHERE recipient_id=$1 AND type='order.digital_ready' AND related_id=$2",
          [buyer, orderId],
        ),
      ).toBe(1);

      await act("service_role");
      const cipher = await scalar<string>("SELECT public.read_lhie_delivery($1,$2) AS r", [
        buyer,
        entId,
      ]);
      expect(decryptSecret(cipher)).toBe("hotmail-user:pass-auto");

      await act("authenticated", buyer);
      expect(await scalar("SELECT public.lhie_order_progress($1) AS r", [orderId])).toBe("ready");
      expect(
        await scalar("SELECT public.get_my_digital_receipt($1) AS r", [orderId]),
      ).toMatchObject({ status: "pending", can_confirm: true });
    } finally {
      vi.unstubAllEnvs();
      await db.close();
    }
  }, 20_000);
});
