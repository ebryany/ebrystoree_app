import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createPublicCsTicketToken,
  generateWebTicketNumber,
  normalizeWhatsappHref,
  sanitizePlainChatText,
  verifyPublicCsTicketToken,
} from "@/lib/public-live-chat.server";

function readRel(rel: string): string {
  return readFileSync(rel, "utf8");
}

describe("Pusat Bantuan (/bantuan), Home SaaS Live Chat CS & Dashboard Admin Precision SaaS", () => {
  it("menegakkan token HMAC-SHA256 anti-IDOR, sanitasi teks & URL WhatsApp pada Public Live Chat CS", () => {
    const ticketA = "11111111-2222-4333-8444-555555555555";
    const ticketB = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const now = Date.UTC(2026, 11, 21, 1, 0, 0);

    const tokenA = createPublicCsTicketToken(ticketA, now);
    expect(verifyPublicCsTicketToken(tokenA, ticketA, now + 60_000)).toBe(true);
    // IDOR: token tiket A ditolak untuk tiket B
    expect(verifyPublicCsTicketToken(tokenA, ticketB, now + 60_000)).toBe(false);
    // Tamper signature ditolak
    expect(verifyPublicCsTicketToken(`${tokenA}tampered`, ticketA, now + 60_000)).toBe(false);
    // Expired (> 7 hari) ditolak
    expect(verifyPublicCsTicketToken(tokenA, ticketA, now + 8 * 24 * 60 * 60 * 1000)).toBe(false);
    // Malformed ditolak
    expect(verifyPublicCsTicketToken("invalid-token", ticketA, now)).toBe(false);

    expect(generateWebTicketNumber(new Date(now))).toMatch(/^TKT-WEB-20261221-[0-9A-F]{6}$/);
    expect(sanitizePlainChatText("  Halo\u0000\r\nCS  ", 20)).toBe("Halo\nCS");

    expect(normalizeWhatsappHref("0812-3456-7890")).toBe("https://wa.me/6281234567890");
    expect(normalizeWhatsappHref("https://wa.me/6281234567890")).toBe(
      "https://wa.me/6281234567890",
    );
    expect(normalizeWhatsappHref("javascript:alert(1)")).toBeNull();
    expect(normalizeWhatsappHref("https://evil.example/phish")).toBeNull();
  });

  it("menjaga kontrak fail-closed OWASP & integrasi Staff CS Inbox di public-live-chat.functions.ts", () => {
    const fn = readRel("src/lib/public-live-chat.functions.ts");
    expect(fn).toContain(".strict()");
    expect(fn).toContain("enforceRateLimit");
    expect(fn).toContain("data.website");
    expect(fn).toContain('.eq("is_internal_note", false)');
    expect(fn).toContain('m.sender_type !== "ai_draft"');
    expect(fn).toContain('.from("cs_tickets")');
    expect(fn).toContain('.from("cs_ticket_messages")');
    expect(fn).toContain('"cs-eskalasi"');
    expect(fn).toContain("safeExternalHref");
    expect(fn).toContain("verifyPublicCsTicketToken");
  });

  it("memasang SaaS Live Chat CS di Home & meredesain /bantuan sesuai Modern Web Guidance & Anti-Slop", () => {
    const home = readRel("src/routes/index.tsx");
    expect(home).toContain("SaasLiveChatWidget");

    const bantuan = readRel("src/routes/bantuan.tsx");
    expect(bantuan).toContain('PageShell tone="precision"');
    expect(bantuan).toContain("SaasLiveChatWidget");
    expect(bantuan).toContain("triggerPublicLiveChatOpen");
    expect(bantuan).toContain("safeExternalHref");
    expect(bantuan).toContain("bantuan-accordion");
    expect(bantuan).toContain('role="status"');
    expect(bantuan).not.toContain("\u2014");
    expect(bantuan).not.toMatch(/\b(Sparkles|Zap)\b/);

    const widget = readRel("src/components/support/saas-live-chat-widget.tsx");
    expect(widget).toContain("<dialog");
    expect(widget).toContain('popover="manual"');
    expect(widget).toContain('aria-live="polite"');
    expect(widget).toContain("safeExternalHref");
    expect(widget).not.toContain("\u2014");
    expect(widget).not.toMatch(/\b(Sparkles|Zap)\b/);

    const css = readRel("src/styles/support-saas.css");
    expect(css).toContain("::details-content");
    expect(css).toContain("interpolate-size: allow-keywords");
    expect(css).toContain("transition-behavior: allow-discrete");
    expect(css).toContain("@starting-style");
    expect(css).toContain("container-type: inline-size");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("meningkatkan Dashboard Admin ke Precision SaaS penuh tanpa merusak kontrak Baseline 1-2", () => {
    const adminCss = readRel("src/styles/admin-saas.css");
    expect(adminCss).toContain(".admin-saas-shell");
    expect(adminCss).toContain(".dark .admin-saas-shell");
    expect(adminCss).toContain("#c6f432");
    expect(adminCss).toContain("container-type: inline-size");

    const route = readRel("src/routes/_authenticated/admin/route.tsx");
    expect(route).toContain("@/styles/admin-saas.css");
    expect(route).toContain("admin-saas-shell");
    expect(route).toContain("AdminCommandPalette");
    expect(route).toContain("ebrystore.theme");
    expect(route).toContain("ebrystore.admin.sidebar.collapsed");
    expect(route).toContain("canAccessAdminNavItem");
    expect(route).toContain('switchPortal("staff", "/staff")');

    const overview = readRel("src/routes/_authenticated/admin/index.tsx");
    expect(overview).toContain("admin-saas-card");
    expect(overview).toContain("ecosystemPortals");
    expect(overview).toContain("OrderMonitoringList");

    const ui = readRel("src/components/admin/admin-ui.tsx");
    expect(ui).toContain("admin-saas-kpi-container");
    expect(ui).toContain("AdminTableEmptyRow");
    expect(ui).toContain("export function Pager");
  });
});
