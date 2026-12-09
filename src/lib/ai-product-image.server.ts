/**
 * Adapter Generator Gambar Produk AI via 9Router OpenAI-compatible API (Server-only).
 *
 * Alur kerja:
 * 1. Baca konfigurasi terenkripsi AES-256-GCM dari `system_settings` (`ai_image_*`),
 *    fallback ke environment server (`AI_IMAGE_API_KEY`, `AI_IMAGE_BASE_URL`, `AI_IMAGE_MODELS`).
 * 2. Bangun prompt terstruktur bergaya poster promo Ebrystore (Ink-Teal & Mint-White,
 *    header logo Ebrystore + badge Pembayaran Aman, judul + pill paket, 5 fitur berikon,
 *    maskot hoodie teal Ebrystore + mockup UI produk, dan bar CTA bawah).
 * 3. Panggil `POST <baseUrl>/images/generations` dengan fallback otomatis antar model:
 *    cx/gpt-image-2.6-flare -> cx/gpt-image-2.5-flare -> cx/gpt-image-2.6-sunburst -> cx/gpt-image-2.5-sunburst.
 * 4. Kompres hasil ke WebP melalui `sharp` (hapus EXIF/metadata) lalu simpan otomatis ke
 *    bucket `catalog-images` lewat `persistCatalogImage()` -> `/api/public/catalog-image/products/ai/<uuid>.webp`.
 *
 * Invarian keamanan:
 * - API key tidak pernah dikirim ke browser, log, atau error UI.
 * - Base URL dan URL gambar eksternal (jika upstream mengembalikan `url`) wajib HTTPS publik
 *   (anti-SSRF, `redirect: "error"`, tolak host privat/localhost).
 * - Mode `reseller` bersifat white-label: tidak pernah menyertakan kata supplier (`lhie`)
 *   dan tidak menanam nominal harga tetap pada gambar karena tiap reseller bebas mengatur harga.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";
import { isPrivateOrReservedIp, type DnsResolver } from "./promo-security.server";
import { clearServerCache, getOrLoad } from "./server-cache.server";

export const AI_IMAGE_DEFAULT_BASE_URL = "https://router.ebrystore.my.id/v1";
export const AI_IMAGE_DEFAULT_MODELS = [
  "cx/gpt-image-2.6-flare",
  "cx/gpt-image-2.5-flare",
  "cx/gpt-image-2.6-sunburst",
  "cx/gpt-image-2.5-sunburst",
] as const;

export const AI_IMAGE_ALLOWED_SIZES = ["1536x1024", "1024x1024"] as const;
export type AiImageSize = (typeof AI_IMAGE_ALLOWED_SIZES)[number];

export const AI_IMAGE_SETTING_KEYS = [
  "ai_image_enabled",
  "ai_image_api_key_enc",
  "ai_image_base_url",
  "ai_image_models",
  "ai_image_size",
  "ai_image_custom_instructions",
] as const;

export type AiImageConfig = {
  source: "database" | "environment";
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  models: string[];
  size: AiImageSize;
  customInstructions: string;
};

export type ProductImagePromptInput = {
  name: string;
  categoryName?: string | null;
  shortDescription?: string | null;
  description?: string | null;
  planLabel?: string | null;
  sellingPriceIdr?: number | null;
  originalPriceIdr?: number | null;
  mode: "platform" | "reseller";
  extraInstructions?: string | null;
};

export type GenerateProductImageResult =
  | {
      ok: true;
      url: string;
      modelUsed: string;
      triedModels: string[];
      durationMs: number;
    }
  | {
      ok: false;
      error: string;
      triedModels: string[];
    };

const CONFIG_CACHE_NS = "ai-image-cfg";
const CONFIG_TTL_MS = 20_000;
const GENERATE_TIMEOUT_MS = 75_000;
const TOTAL_GENERATE_DEADLINE_MS = 85_000;
const TEST_TIMEOUT_MS = 12_000;
const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 3 * 1024 * 1024;

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.|\[?f[cd][0-9a-f]{2}:|\[?fe[89ab][0-9a-f]:|\[?::ffff:)/i;
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/;

const defaultAiDnsResolver: DnsResolver = async (hostname) => {
  const results = await lookup(hostname, { all: true });
  return results.map((r) => ({ address: r.address }));
};

function isSafeHttpsPublicUrlObject(u: URL): boolean {
  if (u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  const bareHost = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (
    !bareHost ||
    net.isIP(bareHost) !== 0 ||
    PRIVATE_HOST_RE.test(host) ||
    bareHost === "localhost" ||
    bareHost.endsWith(".local") ||
    bareHost.endsWith(".internal") ||
    bareHost.endsWith(".localhost") ||
    /^\d+$/.test(bareHost)
  ) {
    return false;
  }
  return true;
}

/**
 * Validasi anti-SSRF lengkap sebelum outbound HTTP (HTTPS port 443, tolak host/IP privat,
 * serta resolusi DNS nyata + blokir IP privat/reserved termasuk IPv6 ULA & CGNAT).
 */
export async function verifySafeAiOutboundUrl(
  rawUrl: string,
  resolver?: DnsResolver,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Format URL 9Router/AI tidak valid." };
  }
  if (!isSafeHttpsPublicUrlObject(parsed)) {
    return {
      ok: false,
      error: "URL harus HTTPS publik (port 443) tanpa kredensial atau host privat.",
    };
  }
  const shouldResolveDns = Boolean(resolver) || !process.env.VITEST;
  if (shouldResolveDns) {
    const resolveFn = resolver ?? defaultAiDnsResolver;
    const records = await resolveFn(parsed.hostname.toLowerCase()).catch(() => []);
    if (records.length === 0) {
      return { ok: false, error: "Gagal memverifikasi alamat DNS tujuan AI." };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          ok: false,
          error: "Tujuan URL mengarah ke alamat IP internal yang diblokir.",
        };
      }
    }
  }
  return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "") };
}

export function clearAiImageConfigCache() {
  clearServerCache(CONFIG_CACHE_NS);
}

export function maskAiImageKey(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 10) return "sk-••••";
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

/** Validasi ketat Base URL 9Router (wajib HTTPS publik port 443, tanpa kredensial atau host privat). */
export function normalizeAiImageBaseUrl(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return AI_IMAGE_DEFAULT_BASE_URL;
  try {
    const u = new URL(input);
    if (!isSafeHttpsPublicUrlObject(u)) return null;
    return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function normalizeAiImageModels(raw: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        const clean = item.trim();
        if (clean && MODEL_ID_RE.test(clean) && !list.includes(clean)) {
          list.push(clean);
        }
      }
    }
  } else if (typeof raw === "string") {
    for (const part of raw.split(/[\n,]+/)) {
      const clean = part.trim();
      if (clean && MODEL_ID_RE.test(clean) && !list.includes(clean)) {
        list.push(clean);
      }
    }
  }
  return list.length > 0 ? list.slice(0, 6) : [...AI_IMAGE_DEFAULT_MODELS];
}

export function normalizeAiImageSize(raw: unknown): AiImageSize {
  if (raw === "1024x1024") return "1024x1024";
  return "1536x1024";
}

export function aiImageConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): AiImageConfig | null {
  const apiKey = env["AI_IMAGE_API_KEY"]?.trim() ?? "";
  if (!apiKey) return null;
  const enabledFlag = env["AI_IMAGE_ENABLED"]?.trim().toLowerCase();
  const enabled = enabledFlag !== "false";
  const baseUrl = normalizeAiImageBaseUrl(env["AI_IMAGE_BASE_URL"]) ?? AI_IMAGE_DEFAULT_BASE_URL;
  const models = normalizeAiImageModels(env["AI_IMAGE_MODELS"]);
  const size = normalizeAiImageSize(env["AI_IMAGE_SIZE"]);
  return {
    source: "environment",
    enabled,
    apiKey,
    baseUrl,
    models,
    size,
    customInstructions: (env["AI_IMAGE_CUSTOM_INSTRUCTIONS"] ?? "").trim().slice(0, 600),
  };
}

export async function loadAiImageConfig(): Promise<AiImageConfig | null> {
  const load = async (): Promise<AiImageConfig | null> => {
    const envCfg = aiImageConfigFromEnv();
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { decryptSecret } = await import("./crypto.server");
      const { data, error } = await supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...AI_IMAGE_SETTING_KEYS]);
      if (error) {
        console.error("[ai-image] baca pengaturan gagal:", error.message);
        return envCfg;
      }
      const map = new Map<string, unknown>(
        ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
      );
      const enc =
        typeof map.get("ai_image_api_key_enc") === "string"
          ? String(map.get("ai_image_api_key_enc"))
          : "";
      const dbApiKey = enc ? (decryptSecret(enc) ?? "").trim() : "";
      const effectiveApiKey = dbApiKey || envCfg?.apiKey || "";
      if (!effectiveApiKey) return null;

      const enabledRaw = map.get("ai_image_enabled");
      const enabled = enabledRaw !== undefined ? enabledRaw !== false : (envCfg?.enabled ?? true);
      const baseUrl =
        normalizeAiImageBaseUrl(
          typeof map.get("ai_image_base_url") === "string"
            ? String(map.get("ai_image_base_url"))
            : undefined,
        ) ??
        envCfg?.baseUrl ??
        AI_IMAGE_DEFAULT_BASE_URL;
      const modelsRaw = map.get("ai_image_models");
      const models =
        modelsRaw !== undefined ? normalizeAiImageModels(modelsRaw) : (envCfg?.models ?? [...AI_IMAGE_DEFAULT_MODELS]);
      const size = normalizeAiImageSize(map.get("ai_image_size") ?? envCfg?.size);
      const customInstructions =
        typeof map.get("ai_image_custom_instructions") === "string"
          ? String(map.get("ai_image_custom_instructions")).trim().slice(0, 600)
          : (envCfg?.customInstructions ?? "");

      return {
        source: dbApiKey ? "database" : "environment",
        enabled,
        apiKey: effectiveApiKey,
        baseUrl,
        models,
        size,
        customInstructions,
      };
    } catch (err) {
      console.error("[ai-image] load config error:", err instanceof Error ? err.message : err);
      return envCfg;
    }
  };

  if (process.env.VITEST) return load();
  return getOrLoad(CONFIG_CACHE_NS, "effective", CONFIG_TTL_MS, load, {
    shouldCache: (val) => val !== null,
  });
}

/* ============================== Prompt Template Ebrystore ============================== */

function formatIdrShort(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString("id-ID")}`;
}

function sanitizePromptText(raw: string | null | undefined, stripSupplier: boolean): string {
  let clean = (raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (stripSupplier) {
    clean = clean.replace(/\blhie(?:\s*store)?\b/gi, "").replace(/\s+/g, " ").trim();
  }
  return clean;
}

type DomainVisualPreset = {
  features: [string, string, string, string, string];
  uiMockup: string;
  brandIconHint: string;
  subtitleFallback: string;
};

function detectDomainVisualPreset(text: string): DomainVisualPreset {
  const lower = text.toLowerCase();
  if (/chatgpt|openai|gpt|claude|anthropic|gemini|perplexity|cursor|copilot|midjourney|deepseek|ai\b/.test(lower)) {
    return {
      features: [
        "Jawaban Cepat",
        "Analisis Dokumen",
        "Bantuan Coding",
        "Ide & Konten",
        "Produktivitas AI",
      ],
      uiMockup:
        "a clean floating AI chat & prompt workspace window showing Indonesian greeting 'Hallo! Ada yang bisa saya bantu hari ini?' and sleek sidebar navigation",
      brandIconHint: "modern crisp AI emblem inside a rounded emerald-teal app icon badge",
      subtitleFallback: "Akses AI premium untuk belajar, menulis, coding, dan pekerjaan harian.",
    };
  }
  if (/canva|capcut|adobe|photoshop|figma|premiere|lightroom|illustrator|desain|design|edit/.test(lower)) {
    return {
      features: [
        "Template Pro",
        "Ekspor HD",
        "Hapus Latar",
        "Aset Premium",
        "Tanpa Watermark",
      ],
      uiMockup:
        "a clean floating graphic design & video editing canvas interface with layered templates, color palettes, and crisp layout tools",
      brandIconHint: "clean creative design tool emblem inside a rounded teal-emerald app icon badge",
      subtitleFallback: "Bikin konten, presentasi, dan visual profesional lebih cepat tanpa batas.",
    };
  }
  if (/netflix|youtube|spotify|disney|vidio|viu|prime|hbo|apple music|apple tv|streaming|music|musik/.test(lower)) {
    return {
      features: [
        "Kualitas HD/4K",
        "Bebas Iklan",
        "Akses Instan",
        "Multi Perangkat",
        "Garansi Penuh",
      ],
      uiMockup:
        "a clean floating digital media & streaming player dashboard showing curated playlists, crisp thumbnails, and play controls",
      brandIconHint: "clean media play emblem inside a rounded teal-emerald app icon badge",
      subtitleFallback: "Nikmati hiburan streaming dan musik favorit tanpa iklan kapan saja.",
    };
  }
  if (/template|ebook|e-book|skripsi|makalah|presentasi|ppt|word|excel|notion|course|kursus|panduan/.test(lower)) {
    return {
      features: [
        "Siap Pakai",
        "Mudah Diedit",
        "Struktur Rapi",
        "Unduh Instan",
        "Hemat Waktu",
      ],
      uiMockup:
        "a clean floating document & productivity workspace showing neat formatted slides, structured chapters, and checklist cards",
      brandIconHint: "crisp document & notebook emblem inside a rounded teal-emerald app icon badge",
      subtitleFallback: "File digital siap pakai dengan struktur rapi untuk mempercepat tugas Anda.",
    };
  }
  if (/vpn|cloud|drive|onedrive|office|365|windows|antivirus|hosting|domain|vps|zoom|grammarly|quillbot/.test(lower)) {
    return {
      features: [
        "Akses Resmi",
        "Aktivasi Cepat",
        "Aman & Stabil",
        "Multi Device",
        "Garansi Aktif",
      ],
      uiMockup:
        "a clean floating SaaS utility & cloud dashboard showing active green status shields, synced storage bars, and quick tools",
      brandIconHint: "minimal cloud utility emblem inside a rounded teal-emerald app icon badge",
      subtitleFallback: "Layanan digital produktivitas resmi dengan aktivasi cepat dan stabil.",
    };
  }
  return {
    features: [
      "Aktivasi Instan",
      "Kualitas Resmi",
      "Mudah Dipakai",
      "Garansi Aman",
      "Support Cepat",
    ],
    uiMockup:
      "a clean floating modern digital app dashboard window with neat cards, green verified badges, and clean controls",
    brandIconHint: "clean geometric digital product icon inside a rounded emerald-teal app badge",
    subtitleFallback: "Produk digital terpercaya dengan pengiriman otomatis dan garansi resmi.",
  };
}

function extractPlanBadges(name: string, planLabel?: string | null, shortDesc?: string | null): string[] {
  const combined = `${name} ${planLabel ?? ""} ${shortDesc ?? ""}`;
  const badges: string[] = [];

  if (/\bprivate\b|\bprivat\b/i.test(combined)) badges.push("PRIVATE");
  else if (/\bsharing\b|\bshared\b/i.test(combined)) badges.push("SHARING");
  else if (/\bindividu\b|\bpersonal\b/i.test(combined)) badges.push("PERSONAL");

  const maxUserMatch = combined.match(/(?:maks\.?|max\.?)\s*(\d+)\s*(?:user|pengguna|orang|device)/i);
  if (maxUserMatch) badges.push(`MAKS. ${maxUserMatch[1]} USER`);

  const durationMatch = combined.match(/\b(\d+)\s*(hari|bulan|tahun|minggu|bln|thn|day|days|month|months|year|years)\b/i);
  if (durationMatch) {
    const unitRaw = durationMatch[2].toLowerCase();
    const unit =
      unitRaw.startsWith("hari") || unitRaw.startsWith("day")
        ? "HARI"
        : unitRaw.startsWith("bul") || unitRaw === "bln" || unitRaw.startsWith("mon")
          ? "BULAN"
          : unitRaw.startsWith("tah") || unitRaw === "thn" || unitRaw.startsWith("yea")
            ? "TAHUN"
            : "MINGGU";
    badges.push(`${durationMatch[1]} ${unit}`);
  } else if (/\blifetime\b|\bselamanya\b/i.test(combined)) {
    badges.push("LIFETIME");
  }

  if (badges.length < 2) badges.push("AKTIVASI INSTAN");
  if (badges.length < 3) badges.push("GARANSI RESMI");
  return badges.slice(0, 3);
}

/**
 * Menyusun prompt gambar promo 4:3 bergaya kartu produk digital Ebrystore
 * sesuai referensi visual pengguna (Ink-Teal + Mint-White + maskot Ebrystore + CTA bar).
 */
export function buildEbrystoreProductImagePrompt(
  input: ProductImagePromptInput,
  globalCustomInstructions = "",
): string {
  const stripSupplier = input.mode === "reseller";
  const cleanName = sanitizePromptText(input.name, stripSupplier).slice(0, 80) || "Produk Digital";
  const cleanCategory = sanitizePromptText(input.categoryName, stripSupplier).slice(0, 40);
  const cleanShort = sanitizePromptText(input.shortDescription, stripSupplier).slice(0, 110);
  const cleanPlan = sanitizePromptText(input.planLabel, stripSupplier).slice(0, 40);

  const preset = detectDomainVisualPreset(
    `${cleanName} ${cleanCategory} ${cleanShort} ${input.description ?? ""}`,
  );
  const badges = extractPlanBadges(cleanName, cleanPlan, cleanShort);
  const pillStripText = badges.join(" • ");
  const subtitle = cleanShort.length >= 15 ? cleanShort : preset.subtitleFallback;

  const hasValidPrice =
    input.mode === "platform" &&
    typeof input.sellingPriceIdr === "number" &&
    Number.isFinite(input.sellingPriceIdr) &&
    input.sellingPriceIdr > 0;
  const hasDiscountStrike =
    hasValidPrice &&
    typeof input.originalPriceIdr === "number" &&
    Number.isFinite(input.originalPriceIdr) &&
    input.originalPriceIdr > (input.sellingPriceIdr ?? 0);

  const bottomBarLeft = hasValidPrice
    ? hasDiscountStrike
      ? `Left section displays small label "Harga Promo", large bold white price "${formatIdrShort(input.sellingPriceIdr!)}", and smaller struck-through muted text "Normal ${formatIdrShort(input.originalPriceIdr!)}".`
      : `Left section displays small label "Harga Mulai", and large bold white price "${formatIdrShort(input.sellingPriceIdr!)}".`
    : `Left section displays small label "Produk Digital Resmi", and large bold white headline "Aktivasi Otomatis". Do NOT render any numeric price.`;

  const bottomPill1 = badges.find((b) => /\d+|LIFETIME/.test(b)) ?? "Akses Instan";
  const bottomPill2 =
    badges.find((b) => /PRIVATE|SHARING|USER|PERSONAL/.test(b)) ?? "Garansi Penuh";

  const extra = [globalCustomInstructions.trim(), (input.extraInstructions ?? "").trim()]
    .filter(Boolean)
    .join(" ");

  const parts = [
    `Create a clean, crisp, high-converting Indonesian SaaS digital product promotional banner (landscape 4:3 composition) in the exact Ebrystore brand aesthetic.`,
    `COLOR PALETTE & BACKGROUND: Bright mint-white to soft aqua-teal smooth gradient background (#F7FFFD on top-left softly flowing into #D7F7ED and subtle translucent curved mint waves on bottom-right). Brand colors: deep ink charcoal (#0F172A), rich emerald-teal (#0B5D4E and #0D7A66), soft mint pill fills (#DDF7EE). Clean modern flat-editorial SaaS design, zero clutter, zero watermarks.`,
    `TOP HEADER BAR: Top-left features a crisp minimalist black geometric rounded "E" monogram mark next to bold dark wordmark "Ebrystore", a thin vertical separator line, and two-line muted tagline "Produk Digital Terpercaya" / "untuk Kebutuhanmu". Top-right features a solid emerald-teal shield-with-checkmark icon next to bold teal two-line text "Pembayaran Aman & Terverifikasi".`,
    `LEFT HERO COLUMN (roughly 56% width):`,
    `- Product header row: ${preset.brandIconHint} on the left, next to large bold sans-serif product title "${cleanName}" (main word in deep charcoal #0F172A and accent word in rich teal #0D7A66).`,
    `- Directly below the title: a soft mint rounded pill tag with crisp uppercase teal text "${pillStripText}".`,
    `- Below the pill: clean two-line dark-slate Indonesian description: "${subtitle}".`,
    `- Below the description: a neat single horizontal row of 5 rounded-square soft-mint feature cards, each with a minimalist dark-teal vector icon inside and concise dark label underneath: 1) "${preset.features[0]}", 2) "${preset.features[1]}", 3) "${preset.features[2]}", 4) "${preset.features[3]}", 5) "${preset.features[4]}".`,
    cleanCategory
      ? `- Optional small clean category pill below the feature row reading "${cleanCategory} • Pengiriman Otomatis".`
      : `- Optional small clean highlight pill below the feature row reading "Pengiriman Otomatis • Resmi".`,
    `RIGHT HERO COLUMN (roughly 44% width):`,
    `- Background layer: ${preset.uiMockup}, tilted very slightly at 3 degrees with soft diffused shadow.`,
    `- Foreground character: a friendly, modern 2D anime-inspired editorial vector mascot (cheerful young creator with messy dark hair, winking smile, wearing a dark emerald-teal hoodie with a small white "E" Ebrystore emblem on the chest, holding a sleek silver laptop with the minimalist "E" mark on its lid with one hand and giving an enthusiastic thumbs-up with the other hand).`,
    `BOTTOM CTA BANNER BAR: Full-width rounded dark emerald-teal pill container (#0B4F43) anchored cleanly along the bottom with generous margin:`,
    `- ${bottomBarLeft}`,
    `- Center section displays two stacked crisp white pill badges with dark-teal mini icons: "${bottomPill1}" and "${bottomPill2}".`,
    `- Right section displays a wide soft warm-cream rounded pill CTA button (#FFFBF2) with bold dark text "Beli Sekarang →".`,
    `STRICT TYPOGRAPHY & QUALITY RULES: Render every Indonesian word accurately with crisp vector-like clarity and zero spelling errors or garbled characters. Keep generous breathing room, balanced visual hierarchy, and studio-grade commercial polish.`,
  ];

  if (stripSupplier) {
    parts.push(`WHITE-LABEL RULE: Never mention any third-party supplier brand name anywhere in the image.`);
  }
  if (extra) {
    parts.push(`ADDITIONAL STYLE NOTES: ${sanitizePromptText(extra, stripSupplier).slice(0, 400)}`);
  }

  return parts.join("\n");
}

/* ============================== HTTP & Image Processing ============================== */

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, redirect: "error", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isSafeExternalImageUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const u = new URL(raw.trim());
    return isSafeHttpsPublicUrlObject(u);
  } catch {
    return false;
  }
}

async function readResponseBytesBounded(res: Response, maxBytes: number): Promise<Buffer | null> {
  const declaredLen = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return null;
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const arr = await res.arrayBuffer();
    if (arr.byteLength <= 0 || arr.byteLength > maxBytes) return null;
    return Buffer.from(arr);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  }
  if (total <= 0) return null;
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)), total);
}

async function extractImageBufferFromResponse(payload: any): Promise<Buffer | null> {
  const first = Array.isArray(payload?.data) ? payload.data[0] : null;
  if (first && typeof first.b64_json === "string" && first.b64_json.length > 64) {
    const rawB64 = first.b64_json.replace(/^data:image\/[a-z+.-]+;base64,/i, "");
    const buf = Buffer.from(rawB64, "base64");
    return buf.length > 0 && buf.length <= MAX_RAW_IMAGE_BYTES ? buf : null;
  }
  if (first && isSafeExternalImageUrl(first.url)) {
    const verified = await verifySafeAiOutboundUrl(first.url);
    if (!verified.ok) return null;
    const res = await fetchWithTimeout(first.url, { method: "GET" }, 20_000);
    if (!res.ok) return null;
    return readResponseBytesBounded(res, MAX_RAW_IMAGE_BYTES);
  }
  return null;
}

/** Kompres gambar hasil AI ke WebP ringan (maks lebar 1440px, hapus EXIF) sebelum disimpan ke Storage. */
async function compressAiImageToWebpBase64(rawBytes: Buffer): Promise<string> {
  const sharpModule = await import("sharp");
  const sharp = sharpModule.default ?? sharpModule;
  const webpBytes = await sharp(rawBytes, { failOn: "error", limitInputPixels: 32_000_000 })
    .rotate()
    .resize({ width: 1440, height: 1440, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 94, effort: 2 })
    .toBuffer();
  return webpBytes.toString("base64");
}

/** Uji koneksi read-only ke `GET <baseUrl>/models` (tidak membakar kuota generate gambar). */
export async function testAiRouterConnection(override?: {
  baseUrl?: string;
  apiKey?: string;
}): Promise<
  | { ok: true; totalModels: number; baseUrl: string }
  | { ok: false; error: string; httpStatus?: number }
> {
  const stored = await loadAiImageConfig();
  const hasExplicitOverrideUrl = typeof override?.baseUrl === "string" && override.baseUrl.trim().length > 0;
  const normalizedOverride = hasExplicitOverrideUrl ? normalizeAiImageBaseUrl(override?.baseUrl) : null;
  if (hasExplicitOverrideUrl && !normalizedOverride) {
    return {
      ok: false,
      error: "Base URL 9Router harus berupa alamat HTTPS publik yang valid (port 443).",
    };
  }
  const baseUrl = normalizedOverride ?? stored?.baseUrl ?? AI_IMAGE_DEFAULT_BASE_URL;
  const verifiedUrl = await verifySafeAiOutboundUrl(baseUrl);
  if (!verifiedUrl.ok) {
    return { ok: false, error: verifiedUrl.error };
  }
  const apiKey = (override?.apiKey?.trim() || stored?.apiKey || "").trim();
  if (!apiKey) {
    return { ok: false, error: "API Key 9Router belum diatur." };
  }
  try {
    const res = await fetchWithTimeout(
      `${verifiedUrl.url}/models`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      },
      TEST_TIMEOUT_MS,
    );
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error: "API Key 9Router ditolak (401/403). Periksa kembali kunci di dashboard 9Router.",
        httpStatus: res.status,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        error: `Endpoint 9Router merespons HTTP ${res.status}.`,
        httpStatus: res.status,
      };
    }
    const json = await res.json().catch(() => null);
    const totalModels = Array.isArray(json?.data) ? json.data.length : 0;
    return { ok: true, totalModels, baseUrl };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      error: isAbort
        ? "Koneksi ke 9Router melewati batas waktu (timeout)."
        : "Tidak dapat menghubungi server 9Router.",
    };
  }
}

/**
 * Generate 1 gambar promo produk lewat 9Router dengan fallback model otomatis,
 * lalu langsung unggah ke `catalog-images` -> mengembalikan URL `/api/public/catalog-image/...`.
 */
export async function generateEbrystoreProductImage(
  input: ProductImagePromptInput,
): Promise<GenerateProductImageResult> {
  const cfg = await loadAiImageConfig();
  if (!cfg || !cfg.apiKey) {
    return {
      ok: false,
      error:
        "Generator Gambar AI belum dikonfigurasi. Simpan API Key 9Router di Pengaturan Website -> Branding.",
      triedModels: [],
    };
  }
  if (!cfg.enabled) {
    return {
      ok: false,
      error:
        "Generator Gambar AI sedang dimatikan. Aktifkan di Pengaturan Website -> Branding.",
      triedModels: [],
    };
  }

  const verifiedBase = await verifySafeAiOutboundUrl(cfg.baseUrl);
  if (!verifiedBase.ok) {
    return {
      ok: false,
      error: verifiedBase.error,
      triedModels: [],
    };
  }

  const prompt = buildEbrystoreProductImagePrompt(input, cfg.customInstructions);
  const triedModels: string[] = [];
  const startedAt = Date.now();
  const deadlineAt = startedAt + TOTAL_GENERATE_DEADLINE_MS;
  let lastError = "Semua model gambar AI gagal merespons.";

  for (const model of cfg.models) {
    const remainingBeforeModel = deadlineAt - Date.now();
    if (remainingBeforeModel < 4_000) {
      lastError = "Batas waktu total pembuatan gambar AI tercapai.";
      break;
    }
    triedModels.push(model);
    const sizesToTry: AiImageSize[] =
      cfg.size === "1536x1024" ? ["1536x1024", "1024x1024"] : ["1024x1024"];

    for (let sIdx = 0; sIdx < sizesToTry.length; sIdx++) {
      const targetSize = sizesToTry[sIdx];
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs < 3_000) {
        lastError = "Batas waktu total pembuatan gambar AI tercapai.";
        break;
      }
      try {
        const res = await fetchWithTimeout(
          `${verifiedBase.url}/images/generations`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
              model,
              prompt,
              size: targetSize,
              n: 1,
            }),
          },
          Math.min(GENERATE_TIMEOUT_MS, remainingMs),
        );

        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            error: "API Key 9Router tidak valid atau akses ditolak.",
            triedModels,
          };
        }

        if (res.status === 400 && sIdx === 0 && sizesToTry.length > 1) {
          // Sebagian model mungkin hanya menerima 1024x1024; coba ukuran cadangan.
          continue;
        }

        if (!res.ok) {
          lastError = `Model ${model} gagal (HTTP ${res.status}).`;
          break;
        }

        const json = await res.json().catch(() => null);
        const rawBytes = await extractImageBufferFromResponse(json);
        if (!rawBytes) {
          lastError = `Model ${model} tidak mengembalikan data gambar yang valid.`;
          break;
        }

        const webpBase64 = await compressAiImageToWebpBase64(rawBytes);
        const { persistCatalogImage } = await import("./banner-upload.server");
        const saved = await persistCatalogImage(webpBase64, "products/ai", MAX_OUTPUT_BYTES);
        if (!saved.ok) {
          return {
            ok: false,
            error: saved.error,
            triedModels,
          };
        }

        return {
          ok: true,
          url: saved.url,
          modelUsed: model,
          triedModels,
          durationMs: Date.now() - startedAt,
        };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        lastError = isAbort
          ? `Model ${model} melewati batas waktu.`
          : `Gagal menghubungi model ${model}.`;
        break;
      }
    }
  }

  return {
    ok: false,
    error: `${lastError} Coba lagi atau periksa urutan model di Pengaturan AI.`,
    triedModels,
  };
}
