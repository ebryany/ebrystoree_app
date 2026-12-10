export type PpobGroupKey = "pulsa" | "data" | "pln" | "ewallet" | "games" | "lainnya";

export interface PpobCatalogItem {
  buyer_sku_code: string;
  display_name: string;
  category: string;
  brand: string;
  type: string;
  selling_price_idr: number;
  retail_price_idr?: number;
  provider_ready: boolean;
  in_cutoff: boolean;
  start_cut_off: string;
  end_cut_off: string;
  multi: boolean;
  description: string;
  sort_order: number;
}

export interface PpobResellerContext {
  enabled: boolean;
  tier: string;
  daily_limit_idr: number;
  today_spend_idr: number;
}

export interface BuyerPpobJob {
  ref_id: string;
  buyer_sku_code: string;
  customer_no: string;
  display_name: string;
  brand: string;
  category: string;
  customer_label: string | null;
  state: "queued" | "dispatching" | "pending" | "succeeded" | "failed_refunded" | "review";
  provider_status: string | null;
  provider_rc: string | null;
  provider_message: string | null;
  provider_sn: string | null;
  dispatched_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface PpobGroupSpec {
  key: PpobGroupKey;
  label: string;
  shortLabel: string;
  targetLabel: string;
  targetHint: string;
  targetPlaceholder: string;
  inputMode: "tel" | "numeric" | "text";
  autoComplete: string;
  usesPhoneCarrier: boolean;
  supportsPlnInquiry: boolean;
}

export const PPOB_GROUPS: PpobGroupSpec[] = [
  {
    key: "pulsa",
    label: "Pulsa Reguler",
    shortLabel: "Pulsa",
    targetLabel: "Nomor HP Tujuan",
    targetHint: "Masukkan nomor HP Indonesia 10 sampai 14 digit (contoh: 081234567890).",
    targetPlaceholder: "081234567890",
    inputMode: "tel",
    autoComplete: "tel-national",
    usesPhoneCarrier: true,
    supportsPlnInquiry: false,
  },
  {
    key: "data",
    label: "Paket Data",
    shortLabel: "Data",
    targetLabel: "Nomor HP Tujuan",
    targetHint: "Masukkan nomor HP Indonesia aktif untuk pengisian kuota internet.",
    targetPlaceholder: "081234567890",
    inputMode: "tel",
    autoComplete: "tel-national",
    usesPhoneCarrier: true,
    supportsPlnInquiry: false,
  },
  {
    key: "pln",
    label: "Token Listrik PLN",
    shortLabel: "Token PLN",
    targetLabel: "Nomor Meter / ID Pelanggan PLN",
    targetHint: "Masukkan 11 atau 12 digit nomor meter / ID pelanggan PLN Prabayar.",
    targetPlaceholder: "530000000001",
    inputMode: "numeric",
    autoComplete: "off",
    usesPhoneCarrier: false,
    supportsPlnInquiry: true,
  },
  {
    key: "ewallet",
    label: "Saldo E-Wallet",
    shortLabel: "E-Wallet",
    targetLabel: "Nomor HP E-Wallet Tujuan",
    targetHint: "Masukkan nomor HP yang terdaftar di DANA, GoPay, OVO, ShopeePay, atau LinkAja.",
    targetPlaceholder: "081234567890",
    inputMode: "tel",
    autoComplete: "tel-national",
    usesPhoneCarrier: false,
    supportsPlnInquiry: false,
  },
  {
    key: "games",
    label: "Top-Up Game",
    shortLabel: "Game",
    targetLabel: "User ID / Zone ID Game",
    targetHint: "Masukkan User ID sesuai format game (gabungkan Zone ID bila diminta, tanpa spasi).",
    targetPlaceholder: "1234567890",
    inputMode: "text",
    autoComplete: "off",
    usesPhoneCarrier: false,
    supportsPlnInquiry: false,
  },
  {
    key: "lainnya",
    label: "Voucher & Lainnya",
    shortLabel: "Lainnya",
    targetLabel: "Nomor Tujuan / ID Akun",
    targetHint: "Masukkan nomor HP atau ID akun tujuan sesuai ketentuan produk.",
    targetPlaceholder: "081234567890",
    inputMode: "text",
    autoComplete: "off",
    usesPhoneCarrier: false,
    supportsPlnInquiry: false,
  },
];

export const PPOB_GROUP_BY_KEY: Record<PpobGroupKey, PpobGroupSpec> = PPOB_GROUPS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<PpobGroupKey, PpobGroupSpec>,
);

/** Petakan string `category` Digiflazz ke grup tab `/terasppob`. */
export function resolvePpobGroup(category: string, brand = ""): PpobGroupKey {
  const c = category.trim().toLowerCase();
  const b = brand.trim().toLowerCase();

  if (c === "pulsa" || c.includes("pulsa")) return "pulsa";
  if (c === "data" || c.includes("data") || c.includes("internet") || c.includes("paket")) {
    return "data";
  }
  if (c === "pln" || c.includes("pln") || b === "pln" || c.includes("listrik")) return "pln";
  if (
    c.includes("e-money") ||
    c.includes("emoney") ||
    c.includes("e-wallet") ||
    c.includes("wallet") ||
    c.includes("uang elektronik")
  ) {
    return "ewallet";
  }
  if (c.includes("game") || c.includes("voucher game")) return "games";
  return "lainnya";
}

export interface DetectedCarrier {
  canonicalBrand: string;
  label: string;
  aliases: string[];
}

const CARRIER_RULES: Array<{
  prefixes: string[];
  canonicalBrand: string;
  label: string;
  aliases: string[];
}> = [
  {
    prefixes: ["085154", "085155", "085156", "085157", "085158", "085161", "085162", "085163", "085171", "085172", "085173", "085174", "085175", "085179"],
    canonicalBrand: "by.U",
    label: "by.U / Telkomsel",
    aliases: ["by.u", "byu", "telkomsel"],
  },
  {
    prefixes: ["0811", "0812", "0813", "0821", "0822", "0823", "0851", "0852", "0853"],
    canonicalBrand: "TELKOMSEL",
    label: "Telkomsel",
    aliases: ["telkomsel", "simpati", "as", "loop", "by.u"],
  },
  {
    prefixes: ["0814", "0815", "0816", "0855", "0856", "0857", "0858"],
    canonicalBrand: "INDOSAT",
    label: "Indosat Ooredoo",
    aliases: ["indosat", "im3", "mentari", "ooredoo"],
  },
  {
    prefixes: ["0817", "0818", "0819", "0859", "0877", "0878"],
    canonicalBrand: "XL",
    label: "XL Axiata",
    aliases: ["xl", "xl axiata"],
  },
  {
    prefixes: ["0831", "0832", "0833", "0838"],
    canonicalBrand: "AXIS",
    label: "Axis",
    aliases: ["axis"],
  },
  {
    prefixes: ["0895", "0896", "0897", "0898", "0899"],
    canonicalBrand: "TRI",
    label: "Tri (3)",
    aliases: ["tri", "three", "3"],
  },
  {
    prefixes: ["0881", "0882", "0883", "0884", "0885", "0886", "0887", "0888", "0889"],
    canonicalBrand: "SMARTFREN",
    label: "Smartfren",
    aliases: ["smartfren", "smart"],
  },
];

/** Normalisasi input nomor tujuan (ubah `+62` / `628` -> `08` khusus kategori berbasis nomor HP). */
export function normalizePpobTargetInput(group: PpobGroupKey, raw: string): string {
  const trimmed = raw.trim();
  if (group === "pulsa" || group === "data" || group === "ewallet") {
    const digits = trimmed.replace(/[^0-9]/g, "");
    if (digits.startsWith("628")) return `0${digits.slice(2)}`;
    if (digits.startsWith("620")) return digits.slice(2);
    return digits;
  }
  if (group === "pln") {
    return trimmed.replace(/[^0-9]/g, "");
  }
  return trimmed.replace(/\s+/g, "");
}

/** Deteksi operator seluler Indonesia otomatis dari prefix nomor HP. */
export function detectIndonesianCarrier(rawPhone: string): DetectedCarrier | null {
  const norm = normalizePpobTargetInput("pulsa", rawPhone);
  if (norm.length < 4 || !norm.startsWith("08")) return null;

  for (const rule of CARRIER_RULES) {
    if (rule.prefixes.some((p) => norm.startsWith(p))) {
      return {
        canonicalBrand: rule.canonicalBrand,
        label: rule.label,
        aliases: rule.aliases,
      };
    }
  }
  return null;
}

/** Cocokkan brand SKU Digiflazz dengan hasil deteksi operator. */
export function matchesDetectedCarrier(skuBrand: string, carrier: DetectedCarrier): boolean {
  const b = skuBrand.trim().toLowerCase();
  return carrier.aliases.some((alias) => b === alias || b.includes(alias));
}

/** Validasi nomor tujuan per kategori PPOB (client UX & server enforcement). */
export function validatePpobCustomerNo(
  group: PpobGroupKey,
  raw: string,
): { ok: true; normalized: string } | { ok: false; error: string } {
  const normalized = normalizePpobTargetInput(group, raw);
  if (!normalized) {
    return { ok: false, error: "Nomor tujuan wajib diisi terlebih dahulu." };
  }

  if (group === "pulsa" || group === "data" || group === "ewallet") {
    if (!/^08[0-9]{8,12}$/.test(normalized)) {
      return {
        ok: false,
        error: "Masukkan nomor HP Indonesia yang valid diawali 08 (10 sampai 14 digit angka).",
      };
    }
    return { ok: true, normalized };
  }

  if (group === "pln") {
    if (!/^[0-9]{11,13}$/.test(normalized)) {
      return {
        ok: false,
        error: "Nomor meter / ID pelanggan PLN harus terdiri dari 11 sampai 13 digit angka.",
      };
    }
    return { ok: true, normalized };
  }

  if (normalized.length < 5 || normalized.length > 64 || /\s/.test(normalized)) {
    return {
      ok: false,
      error: "ID tujuan harus 5 sampai 64 karakter tanpa spasi.",
    };
  }
  return { ok: true, normalized };
}

export interface ParsedPpobDenomination {
  headline: string;
  subtitle: string;
  faceValueIdr: number | null;
}

/**
 * Ekstrak nominal utama dari nama SKU (mis. "Telkomsel 10.000" -> headline "10.000", faceValueIdr 10000)
 * agar kartu pilihan cepat dipindai tanpa mengulang nama operator berkali-kali.
 */
export function parsePpobDenomination(
  displayName: string,
  brand: string,
  category: string,
  type = "",
): ParsedPpobDenomination {
  const cleanName = displayName.trim();
  const group = resolvePpobGroup(category, brand);

  if (group === "pulsa" || group === "pln") {
    const numMatch = /\b([1-9][0-9]{0,2}(?:\.[0-9]{3})+|[1-9][0-9]{3,6})\b/.exec(cleanName);
    if (numMatch) {
      const numericVal = Number.parseInt(numMatch[1].replace(/\./g, ""), 10);
      if (Number.isFinite(numericVal) && numericVal >= 1000 && numericVal <= 10_000_000) {
        const formatted = numericVal.toLocaleString("id-ID");
        const cleanSub =
          group === "pln"
            ? "Token Listrik Prabayar"
            : type && type.toLowerCase() !== "umum"
              ? `Pulsa ${type}`
              : "Pulsa Reguler";
        return {
          headline: formatted,
          subtitle: cleanSub,
          faceValueIdr: numericVal,
        };
      }
    }
  }

  // Untuk Data / E-Wallet / Game: hapus duplikasi awalan brand bila sudah tampil di micro-label
  const escapedBrand = brand.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stripped = escapedBrand
    ? cleanName.replace(new RegExp(`^${escapedBrand}\\s+`, "i"), "").trim()
    : cleanName;

  return {
    headline: stripped || cleanName,
    subtitle: type && type.toLowerCase() !== "umum" ? type : category,
    faceValueIdr: null,
  };
}

export interface PpobPackageMeta {
  quota: string | null;
  validity: string | null;
}

/**
 * Ambil kuota (GB/MB) dan masa berlaku (hari/bulan/minggu/jam) dari nama atau deskripsi SKU
 * agar kartu paket data menampilkan kolom Kuota dan Masa berlaku seperti dompet digital.
 */
export function parsePpobPackageMeta(displayName: string, description = ""): PpobPackageMeta {
  const source = `${displayName} ${description}`;

  let quota: string | null = null;
  const quotaMatch = /(\d+(?:[.,]\d+)?)\s*(GB|MB|TB)\b/i.exec(source);
  if (quotaMatch) {
    quota = `${quotaMatch[1].replace(".", ",")} ${quotaMatch[2].toUpperCase()}`;
  }

  let validity: string | null = null;
  const validityMatch =
    /(\d{1,3})\s*(hari|hr|bulan|bln|minggu|mgg|jam)\b/i.exec(source) ??
    /\b(\d{1,3})\s*(D)\b/.exec(source);
  if (validityMatch) {
    const unitRaw = validityMatch[2].toLowerCase();
    const unit =
      unitRaw === "hr" || unitRaw === "d"
        ? "hari"
        : unitRaw === "bln"
          ? "bulan"
          : unitRaw === "mgg"
            ? "minggu"
            : unitRaw;
    validity = `${Number.parseInt(validityMatch[1], 10)} ${unit}`;
  }

  return { quota, validity };
}

/** Format nomor tujuan agar mudah dicek ulang di ringkasan tiket (mis. 0812-3456-7890). */
export function formatPpobTargetPreview(group: PpobGroupKey, normalized: string): string {
  const clean = normalized.trim();
  if (!clean) return "";
  if (group === "pulsa" || group === "data" || group === "ewallet") {
    if (/^[0-9]{9,14}$/.test(clean)) {
      return clean.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
    }
  }
  if (group === "pln" && /^[0-9]{11,13}$/.test(clean)) {
    return clean.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
  }
  return clean;
}

export const PPOB_RECENT_SESSION_PREFIX = "ebrystore.checkout.terasppob.recent.v1";

export function readRecentPpobTargets(userId: string, group: PpobGroupKey): string[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const raw = window.sessionStorage.getItem(`${PPOB_RECENT_SESSION_PREFIX}:${userId}:${group}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string" && v.trim().length >= 5 && v.length <= 64)
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function saveRecentPpobTarget(userId: string, group: PpobGroupKey, target: string): string[] {
  if (typeof window === "undefined" || !userId) return [];
  const clean = target.trim();
  if (!clean) return readRecentPpobTargets(userId, group);
  const existing = readRecentPpobTargets(userId, group).filter((item) => item !== clean);
  const next = [clean, ...existing].slice(0, 4);
  try {
    window.sessionStorage.setItem(
      `${PPOB_RECENT_SESSION_PREFIX}:${userId}:${group}`,
      JSON.stringify(next),
    );
  } catch {
    // Abaikan bila quota sessionStorage penuh
  }
  return next;
}

