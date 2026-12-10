export type PpobGroupKey = "pulsa" | "data" | "pln" | "ewallet" | "games" | "lainnya";

export interface PpobGroupSpec {
  key: PpobGroupKey;
  label: string;
  shortLabel: string;
  targetLabel: string;
  targetHint: string;
  targetPlaceholder: string;
  keyboardType: "phone-pad" | "number-pad" | "default";
  usesPhoneCarrier: boolean;
  supportsPlnInquiry: boolean;
}

export const PPOB_GROUPS: PpobGroupSpec[] = [
  {
    key: "pulsa",
    label: "Pulsa Reguler",
    shortLabel: "Pulsa",
    targetLabel: "Nomor HP Tujuan",
    targetHint: "Nomor HP Indonesia 10 sampai 14 digit (contoh: 081234567890).",
    targetPlaceholder: "081234567890",
    keyboardType: "phone-pad",
    usesPhoneCarrier: true,
    supportsPlnInquiry: false,
  },
  {
    key: "data",
    label: "Paket Data",
    shortLabel: "Paket Data",
    targetLabel: "Nomor HP Tujuan",
    targetHint: "Nomor HP Indonesia aktif untuk pengisian kuota internet.",
    targetPlaceholder: "081234567890",
    keyboardType: "phone-pad",
    usesPhoneCarrier: true,
    supportsPlnInquiry: false,
  },
  {
    key: "pln",
    label: "Token Listrik PLN",
    shortLabel: "Token PLN",
    targetLabel: "Nomor Meter / ID Pelanggan PLN",
    targetHint: "11 sampai 13 digit nomor meter atau ID pelanggan PLN Prabayar.",
    targetPlaceholder: "530000000001",
    keyboardType: "number-pad",
    usesPhoneCarrier: false,
    supportsPlnInquiry: true,
  },
  {
    key: "ewallet",
    label: "Saldo E-Wallet",
    shortLabel: "E-Wallet",
    targetLabel: "Nomor HP E-Wallet Tujuan",
    targetHint: "Nomor HP terdaftar di DANA, GoPay, OVO, ShopeePay, atau LinkAja.",
    targetPlaceholder: "081234567890",
    keyboardType: "phone-pad",
    usesPhoneCarrier: false,
    supportsPlnInquiry: false,
  },
  {
    key: "games",
    label: "Top-Up Game",
    shortLabel: "Game",
    targetLabel: "User ID / Zone ID Game",
    targetHint: "User ID sesuai format game (gabungkan Zone ID bila diminta, tanpa spasi).",
    targetPlaceholder: "1234567890",
    keyboardType: "default",
    usesPhoneCarrier: false,
    supportsPlnInquiry: false,
  },
  {
    key: "lainnya",
    label: "Voucher & Lainnya",
    shortLabel: "Lainnya",
    targetLabel: "Nomor Tujuan / ID Akun",
    targetHint: "Nomor HP atau ID akun tujuan sesuai ketentuan produk.",
    targetPlaceholder: "081234567890",
    keyboardType: "default",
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

export function normalizePpobGroupParam(raw: unknown): PpobGroupKey {
  if (typeof raw !== "string") return "pulsa";
  const clean = raw.trim().toLowerCase() as PpobGroupKey;
  return clean in PPOB_GROUP_BY_KEY ? clean : "pulsa";
}

/** Petakan string `category` Digiflazz ke grup tab TerasPPOB. */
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
    prefixes: [
      "085154",
      "085155",
      "085156",
      "085157",
      "085158",
      "085161",
      "085162",
      "085163",
      "085171",
      "085172",
      "085173",
      "085174",
      "085175",
      "085179",
    ],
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

/** Ekstrak nominal utama dari nama SKU agar kartu pilihan cepat dipindai di layar ponsel. */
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
      const numericVal = Number.parseInt(numMatch[1]!.replace(/\./g, ""), 10);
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
 * Ekstrak kuota (GB/MB/TB) dan masa berlaku (hari/bulan/minggu/jam) dari nama/deskripsi SKU
 * untuk tampilan kartu Paket Data 3 kolom bergaya dompet digital.
 */
export function parsePpobPackageMeta(displayName: string, description = ""): PpobPackageMeta {
  const source = `${displayName} ${description}`;

  let quota: string | null = null;
  const quotaMatch = /(\d+(?:[.,]\d+)?)\s*(GB|MB|TB)\b/i.exec(source);
  if (quotaMatch) {
    quota = `${quotaMatch[1]!.replace(".", ",")} ${quotaMatch[2]!.toUpperCase()}`;
  }

  let validity: string | null = null;
  const validityMatch =
    /(\d{1,3})\s*(hari|hr|bulan|bln|minggu|mgg|jam)\b/i.exec(source) ??
    /\b(\d{1,3})\s*(D)\b/.exec(source);
  if (validityMatch) {
    const unitRaw = validityMatch[2]!.toLowerCase();
    const unit =
      unitRaw === "hr" || unitRaw === "d"
        ? "hari"
        : unitRaw === "bln"
          ? "bulan"
          : unitRaw === "mgg"
            ? "minggu"
            : unitRaw;
    validity = `${Number.parseInt(validityMatch[1]!, 10)} ${unit}`;
  }

  return { quota, validity };
}

/** Format nomor tujuan agar mudah dicek ulang di ringkasan konfirmasi (mis. 0812-3456-7890). */
export function formatPpobTargetPreview(group: PpobGroupKey, raw: string): string {
  const norm = normalizePpobTargetInput(group, raw);
  if (!norm) return "";
  if ((group === "pulsa" || group === "data" || group === "ewallet") && norm.length >= 8) {
    return norm.replace(/(\d{4})(\d{4})(\d+)/, "$1-$2-$3");
  }
  if (group === "pln" && norm.length >= 11) {
    return norm.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
  }
  return norm;
}
