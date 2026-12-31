import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  "supabase/migrations/20261231100000_realtime_private_user_channels.sql",
  "utf8",
);
const mobileRealtime = readFileSync("mobile-app/apps/mobile/src/services/realtime.ts", "utf8");
const staffShell = readFileSync("src/components/staff/staff-shell.tsx", "utf8");

describe("private realtime channel contract", () => {
  it("binds web topics to auth.uid and does not grant broadcast insert", () => {
    expect(migration).toContain("realtime_web_user_channel_select");
    expect(migration).toContain("split_part(realtime.topic(), ':', 2) = (SELECT auth.uid())::text");
    expect(migration).not.toContain("realtime_web_user_channel_insert");
  });

  it("authorizes mobile badge and chat topics by user or inquiry participant", () => {
    expect(migration).toContain("realtime_mobile_badges_select");
    expect(migration).toContain("realtime_mobile_chat_select");
    expect(migration).toContain("realtime_mobile_order_select");
    expect(migration).toContain("public.is_order_owner(");
    expect(migration).toContain("public._is_inquiry_participant(");
    expect(mobileRealtime).toContain(
      ".channel(`mobile-chat:${inquiryId}`, { config: { private: true } })",
    );
    expect(mobileRealtime).toContain(
      ".channel(`mobile-badges:${userId}`, { config: { private: true } })",
    );
    expect(mobileRealtime).toContain(
      ".channel(`mobile-order:${orderId}`, { config: { private: true } })",
    );
  });

  it("keeps the existing typing channel private", () => {
    expect(mobileRealtime).toContain("supabase.channel(`chat-typing:${inquiryId}`, {");
    expect(mobileRealtime).toContain("config: { private: true, broadcast: { self: false }");
    expect(staffShell).toContain("private: true");
    expect(staffShell).toContain('supabase.channel("staff:presence", {');
  });
});
