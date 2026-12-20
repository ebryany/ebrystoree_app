/**
 * Tipe, katalog toolkit Composio, preset Playbook Founder, parser CSV lead,
 * dan guard anti-spam / opt-out (isomorphic: aman di client & server).
 */

export type ComposioToolkitCategory = "outreach" | "marketing" | "workspace" | "seo_ads" | "hr_ops";

export type ComposioToolkitMeta = {
  slug: string;
  label: string;
  category: ComposioToolkitCategory;
  description: string;
  keyActions: string[];
};

export const COMPOSIO_TOOLKIT_CATALOG: readonly ComposioToolkitMeta[] = [
  {
    slug: "gmail",
    label: "Gmail",
    category: "outreach",
    description: "Kirim email pitch personal bertahap, buat Gmail Draft, dan pantau balasan investor.",
    keyActions: ["GMAIL_SEND_EMAIL", "GMAIL_CREATE_EMAIL_DRAFT", "GMAIL_FETCH_EMAILS"],
  },
  {
    slug: "googlecalendar",
    label: "Google Calendar",
    category: "outreach",
    description: "Cek slot kosong dan siapkan undangan Google Meet 15 menit saat investor membalas.",
    keyActions: ["GOOGLECALENDAR_FIND_FREE_SLOTS", "GOOGLECALENDAR_CREATE_EVENT"],
  },
  {
    slug: "googlesheets",
    label: "Google Sheets",
    category: "outreach",
    description: "Impor daftar target investor atau klien proyek langsung dari spreadsheet Founder.",
    keyActions: ["GOOGLESHEETS_BATCH_GET", "GOOGLESHEETS_BATCH_UPDATE"],
  },
  {
    slug: "googledrive",
    label: "Google Drive",
    category: "workspace",
    description: "Arsipkan paket kampanye, copy multi-kanal, dan tautkan Pitch Deck resmi.",
    keyActions: ["GOOGLEDRIVE_CREATE_FILE_FROM_TEXT", "GOOGLEDRIVE_FIND_FILE"],
  },
  {
    slug: "notion",
    label: "Notion",
    category: "workspace",
    description: "Catat log kampanye mingguan, SOP tim, dan status deal investor ke workspace.",
    keyActions: ["NOTION_CREATE_PAGE", "NOTION_SEARCH_NOTION_PAGE"],
  },
  {
    slug: "slack",
    label: "Slack",
    category: "hr_ops",
    description: "Kirim alert eskalasi SLA CS, pengumuman shift, dan notifikasi onboarding tim.",
    keyActions: ["SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL", "SLACK_LIST_ALL_CHANNELS"],
  },
  {
    slug: "github",
    label: "GitHub",
    category: "hr_ops",
    description: "Buat issue bug otomatis dari eskalasi CS dan pantau pekerjaan tim engineering.",
    keyActions: ["GITHUB_CREATE_AN_ISSUE", "GITHUB_LIST_ISSUES"],
  },
  {
    slug: "linear",
    label: "Linear",
    category: "hr_ops",
    description: "Sinkronkan tiket eskalasi produk/bug ke papan sprint tim developer.",
    keyActions: ["LINEAR_CREATE_LINEAR_ISSUE", "LINEAR_LIST_LINEAR_ISSUES"],
  },
  {
    slug: "linkedin",
    label: "LinkedIn",
    category: "marketing",
    description: "Publikasikan cerita Build-in-Public dan pengumuman rilis ke profil Founder.",
    keyActions: ["LINKEDIN_CREATE_LINKED_IN_POST"],
  },
  {
    slug: "instagram",
    label: "Instagram",
    category: "marketing",
    description: "Terbitkan banner Light Studio ke Feed atau Story akun bisnis Ebrystore.",
    keyActions: ["INSTAGRAM_CREATE_MEDIA_CONTAINER", "INSTAGRAM_CREATE_POST"],
  },
  {
    slug: "twitter",
    label: "X (Twitter)",
    category: "marketing",
    description: "Posting update produk singkat dan thread peluncuran otomatis.",
    keyActions: ["TWITTER_CREATION_OF_A_POST"],
  },
  {
    slug: "google_search_console",
    label: "Google Search Console",
    category: "seo_ads",
    description: "Tarik kata kunci, klik, impresi, CTR, inspeksi URL, dan submit sitemap langsung ke Google.",
    keyActions: [
      "GOOGLE_SEARCH_CONSOLE_LIST_SITES",
      "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY",
      "GOOGLE_SEARCH_CONSOLE_INSPECT_URL",
      "GOOGLE_SEARCH_CONSOLE_SUBMIT_SITEMAP",
    ],
  },
  {
    slug: "google_analytics",
    label: "Google Analytics 4",
    category: "seo_ads",
    description: "Pantau pengunjung real-time, sesi organik, dan halaman terpopuler dari GA4.",
    keyActions: [
      "GOOGLE_ANALYTICS_LIST_PROPERTIES_FILTERED",
      "GOOGLE_ANALYTICS_RUN_REPORT",
      "GOOGLE_ANALYTICS_RUN_REALTIME_REPORT",
    ],
  },
  {
    slug: "googleads",
    label: "Google Ads",
    category: "seo_ads",
    description: "Pantau kampanye Search/PMax, spend, klik, impresi, dan konversi lewat GAQL.",
    keyActions: ["GOOGLEADS_LIST_SUB_ACCOUNTS", "GOOGLEADS_SEARCH_GAQL"],
  },
  {
    slug: "metaads",
    label: "Meta Ads (FB & IG)",
    category: "seo_ads",
    description: "Pantau performa iklan Facebook & Instagram serta Pause/Aktifkan kampanye langsung.",
    keyActions: [
      "METAADS_GET_AD_ACCOUNTS",
      "METAADS_LIST_CAMPAIGNS",
      "METAADS_GET_INSIGHTS",
      "METAADS_SET_AD_OBJECT_STATUS",
    ],
  },
  {
    slug: "tiktok_ads",
    label: "TikTok Ads",
    category: "seo_ads",
    description: "Tarik laporan kampanye, biaya iklan, tayangan, klik, dan konversi TikTok Ads.",
    keyActions: ["TIKTOK_ADS_GET_ADVERTISER_ACCOUNTS", "TIKTOK_ADS_GET_REPORT_INTEGRATED"],
  },
  {
    slug: "linkedin_ads",
    label: "LinkedIn Ads",
    category: "seo_ads",
    description: "Pantau analitik kampanye iklan B2B & investor outreach pada LinkedIn Ads.",
    keyActions: ["LINKEDIN_ADS_SEARCH_AD_ACCOUNTS", "LINKEDIN_ADS_GET_AD_ANALYTICS"],
  },
] as const;

export const ALLOWED_COMPOSIO_TOOLKIT_SLUGS = new Set(
  COMPOSIO_TOOLKIT_CATALOG.map((t) => t.slug),
);

export type FounderPlaybookId =
  | "build_in_public"
  | "product_launch"
  | "catalog_spotlight"
  | "social_proof_zero_pii"
  | "weekly_founder_digest";

export type FounderPlaybookMeta = {
  id: FounderPlaybookId;
  label: string;
  tagline: string;
  defaultChannels: MarketingPublishChannel[];
  defaultFormat: "story_9_16" | "feed_4_5";
  briefPlaceholder: string;
};

export type MarketingPublishChannel =
  | "teras"
  | "whatsapp_founder"
  | "instagram"
  | "linkedin"
  | "twitter"
  | "google_drive";

export const MARKETING_CHANNEL_LABELS: Record<MarketingPublishChannel, string> = {
  teras: "Teras Social (Native)",
  whatsapp_founder: "Kirim ke WA Founder (OpenWA)",
  instagram: "Instagram (Composio)",
  linkedin: "LinkedIn Founder (Composio)",
  twitter: "X / Twitter (Composio)",
  google_drive: "Arsip Google Drive (Composio)",
};

export const FOUNDER_PLAYBOOKS: readonly FounderPlaybookMeta[] = [
  {
    id: "build_in_public",
    label: "Build-in-Public Founder",
    tagline: "Ubah progres produk harian jadi cerita Founder untuk LinkedIn, X, Teras, dan Story WA.",
    defaultChannels: ["teras", "whatsapp_founder", "linkedin", "twitter"],
    defaultFormat: "story_9_16",
    briefPlaceholder:
      "Contoh: Hari ini QRIS UMI 0% biaya dan auto-deteksi 48 bahasa dunia baru live di Ebrystore.",
  },
  {
    id: "product_launch",
    label: "Product / Feature Launch",
    tagline: "Paket pengumuman fitur baru dengan banner Light Studio, copy lintas kanal, dan arsip Drive.",
    defaultChannels: ["teras", "whatsapp_founder", "instagram", "linkedin", "google_drive"],
    defaultFormat: "story_9_16",
    briefPlaceholder:
      "Contoh: Rilis TerasPPOB 24 jam + Escrow otomatis untuk belanja produk digital dan jasa.",
  },
  {
    id: "catalog_spotlight",
    label: "Spotlight Katalog & Seller",
    tagline: "Ambil produk terlaris langsung dari database Ebrystore lengkap dengan harga & tautan CTA.",
    defaultChannels: ["teras", "whatsapp_founder", "instagram"],
    defaultFormat: "feed_4_5",
    briefPlaceholder:
      "Contoh: Sorot produk digital siap unduh minggu ini yang paling banyak dibeli mahasiswa & UMKM.",
  },
  {
    id: "social_proof_zero_pii",
    label: "Auto Social Proof (Zero-PII)",
    tagline: "Rangkum bukti transaksi selesai terbaru tanpa membocorkan nama lengkap, HP, atau email pembeli.",
    defaultChannels: ["teras", "whatsapp_founder", "instagram"],
    defaultFormat: "story_9_16",
    briefPlaceholder:
      "Contoh: Rangkum aktivitas transaksi QRIS lunas hari ini dengan perlindungan Escrow Ebrystore.",
  },
  {
    id: "weekly_founder_digest",
    label: "Weekly Founder Digest",
    tagline: "Rekap capaian mingguan ekosistem Ebrystore untuk pembaruan komunitas & arsip Google Drive.",
    defaultChannels: ["teras", "linkedin", "google_drive", "whatsapp_founder"],
    defaultFormat: "feed_4_5",
    briefPlaceholder:
      "Contoh: Rekap progres minggu ini: fitur baru, pertumbuhan katalog, dan fokus pengembangan berikutnya.",
  },
] as const;

export type OutreachSpamCheckResult = {
  passed: boolean;
  wordCount: number;
  blockers: string[];
  warnings: string[];
};

const SPAM_BLOCK_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\b(?:guaranteed\s+(?:profit|return|roi)|jamin(?:an)?\s+untung\s+100%)\b/i, reason: "Memuat klaim jaminan keuntungan (pemicu filter spam)." },
  { re: /\b(?:act\s+now|free\s+money|risk[-\s]?free\s+investment|click\s+here\s+immediately)\b/i, reason: "Memuat frasa promosi agresif berisiko spam." },
  { re: /\$\$\$|!!!{2,}/, reason: "Penggunaan simbol uang atau tanda seru berlebih." },
];

const OPT_OUT_PRESENT_RE =
  /(?:balas\s+['"]?skip['"]?|reply\s+['"]?skip['"]?|unsubscribe|berhenti|tidak\s+sesuai|belum\s+sesuai|not\s+a\s+fit|no\s+longer\s+interested|cukup\s+balas)/i;

/** Guard anti-spam deterministik (Skill 3) sebelum email outreach boleh masuk antrean kirim. */
export function evaluateOutreachSpamGuard(input: {
  email: string;
  subject: string;
  body: string;
  suppressedEmails?: ReadonlySet<string>;
}): OutreachSpamCheckResult {
  const blockers: string[] = [];
  const warnings: string[] = [];

  const normEmail = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normEmail)) {
    blockers.push("Format alamat email penerima tidak valid.");
  }
  if (input.suppressedEmails?.has(normEmail)) {
    blockers.push("Email terdaftar pada Suppression List (opt-out/bounce permanen).");
  }

  const subject = input.subject.trim();
  const body = input.body.trim();

  if (subject.length < 4 || subject.length > 140) {
    blockers.push("Subjek email harus 4 sampai 140 karakter.");
  }
  const lettersOnly = subject.replace(/[^A-Za-z]/g, "");
  if (lettersOnly.length >= 8 && lettersOnly === lettersOnly.toUpperCase()) {
    blockers.push("Subjek email tidak boleh HURUF KAPITAL SEMUA (rawan masuk spam).");
  }

  const words = body.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  if (wordCount < 30) {
    blockers.push("Isi email terlalu pendek (minimal 30 kata agar tampak personal).");
  }
  if (wordCount > 260) {
    warnings.push(`Isi email ${wordCount} kata. Idealnya 110-170 kata agar cepat dibaca investor.`);
  }

  const combined = `${subject}\n${body}`;
  for (const rule of SPAM_BLOCK_PATTERNS) {
    if (rule.re.test(combined)) {
      blockers.push(rule.reason);
    }
  }

  if (!OPT_OUT_PRESENT_RE.test(body)) {
    blockers.push("Wajib mencantumkan kalimat keluar sopan (mis. 'Jika belum sesuai fokus Anda, cukup balas skip.').");
  }

  const linkMatches = body.match(/https?:\/\/\S+/gi) ?? [];
  if (linkMatches.length > 3) {
    warnings.push(`Terdapat ${linkMatches.length} tautan. Batasi maksimal 2-3 tautan demi deliverability Gmail.`);
  }

  return {
    passed: blockers.length === 0,
    wordCount,
    blockers,
    warnings,
  };
}

const OPT_OUT_REPLY_RE =
  /\b(?:skip|unsubscribe|stop|remove\s+me|opt[\s-]?out|do\s+not\s+contact|berhenti|jangan\s+kirim|tidak\s+tertarik|hapus\s+dari\s+daftar)\b/i;

/** Deteksi balasan penolakan/opt-out agar sistem otomatis memasukkan ke Suppression List permanen. */
export function detectOptOutReply(snippet: string): boolean {
  return OPT_OUT_REPLY_RE.test(snippet.trim());
}

/** Cek apakah waktu saat ini berada dalam rentang jam kerja WIB (Asia/Jakarta). */
export function isWithinWibBusinessHours(
  now: Date,
  startHourWib: number,
  endHourWib: number,
): { allowed: boolean; hourWib: number } {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hour12: false,
  }).format(now);
  const hourWib = Number.parseInt(hourStr, 10) % 24;
  return {
    allowed: hourWib >= startHourWib && hourWib < endHourWib,
    hourWib,
  };
}

export type ParsedCsvLead = {
  email: string;
  full_name: string;
  company: string;
  role_title: string;
  lead_type: "investor" | "client" | "partner";
  focus_thesis: string;
  website_url: string | null;
};

function splitCsvRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function safeHttpsOrNull(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v.startsWith("http") ? v : `https://${v}`);
    if (u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Parser CSV lead investor/klien yang aman dan toleran urutan kolom.
 * Mendukung header: email, full_name/name/nama, company/perusahaan/fund, role_title/role, lead_type/type, focus_thesis/focus/notes, website_url/website/linkedin.
 */
export function parseOutreachCsvLeads(csvText: string): {
  leads: ParsedCsvLead[];
  skippedRows: number;
} {
  const rawLines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) return { leads: [], skippedRows: 0 };

  const firstCells = splitCsvRow(rawLines[0]!).map((c) => c.toLowerCase().replace(/[^a-z0-9_]/g, ""));
  const hasHeader = firstCells.some((c) => c === "email" || c === "mail" || c === "fullname" || c === "nama");

  const colIndex = (aliases: string[], fallback: number): number => {
    if (!hasHeader) return fallback;
    const idx = firstCells.findIndex((c) => aliases.includes(c));
    return idx >= 0 ? idx : -1;
  };

  const idxEmail = colIndex(["email", "mail", "emailaddress"], 0);
  const idxName = colIndex(["fullname", "full_name", "name", "nama", "contact"], 1);
  const idxCompany = colIndex(["company", "perusahaan", "fund", "firm", "organization", "org"], 2);
  const idxRole = colIndex(["roletitle", "role_title", "role", "title", "jabatan"], 3);
  const idxType = colIndex(["leadtype", "lead_type", "type", "segment", "tipe"], 4);
  const idxFocus = colIndex(["focusthesis", "focus_thesis", "focus", "thesis", "notes", "catatan"], 5);
  const idxWebsite = colIndex(["websiteurl", "website_url", "website", "url", "linkedin"], 6);

  const startRow = hasHeader ? 1 : 0;
  const seen = new Set<string>();
  const leads: ParsedCsvLead[] = [];
  let skippedRows = 0;

  for (let i = startRow; i < rawLines.length && leads.length < 200; i += 1) {
    const row = splitCsvRow(rawLines[i]!);
    const email = (idxEmail >= 0 ? row[idxEmail] : "")?.trim().toLowerCase() ?? "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || seen.has(email)) {
      skippedRows += 1;
      continue;
    }
    seen.add(email);

    const rawName = (idxName >= 0 ? row[idxName] : "")?.trim() || email.split("@")[0] || "Partner";
    const rawType = (idxType >= 0 ? row[idxType] : "")?.trim().toLowerCase() ?? "";
    const leadType: "investor" | "client" | "partner" =
      rawType.includes("client") || rawType.includes("klien")
        ? "client"
        : rawType.includes("partner") || rawType.includes("mitra")
          ? "partner"
          : "investor";

    leads.push({
      email,
      full_name: rawName.slice(0, 120),
      company: ((idxCompany >= 0 ? row[idxCompany] : "") ?? "").trim().slice(0, 140),
      role_title: ((idxRole >= 0 ? row[idxRole] : "") ?? "").trim().slice(0, 120),
      lead_type: leadType,
      focus_thesis: ((idxFocus >= 0 ? row[idxFocus] : "") ?? "").trim().slice(0, 400),
      website_url: safeHttpsOrNull(idxWebsite >= 0 ? row[idxWebsite] : undefined),
    });
  }

  return { leads, skippedRows };
}
