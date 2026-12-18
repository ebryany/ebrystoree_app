/**
 * Server-only: pemeriksa SEO on-page, Open Graph, Rich Results JSON-LD,
 * dan deteksi duplikasi Title/Description lintas halaman.
 */

export type SeoIssue = {
  code: string;
  severity: "error" | "warning" | "info";
  detail: string;
};

export type PageAudit = {
  urlPath: string;
  issues: SeoIssue[];
};

export type DetailedPageSnapshot = {
  urlPath: string;
  status: number;
  score: number;
  title: string;
  description: string;
  canonical: string | null;
  ogTitle: string | null;
  ogImage: string | null;
  h1Count: number;
  structuredDataTypes: string[];
  issues: SeoIssue[];
};

const TITLE_MIN = 30;
const TITLE_MAX = 60;
const DESC_MIN = 70;
const DESC_MAX = 160;

function firstMatch(html: string, pattern: RegExp): string | null {
  const m = html.match(pattern);
  return m?.[1]?.trim() ?? null;
}

function allMatches(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern)).map((m) => (m[1] ?? "").trim());
}

function stripTags(value: string): string {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string | null {
  const re = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, "i");
  return tag.match(re)?.[1]?.trim() ?? null;
}

export function extractHtmlSeoSignals(urlPath: string, html: string): Omit<DetailedPageSnapshot, "status"> {
  const issues: SeoIssue[] = [];

  // --- Title ---
  const titleRaw = firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleText = titleRaw ? stripTags(titleRaw) : "";
  if (!titleText) {
    issues.push({
      code: "title_missing",
      severity: "error",
      detail: "Halaman tidak punya <title>.",
    });
  } else if (titleText.length < TITLE_MIN) {
    issues.push({
      code: "title_too_short",
      severity: "warning",
      detail: `Title ${titleText.length} karakter, disarankan minimal ${TITLE_MIN}.`,
    });
  } else if (titleText.length > TITLE_MAX) {
    issues.push({
      code: "title_too_long",
      severity: "warning",
      detail: `Title ${titleText.length} karakter, disarankan maksimal ${TITLE_MAX}.`,
    });
  }

  // --- Meta tags ---
  const metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi)).map((m) => m[0]);
  const descTag = metaTags.find((tag) => (attr(tag, "name") ?? "").toLowerCase() === "description");
  const desc = descTag ? (attr(descTag, "content") ?? "") : "";
  if (!desc) {
    issues.push({
      code: "description_missing",
      severity: "warning",
      detail: "Tidak ada meta description; mesin pencari akan menyusun cuplikan sendiri.",
    });
  } else if (desc.length < DESC_MIN) {
    issues.push({
      code: "description_too_short",
      severity: "info",
      detail: `Description ${desc.length} karakter, disarankan minimal ${DESC_MIN}.`,
    });
  } else if (desc.length > DESC_MAX) {
    issues.push({
      code: "description_too_long",
      severity: "info",
      detail: `Description ${desc.length} karakter, disarankan maksimal ${DESC_MAX}.`,
    });
  }

  // --- Open Graph (WA / Instagram / X share preview) ---
  const ogTitleTag = metaTags.find((tag) => (attr(tag, "property") ?? "").toLowerCase() === "og:title");
  const ogTitle = ogTitleTag ? (attr(ogTitleTag, "content") ?? null) : null;
  if (!ogTitle) {
    issues.push({
      code: "og_title_missing",
      severity: "info",
      detail: "Tidak ada og:title untuk pratinjau tautan di WhatsApp/Media Sosial.",
    });
  }
  const ogImgTag = metaTags.find((tag) => (attr(tag, "property") ?? "").toLowerCase() === "og:image");
  const ogImage = ogImgTag ? (attr(ogImgTag, "content") ?? null) : null;
  if (!ogImage) {
    issues.push({
      code: "og_image_missing",
      severity: "warning",
      detail: "Tidak ada og:image; pratinjau link di WhatsApp/FB/X akan tampil tanpa gambar.",
    });
  } else if (!ogImage.startsWith("https://")) {
    issues.push({
      code: "og_image_relative",
      severity: "warning",
      detail: `og:image wajib URL HTTPS absolut agar dibaca crawler sosial (${ogImage.slice(0, 80)}).`,
    });
  }

  // --- H1 ---
  const h1s = allMatches(html, /<h1[^>]*>([\s\S]*?)<\/h1>/gi).filter(
    (v) => stripTags(v).length > 0,
  );
  if (h1s.length === 0) {
    issues.push({ code: "h1_missing", severity: "warning", detail: "Tidak ada H1 di halaman." });
  } else if (h1s.length > 1) {
    issues.push({
      code: "h1_multiple",
      severity: "warning",
      detail: `Ada ${h1s.length} H1; sebaiknya tepat satu.`,
    });
  }

  // --- Canonical ---
  const linkTags = Array.from(html.matchAll(/<link\b[^>]*>/gi)).map((m) => m[0]);
  const canonicalTag = linkTags.find(
    (tag) => (attr(tag, "rel") ?? "").toLowerCase() === "canonical",
  );
  const canonical = canonicalTag ? attr(canonicalTag, "href") : null;
  if (!canonical) {
    issues.push({
      code: "canonical_missing",
      severity: "info",
      detail: "Tidak ada canonical; berisiko dianggap duplikat.",
    });
  } else if (canonical !== urlPath && !canonical.endsWith(urlPath)) {
    issues.push({
      code: "canonical_other_page",
      severity: "warning",
      detail: `Canonical menunjuk ke halaman lain: ${canonical.slice(0, 120)}`,
    });
  }

  // --- Robots meta ---
  const robotsTag = metaTags.find((tag) => (attr(tag, "name") ?? "").toLowerCase() === "robots");
  const robots = (robotsTag ? (attr(robotsTag, "content") ?? "") : "").toLowerCase();
  if (robots.includes("noindex")) {
    issues.push({
      code: "robots_noindex",
      severity: "error",
      detail: "Halaman ditandai noindex, jadi tidak akan muncul di pencarian.",
    });
  }

  // --- Gambar tanpa alt ---
  const imgTags = Array.from(html.matchAll(/<img\b[^>]*>/gi)).map((m) => m[0]);
  const imagesWithoutAlt = imgTags.filter((tag) => attr(tag, "alt") === null);
  if (imagesWithoutAlt.length > 0) {
    issues.push({
      code: "img_alt_missing",
      severity: "warning",
      detail: `${imagesWithoutAlt.length} gambar tanpa atribut alt.`,
    });
  }

  // --- Structured data & Rich Results ---
  const ldBlocks = Array.from(
    html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
  ).map((m) => m[1]);
  const structuredDataTypes: string[] = [];
  let hasProductWithOffer = false;

  for (const [index, block] of ldBlocks.entries()) {
    try {
      const parsed = JSON.parse(block) as Record<string, unknown> | Array<Record<string, unknown>>;
      const nodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.["@graph"])
          ? (parsed["@graph"] as Array<Record<string, unknown>>)
          : [parsed];
      for (const n of nodes) {
        const t = n?.["@type"];
        if (typeof t === "string") structuredDataTypes.push(t);
        if (t === "Product" && n.offers) hasProductWithOffer = true;
      }
    } catch {
      issues.push({
        code: "structured_data_invalid",
        severity: "warning",
        detail: `Blok JSON-LD ke-${index + 1} bukan JSON yang valid.`,
      });
    }
  }

  if (urlPath.startsWith("/produk/") && !hasProductWithOffer) {
    issues.push({
      code: "structured_data_missing_product_offer",
      severity: "info",
      detail: "Halaman produk belum memuat JSON-LD Product + offers untuk Rich Snippet harga di Google.",
    });
  }

  const penalty = issues.reduce(
    (sum, i) => sum + (i.severity === "error" ? 25 : i.severity === "warning" ? 10 : 4),
    0,
  );
  const score = Math.max(0, 100 - penalty);

  return {
    urlPath,
    score,
    title: titleText,
    description: desc,
    canonical,
    ogTitle,
    ogImage,
    h1Count: h1s.length,
    structuredDataTypes: Array.from(new Set(structuredDataTypes)),
    issues,
  };
}

/** Periksa satu halaman HTML terhadap aturan on-page (fungsi murni). */
export function auditHtml(urlPath: string, html: string): SeoIssue[] {
  return extractHtmlSeoSignals(urlPath, html).issues;
}

/** Periksa 1 URL tunggal secara cepat tanpa mengaudit seluruh situs. */
export async function auditSinglePageDetailed(
  baseUrl: string,
  rawPath: string,
): Promise<{ ok: true; snapshot: DetailedPageSnapshot } | { ok: false; error: string }> {
  const cleanPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  if (cleanPath.startsWith("//") || cleanPath.length > 260) {
    return { ok: false, error: "Path halaman tidak valid." };
  }
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}${cleanPath}`, {
      headers: { "User-Agent": "EbrystoreSeoAudit/1.1", Accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      return {
        ok: true,
        snapshot: {
          urlPath: cleanPath,
          status: res.status,
          score: 0,
          title: "",
          description: "",
          canonical: null,
          ogTitle: null,
          ogImage: null,
          h1Count: 0,
          structuredDataTypes: [],
          issues: [{ code: "page_unreachable", severity: "error", detail: `Halaman merespons HTTP ${res.status}.` }],
        },
      };
    }
    const html = await res.text();
    const signals = extractHtmlSeoSignals(cleanPath, html);
    return { ok: true, snapshot: { ...signals, status: res.status } };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message?.slice(0, 160) || "Gagal mengakses halaman." };
  }
}

/**
 * Jalankan audit untuk daftar halaman + deteksi duplikasi Title & Description lintas halaman.
 */
export async function runSeoAudit(
  baseUrl: string,
  paths: string[],
): Promise<{ checked: number; failed: number; totalIssues: number }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let checked = 0;
  let failed = 0;
  let totalIssues = 0;

  const collected: Array<{ path: string; title: string; description: string; issues: SeoIssue[] }> = [];
  const titleBuckets = new Map<string, string[]>();
  const descBuckets = new Map<string, string[]>();

  for (const path of paths) {
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
        headers: {
          "User-Agent": "EbrystoreSeoAudit/1.1",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        await supabaseAdmin.rpc("record_seo_audit", {
          _url_path: path,
          _issues: [{ code: "page_unreachable", severity: "error", detail: `Halaman merespons ${res.status}.` }],
        });
        failed += 1;
        continue;
      }
      const html = await res.text();
      const sig = extractHtmlSeoSignals(path, html);
      collected.push({ path, title: sig.title, description: sig.description, issues: sig.issues });

      if (sig.title) {
        const k = sig.title.toLowerCase();
        titleBuckets.set(k, [...(titleBuckets.get(k) ?? []), path]);
      }
      if (sig.description) {
        const k = sig.description.toLowerCase();
        descBuckets.set(k, [...(descBuckets.get(k) ?? []), path]);
      }
    } catch (err) {
      await supabaseAdmin.rpc("record_seo_audit", {
        _url_path: path,
        _issues: [
          { code: "page_unreachable", severity: "error", detail: (err as Error).message.slice(0, 200) },
        ],
      });
      failed += 1;
    }
  }

  // Tambahkan temuan duplikasi Title & Description lintas halaman lalu simpan ke DB
  for (const item of collected) {
    const extra: SeoIssue[] = [];
    if (item.title) {
      const peers = (titleBuckets.get(item.title.toLowerCase()) ?? []).filter((p) => p !== item.path);
      if (peers.length > 0) {
        extra.push({
          code: "title_duplicate",
          severity: "warning",
          detail: `Title sama persis dengan ${peers.slice(0, 2).join(", ")}${peers.length > 2 ? ` (+${peers.length - 2} lainnya)` : ""}.`,
        });
      }
    }
    if (item.description) {
      const peers = (descBuckets.get(item.description.toLowerCase()) ?? []).filter((p) => p !== item.path);
      if (peers.length > 0) {
        extra.push({
          code: "description_duplicate",
          severity: "info",
          detail: `Meta description sama dengan ${peers.slice(0, 2).join(", ")}${peers.length > 2 ? ` (+${peers.length - 2} lainnya)` : ""}.`,
        });
      }
    }

    const merged = [...item.issues, ...extra];
    await supabaseAdmin.rpc("record_seo_audit", { _url_path: item.path, _issues: merged });
    checked += 1;
    totalIssues += merged.length;
  }

  return { checked, failed, totalIssues };
}
