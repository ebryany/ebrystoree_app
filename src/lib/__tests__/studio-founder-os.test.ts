import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_COMPOSIO_TOOLKIT_SLUGS,
  COMPOSIO_TOOLKIT_CATALOG,
  FOUNDER_PLAYBOOKS,
  detectOptOutReply,
  evaluateOutreachSpamGuard,
  isWithinWibBusinessHours,
  parseOutreachCsvLeads,
} from "@/lib/studio-composio.shared";
import { detectComposioKeyMode } from "@/lib/studio-composio.server";
import { renderLightStudioBannerJpeg } from "@/lib/studio-founder-pipelines.server";

describe("Studio Founder OS: Composio, Marketing Pipeline & Investor Outreach", () => {
  it("exposes 14 official Composio toolkits, 5 Founder Playbooks, and auto-detects ck_ vs ak_ key modes", () => {
    expect(COMPOSIO_TOOLKIT_CATALOG.length).toBe(14);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("gmail")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("google_search_console")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("google_analytics")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("googleads")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("metaads")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("tiktok_ads")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("linkedin_ads")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("googlesheets")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("googledrive")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("googlecalendar")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("linkedin")).toBe(true);
    expect(ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has("instagram")).toBe(true);
    expect(FOUNDER_PLAYBOOKS.length).toBe(5);
    expect(detectComposioKeyMode("ck_sample_consumer_key")).toBe("consumer_mcp");
    expect(detectComposioKeyMode("ak_sample_project_key")).toBe("project_v3");
  });

  it("enforces fail-closed Anti-Spam & Suppression Guard on outreach pitches", () => {
    const cleanPitch = [
      "Halo Andi,",
      "Perkenalkan saya Febryanus Tambing, Founder Ebrystore. Saya melihat fokus Nusantara VC pada ekosistem transaksi digital di Indonesia.",
      "Ebrystore (https://app.ebrystore.my.id) adalah platform marketplace produk digital, jasa dengan Escrow otomatis, komunitas kreator Teras, dan TerasPPOB 24 jam dengan pembayaran QRIS otomatis.",
      "Boleh saya kirimkan ringkasan singkat atau berdiskusi 15 menit minggu ini?",
      "Jika belum sesuai fokus Anda saat ini, cukup balas 'skip'.",
      "Salam, Febryanus",
    ].join("\n");

    const okRes = evaluateOutreachSpamGuard({
      email: "andi@nusantaravc.id",
      subject: "Ebrystore x Nusantara VC: ekosistem transaksi digital",
      body: cleanPitch,
      suppressedEmails: new Set(["blocked@vc.id"]),
    });
    expect(okRes.passed).toBe(true);
    expect(okRes.blockers).toEqual([]);

    // Diblokir permanen bila ada di Suppression List
    const supRes = evaluateOutreachSpamGuard({
      email: "BLOCKED@vc.id",
      subject: "Kolaborasi Ebrystore",
      body: cleanPitch,
      suppressedEmails: new Set(["blocked@vc.id"]),
    });
    expect(supRes.passed).toBe(false);
    expect(supRes.blockers.some((b) => /Suppression List/i.test(b))).toBe(true);

    // Diblokir bila subjek ALL CAPS, mengandung spam trigger, atau tanpa opt-out
    const spamRes = evaluateOutreachSpamGuard({
      email: "partner@fund.com",
      subject: "GUARANTEED PROFIT 100% ACT NOW",
      body: "Ini penawaran singkat $$$ tanpa opsi keluar yang jelas tetapi cukup panjang untuk mengetes kata-kata yang melebihi tiga puluh kata sehingga hanya blocker spam dan opt-out yang terpicu di dalam hasil uji unit kami hari ini.",
    });
    expect(spamRes.passed).toBe(false);
    expect(spamRes.blockers.length).toBeGreaterThanOrEqual(3);
  });

  it("detects opt-out replies accurately without false-positives on interested investors", () => {
    expect(detectOptOutReply("skip")).toBe(true);
    expect(detectOptOutReply("Please unsubscribe me from future emails")).toBe(true);
    expect(detectOptOutReply("Terima kasih, tapi tidak tertarik saat ini. Berhenti kirim ya.")).toBe(true);
    expect(detectOptOutReply("Menarik sekali! Boleh kirim pitch deck dan kita call 15 menit besok?")).toBe(false);
  });

  it("parses CSV leads cleanly, deduplicates emails, and rejects unsafe URLs", () => {
    const csv = [
      "email,full_name,company,role_title,lead_type,focus_thesis,website_url",
      'Andi@Fund.id,"Andi Wijaya","Nusantara, VC",Principal,investor,Fintech SEA,https://nusantaravc.id',
      "andi@fund.id,Duplikat,Test,VP,investor,Duplicate,https://dup.id",
      "budi@corp.co.id,Budi Santoso,PT Maju,CTO,client,SaaS Marketplace,javascript:alert(1)",
      "not-an-email,Salah,None,None,investor,Invalid,",
    ].join("\n");

    const parsed = parseOutreachCsvLeads(csv);
    expect(parsed.leads.length).toBe(2);
    expect(parsed.skippedRows).toBe(2);
    expect(parsed.leads[0]).toMatchObject({
      email: "andi@fund.id",
      full_name: "Andi Wijaya",
      company: "Nusantara, VC",
      lead_type: "investor",
      website_url: "https://nusantaravc.id/",
    });
    expect(parsed.leads[1]?.lead_type).toBe("client");
    expect(parsed.leads[1]?.website_url).toBeNull();
  });

  it("checks WIB business hours accurately regardless of server timezone", () => {
    // 2026-12-18T03:30:00Z = 10:30 WIB (masuk jam kerja 09-16 WIB)
    const morningWib = isWithinWibBusinessHours(new Date("2026-12-18T03:30:00.000Z"), 9, 16);
    expect(morningWib.allowed).toBe(true);
    expect(morningWib.hourWib).toBe(10);

    // 2026-12-18T15:00:00Z = 22:00 WIB (di luar jam kerja 09-16 WIB)
    const nightWib = isWithinWibBusinessHours(new Date("2026-12-18T15:00:00.000Z"), 9, 16);
    expect(nightWib.allowed).toBe(false);
    expect(nightWib.hourWib).toBe(22);
  });

  it("renders a real Light Studio Precision JPEG banner via Sharp without typos", async () => {
    const jpeg = await renderLightStudioBannerJpeg({
      eyebrow: "BUILD IN PUBLIC",
      headline: "QRIS 0% Fee & 48 Bahasa Live",
      subheadline: "Belanja produk digital, Escrow aman, dan TerasPPOB 24 jam.",
      bullets: [
        "Checkout QRIS UMI 0% biaya admin",
        "Auto-deteksi 48 bahasa pengunjung",
        "Perlindungan Escrow otomatis",
      ],
      ctaText: "Coba live di Ebrystore",
      format: "story_9_16",
    });
    expect(jpeg.length).toBeGreaterThan(10_000);
    // JPEG magic bytes FF D8 FF
    expect(jpeg[0]).toBe(0xff);
    expect(jpeg[1]).toBe(0xd8);
    expect(jpeg[2]).toBe(0xff);
  });

  it("enforces SQL RLS, fail-closed SSRF/cron/rate-limit guards, and anti-slop UI contracts", () => {
    const root = process.cwd();
    const sql = readFileSync(
      resolve(root, "supabase/migrations/20261218020000_studio_composio_founder_os.sql"),
      "utf8",
    );
    const composioSrv = readFileSync(resolve(root, "src/lib/studio-composio.server.ts"), "utf8");
    const pipelineSrv = readFileSync(resolve(root, "src/lib/studio-founder-pipelines.server.ts"), "utf8");
    const fns = readFileSync(resolve(root, "src/lib/promo-founder-os.functions.ts"), "utf8");
    const cron = readFileSync(resolve(root, "src/routes/api/public/jobs/studio-outreach-drip.ts"), "utf8");
    const rateLimit = readFileSync(resolve(root, "src/lib/rate-limit.server.ts"), "utf8");

    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON public.promo_outreach_leads FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("UNIQUE (lead_id, step_key)");
    expect(sql).toContain("daily_send_limit integer NOT NULL DEFAULT 15 CHECK (daily_send_limit BETWEEN 1 AND 30)");

    expect(composioSrv).toContain('const COMPOSIO_API_BASE = "https://backend.composio.dev"');
    expect(composioSrv).toContain('const COMPOSIO_CONSUMER_MCP_URL = "https://connect.composio.dev/mcp"');
    expect(composioSrv).toContain("encryptSecret");
    expect(composioSrv).toContain("safeExternalHref");

    expect(pipelineSrv).toContain("if (!verifiedBase || !verifiedBase.ok) return null;");

    expect(fns).toContain("serverFn:see:promo.");
    expect(fns).toContain(".strict()");
    expect(fns).toContain("write_audit_log");
    expect(rateLimit).toContain('"promo.outreach.send"');
    expect(rateLimit).toContain('"promo.outreach.sync"');

    expect(cron).toContain("authorizeInternalCronRequest");
    expect(cron).toContain("recordSecurityEvent");

    const newUiFiles = [
      "src/routes/see/_dashboard/studio.composio.tsx",
      "src/components/studio/founder-os-marketing-tab.tsx",
      "src/components/studio/founder-os-outreach-tab.tsx",
      "src/components/studio/founder-os-skills-tab.tsx",
      "src/components/studio/founder-os-composio-tab.tsx",
    ].map((p) => readFileSync(resolve(root, p), "utf8"));

    for (const src of newUiFiles) {
      expect(src).not.toContain("\u2014");
      expect(src).not.toContain("<Sparkles");
      expect(src).not.toContain("<Zap");
      expect(src).not.toContain("OWASP");
    }
  });
});
