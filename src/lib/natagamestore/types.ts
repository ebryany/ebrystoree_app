/**
 * Tipe bersama dan helper murni NataGamestore (client & server safe).
 * Dipisahkan total dari tipe Marketplace/Akademik Ebrystore.
 */

export type NataGameCategory = "game" | "voucher" | "pulsa" | "data" | "pln" | "ewallet";

export type NataInputMode =
  | "user_id_only"
  | "user_id_and_zone"
  | "user_id_and_server"
  | "phone_number"
  | "pln_meter";

export type NataPaymentStatus = "waiting_payment" | "paid" | "expired" | "cancelled";

export type NataFulfillmentStatus =
  | "queued"
  | "dispatching"
  | "pending"
  | "succeeded"
  | "failed"
  | "refunded"
  | "review";

export type NataSkuAvailabilityReason =
  | "ready"
  | "outage"
  | "cutoff"
  | "low_deposit"
  | "unavailable";

export interface NataBrandSettings {
  brand_name: string;
  tagline: string;
  domain: string;
  logo_url: string;
  logo_dark_url: string;
  favicon_url: string;
  accent_color: string;
  secondary_accent: string;
  announcement_text: string;
  announcement_active: boolean;
  whatsapp_cs: string;
  instagram_url: string;
  tiktok_url: string;
  discord_url: string;
  support_email: string;
  operational_hours: string;
  seo_title: string;
  seo_description: string;
  seo_keywords: string;
  seo_og_image_url: string;
  terms_markdown: string;
  privacy_markdown: string;
  maintenance_mode: boolean;
  maintenance_message: string;
  show_ppob_categories: boolean;
  updated_at?: string;
}

export const DEFAULT_NATA_BRAND_SETTINGS: NataBrandSettings = {
  brand_name: "NataGamestore",
  tagline: "Top-Up Game Instan & PPOB 24 Jam - Proses Hitungan Detik",
  domain: "natagamestore.com",
  logo_url: "",
  logo_dark_url: "",
  favicon_url: "",
  accent_color: "#E11D48",
  secondary_accent: "#F59E0B",
  announcement_text: "Proses otomatis 24 jam · QRIS 0% biaya admin · Tanpa perlu buat akun",
  announcement_active: true,
  whatsapp_cs: "",
  instagram_url: "",
  tiktok_url: "",
  discord_url: "",
  support_email: "",
  operational_hours: "Sistem Otomatis 24 Jam · CS Aktif 08.00 - 23.00 WIB",
  seo_title: "NataGamestore - Top-Up Game Instan, Diamond Murah & PPOB 24 Jam",
  seo_description:
    "Top-up game populer, voucher game, pulsa, paket data, token PLN, dan e-wallet otomatis 24 jam tanpa login. Bayar QRIS cepat dengan struk SN resmi.",
  seo_keywords:
    "natagamestore, top up game instan, diamond murah, top up qris tanpa login, pulsa, token pln, e-wallet",
  seo_og_image_url: "",
  terms_markdown:
    "1. Pastikan User ID, Zone/Server ID, atau nomor tujuan sudah benar sebelum membayar.\n2. Pembayaran QRIS diproses otomatis setelah nominal pas terdeteksi.\n3. Transaksi yang sudah terkirim ke tujuan tidak dapat dibatalkan.",
  privacy_markdown:
    "1. NataGamestore hanya menyimpan User ID/nomor tujuan dan nomor WhatsApp untuk pengiriman struk serta pelacakan pesanan.\n2. Kami tidak pernah meminta kata sandi akun game Anda.",
  maintenance_mode: false,
  maintenance_message:
    "NataGamestore sedang melakukan pemeliharaan singkat. Silakan kembali beberapa menit lagi.",
  show_ppob_categories: true,
};

export interface NataServerOption {
  label: string;
  value: string;
}

export interface NataGameItem {
  id: string;
  slug: string;
  name: string;
  publisher: string;
  category: NataGameCategory;
  digiflazz_brands: string[];
  digiflazz_categories: string[];
  cover_url: string;
  banner_url: string;
  accent_hex: string;
  input_mode: NataInputMode;
  user_id_label: string;
  user_id_placeholder: string;
  zone_id_label: string;
  zone_id_placeholder: string;
  server_options: NataServerOption[];
  id_guide: string;
  description: string;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
  sku_count?: number;
  ready_sku_count?: number;
  min_price_idr?: number | null;
}

export interface NataBannerItem {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  cta_label: string;
  target_url: string;
  image_url: string;
  accent_hex: string;
  is_active: boolean;
  sort_order: number;
  starts_at: string | null;
  ends_at: string | null;
}

export interface NataFlashSaleItem {
  id: string;
  buyer_sku_code: string;
  game_slug: string;
  game_name?: string;
  title: string;
  promo_price_idr: number;
  original_price_idr: number;
  quota_total: number;
  quota_used: number;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
}

export interface NataPublicSku {
  buyer_sku_code: string;
  display_name: string;
  brand: string;
  category: string;
  type: string;
  sub_group: string;
  selling_price_idr: number;
  strike_price_idr: number | null;
  badge_text: string | null;
  availability: NataSkuAvailabilityReason;
  availability_note?: string | null;
  start_cut_off: string;
  end_cut_off: string;
  multi: boolean;
  description: string;
  sort_order: number;
  flash_sale: {
    id: string;
    promo_price_idr: number;
    original_price_idr: number;
    remaining: number;
    ends_at: string;
  } | null;
}

export interface NataGuestOrderView {
  wallet_refund_state?: "claimable" | "credited" | null;
  invoice_number: string;
  game_slug: string;
  game_name: string;
  buyer_sku_code: string;
  product_name: string;
  category: string;
  brand: string;
  target_user_id: string;
  target_zone_id: string;
  target_combined: string;
  target_nickname: string | null;
  guest_whatsapp_masked: string;
  base_price_idr: number;
  discount_idr: number;
  voucher_code: string | null;
  admin_fee_idr: number;
  unique_code: number;
  payable_amount_idr: number;
  payment_provider: string;
  payment_status: NataPaymentStatus;
  fulfillment_status: NataFulfillmentStatus;
  qr_payload: string | null;
  payment_issuer: string | null;
  provider_sn: string | null;
  provider_message: string | null;
  paid_at: string | null;
  completed_at: string | null;
  expired_at: string;
  created_at: string;
}

export interface NataArticleItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  game_name: string;
  cover_url: string;
  accent_hex: string;
  published_at: string;
}

export interface NataTournamentItem {
  id: string;
  slug: string;
  title: string;
  game_name: string;
  game_slug: string;
  prize_pool: string;
  max_teams: number;
  registered_teams: number;
  schedule_label: string;
  cover_url: string;
  accent_hex: string;
  status: "open" | "ongoing" | "closed";
}

export interface NataLivescoreItem {
  id: string;
  league_name: string;
  game_name: string;
  team_a: string;
  team_b: string;
  score_a: number;
  score_b: number;
  status: "live" | "upcoming" | "finished";
  match_time_label: string;
}

export interface NataQuickTopupSku {
  buyer_sku_code: string;
  display_name: string;
  sub_group: string;
  selling_price_idr: number;
  strike_price_idr: number | null;
  availability: NataSkuAvailabilityReason;
}

export interface NataQuickTopupGame {
  slug: string;
  name: string;
  category: NataGameCategory;
  cover_url: string;
  accent_hex: string;
  skus: NataQuickTopupSku[];
}

export interface NataPromoDealItem {
  id: string;
  buyer_sku_code: string;
  game_slug: string;
  game_name: string;
  title: string;
  promo_price_idr: number;
  original_price_idr: number;
  discount_pct: number;
  points_bonus: number;
  quota_total: number;
  quota_used: number;
  ends_at: string | null;
  is_upcoming: boolean;
}

export interface NataMemberSessionUser {
  id: string;
  whatsapp: string;
  whatsappMasked: string;
  email: string | null;
  displayName: string;
  points: number;
  balanceIdr: number;
}

export type NataPaymentMethod = "qris" | "balance";

export type NataWalletLedgerEntryType =
  | "topup_qris"
  | "order_debit"
  | "order_refund"
  | "admin_credit"
  | "admin_debit";

export interface NataWalletLedgerItem {
  id: string;
  entry_type: NataWalletLedgerEntryType;
  amount_idr: number;
  balance_before_idr: number;
  balance_after_idr: number;
  note: string;
  created_at: string;
}

export interface NataMemberTopupItem {
  id: string;
  topup_number: string;
  base_amount_idr: number;
  unique_code: number;
  payable_amount_idr: number;
  status: "pending" | "paid" | "expired" | "cancelled";
  qr_payload: string | null;
  payment_issuer: string | null;
  paid_at: string | null;
  expires_at: string;
  created_at: string;
}

export const NATA_TOPUP_PRESET_AMOUNTS = [10_000, 25_000, 50_000, 100_000, 250_000] as const;

export type NataLang = "id" | "en";

export const NATA_CATEGORY_TABS: Array<{ key: "all" | NataGameCategory; label: string }> = [
  { key: "all", label: "Semua" },
  { key: "game", label: "Top-Up Game" },
  { key: "voucher", label: "Voucher" },
  { key: "pulsa", label: "Pulsa" },
  { key: "data", label: "Paket Data" },
  { key: "pln", label: "Token PLN" },
  { key: "ewallet", label: "E-Wallet" },
];

export const NATA_CATEGORY_LABEL: Record<NataGameCategory, string> = {
  game: "Top-Up Game",
  voucher: "Voucher Game",
  pulsa: "Pulsa",
  data: "Paket Data",
  pln: "Token PLN",
  ewallet: "E-Wallet",
};

export function formatIdr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp${safe.toLocaleString("id-ID")}`;
}

export function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.startsWith("628")) return `0${digits.slice(2)}`;
  if (digits.startsWith("620")) return digits.slice(2);
  return digits;
}

export function isValidIndonesianWhatsapp(raw: string): boolean {
  const norm = normalizeWhatsappNumber(raw);
  return /^08[0-9]{8,12}$/.test(norm);
}

export function maskWhatsappNumber(raw: string): string {
  const norm = normalizeWhatsappNumber(raw);
  if (norm.length < 6) return "08••••";
  return `${norm.slice(0, 4)}••••${norm.slice(-4)}`;
}

export function combineGameTarget(
  inputMode: NataInputMode,
  userId: string,
  zoneId: string,
): { ok: true; userId: string; zoneId: string; combined: string } | { ok: false; error: string } {
  const cleanUid = userId.trim().replace(/\s+/g, "");
  const cleanZone = zoneId.trim().replace(/\s+/g, "");

  if (inputMode === "phone_number") {
    const norm = normalizeWhatsappNumber(cleanUid);
    if (!/^08[0-9]{8,12}$/.test(norm)) {
      return { ok: false, error: "Masukkan nomor HP Indonesia yang valid diawali 08 (10-14 digit)." };
    }
    return { ok: true, userId: norm, zoneId: "", combined: norm };
  }

  if (inputMode === "pln_meter") {
    const digits = cleanUid.replace(/[^0-9]/g, "");
    if (!/^[0-9]{11,13}$/.test(digits)) {
      return { ok: false, error: "Nomor meter / ID pelanggan PLN harus 11 sampai 13 digit angka." };
    }
    return { ok: true, userId: digits, zoneId: "", combined: digits };
  }

  if (cleanUid.length < 3 || cleanUid.length > 48) {
    return { ok: false, error: "User ID harus terdiri dari 3 sampai 48 karakter tanpa spasi." };
  }

  if (inputMode === "user_id_and_zone") {
    if (!/^[0-9A-Za-z]{2,12}$/.test(cleanZone)) {
      return { ok: false, error: "Zone ID wajib diisi dengan benar (2-12 karakter)." };
    }
    return { ok: true, userId: cleanUid, zoneId: cleanZone, combined: `${cleanUid}${cleanZone}` };
  }

  if (inputMode === "user_id_and_server") {
    if (!cleanZone) {
      return { ok: false, error: "Pilih server akun game Anda terlebih dahulu." };
    }
    return { ok: true, userId: cleanUid, zoneId: cleanZone, combined: `${cleanUid}` };
  }

  return { ok: true, userId: cleanUid, zoneId: "", combined: cleanUid };
}

export function classifySkuSubGroup(displayName: string, type: string, category: string): string {
  const hay = `${displayName} ${type}`.toLowerCase();
  const cat = category.toLowerCase();
  if (cat.includes("game") || cat.includes("voucher")) {
    if (/weekly|pass|member|starlight|twilight|welkin|battle\s*pass|subscription|blessing/.test(hay)) {
      return "Membership & Pass";
    }
    if (/voucher|gift\s*card|code|redeem/.test(hay)) {
      return "Voucher & Gift Card";
    }
    return "Top-Up Instan";
  }
  if (cat.includes("pulsa")) return "Pulsa Reguler";
  if (cat.includes("data")) return "Paket Internet";
  if (cat.includes("pln")) return "Token Listrik";
  if (cat.includes("e-money") || cat.includes("wallet")) return "Saldo E-Wallet";
  return type && type.toLowerCase() !== "umum" ? type : "Pilihan Produk";
}

export function isWithinWibCutoffNow(startCutOff: string, endCutOff: string, now = new Date()): boolean {
  const re = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/;
  const m1 = re.exec(startCutOff.trim());
  const m2 = re.exec(endCutOff.trim());
  if (!m1 || !m2) return false;
  const startMin = Number(m1[1]) * 60 + Number(m1[2]);
  const endMin = Number(m2[1]) * 60 + Number(m2[2]);
  if (startMin === endMin) return false;

  const wibFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = wibFormatter.format(now).split(":");
  const nowMin = Number(parts[0] ?? 0) * 60 + Number(parts[1] ?? 0);

  if (startMin < endMin) return nowMin >= startMin && nowMin < endMin;
  return nowMin >= startMin || nowMin < endMin;
}

export function roundUpToNearest(value: number, roundTo: number): number {
  const step = roundTo > 1 ? roundTo : 1;
  return Math.ceil(value / step) * step;
}

export type NataProfitMode = "default" | "fixed" | "percent" | "manual";
export type NataProfitRoundStep = 1 | 100 | 500 | 1000;
export type NataProfitSource =
  | "sku_custom"
  | "brand_custom"
  | "override_legacy"
  | "global_default";

export interface NataSkuProfitRule {
  mode: "fixed" | "percent" | "manual";
  value: number;
  roundTo: NataProfitRoundStep;
  updatedAt: string;
}

export interface NataBrandProfitRule {
  mode: "fixed" | "percent";
  value: number;
  roundTo: NataProfitRoundStep;
  updatedAt: string;
}

export interface NataCustomProfitStore {
  version: 2;
  tiers: Array<Record<string, string | number | boolean | null>>;
  skuRules: Record<string, NataSkuProfitRule>;
  brandRules: Record<string, NataBrandProfitRule>;
}

export function normalizeNataRoundStep(raw: unknown): NataProfitRoundStep {
  const n = Number(raw);
  return n === 1 || n === 100 || n === 500 || n === 1000 ? n : 100;
}

function sanitizeJsonTiers(raw: unknown): Array<Record<string, string | number | boolean | null>> {
  if (!Array.isArray(raw)) return [];
  const out: Array<Record<string, string | number | boolean | null>> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const clean: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        clean[k] = v;
      }
    }
    out.push(clean);
  }
  return out;
}

export function parseNataCustomProfitStore(raw: unknown): NataCustomProfitStore {
  if (Array.isArray(raw)) {
    return { version: 2, tiers: sanitizeJsonTiers(raw), skuRules: {}, brandRules: {} };
  }
  if (!raw || typeof raw !== "object") {
    return { version: 2, tiers: [], skuRules: {}, brandRules: {} };
  }
  const obj = raw as Record<string, unknown>;
  const tiers = sanitizeJsonTiers(obj.tiers);
  const skuRules: Record<string, NataSkuProfitRule> = {};
  const brandRules: Record<string, NataBrandProfitRule> = {};

  if (obj.skuRules && typeof obj.skuRules === "object" && !Array.isArray(obj.skuRules)) {
    for (const [code, val] of Object.entries(obj.skuRules as Record<string, unknown>)) {
      if (!code.trim() || !val || typeof val !== "object") continue;
      const r = val as Record<string, unknown>;
      const mode = r.mode === "fixed" || r.mode === "percent" || r.mode === "manual" ? r.mode : null;
      const num = Number(r.value);
      if (!mode || !Number.isFinite(num) || num < 0) continue;
      skuRules[code.trim()] = {
        mode,
        value: mode === "percent" ? Math.min(500, num) : Math.min(100_000_000, Math.round(num)),
        roundTo: normalizeNataRoundStep(r.roundTo),
        updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
      };
    }
  }

  if (obj.brandRules && typeof obj.brandRules === "object" && !Array.isArray(obj.brandRules)) {
    for (const [brandKey, val] of Object.entries(obj.brandRules as Record<string, unknown>)) {
      const normBrand = brandKey.trim().toUpperCase();
      if (!normBrand || !val || typeof val !== "object") continue;
      const r = val as Record<string, unknown>;
      const mode = r.mode === "fixed" || r.mode === "percent" ? r.mode : null;
      const num = Number(r.value);
      if (!mode || !Number.isFinite(num) || num < 0) continue;
      brandRules[normBrand] = {
        mode,
        value: mode === "percent" ? Math.min(500, num) : Math.min(10_000_000, Math.round(num)),
        roundTo: normalizeNataRoundStep(r.roundTo),
        updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
      };
    }
  }

  return { version: 2, tiers, skuRules, brandRules };
}

export function computeSellingPrice(
  costIdr: number,
  marginMode: "fixed" | "percent",
  marginValue: number,
  roundTo: number,
): number {
  const base = Math.max(0, Math.round(costIdr));
  const raw =
    marginMode === "percent" ? base * (1 + Math.max(0, marginValue) / 100) : base + Math.max(0, marginValue);
  return Math.max(base + 100, roundUpToNearest(raw, roundTo));
}

/**
 * Hitung harga jual SKU berdasarkan aturan keuntungan custom:
 * - `default`: ikuti harga dasar global/katalog
 * - `fixed`: modal/dasar + nominal Rp tetap (dibulatkan ke atas sesuai roundTo)
 * - `percent`: modal/dasar + persen % (dibulatkan ke atas sesuai roundTo)
 * - `manual`: harga jual akhir sesuai angka yang diketik owner (min Rp500)
 */
export function computeCustomSkuSellingPrice(
  baseRefIdr: number,
  mode: NataProfitMode,
  value: number,
  roundTo: NataProfitRoundStep,
  fallbackDefaultPrice: number,
): number {
  const base = Math.max(0, Math.round(baseRefIdr));
  const safeVal = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (mode === "default") {
    return Math.max(0, Math.round(fallbackDefaultPrice));
  }
  if (mode === "manual") {
    return Math.max(500, Math.round(safeVal));
  }
  if (mode === "percent") {
    const raw = base * (1 + Math.min(500, safeVal) / 100);
    return Math.max(base, roundUpToNearest(raw, roundTo));
  }
  // mode === "fixed"
  const raw = base + Math.round(safeVal);
  return Math.max(base, roundUpToNearest(raw, roundTo));
}

export const NATA_LOCAL_HISTORY_KEY = "natagamestore.guest.orders.v1";

export interface NataLocalOrderBookmark {
  invoiceNumber: string;
  guestToken: string;
  gameName: string;
  productName: string;
  payableAmount: number;
  createdAt: string;
}

export function readLocalNataOrders(): NataLocalOrderBookmark[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(NATA_LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is NataLocalOrderBookmark =>
          Boolean(x && typeof x.invoiceNumber === "string" && typeof x.guestToken === "string"),
      )
      .slice(0, 15);
  } catch {
    return [];
  }
}

export function saveLocalNataOrder(item: NataLocalOrderBookmark): void {
  if (typeof window === "undefined") return;
  try {
    const existing = readLocalNataOrders().filter((x) => x.invoiceNumber !== item.invoiceNumber);
    const next = [item, ...existing].slice(0, 15);
    window.localStorage.setItem(NATA_LOCAL_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Abaikan bila storage penuh atau diblokir
  }
}

export interface NataFeeTierPublic {
  min_amount_idr: number;
  max_amount_idr: number;
  fee_flat_idr: number;
  fee_percent: number;
}

/** Hitung biaya admin pembayaran QRIS yang 100% identik antara checkout UI dan backend. */
export function computeNataTieredAdminFee(
  subtotalIdr: number,
  tiers: readonly NataFeeTierPublic[] | undefined,
  fallbackFlatIdr: number,
  fallbackPercent: number,
): number {
  const amt = Math.max(0, Math.round(subtotalIdr));
  if (amt <= 0) return 0;
  if (Array.isArray(tiers) && tiers.length > 0) {
    const matched = tiers.find((t) => amt >= t.min_amount_idr && amt <= t.max_amount_idr);
    if (matched) {
      const flat = Math.max(0, Math.round(Number(matched.fee_flat_idr ?? 0)));
      const pct = Math.max(0, Number(matched.fee_percent ?? 0));
      return flat + (pct > 0 ? Math.ceil((amt * pct) / 100) : 0);
    }
  }
  const flat = Math.max(0, Math.round(fallbackFlatIdr || 0));
  const pct = Math.max(0, Number(fallbackPercent || 0));
  return flat + (pct > 0 ? Math.ceil((amt * pct) / 100) : 0);
}

/** Deteksi SKU internal Digiflazz (Cek Nama PLN, Cek Status Voucher, Cek Tagihan) agar tidak dijual ke pembeli publik. */
export function isInternalInquiryDigiflazzSku(displayName: string, buyerSkuCode = ""): boolean {
  const name = displayName.trim().toLowerCase();
  const code = buyerSkuCode.trim().toLowerCase();
  if (/^(cek\s+(nama|status|id|saldo|tagihan|akun|nomor|pelanggan|pln|voucher)\b|inquiry\b|check\s+)/i.test(name)) {
    return true;
  }
  if (/^(cek|inq|check)[-_]?/i.test(code)) {
    return true;
  }
  return false;
}

/** Sanitasi pesan status provider agar tidak membocorkan pesan error teknis/stack internal ke pembeli. */
export function sanitizeNataProviderMessage(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.trim();
  if (!clean) return null;
  if (
    /fetch failed|econnrefused|etimedout|socket hang up|syntaxerror|typeerror|postgrest|supabase|postgres|relation "|column "|stack|http:\/\/127\.|localhost/i.test(
      clean,
    )
  ) {
    return "Sedang disinkronkan dengan server penyedia. Status akan diperbarui otomatis.";
  }
  return clean.slice(0, 180);
}

/** Label status pembayaran ramah pengguna (ID / EN) tanpa membocorkan enum database mentah. */
export function formatNataPaymentStatusLabel(
  status: string,
  lang: "id" | "en" = "id",
): string {
  const idMap: Record<string, string> = {
    waiting_payment: "Menunggu Pembayaran",
    paid: "Lunas",
    expired: "Kedaluwarsa",
    cancelled: "Dibatalkan",
    refunded: "Dana Dikembalikan",
  };
  const enMap: Record<string, string> = {
    waiting_payment: "Awaiting Payment",
    paid: "Paid",
    expired: "Expired",
    cancelled: "Cancelled",
    refunded: "Refunded",
  };
  return (lang === "en" ? enMap[status] : idMap[status]) ?? status;
}

/** Label status pengiriman ramah pengguna (ID / EN) tanpa membocorkan enum database mentah. */
export function formatNataFulfillmentStatusLabel(
  status: string,
  lang: "id" | "en" = "id",
): string {
  const idMap: Record<string, string> = {
    queued: "Dalam Antrean",
    dispatching: "Sedang Dikirim",
    pending: "Sedang Diproses",
    succeeded: "Berhasil Terkirim",
    failed: "Gagal Dikirim",
    review: "Perlu Peninjauan CS",
    refunded: "Dana Dikembalikan",
  };
  const enMap: Record<string, string> = {
    queued: "Queued",
    dispatching: "Dispatching",
    pending: "Processing",
    succeeded: "Delivered",
    failed: "Delivery Failed",
    review: "Under CS Review",
    refunded: "Refunded",
  };
  return (lang === "en" ? enMap[status] : idMap[status]) ?? status;
}

export function formatPlnToken20(sn: string): string {
  const digits = sn.replace(/[^0-9]/g, "");
  if (digits.length === 20) {
    return digits.replace(/(\d{4})(?=\d)/g, "$1-");
  }
  return sn;
}

/** Tentukan base URL path (`/nata` saat preview di domain Ebrystore, atau `""` saat di natagamestore.com). */
export function resolveNataHref(path: string, hostname?: string): string {
  const trimmed = path.trim();
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(javascript|data|vbscript):/i.test(trimmed) || trimmed.startsWith("//")) {
    return resolveNataHref("/", hostname);
  }
  const clean = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const host = (
    hostname ??
    (typeof window !== "undefined" ? window.location.hostname : "")
  )
    .trim()
    .toLowerCase();
  const isNataDomain =
    host === "natagamestore.com" ||
    host === "www.natagamestore.com" ||
    host === "admin.natagamestore.com";
  if (isNataDomain) {
    if (clean === "/nata" || clean === "/nata/") return "/";
    if (clean.startsWith("/nata/")) return clean.slice(5);
    return clean;
  }
  if (clean === "/") return "/nata";
  if (clean.startsWith("/nata")) return clean;
  return `/nata${clean}`;
}

const NATA_GAME_PREFIX_ALIASES: Record<string, string[]> = {
  mlbb: ["mobile legends: bang bang", "mobile legends bang bang", "mobile legends", "mlbb"],
  "free-fire": ["free fire max", "free fire", "ff"],
  "pubg-mobile": ["pubg mobile", "pubgm", "pubg"],
  "honor-of-kings": ["honor of kings", "hok"],
  "call-of-duty-mobile": ["call of duty: mobile", "call of duty mobile", "cod mobile", "codm"],
  "genshin-impact": ["genshin impact", "genshin"],
  "magic-chess-gogo": ["magic chess: go go", "magic chess go go", "magic chess", "mcgg"],
  "garena-shell": ["garena shells", "garena shell"],
  valorant: ["valorant"],
  roblox: ["roblox"],
  "google-play": ["google play indonesia", "google play"],
  "steam-wallet": ["steam wallet code", "steam wallet", "steam"],
};

const NATA_UPPERCASE_KEEP_WORDS = new Set([
  "UC",
  "VP",
  "CP",
  "GB",
  "MB",
  "TB",
  "PLN",
  "VIP",
  "MAX",
  "WD",
  "WDP",
  "ID",
  "SMS",
  "WA",
  "UKM",
  "OMG",
  "MLBB",
  "FF",
  "CODM",
  "HOK",
  "MCGG",
  "IDR",
  "RP",
  "XL",
  "IM3",
  "BYU",
  "4G",
  "5G",
]);

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeAllCapsSkuLabel(raw: string): string {
  const letters = raw.replace(/[^A-Za-z]/g, "");
  if (letters.length < 5 || raw !== raw.toUpperCase()) return raw;
  return raw
    .split(/\s+/)
    .map((word) => {
      const bare = word.replace(/[^A-Za-z0-9]/g, "");
      if (NATA_UPPERCASE_KEEP_WORDS.has(bare)) return word;
      if (/^\d/.test(word)) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/**
 * Bersihkan prefix redundan nama game/brand pada kartu SKU (misal "MOBILE LEGENDS 85 Diamond" -> "85 Diamond")
 * sambil menjaga konteks satuan pada produk angka polos seperti Pulsa & Token PLN.
 */
export function formatNataSkuCardTitle(
  displayName: string,
  gameName: string,
  gameSlug: string,
  brand?: string,
  subGroup?: string,
): string {
  const original = displayName.trim().replace(/\s+/g, " ");
  if (!original) return original;

  if (gameSlug === "token-pln") {
    const plnAmount = original.replace(/^token\s+listrik\s+/i, "").replace(/^pln\s+/i, "Token ");
    return normalizeAllCapsSkuLabel(plnAmount);
  }

  const candidates = new Set<string>();
  if (gameName.trim()) candidates.add(gameName.trim());
  if (brand?.trim()) candidates.add(brand.trim());
  for (const alias of NATA_GAME_PREFIX_ALIASES[gameSlug] ?? []) {
    candidates.add(alias);
  }

  const sortedPrefixes = Array.from(candidates)
    .map((c) => c.trim())
    .filter((c) => c.length >= 2)
    .sort((a, b) => b.length - a.length);

  let cleaned = original;
  for (const prefix of sortedPrefixes) {
    const regex = new RegExp(`^${escapeRegexLiteral(prefix)}(?:\\s*[-:/|]\\s*|\\s+)`, "i");
    if (regex.test(cleaned)) {
      const next = cleaned.replace(regex, "").trim();
      if (next.length >= 2) {
        cleaned = next;
        break;
      }
    }
  }

  if (/^(?:rp\.?\s*)?[\d.,]+$/i.test(cleaned)) {
    const lowerSub = (subGroup ?? "").toLowerCase();
    if (lowerSub.includes("pulsa")) return `Pulsa ${cleaned}`;
    if (lowerSub.includes("token")) return `Token ${cleaned}`;
    return `${brand?.trim() || gameName.trim()} ${cleaned}`;
  }

  return normalizeAllCapsSkuLabel(cleaned);
}

/** Tandai SKU unggulan (Flash Sale atau Pass/Membership) untuk pembeda hierarki di halaman top-up. */
export function isNataSpotlightSku(
  sku: Pick<NataPublicSku, "availability" | "flash_sale" | "display_name">,
): boolean {
  if (sku.availability !== "ready") return false;
  if (sku.flash_sale) return true;
  return /\b(weekly|twilight|starlight|welkin|blessing|pass|membership|member|battle\s*pass)\b/i.test(
    sku.display_name,
  );
}

const DIGIFLAZZ_SKU_OUTAGE_RCS = new Set([
  "43", // SKU tidak ditemukan / tidak aktif (Produk sedang Gangguan / Non Aktif)
  "55", // Produk sedang gangguan
  "60", // Transaksi di luar jam operasional / cut-off
  "66", // Gangguan / cut-off seller
  "68", // Stok habis / gangguan sementara
  "70", // Timeout / gangguan biller
  "73", // Layanan produk sedang bermasalah
  "84", // Produk tidak valid / nonaktif
  "99", // Gangguan sistem router Digiflazz
]);

/**
 * Deteksi apakah respons Digiflazz menandakan produk/SKU sedang gangguan atau nonaktif
 * (bukan salah nomor tujuan pembeli / RC 14 / RC 50-54 / RC 63 multi-guard).
 */
export function isDigiflazzSkuOutageSignal(
  rc: string | null | undefined,
  message?: string | null,
): boolean {
  const cleanRc = String(rc ?? "").trim();
  if (cleanRc === "00" || cleanRc === "03" || cleanRc === "63") return false;
  if (DIGIFLAZZ_SKU_OUTAGE_RCS.has(cleanRc)) return true;
  const msg = String(message ?? "").trim();
  if (!msg) return false;
  return /gangguan|non\s*aktif|cut\s*off|stok\s*(kosong|habis)|tidak\s*tersedia|sedang\s*(tutup|maintenance|perbaikan|offline)/i.test(
    msg,
  );
}

/** Label keterangan status ketersediaan SKU yang jelas bagi pembeli (ID). */
export function formatNataSkuAvailabilityLabel(
  sku: Pick<NataPublicSku, "availability" | "start_cut_off" | "end_cut_off">,
): string | null {
  if (sku.availability === "ready") return null;
  if (sku.availability === "outage") return "Gangguan";
  if (sku.availability === "cutoff") {
    return sku.start_cut_off && sku.end_cut_off
      ? `Cut-off ${sku.start_cut_off}-${sku.end_cut_off} WIB`
      : "Jam cut-off";
  }
  if (sku.availability === "low_deposit") return "Stok disesuaikan";
  return "Gangguan / Kosong";
}
