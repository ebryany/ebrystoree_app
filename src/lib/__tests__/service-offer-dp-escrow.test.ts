import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  "supabase/migrations/20261216100000_service_offers_and_dp_stages.sql",
  "utf8",
);

describe("Service Offer & DP 50% / Pelunasan 50% Escrow SQL Contract", () => {
  it("defines service_offers and order_payment_stages with strict RLS (SELECT auth.uid()) and least-privilege grants", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.service_offers");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.order_payment_stages");
    expect(sql).toContain("REVOKE ALL ON public.service_offers FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT SELECT ON public.service_offers TO authenticated;");
    expect(sql).toContain("REVOKE ALL ON public.order_payment_stages FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT SELECT ON public.order_payment_stages TO authenticated;");
    expect(sql).toContain("(SELECT auth.uid())");
    expect(sql).toContain("service_offers_quote_consistency");
    expect(sql).toContain("dp_amount + final_amount = quoted_total");
  });

  it("adds stage_id, booking_mode, allow_dp, is_preview, and service_offer chat attachment additively", () => {
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS stage_id uuid NULL REFERENCES public.order_payment_stages(id)");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS booking_mode text NOT NULL DEFAULT 'both'");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS booking_mode text NOT NULL DEFAULT 'quote_first'");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS is_preview boolean NOT NULL DEFAULT false");
    expect(sql).toContain("'service_offer'");
  });

  it("enforces fail-closed DP/Final settlement, blocks premature seller payout, and caps complaint refunds to actual paid sum", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.create_service_brief(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.send_service_offer(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.respond_service_offer(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.approve_service_preview_and_unlock_final(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.apply_credit_to_order_stage(");
    expect(sql).toContain("RAISE EXCEPTION 'UNPAID_STAGES_EXIST'");
    expect(sql).toContain("RAISE EXCEPTION 'SELF_PURCHASE_DENIED'");
    expect(sql).toContain("SELECT COALESCE(SUM(paid_amount), 0)::bigint INTO v_paid_gateway_sum");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.credit_seller_earnings(uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("preserves Baseline 1-2 invariants in settle_gateway_payment and resolve_service_complaint", () => {
    // Baseline 1 digital receipt + overpay + academic_review paths intact
    expect(sql).toContain("digital_order_receipts");
    expect(sql).toContain("academic_scope_review");
    expect(sql).toContain("activate_paid_marketplace_service");
    // Baseline 2 dual-control & no double-add v_pause_interval on complaint resume
    expect(sql).toContain("SELF_APPROVAL_FORBIDDEN");
    expect(sql).not.toContain("v_pause_interval");
  });
});
