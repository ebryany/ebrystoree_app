import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL(
    "../../../supabase/migrations/20261206080000_supabase_security_hardening_v2.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("supabase security hardening v2 (SQL contract)", () => {
  it("mencabut EXECUTE public.setting_bool dari PUBLIC, anon, dan authenticated", () => {
    expect(sql).toMatch(
      /REVOKE EXECUTE ON FUNCTION public\.setting_bool\(text, boolean\) FROM PUBLIC, anon, authenticated;/i,
    );
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.setting_bool\(text, boolean\) TO service_role;/i,
    );
  });

  it("melindungi 4 RPC admin read-only dengan permission guard dan REVOKE EXECUTE", () => {
    for (const sig of [
      "campaign_attribution(integer)",
      "list_campaigns()",
      "content_summary()",
      "seo_audit_summary()",
    ]) {
      const escaped = sig.replace(/[()]/g, "\\$&");
      expect(sql).toMatch(
        new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${escaped} FROM PUBLIC, anon, authenticated;`, "i"),
      );
      expect(sql).toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${escaped} TO service_role;`, "i"),
      );
    }
    expect(sql).toContain("v_days integer := LEAST(GREATEST(COALESCE(_days, 30), 1), 365);");
  });

  it("menolak pemanggilan langsung write_audit_log oleh user non-staff via PG_CONTEXT", () => {
    expect(sql).toContain("GET DIAGNOSTICS v_stack = PG_CONTEXT;");
    expect(sql).toContain("ELSIF NOT v_is_nested AND NOT public.is_staff(v_uid) THEN");
    expect(sql).toContain("RAISE EXCEPTION 'FORBIDDEN';");
  });

  it("mencegah enumerasi lintas user pada 8 fungsi helper RLS tanpa memutus RLS auth.uid()", () => {
    for (const fn of [
      "has_permission",
      "has_role",
      "is_admin",
      "is_staff",
      "is_super_admin",
      "has_store",
      "is_order_owner",
      "is_order_operator",
    ]) {
      expect(sql).toMatch(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`, "i"));
    }
    expect(sql).toContain("OR _user_id = auth.uid()");
    expect(sql).toContain("COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')");
  });

  it("mempersempit kolom publikasi supabase_realtime dan tidak menyentuh REPLICA IDENTITY notifications", () => {
    expect(sql).toContain("'contact_email','owner_id','verification_note','suspended_reason'");
    expect(sql).toContain("('orders', ARRAY['internal_note'])");
    expect(sql).toContain("('payments', ARRAY['gateway_fee_actual'])");
    expect(sql).toContain("('digital_products', ARRAY['moderation_note','reviewed_by','reviewed_at','search_vector'])");
    expect(sql).not.toMatch(/ALTER TABLE public\.notifications REPLICA IDENTITY DEFAULT/i);
  });

  it("menjaga kompatibilitas: tidak mencabut contact_phone stores dan tidak mencabut authenticated SELECT orders/payments", () => {
    expect(sql).not.toMatch(/REVOKE SELECT ON public\.orders FROM authenticated/i);
    expect(sql).not.toMatch(/REVOKE SELECT ON public\.payments FROM authenticated/i);
    expect(sql).not.toMatch(/REVOKE SELECT ON public\.stores FROM/i);
  });

  it("memperbaiki 5 fungsi mutable search_path, hak tulis anon, wa_private.config RLS, dan clamp search_products_fts", () => {
    for (const fn of [
      "trg_file_change_reset_moderation()",
      "social_touch_updated_at()",
      "promo_scripts_guard_approved()",
      "try_uuid(text)",
      "is_valid_service_media(jsonb)",
    ]) {
      expect(sql).toContain(`ALTER FUNCTION public.${fn} SET search_path = public;`);
    }
    expect(sql).toContain("REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES, MAINTAIN");
    expect(sql).toContain("REVOKE SELECT ON public.profiles, public.withdrawals FROM anon;");
    expect(sql).toContain("ALTER TABLE wa_private.config ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("v_limit integer := LEAST(GREATEST(COALESCE(_limit, 48), 1), 100);");
  });
});
