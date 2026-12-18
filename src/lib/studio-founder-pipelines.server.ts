/**
 * Server-only Founder OS Execution Engine:
 * 1. Sharp Light Studio Precision Banner Renderer (1080x1920 Story & 1080x1350 Feed, 0 typo)
 * 2. Marketing 5-Skill Pipeline Runner & Multi-Channel Publisher (Teras + OpenWA + Composio)
 * 3. Investor / Enterprise Client 5-Skill Outreach Pipeline, Smart Drip & Reply Detector
 */
import { randomUUID } from "node:crypto";
import { SITE_ORIGIN } from "./seo-url";
import { detectProhibitedPromoClaims } from "./promo-studio.shared";
import { scrubPiiForPrompt } from "./promo-security.server";
import {
  archiveCopyToGoogleDriveViaComposio,
  createDraftViaComposioGmail,
  fetchGmailMessagesViaComposio,
  publishInstagramViaComposio,
  publishLinkedInViaComposio,
  publishTwitterViaComposio,
  sendEmailViaComposioGmail,
} from "./studio-composio.server";
import {
  detectOptOutReply,
  evaluateOutreachSpamGuard,
  isWithinWibBusinessHours,
  type FounderPlaybookId,
  type MarketingPublishChannel,
} from "./studio-composio.shared";

const AI_TIMEOUT_MS = 25_000;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

function stripEmDash(text: string): string {
  return text.replace(/[\u2014\u2013]/g, "-");
}

function parseJsonObjectFromLlm<T extends Record<string, unknown>>(raw: string): T | null {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) {
    candidates.push(trimmed.slice(first, last + 1));
  }
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as T;
      }
    } catch {
      // Coba kandidat berikutnya
    }
  }
  return null;
}

/** Pemanggilan 9Router OpenAI-compatible terpadu dengan SSRF guard fail-closed. */
async function callFounderAiJson<T extends Record<string, unknown>>(
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 1600,
): Promise<T | null> {
  const { loadAiSystemSnapshot } = await import("./ai-system.server");
  const { verifySafeAiOutboundUrl } = await import("./ai-product-image.server");

  const snap = await loadAiSystemSnapshot().catch(() => null);
  if (!snap || snap.killSwitch || !snap.hasApiKey) return null;

  const verifiedBase = await verifySafeAiOutboundUrl(snap.baseUrl).catch(() => null);
  if (!verifiedBase || !verifiedBase.ok) return null;

  const models = Array.from(
    new Set([snap.defaultModel, ...snap.fallbackModels].filter((m): m is string => Boolean(m?.trim()))),
  ).slice(0, 3);
  if (models.length === 0) return null;

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    try {
      const res = await fetch(`${verifiedBase.url}/chat/completions`, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${snap.apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.35,
          max_tokens: maxTokens,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as Record<string, any> | null;
      const content = String(json?.choices?.[0]?.message?.content ?? "").trim();
      if (!content) continue;
      const parsed = parseJsonObjectFromLlm<T>(content);
      if (parsed) return parsed;
    } catch {
      // Coba model cadangan berikutnya
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Render Banner Light Studio Precision (1080x1920 Story atau 1080x1350 Feed) via Sharp + SVG.
 * Estetika terkunci: kanvas alabaster #FBFBFA, kartu putih #FFFFFF hairline 1px,
 * tipografi hitam pekat #0A0A0B, dan aksen electric lime #C6F432 terkendali (<= 5%).
 */
export async function renderLightStudioBannerJpeg(input: {
  eyebrow: string;
  headline: string;
  subheadline: string;
  bullets: string[];
  ctaText: string;
  format: "story_9_16" | "feed_4_5";
}): Promise<Buffer> {
  const isStory = input.format === "story_9_16";
  const width = 1080;
  const height = isStory ? 1920 : 1350;
  const cardTop = isStory ? 220 : 96;
  const cardHeight = isStory ? 1480 : 1158;

  const headlineLines = wrapText(stripEmDash(input.headline), 18, 3);
  const subLines = wrapText(stripEmDash(input.subheadline), 38, 2);
  const bullets = input.bullets
    .map((b) => stripEmDash(b).trim())
    .filter(Boolean)
    .slice(0, 3);

  const headlineSvg = headlineLines
    .map(
      (line, idx) =>
        `<text x="128" y="${cardTop + 260 + idx * 82}" font-family="DejaVu Sans, Arial, sans-serif" font-size="68" font-weight="800" fill="#0A0A0B" letter-spacing="-1.5">${escapeXml(line)}</text>`,
    )
    .join("\n");

  const subStartY = cardTop + 260 + headlineLines.length * 82 + 24;
  const subSvg = subLines
    .map(
      (line, idx) =>
        `<text x="128" y="${subStartY + idx * 42}" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="500" fill="#52565E">${escapeXml(line)}</text>`,
    )
    .join("\n");

  const bulletsStartY = subStartY + subLines.length * 42 + 64;
  const bulletsSvg = bullets
    .map((item, idx) => {
      const y = bulletsStartY + idx * 124;
      const line = wrapText(item, 36, 1)[0] ?? item.slice(0, 36);
      return `
  <rect x="128" y="${y}" width="824" height="96" rx="22" fill="#F6F6F4" stroke="#E5E7EB" stroke-width="2" />
  <circle cx="176" cy="${y + 48}" r="14" fill="#C6F432" />
  <text x="176" y="${y + 55}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="800" fill="#0A0A0B">${idx + 1}</text>
  <text x="212" y="${y + 57}" font-family="DejaVu Sans, Arial, sans-serif" font-size="27" font-weight="600" fill="#0A0A0B">${escapeXml(line)}</text>`;
    })
    .join("\n");

  const ctaY = cardTop + cardHeight - 178;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#F4F4F1" />
  <rect x="64" y="${cardTop}" width="952" height="${cardHeight}" rx="44" fill="#FFFFFF" stroke="#E4E4E0" stroke-width="2" />

  <!-- Top Bar Brand -->
  <rect x="128" y="${cardTop + 68}" width="18" height="18" rx="5" fill="#C6F432" />
  <text x="160" y="${cardTop + 84}" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" font-weight="800" fill="#0A0A0B" letter-spacing="1">EBRYSTORE</text>
  <rect x="650" y="${cardTop + 52}" width="302" height="48" rx="24" fill="#F4F4F1" stroke="#E4E4E0" stroke-width="1.5" />
  <text x="801" y="${cardTop + 83}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" fill="#3F434A">${escapeXml(stripEmDash(input.eyebrow).slice(0, 22).toUpperCase())}</text>

  <line x1="128" y1="${cardTop + 132}" x2="952" y2="${cardTop + 132}" stroke="#ECECE8" stroke-width="2" />

  ${headlineSvg}
  ${subSvg}
  ${bulletsSvg}

  <!-- Bottom CTA Bar -->
  <rect x="128" y="${ctaY}" width="824" height="104" rx="52" fill="#0A0A0B" />
  <rect x="148" y="${ctaY + 20}" width="64" height="64" rx="32" fill="#C6F432" />
  <text x="180" y="${ctaY + 62}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="800" fill="#0A0A0B">→</text>
  <text x="236" y="${ctaY + 52}" font-family="DejaVu Sans, Arial, sans-serif" font-size="27" font-weight="700" fill="#FFFFFF">${escapeXml(stripEmDash(input.ctaText).slice(0, 38))}</text>
  <text x="236" y="${ctaY + 84}" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="500" fill="#A1A6B0">app.ebrystore.my.id</text>
</svg>`;

  const sharpMod = await import("sharp");
  return sharpMod.default(Buffer.from(svg, "utf8")).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
}

/**
 * Generate Banner AI penuh via 9Router `/images/generations` dengan Light Studio Visual DNA
 * (alabaster #FBFBFA, objek hardware/kartu studio bersih, aksen Electric Lime #C6F432 <= 5%),
 * lalu dirapikan Sharp ke JPEG tepat ukuran Instagram (1080x1920 Story / 1080x1350 Feed)
 * dengan brand strip tipis bebas typo di tepi bawah.
 */
export async function generateLightStudioAiBannerJpeg(input: {
  eyebrow: string;
  headline: string;
  subheadline: string;
  bullets: string[];
  ctaText: string;
  brief: string;
  format: "story_9_16" | "feed_4_5";
}): Promise<{ ok: true; buffer: Buffer; modelUsed: string } | { ok: false; error: string }> {
  const { loadAiImageConfig, verifySafeAiOutboundUrl } = await import("./ai-product-image.server");
  const cfg = await loadAiImageConfig().catch(() => null);
  if (!cfg || !cfg.enabled || !cfg.apiKey) {
    return { ok: false, error: "Generator Gambar AI 9Router belum aktif." };
  }

  const verifiedBase = await verifySafeAiOutboundUrl(cfg.baseUrl).catch(() => null);
  if (!verifiedBase || !verifiedBase.ok) {
    return { ok: false, error: "Base URL 9Router tidak lolos verifikasi keamanan." };
  }

  const isStory = input.format === "story_9_16";
  const width = 1080;
  const height = isStory ? 1920 : 1350;
  const aspectHint = isStory ? "vertical 9:16 mobile poster" : "portrait 4:5 Instagram feed poster";

  const prompt = [
    `Create an ultra-clean, Apple and Stripe editorial Light Studio SaaS promotional visual (${aspectHint}) for Ebrystore, an Indonesian digital products, Escrow services, and instant QRIS platform.`,
    `Visual topic: ${stripEmDash(input.headline)}. Context: ${stripEmDash(input.brief).slice(0, 260)}.`,
    `STRICT LIGHT STUDIO VISUAL DNA:`,
    `- Bright warm alabaster matte studio backdrop (#FBFBFA to #F4F4F1) with soft diffused architectural sunlight and realistic subtle contact shadows.`,
    `- Centerpiece: sleek minimal tactile frosted glass UI cards, floating titanium smartphone hardware or clean modular studio cards visualizing the concept cleanly.`,
    `- Accent color strictly restrained (<= 5% area): crisp Electric Lime (#C6F432) and obsidian ink (#0A0A0B).`,
    `- NO dark mode, NO neon cyberpunk glow, NO purple gradients, NO cluttered floating icons, NO stock people, and NO unreadable garbled gibberish text. Keep the bottom 15% clean and uncluttered for brand typography.`,
  ].join("\n");

  const preferredSizes = isStory ? ["1024x1536", "1024x1024"] : ["1024x1024"];

  for (const model of cfg.models.slice(0, 3)) {
    for (const size of preferredSizes) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35_000);
      try {
        const res = await fetch(`${verifiedBase.url}/images/generations`, {
          method: "POST",
          redirect: "error",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({ model, prompt, size, n: 1 }),
        });
        if (!res.ok) continue;

        const json = (await res.json().catch(() => null)) as Record<string, any> | null;
        const first = Array.isArray(json?.data) ? json.data[0] : null;
        let rawBuf: Buffer | null = null;

        if (typeof first?.b64_json === "string" && first.b64_json.length > 100) {
          rawBuf = Buffer.from(first.b64_json, "base64");
        } else if (typeof first?.url === "string" && first.url.startsWith("https://")) {
          const safeImg = await verifySafeAiOutboundUrl(first.url).catch(() => null);
          if (safeImg && safeImg.ok) {
            const imgRes = await fetch(safeImg.url, { redirect: "error", signal: controller.signal });
            if (imgRes.ok) {
              rawBuf = Buffer.from(await imgRes.arrayBuffer());
            }
          }
        }
        if (!rawBuf || rawBuf.length < 4_000) continue;

        // Normalisasi ke ukuran tepat Instagram + tempelkan strip brand anti-typo di bagian bawah
        const headlineLines = wrapText(stripEmDash(input.headline), 26, 2);
        const stripHeight = isStory ? 280 : 220;
        const stripY = height - stripHeight;
        const headlineOverlay = headlineLines
          .map(
            (line, i) =>
              `<text x="72" y="${stripY + 116 + i * 50}" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" font-weight="800" fill="#0A0A0B">${escapeXml(line)}</text>`,
          )
          .join("\n");

        const overlaySvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect x="0" y="${stripY}" width="${width}" height="${stripHeight}" fill="#FFFFFF" fill-opacity="0.95" />
  <line x1="0" y1="${stripY}" x2="${width}" y2="${stripY}" stroke="#E5E5E0" stroke-width="2" />
  <rect x="72" y="${stripY + 34}" width="16" height="16" rx="4" fill="#C6F432" />
  <text x="100" y="${stripY + 48}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="800" fill="#0A0A0B" letter-spacing="1">EBRYSTORE</text>
  <text x="${width - 72}" y="${stripY + 48}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="#52565E">app.ebrystore.my.id</text>
  ${headlineOverlay}
  <text x="72" y="${height - 32}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="600" fill="#3F434A">${escapeXml(stripEmDash(input.ctaText).slice(0, 56))}</text>
</svg>`;

        const sharpMod = await import("sharp");
        const finalJpeg = await sharpMod
          .default(rawBuf)
          .resize(width, height, { fit: "cover", position: "centre" })
          .composite([{ input: Buffer.from(overlaySvg, "utf8"), top: 0, left: 0 }])
          .jpeg({ quality: 90, mozjpeg: true })
          .toBuffer();

        return { ok: true, buffer: finalJpeg, modelUsed: model };
      } catch {
        // Lanjut ke ukuran/model berikutnya
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return { ok: false, error: "Semua model gambar AI 9Router sementara gagal merespons." };
}

function normalizeWaChatId(phoneRaw: string): string | null {
  const digits = phoneRaw.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 16) return null;
  const intl = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `${intl}@c.us`;
}

/** Kirim teks atau gambar ke nomor WA Founder via OpenWA self-hosted yang sudah aktif di VPS. */
export async function notifyFounderViaOpenWa(input: {
  phone: string;
  text: string;
  imageUrl?: string | null;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const chatId = normalizeWaChatId(input.phone);
  if (!chatId) {
    return { ok: false, error: "Nomor WhatsApp Founder belum valid (gunakan format 628xxx)." };
  }

  try {
    const openwa = await import("./openwa.server");
    const sessions = await openwa.listOpenWaSessions();
    const readySession = sessions.find((s) => s.status === "ready");
    if (!readySession) {
      return { ok: false, error: "Belum ada sesi OpenWA berstatus ready di server." };
    }

    if (input.imageUrl) {
      const res = await openwa.sendOpenWaImage(readySession.id, {
        chatId,
        url: input.imageUrl,
        mimetype: "image/jpeg",
        filename: "ebrystore-studio-banner.jpg",
        caption: input.text.slice(0, 1000),
      });
      return { ok: true, messageId: res.messageId };
    }

    const res = await openwa.sendOpenWaText(readySession.id, chatId, input.text.slice(0, 2000));
    return { ok: true, messageId: res.messageId };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error)?.message?.slice(0, 160) || "Gagal mengirim notifikasi via OpenWA.",
    };
  }
}

/* ========================================================================== */
/* 1. MARKETING 5-SKILL PIPELINE EXECUTOR                                     */
/* ========================================================================== */

export async function executeMarketingSkillsPipeline(input: {
  userId: string;
  playbook: FounderPlaybookId;
  brief: string;
  productId?: string | null;
  targetChannels: MarketingPublishChannel[];
  visualMode: "precision" | "hybrid" | "text_only";
  visualFormat: "story_9_16" | "feed_4_5";
}): Promise<
  | { ok: true; runId: string; status: string; bannerUrl: string | null }
  | { ok: false; error: string }
> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const trace: Array<{ skill: string; status: "ok" | "skipped" | "warn"; summary: string }> = [];

  // Ambil daftar skill marketing aktif + konteks DB nyata (Zero-PII)
  const [skillsQ, brandQ, productQ, recentOrdersQ] = await Promise.all([
    sb
      .from("promo_founder_skills")
      .select("slug, name, system_instruction, is_enabled")
      .eq("pipeline_kind", "marketing")
      .order("step_order", { ascending: true }),
    sb.from("promo_brand_kit").select("brand_name, tone_of_voice, cta_templates").eq("slug", "ebrystore").maybeSingle(),
    input.productId
      ? sb
          .from("digital_products")
          .select("id, name, slug, price, sold_count, short_description")
          .eq("id", input.productId)
          .eq("is_active", true)
          .maybeSingle()
      : sb
          .from("digital_products")
          .select("id, name, slug, price, sold_count, short_description")
          .eq("is_active", true)
          .is("deleted_at", null)
          .order("sold_count", { ascending: false })
          .limit(3),
    sb
      .from("orders")
      .select("id, order_type, total_amount, created_at")
      .in("status", ["paid", "completed"])
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const skillMap = new Map<string, { is_enabled: boolean; system_instruction: string }>();
  for (const s of (skillsQ.data ?? []) as Array<{ slug: string; is_enabled: boolean; system_instruction: string }>) {
    skillMap.set(s.slug, s);
  }

  // Skill 1: Intake (Zero-PII)
  const scrubbedBrief = scrubPiiForPrompt(stripEmDash(input.brief));
  const spotlightProduct = Array.isArray(productQ.data) ? productQ.data[0] : productQ.data;
  const paidOrdersCount = Array.isArray(recentOrdersQ.data) ? recentOrdersQ.data.length : 0;
  trace.push({
    skill: "Skill 1: Trigger & Context Intake",
    status: "ok",
    summary: `Playbook ${input.playbook}, konteks katalog ${spotlightProduct ? spotlightProduct.name : "umum"}, ${paidOrdersCount} transaksi lunas terbaru (Zero-PII).`,
  });

  // Skill 2: Multi-Channel Copywriter (9Router + fallback deterministik)
  const copySkill = skillMap.get("marketing_copywriter");
  const aiSystemPrompt = [
    `Kamu adalah Founder Marketing Copywriter untuk Ebrystore (Founder: Febryanus Tambing, website: https://app.ebrystore.my.id).`,
    copySkill?.system_instruction ??
      "Tulis copy Bahasa Indonesia alami, lugas, gaya SaaS modern tanpa em-dash dan tanpa hiperbola AI.",
    `Kembalikan HANYA JSON object valid dengan kunci persis:`,
    `{`,
    `  "title": "judul singkat kampanye maks 70 karakter",`,
    `  "eyebrow": "label 2-3 kata huruf besar misal BUILD IN PUBLIC",`,
    `  "banner_headline": "headline visual 4-6 kata tegas",`,
    `  "banner_subheadline": "subheadline 8-14 kata",`,
    `  "banner_bullets": ["poin 1 maks 34 char", "poin 2 maks 34 char", "poin 3 maks 34 char"],`,
    `  "cta_text": "CTA singkat maks 34 char",`,
    `  "story_wa": "caption 1-2 kalimat singkat untuk Story WhatsApp + link app.ebrystore.my.id",`,
    `  "instagram": "caption Instagram informatif 3-5 baris + 4 hashtag relevan",`,
    `  "linkedin": "postingan Founder LinkedIn 2-3 paragraf profesional, autentik, tanpa klise AI",`,
    `  "twitter": "post X/Twitter ringkas maksimal 240 karakter + app.ebrystore.my.id",`,
    `  "teras": "postingan komunitas Teras hangat dan langsung ke manfaat maksimal 360 karakter"`,
    `}`,
  ].join("\n");

  const aiUserPrompt = JSON.stringify({
    playbook: input.playbook,
    brief: scrubbedBrief,
    brandTone: brandQ.data?.tone_of_voice ?? "Jelas, lugas, langsung ke manfaat produk.",
    featuredProduct: spotlightProduct
      ? {
          name: spotlightProduct.name,
          priceIdr: spotlightProduct.price,
          soldCount: spotlightProduct.sold_count,
        }
      : null,
    recentPaidOrdersCount: paidOrdersCount,
  });

  type GeneratedMarketingPack = {
    title?: string;
    eyebrow?: string;
    banner_headline?: string;
    banner_subheadline?: string;
    banner_bullets?: string[];
    cta_text?: string;
    story_wa?: string;
    instagram?: string;
    linkedin?: string;
    twitter?: string;
    teras?: string;
  };

  const aiOut =
    copySkill?.is_enabled !== false
      ? await callFounderAiJson<GeneratedMarketingPack>(aiSystemPrompt, aiUserPrompt, 1500)
      : null;

  const fallbackHeadline =
    spotlightProduct && input.playbook === "catalog_spotlight"
      ? String(spotlightProduct.name).slice(0, 40)
      : scrubbedBrief.slice(0, 44);

  const pack = {
    title: stripEmDash(aiOut?.title || `Kampanye ${input.playbook}: ${fallbackHeadline}`).slice(0, 120),
    eyebrow: stripEmDash(aiOut?.eyebrow || input.playbook.replace(/_/g, " ")).slice(0, 24),
    banner_headline: stripEmDash(aiOut?.banner_headline || fallbackHeadline).slice(0, 64),
    banner_subheadline: stripEmDash(
      aiOut?.banner_subheadline || "Produk digital siap unduh, Escrow aman, dan QRIS otomatis di Ebrystore.",
    ).slice(0, 110),
    banner_bullets:
      Array.isArray(aiOut?.banner_bullets) && aiOut.banner_bullets.length >= 2
        ? aiOut.banner_bullets.slice(0, 3).map((b) => stripEmDash(String(b)).slice(0, 50))
        : [
            "Checkout QRIS otomatis & instan",
            "Perlindungan Escrow transparan",
            "Akses produk langsung tanpa tunggu",
          ],
    cta_text: stripEmDash(aiOut?.cta_text || "Coba langsung di Ebrystore").slice(0, 44),
    story_wa: stripEmDash(
      aiOut?.story_wa || `${scrubbedBrief}\nCek langsung di https://app.ebrystore.my.id`,
    ),
    instagram: stripEmDash(
      aiOut?.instagram ||
        `${scrubbedBrief}\n\nBelanja produk digital, jasa Escrow, dan TerasPPOB 24 jam di app.ebrystore.my.id.\n#Ebrystore #ProdukDigital #SaaSIndonesia`,
    ),
    linkedin: stripEmDash(
      aiOut?.linkedin ||
        `Update terbaru dari pembangunan Ebrystore:\n\n${scrubbedBrief}\n\nFokus kami tetap sederhana: bikin transaksi produk digital, jasa, dan PPOB berjalan otomatis dengan perlindungan Escrow yang jelas.\n\nCoba live di https://app.ebrystore.my.id`,
    ),
    twitter: stripEmDash(
      aiOut?.twitter || `${scrubbedBrief.slice(0, 185)} -> https://app.ebrystore.my.id`,
    ).slice(0, 275),
    teras: stripEmDash(
      aiOut?.teras || `${scrubbedBrief}\n\nLihat detail & coba langsung di https://app.ebrystore.my.id`,
    ).slice(0, 480),
  };

  trace.push({
    skill: "Skill 2: Multi-Channel Copywriter",
    status: aiOut ? "ok" : "warn",
    summary: aiOut
      ? "Copy 5 kanal + elemen banner dihasilkan lewat 9Router."
      : "9Router tidak aktif/timeout, memakai template copy deterministik aman.",
  });

  // Skill 3: Visual Banner Producer (Mode Hybrid = AI 9Router Image + Brand Lock, Mode Precision = Sharp SVG)
  let bannerPublicUrl: string | null = null;
  let bannerStoragePath: string | null = null;
  if (input.visualMode !== "text_only") {
    try {
      let jpeg: Buffer | null = null;
      let visualNote = "";

      if (input.visualMode === "hybrid") {
        const aiImg = await generateLightStudioAiBannerJpeg({
          eyebrow: pack.eyebrow,
          headline: pack.banner_headline,
          subheadline: pack.banner_subheadline,
          bullets: pack.banner_bullets,
          ctaText: pack.cta_text,
          brief: scrubbedBrief,
          format: input.visualFormat,
        });
        if (aiImg.ok) {
          jpeg = aiImg.buffer;
          visualNote = `Banner AI 9Router (${aiImg.modelUsed}) + Brand Lock Light Studio ${input.visualFormat} selesai dirender.`;
        } else {
          visualNote = `AI Image (${aiImg.error}) fallback ke kartu Light Studio Sharp ${input.visualFormat}.`;
        }
      }

      if (!jpeg) {
        jpeg = await renderLightStudioBannerJpeg({
          eyebrow: pack.eyebrow,
          headline: pack.banner_headline,
          subheadline: pack.banner_subheadline,
          bullets: pack.banner_bullets,
          ctaText: pack.cta_text,
          format: input.visualFormat,
        });
        if (!visualNote) {
          visualNote = `Banner ${input.visualFormat} (Light Studio Sharp Presisi) dirender & diunggah.`;
        }
      }

      const storagePath = `social/studio/${randomUUID()}.jpg`;
      const { error: uploadErr } = await supabaseAdmin.storage
        .from("catalog-images")
        .upload(storagePath, jpeg, {
          contentType: "image/jpeg",
          upsert: false,
          cacheControl: "3600",
        });
      if (!uploadErr) {
        bannerStoragePath = storagePath;
        bannerPublicUrl = `${SITE_ORIGIN.replace(/\/+$/, "")}/api/public/catalog-image/${storagePath}`;
        trace.push({
          skill: "Skill 3: Light Studio Visual Producer",
          status: "ok",
          summary: visualNote,
        });
      } else {
        trace.push({
          skill: "Skill 3: Light Studio Visual Producer",
          status: "warn",
          summary: "Render berhasil, unggah ke storage sementara gagal.",
        });
      }
    } catch {
      trace.push({
        skill: "Skill 3: Light Studio Visual Producer",
        status: "warn",
        summary: "Renderer visual sementara dilewati, copy multi-kanal tetap siap.",
      });
    }
  } else {
    trace.push({
      skill: "Skill 3: Light Studio Visual Producer",
      status: "skipped",
      summary: "Mode teks saja dipilih.",
    });
  }

  // Skill 4: QA & Compliance Guard
  const combinedCopy = [pack.story_wa, pack.instagram, pack.linkedin, pack.twitter, pack.teras].join("\n");
  const prohibitedClaims = detectProhibitedPromoClaims(combinedCopy);
  const piiDetected = scrubPiiForPrompt(combinedCopy) !== combinedCopy;
  const qaReport = {
    passed: prohibitedClaims.length === 0 && !piiDetected,
    prohibitedClaims,
    piiDetected,
    checkedAt: new Date().toISOString(),
  };
  trace.push({
    skill: "Skill 4: QA & Compliance Guard",
    status: qaReport.passed ? "ok" : "warn",
    summary: qaReport.passed
      ? "Lolos cek klaim akademik, Zero-PII, dan anti-slop."
      : `Perlu tinjauan Founder: ${prohibitedClaims.length} klaim terlarang, PII=${piiDetected ? "ya" : "tidak"}.`,
  });

  const { data: inserted, error: insertErr } = await sb
    .from("promo_pipeline_runs")
    .insert({
      playbook: input.playbook,
      title: pack.title,
      brief_input: scrubbedBrief,
      product_id: spotlightProduct?.id ?? null,
      target_channels: input.targetChannels,
      visual_mode: input.visualMode,
      visual_format: input.visualFormat,
      status: "pending_approval",
      channel_copies_json: pack,
      banner_public_url: bannerPublicUrl,
      banner_storage_path: bannerStoragePath,
      qa_report_json: qaReport,
      skill_trace_json: trace,
      created_by: input.userId,
    })
    .select("id, status, banner_public_url")
    .single();

  if (insertErr || !inserted) {
    return { ok: false, error: "Gagal menyimpan hasil pipeline. Pastikan migrasi Founder OS sudah diterapkan." };
  }

  return {
    ok: true,
    runId: String(inserted.id),
    status: String(inserted.status),
    bannerUrl: inserted.banner_public_url ?? null,
  };
}

/** Skill 5: Publikasi multi-kanal pasca-approval (Teras Native + OpenWA Founder + Composio). */
export async function publishMarketingPipelineRun(input: {
  runId: string;
  userId: string;
  founderWaPhone?: string | null;
}): Promise<
  | { ok: true; status: "published" | "partial" | "failed"; results: Record<string, { ok: boolean; detail: string }> }
  | { ok: false; error: string }
> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const [runQ, settingsQ] = await Promise.all([
    sb.from("promo_pipeline_runs").select("*").eq("id", input.runId).maybeSingle(),
    sb.from("promo_settings").select("publish_kill_switch").eq("slug", "default").maybeSingle(),
  ]);

  if (settingsQ.data?.publish_kill_switch) {
    return { ok: false, error: "Kill-switch publikasi Studio sedang aktif. Nonaktifkan dulu di Pengaturan." };
  }

  const run = runQ.data;
  if (!run) return { ok: false, error: "Pipeline run tidak ditemukan." };
  if (run.status !== "approved" && run.status !== "partial" && run.status !== "failed") {
    return { ok: false, error: "Pipeline harus berstatus Disetujui (Approved) sebelum dipublikasikan." };
  }

  const copies = (run.channel_copies_json ?? {}) as Record<string, string>;
  const channels = (Array.isArray(run.target_channels) ? run.target_channels : []) as MarketingPublishChannel[];
  const results: Record<string, { ok: boolean; detail: string }> = {};

  for (const ch of channels) {
    if (ch === "teras") {
      const body = String(copies.teras || run.brief_input).slice(0, 500);
      const { data: post, error } = await sb
        .from("social_posts")
        .insert({
          author_id: input.userId,
          body,
          kind: "post",
          attached_product_id: run.product_id ?? null,
        })
        .select("id")
        .single();
      results[ch] = error
        ? { ok: false, detail: "Gagal menerbitkan ke Teras." }
        : { ok: true, detail: `Terbit di Teras (/t/${post.id})` };
    } else if (ch === "whatsapp_founder") {
      if (!input.founderWaPhone?.trim()) {
        results[ch] = { ok: false, detail: "Isi nomor WhatsApp Founder terlebih dahulu." };
      } else {
        const waRes = await notifyFounderViaOpenWa({
          phone: input.founderWaPhone,
          text: `*Paket Story WA Studio*\n\n${copies.story_wa || run.brief_input}`,
          imageUrl: run.banner_public_url,
        });
        results[ch] = waRes.ok
          ? { ok: true, detail: `Terkirim ke WA Founder (${waRes.messageId ?? "ok"})` }
          : { ok: false, detail: waRes.error ?? "Gagal kirim ke WA Founder." };
      }
    } else if (ch === "linkedin") {
      const li = await publishLinkedInViaComposio(copies.linkedin || run.brief_input);
      results[ch] = li.ok
        ? { ok: true, detail: "Terbit ke LinkedIn via Composio." }
        : { ok: false, detail: li.error };
    } else if (ch === "twitter") {
      const tw = await publishTwitterViaComposio(copies.twitter || run.brief_input);
      results[ch] = tw.ok
        ? { ok: true, detail: "Terbit ke X/Twitter via Composio." }
        : { ok: false, detail: tw.error };
    } else if (ch === "instagram") {
      if (!run.banner_public_url) {
        results[ch] = { ok: false, detail: "Instagram memerlukan gambar banner." };
      } else {
        const ig = await publishInstagramViaComposio({
          imageUrl: run.banner_public_url,
          caption: copies.instagram || run.brief_input,
          isStory: run.visual_format === "story_9_16",
        });
        results[ch] = ig.ok
          ? { ok: true, detail: `Terbit ke Instagram (media ${ig.mediaId ?? "ok"})` }
          : { ok: false, detail: ig.error };
      }
    } else if (ch === "google_drive") {
      const archiveText = [
        `Kampanye: ${run.title}`,
        `Playbook: ${run.playbook}`,
        `Banner: ${run.banner_public_url ?? "-"}`,
        "",
        "=== STORY WA ===",
        copies.story_wa ?? "",
        "",
        "=== INSTAGRAM ===",
        copies.instagram ?? "",
        "",
        "=== LINKEDIN ===",
        copies.linkedin ?? "",
        "",
        "=== X / TWITTER ===",
        copies.twitter ?? "",
        "",
        "=== TERAS ===",
        copies.teras ?? "",
      ].join("\n");
      const gd = await archiveCopyToGoogleDriveViaComposio({
        fileName: `ebrystore-campaign-${run.id.slice(0, 8)}.txt`,
        content: archiveText,
      });
      results[ch] = gd.ok
        ? { ok: true, detail: "Tersimpan di Google Drive via Composio." }
        : { ok: false, detail: gd.error };
    }
  }

  const outcomes = Object.values(results);
  const okCount = outcomes.filter((r) => r.ok).length;
  const finalStatus: "published" | "partial" | "failed" =
    outcomes.length > 0 && okCount === outcomes.length
      ? "published"
      : okCount > 0
        ? "partial"
        : "failed";

  await sb
    .from("promo_pipeline_runs")
    .update({
      status: finalStatus,
      publish_results_json: results,
      published_at: okCount > 0 ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", run.id);

  return { ok: true, status: finalStatus, results };
}

/* ========================================================================== */
/* 2. INVESTOR & CLIENT OUTREACH 5-SKILL PIPELINE                             */
/* ========================================================================== */

/** Skill 1-3: Riset sudut personal, tulis email + 2 follow-up via 9Router, dan jalankan Anti-Spam Guard. */
export async function generateOutreachPitchForLead(input: {
  leadId: string;
}): Promise<{ ok: true; passedGuard: boolean; blockers: string[] } | { ok: false; error: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const { data: lead } = await sb
    .from("promo_outreach_leads")
    .select("*")
    .eq("id", input.leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead tidak ditemukan." };

  const [campQ, supQ, skillsQ] = await Promise.all([
    sb.from("promo_outreach_campaigns").select("*").eq("id", lead.campaign_id).maybeSingle(),
    sb.from("promo_outreach_suppressions").select("email").eq("email", lead.email).maybeSingle(),
    sb
      .from("promo_founder_skills")
      .select("slug, system_instruction, is_enabled")
      .eq("pipeline_kind", "outreach")
      .order("step_order", { ascending: true }),
  ]);

  const campaign = campQ.data;
  if (!campaign) return { ok: false, error: "Kampanye outreach tidak ditemukan." };

  if (supQ.data) {
    await sb
      .from("promo_outreach_leads")
      .update({
        status: "suppressed",
        next_send_at: null,
        last_error: "Email terdaftar di Suppression List global.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id);
    return {
      ok: true,
      passedGuard: false,
      blockers: ["Email penerima ada di Suppression List permanen (opt-out/bounce)."],
    };
  }

  const skillInstructions = ((skillsQ.data ?? []) as Array<{ slug: string; system_instruction: string; is_enabled: boolean }>)
    .filter((s) => s.is_enabled)
    .map((s) => `- ${s.slug}: ${s.system_instruction}`)
    .join("\n");

  const systemPrompt = [
    `Kamu adalah asisten penulisan email pitch Founder-to-Investor / Enterprise Client untuk ${campaign.sender_name} (${campaign.sender_role}).`,
    `Gunakan HANYA fakta terverifikasi dari Founder Pitch Knowledge Base di bawah. DILARANG mengarang angka revenue, pengguna, atau klaim jaminan keuntungan.`,
    skillInstructions,
    `Kembalikan HANYA JSON object valid dengan kunci persis:`,
    `{`,
    `  "research_angle": "1-2 kalimat alasan relevansi Ebrystore dengan fokus penerima",`,
    `  "email_subject": "subjek sopan 5-9 kata tanpa huruf kapital semua",`,
    `  "email_body": "isi email personal 115-165 kata, plain text rapi, sertakan demo https://app.ebrystore.my.id, link pitch deck bila ada, CTA ringan 15 menit, dan tutup dengan kalimat: Jika belum sesuai fokus Anda saat ini, cukup balas 'skip'.",`,
    `  "followup_1_body": "follow-up 1 (Hari +3) singkat 50-80 kata sopan di thread sama + opsi balas 'skip'",`,
    `  "followup_2_body": "follow-up terakhir (Hari +7) sangat singkat 40-65 kata sopan menutup loop + opsi balas 'skip'"`,
    `}`,
  ].join("\n");

  const userPrompt = JSON.stringify({
    founderKnowledgeBase: campaign.founder_pitch_kb,
    pitchDeckUrl: campaign.pitch_deck_url || null,
    calendarBookingUrl: campaign.calendar_booking_url || null,
    senderName: campaign.sender_name,
    senderRole: campaign.sender_role,
    recipient: {
      fullName: lead.full_name,
      company: lead.company,
      roleTitle: lead.role_title,
      leadType: lead.lead_type,
      focusThesis: lead.focus_thesis,
      websiteUrl: lead.website_url,
    },
  });

  type PitchPayload = {
    research_angle?: string;
    email_subject?: string;
    email_body?: string;
    followup_1_body?: string;
    followup_2_body?: string;
  };

  const aiOut = await callFounderAiJson<PitchPayload>(systemPrompt, userPrompt, 1500);

  const deckLine = campaign.pitch_deck_url ? `\nRingkasan / Pitch Deck: ${campaign.pitch_deck_url}` : "";
  const calLine = campaign.calendar_booking_url
    ? `\nJadwal diskusi 15 menit: ${campaign.calendar_booking_url}`
    : "";

  const subject = stripEmDash(
    aiOut?.email_subject ||
      `Ebrystore x ${lead.company || lead.full_name}: kolaborasi ekosistem transaksi digital`,
  ).slice(0, 140);

  const body = stripEmDash(
    aiOut?.email_body ||
      `Halo ${lead.full_name},\n\nPerkenalkan, saya ${campaign.sender_name}, ${campaign.sender_role}. Saya melihat fokus ${lead.company || "tim Anda"} di bidang ${lead.focus_thesis || "teknologi dan produk digital"}, dan ingin berbagi singkat tentang Ebrystore.\n\nEbrystore (https://app.ebrystore.my.id) adalah ekosistem marketplace produk digital, jasa ber-Escrow otomatis, komunitas kreator Teras, serta TerasPPOB 24 jam dengan pembayaran QRIS otomatis (termasuk kanal QRIS UMI 0% biaya).${deckLine}${calLine}\n\nBoleh saya kirimkan ringkasan 1 halaman atau berdiskusi singkat 15 menit minggu ini untuk melihat potensi kolaborasi investasi/proyek?\n\nJika belum sesuai fokus Anda saat ini, cukup balas 'skip'.\n\nSalam,\n${campaign.sender_name}\n${campaign.sender_role}`,
  );

  const followup1 = stripEmDash(
    aiOut?.followup_1_body ||
      `Halo ${lead.full_name},\n\nIzin menindaklanjuti singkat email saya sebelumnya terkait Ebrystore (https://app.ebrystore.my.id). Kalau Anda berkenan melihat demo live atau ringkasan singkatnya, saya siap menyesuaikan waktu 15 menit.${calLine}\n\nJika belum sesuai fokus Anda saat ini, cukup balas 'skip'.\n\nTerima kasih,\n${campaign.sender_name}`,
  );

  const followup2 = stripEmDash(
    aiOut?.followup_2_body ||
      `Halo ${lead.full_name},\n\nIni pesan terakhir dari saya agar tidak mengganggu kotak masuk Anda. Jika ke depan ${lead.company || "tim Anda"} membuka peluang untuk proyek/investasi marketplace digital & fintech Indonesia, saya akan senang terhubung kembali.\n\nCukup balas 'skip' bila tidak ingin menerima kabar lagi.\n\nSalam hormat,\n${campaign.sender_name}`,
  );

  const guard = evaluateOutreachSpamGuard({
    email: lead.email,
    subject,
    body,
    suppressedEmails: new Set<string>(),
  });

  await sb
    .from("promo_outreach_leads")
    .update({
      research_angle: stripEmDash(aiOut?.research_angle || `Kesesuaian sektor ${lead.focus_thesis || "digital commerce"} dengan ekosistem live Ebrystore.`).slice(0, 400),
      email_subject: subject,
      email_body: body,
      followup_1_body: followup1,
      followup_2_body: followup2,
      spam_check_json: guard,
      status: "drafted",
      last_error: guard.passed ? null : guard.blockers.join(" "),
      updated_at: new Date().toISOString(),
    })
    .eq("id", lead.id);

  await sb.from("promo_outreach_events").upsert(
    {
      campaign_id: lead.campaign_id,
      lead_id: lead.id,
      step_key: `draft_${Date.now()}`,
      event_type: "draft_generated",
      detail_json: { passedGuard: guard.passed, wordCount: guard.wordCount },
    },
    { onConflict: "lead_id,step_key" },
  );

  return { ok: true, passedGuard: guard.passed, blockers: guard.blockers };
}

/**
 * Skill 4: Eksekusi Smart Drip 1 tick (dipanggil cron terjadwal atau tombol manual Founder).
 * Menegakkan: status aktif, !kill_switch, jam kerja WIB, batas warm-up harian (<= 30),
 * suppression list global, dan idempotensi step_key.
 */
export async function processOutreachDripTick(opts?: {
  campaignId?: string;
  ignoreBusinessHours?: boolean;
  maxSendThisTick?: number;
}): Promise<{
  ok: true;
  sentCount: number;
  draftedCount: number;
  skippedReasons: string[];
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  let query = sb.from("promo_outreach_campaigns").select("*").eq("status", "active").eq("kill_switch", false);
  if (opts?.campaignId) query = query.eq("id", opts.campaignId);

  const { data: campaigns } = await query;
  const activeCampaigns = (campaigns ?? []) as Array<Record<string, any>>;
  if (activeCampaigns.length === 0) {
    return { ok: true, sentCount: 0, draftedCount: 0, skippedReasons: ["Tidak ada kampanye outreach berstatus aktif."] };
  }

  const { data: supRows } = await sb.from("promo_outreach_suppressions").select("email");
  const suppressedSet = new Set<string>(
    ((supRows ?? []) as Array<{ email: string }>).map((r) => r.email.toLowerCase()),
  );

  const now = new Date();
  const startOfDayIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const maxPerTick = Math.min(5, Math.max(1, opts?.maxSendThisTick ?? 2));
  let sentCount = 0;
  let draftedCount = 0;
  const skippedReasons: string[] = [];

  for (const camp of activeCampaigns) {
    if (sentCount + draftedCount >= maxPerTick) break;

    if (!opts?.ignoreBusinessHours) {
      const hours = isWithinWibBusinessHours(now, camp.active_hour_start_wib, camp.active_hour_end_wib);
      if (!hours.allowed) {
        skippedReasons.push(
          `Kampanye "${camp.name}" di luar jam kirim WIB (${camp.active_hour_start_wib}:00-${camp.active_hour_end_wib}:00 WIB, sekarang ${hours.hourWib}:00 WIB).`,
        );
        continue;
      }
    }

    const { count: sentToday } = await sb
      .from("promo_outreach_events")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", camp.id)
      .in("event_type", ["email_sent", "followup_1_sent", "followup_2_sent"])
      .gte("created_at", startOfDayIso);

    const dailyLimit = Math.min(30, Number(camp.daily_send_limit ?? 15));
    if ((sentToday ?? 0) >= dailyLimit) {
      skippedReasons.push(`Kampanye "${camp.name}" sudah mencapai batas warm-up harian (${dailyLimit}/hari).`);
      continue;
    }

    const remainingToday = Math.min(maxPerTick - (sentCount + draftedCount), dailyLimit - (sentToday ?? 0));
    const { data: dueLeads } = await sb
      .from("promo_outreach_leads")
      .select("*")
      .eq("campaign_id", camp.id)
      .in("status", ["approved", "sent", "followup_1"])
      .lte("next_send_at", now.toISOString())
      .is("replied_at", null)
      .order("next_send_at", { ascending: true })
      .limit(remainingToday);

    for (const lead of (dueLeads ?? []) as Array<Record<string, any>>) {
      const stepKey: "initial" | "followup_1" | "followup_2" =
        lead.status === "approved"
          ? "initial"
          : lead.status === "sent"
            ? "followup_1"
            : "followup_2";

      const subject =
        stepKey === "initial"
          ? String(lead.email_subject ?? "")
          : `Re: ${String(lead.email_subject ?? "").replace(/^Re:\s*/i, "")}`;
      const body =
        stepKey === "initial"
          ? String(lead.email_body ?? "")
          : stepKey === "followup_1"
            ? String(lead.followup_1_body ?? "")
            : String(lead.followup_2_body ?? "");

      const guard = evaluateOutreachSpamGuard({
        email: lead.email,
        subject,
        body,
        suppressedEmails: suppressedSet,
      });

      if (!guard.passed) {
        await sb
          .from("promo_outreach_leads")
          .update({
            status: suppressedSet.has(String(lead.email).toLowerCase()) ? "suppressed" : "failed",
            next_send_at: null,
            last_error: guard.blockers.join(" "),
            updated_at: new Date().toISOString(),
          })
          .eq("id", lead.id);
        continue;
      }

      // Klaim idempotensi sebelum memanggil Composio Gmail agar zero double-send
      const eventType =
        camp.delivery_channel === "composio_gmail_draft"
          ? "gmail_draft_created"
          : stepKey === "initial"
            ? "email_sent"
            : stepKey === "followup_1"
              ? "followup_1_sent"
              : "followup_2_sent";

      const { error: claimErr } = await sb.from("promo_outreach_events").insert({
        campaign_id: camp.id,
        lead_id: lead.id,
        step_key: `${camp.delivery_channel}_${stepKey}`,
        event_type: eventType,
        detail_json: { subject },
      });
      if (claimErr) {
        // Sudah pernah diproses oleh tick lain -> skip aman
        continue;
      }

      if (camp.delivery_channel === "composio_gmail_draft") {
        const draftRes = await createDraftViaComposioGmail({
          to: lead.email,
          subject,
          body,
          threadId: lead.gmail_thread_id,
        });
        if (!draftRes.ok) {
          await sb
            .from("promo_outreach_events")
            .delete()
            .eq("lead_id", lead.id)
            .eq("step_key", `${camp.delivery_channel}_${stepKey}`);
          await sb
            .from("promo_outreach_leads")
            .update({ last_error: draftRes.error, updated_at: new Date().toISOString() })
            .eq("id", lead.id);
          skippedReasons.push(`Draft Gmail gagal (${lead.email}): ${draftRes.error}`);
          continue;
        }
        await sb
          .from("promo_outreach_leads")
          .update({
            status: "gmail_draft",
            gmail_draft_id: draftRes.draftId,
            next_send_at: null,
            last_error: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", lead.id);
        draftedCount += 1;
        continue;
      }

      const sendRes = await sendEmailViaComposioGmail({
        to: lead.email,
        subject,
        body,
        threadId: stepKey === "initial" ? null : lead.gmail_thread_id,
      });

      if (!sendRes.ok) {
        await sb
          .from("promo_outreach_events")
          .delete()
          .eq("lead_id", lead.id)
          .eq("step_key", `${camp.delivery_channel}_${stepKey}`);
        await sb
          .from("promo_outreach_leads")
          .update({ last_error: sendRes.error, updated_at: new Date().toISOString() })
          .eq("id", lead.id);
        skippedReasons.push(`Kirim Gmail gagal (${lead.email}): ${sendRes.error}`);
        continue;
      }

      const nextStatus = stepKey === "initial" ? "sent" : stepKey === "followup_1" ? "followup_1" : "followup_2";
      const nextFollowupAt =
        stepKey === "initial"
          ? new Date(Date.now() + Number(camp.followup_1_delay_days ?? 3) * 86_400_000).toISOString()
          : stepKey === "followup_1"
            ? new Date(Date.now() + Math.max(1, Number(camp.followup_2_delay_days ?? 7) - Number(camp.followup_1_delay_days ?? 3)) * 86_400_000).toISOString()
            : null;

      await sb
        .from("promo_outreach_leads")
        .update({
          status: nextStatus,
          gmail_thread_id: sendRes.threadId ?? lead.gmail_thread_id,
          gmail_message_id: sendRes.messageId ?? lead.gmail_message_id,
          last_sent_at: new Date().toISOString(),
          next_send_at: nextFollowupAt,
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", lead.id);

      await sb
        .from("promo_outreach_events")
        .update({ provider_ref: sendRes.messageId ?? sendRes.threadId })
        .eq("lead_id", lead.id)
        .eq("step_key", `${camp.delivery_channel}_${stepKey}`);

      sentCount += 1;
    }
  }

  return { ok: true, sentCount, draftedCount, skippedReasons };
}

/**
 * Skill 5: Deteksi balasan Gmail via Composio, hentikan follow-up otomatis,
 * masukkan opt-out ke Suppression List permanen, dan kirim alert WA ke Founder via OpenWA.
 */
export async function syncOutreachRepliesForCampaign(campaignId?: string): Promise<{
  ok: true;
  checkedLeads: number;
  repliesDetected: number;
  suppressedOptOuts: number;
  error?: string;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  let leadQ = sb
    .from("promo_outreach_leads")
    .select("id, campaign_id, email, full_name, company, email_subject, gmail_thread_id")
    .in("status", ["sent", "followup_1", "followup_2"])
    .is("replied_at", null)
    .order("last_sent_at", { ascending: false })
    .limit(15);

  if (campaignId) leadQ = leadQ.eq("campaign_id", campaignId);

  const { data: watchedLeads } = await leadQ;
  const leads = (watchedLeads ?? []) as Array<Record<string, any>>;
  if (leads.length === 0) {
    return { ok: true, checkedLeads: 0, repliesDetected: 0, suppressedOptOuts: 0 };
  }

  // Ambil daftar kampanye terkait untuk nomor WA Founder & link kalender
  const campIds = Array.from(new Set(leads.map((l) => String(l.campaign_id))));
  const { data: campRows } = await sb
    .from("promo_outreach_campaigns")
    .select("id, name, founder_wa_phone, calendar_booking_url")
    .in("id", campIds);
  const campMap = new Map<string, Record<string, any>>(
    ((campRows ?? []) as Array<Record<string, any>>).map((c) => [String(c.id), c]),
  );

  let repliesDetected = 0;
  let suppressedOptOuts = 0;

  for (const lead of leads) {
    const fetchRes = await fetchGmailMessagesViaComposio({
      query: `from:${lead.email} newer_than:30d`,
      maxResults: 3,
    });
    if (!fetchRes.ok) {
      return {
        ok: true,
        checkedLeads: leads.length,
        repliesDetected,
        suppressedOptOuts,
        error: fetchRes.error,
      };
    }

    const matched = fetchRes.messages.find(
      (m) =>
        m.sender.toLowerCase().includes(String(lead.email).toLowerCase()) ||
        (lead.gmail_thread_id && m.threadId === lead.gmail_thread_id),
    );
    if (!matched) continue;

    const snippet = matched.snippet || "(Balasan masuk di thread Gmail)";
    const isOptOut = detectOptOutReply(snippet);
    const camp = campMap.get(String(lead.campaign_id));

    if (isOptOut) {
      await sb.from("promo_outreach_suppressions").upsert(
        {
          email: String(lead.email).toLowerCase(),
          reason: "skip_reply",
          note: `Auto-stop dari balasan: ${snippet.slice(0, 120)}`,
        },
        { onConflict: "email" },
      );
      await sb
        .from("promo_outreach_leads")
        .update({
          status: "suppressed",
          next_send_at: null,
          replied_at: new Date().toISOString(),
          reply_snippet: snippet,
          updated_at: new Date().toISOString(),
        })
        .eq("id", lead.id);
      suppressedOptOuts += 1;
      continue;
    }

    const suggestedReply = `Halo ${lead.full_name}, terima kasih banyak atas responsnya! Saya siap berbagi demo live Ebrystore dan detail proyek dalam sesi singkat 15 menit.${camp?.calendar_booking_url ? ` Silakan pilih slot yang nyaman di ${camp.calendar_booking_url} atau kabari waktu terbaik Anda.` : " Boleh kabari slot waktu yang nyaman minggu ini?"}`;

    await sb
      .from("promo_outreach_leads")
      .update({
        status: "replied",
        next_send_at: null,
        replied_at: new Date().toISOString(),
        reply_snippet: snippet,
        suggested_reply: suggestedReply,
        gmail_thread_id: matched.threadId ?? lead.gmail_thread_id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id);

    await sb.from("promo_outreach_events").upsert(
      {
        campaign_id: lead.campaign_id,
        lead_id: lead.id,
        step_key: `reply_${matched.id || "detected"}`,
        event_type: "reply_detected",
        provider_ref: matched.id || null,
        detail_json: { snippet },
      },
      { onConflict: "lead_id,step_key" },
    );

    if (camp?.founder_wa_phone) {
      const waAlert = [
        `*Balasan Investor / Klien Masuk!*`,
        `Nama: ${lead.full_name}${lead.company ? ` (${lead.company})` : ""}`,
        `Email: ${lead.email}`,
        `Cuplikan: "${snippet.slice(0, 200)}"`,
        "",
        `Follow-up otomatis sudah dihentikan. Cek tab Outreach di Studio untuk membalas cepat.`,
      ].join("\n");
      const waRes = await notifyFounderViaOpenWa({ phone: camp.founder_wa_phone, text: waAlert });
      if (waRes.ok) {
        await sb.from("promo_outreach_events").upsert(
          {
            campaign_id: lead.campaign_id,
            lead_id: lead.id,
            step_key: `wa_alert_${matched.id || "reply"}`,
            event_type: "wa_alert_sent",
            provider_ref: waRes.messageId ?? null,
            detail_json: { phone: camp.founder_wa_phone },
          },
          { onConflict: "lead_id,step_key" },
        );
      }
    }

    repliesDetected += 1;
  }

  return { ok: true, checkedLeads: leads.length, repliesDetected, suppressedOptOuts };
}
