/**
 * Ikon Branding Store NataGamestore + 25 Ikon Aplikasi Resmi Game & PPOB.
 *
 * Seluruh ikon merek pihak ketiga mengikuti aturan
 * `.agents/skills/generate-icons/references/third-party-marks.md` (aset resmi
 * dari Apple App Store Lookup API ID, Wikimedia Commons, & Simple Icons)
 * yang dihosting lokal dalam format WebP 256x256 pada `/images/nata-games/*.webp`
 * tanpa hotlink pihak ketiga (OWASP A03 Supply Chain) dan bebas AI slop.
 */
import type { NataGameCategory } from "@/lib/natagamestore/types";

export const NATA_OFFICIAL_GAME_ICONS: Record<string, string> = {
  // 12 Game & Voucher Populer
  "free-fire": "/images/nata-games/free-fire.webp",
  mlbb: "/images/nata-games/mlbb.webp",
  "google-play": "/images/nata-games/google-play.webp",
  "garena-shell": "/images/nata-games/garena-shell.webp",
  roblox: "/images/nata-games/roblox.webp",
  "pubg-mobile": "/images/nata-games/pubg-mobile.webp",
  "honor-of-kings": "/images/nata-games/honor-of-kings.webp",
  "magic-chess-gogo": "/images/nata-games/magic-chess-gogo.webp",
  valorant: "/images/nata-games/valorant.webp",
  "genshin-impact": "/images/nata-games/genshin-impact.webp",
  "call-of-duty-mobile": "/images/nata-games/call-of-duty-mobile.webp",
  "steam-wallet": "/images/nata-games/steam-wallet.webp",
  // 13 Brand PPOB Resmi (PLN + 7 Operator Seluler + 5 E-Wallet)
  "token-pln": "/images/nata-games/token-pln.webp",
  telkomsel: "/images/nata-games/telkomsel.webp",
  indosat: "/images/nata-games/indosat.webp",
  xl: "/images/nata-games/xl.webp",
  axis: "/images/nata-games/axis.webp",
  tri: "/images/nata-games/tri.webp",
  smartfren: "/images/nata-games/smartfren.webp",
  byu: "/images/nata-games/byu.webp",
  dana: "/images/nata-games/dana.webp",
  gopay: "/images/nata-games/gopay.webp",
  ovo: "/images/nata-games/ovo.webp",
  shopeepay: "/images/nata-games/shopeepay.webp",
  linkaja: "/images/nata-games/linkaja.webp",
};

/** Petakan nama brand/operator Digiflazz ke path ikon resmi WebP lokal. */
export function resolvePpobBrandIcon(rawBrand: string | null | undefined): string | null {
  if (!rawBrand) return null;
  const s = rawBrand.toLowerCase().trim();
  if (s.includes("telkomsel") || s.includes("simpati")) return NATA_OFFICIAL_GAME_ICONS.telkomsel;
  if (s.includes("by.u") || s.includes("byu")) return NATA_OFFICIAL_GAME_ICONS.byu;
  if (s.includes("indosat") || s.includes("im3")) return NATA_OFFICIAL_GAME_ICONS.indosat;
  if (s.includes("axis")) return NATA_OFFICIAL_GAME_ICONS.axis;
  if (s === "xl" || s.includes("xl axiata") || s.startsWith("xl ")) return NATA_OFFICIAL_GAME_ICONS.xl;
  if (s === "tri" || s.includes("three") || s.startsWith("tri ")) return NATA_OFFICIAL_GAME_ICONS.tri;
  if (s.includes("smartfren")) return NATA_OFFICIAL_GAME_ICONS.smartfren;
  if (s.includes("pln")) return NATA_OFFICIAL_GAME_ICONS["token-pln"];
  if (s.includes("dana")) return NATA_OFFICIAL_GAME_ICONS.dana;
  if (s.includes("gopay") || s.includes("go pay")) return NATA_OFFICIAL_GAME_ICONS.gopay;
  if (s.includes("ovo")) return NATA_OFFICIAL_GAME_ICONS.ovo;
  if (s.includes("shopeepay") || s.includes("shopee pay")) return NATA_OFFICIAL_GAME_ICONS.shopeepay;
  if (s.includes("linkaja") || s.includes("link aja")) return NATA_OFFICIAL_GAME_ICONS.linkaja;
  return null;
}

export const NATA_GAME_CURRENCY_ICONS: Record<string, string> = {
  "mlbb-diamond": "/images/nata-currencies/mlbb-diamond.webp",
  "mlbb-pass": "/images/nata-currencies/mlbb-pass.webp",
  "free-fire-diamond": "/images/nata-currencies/free-fire-diamond.webp",
  "garena-shell": "/images/nata-currencies/garena-shell.webp",
  "pubg-uc": "/images/nata-currencies/pubg-uc.webp",
  "genshin-crystal": "/images/nata-currencies/genshin-crystal.webp",
  "genshin-welkin": "/images/nata-currencies/genshin-welkin.webp",
  "valorant-vp": "/images/nata-currencies/valorant-vp.webp",
  "hok-token": "/images/nata-currencies/hok-token.webp",
  "mcgg-diamond": "/images/nata-currencies/mcgg-diamond.webp",
  "codm-cp": "/images/nata-currencies/codm-cp.webp",
  "roblox-robux": "/images/nata-currencies/roblox-robux.webp",
};

/** Petakan game + nama SKU ke ikon mata uang in-game (Diamond/UC/Shell/VP/Robux/Crystal) atau logo PPOB resmi. */
export function resolveGameItemIcon(
  gameSlug: string,
  skuName?: string | null,
  brand?: string | null,
): string | null {
  const slug = gameSlug.toLowerCase().trim();
  const hay = (skuName ?? "").toLowerCase();

  if (slug === "mlbb") {
    return /weekly|pass|starlight|twilight|member/.test(hay)
      ? NATA_GAME_CURRENCY_ICONS["mlbb-pass"]
      : NATA_GAME_CURRENCY_ICONS["mlbb-diamond"];
  }
  if (slug === "free-fire") return NATA_GAME_CURRENCY_ICONS["free-fire-diamond"];
  if (slug === "garena-shell") return NATA_GAME_CURRENCY_ICONS["garena-shell"];
  if (slug === "pubg-mobile") return NATA_GAME_CURRENCY_ICONS["pubg-uc"];
  if (slug === "genshin-impact") {
    return /welkin|blessing|moon/.test(hay)
      ? NATA_GAME_CURRENCY_ICONS["genshin-welkin"]
      : NATA_GAME_CURRENCY_ICONS["genshin-crystal"];
  }
  if (slug === "valorant") return NATA_GAME_CURRENCY_ICONS["valorant-vp"];
  if (slug === "honor-of-kings") return NATA_GAME_CURRENCY_ICONS["hok-token"];
  if (slug === "magic-chess-gogo") return NATA_GAME_CURRENCY_ICONS["mcgg-diamond"];
  if (slug === "call-of-duty-mobile") return NATA_GAME_CURRENCY_ICONS["codm-cp"];
  if (slug === "roblox") {
    return /gift\s*card|voucher/.test(hay)
      ? NATA_OFFICIAL_GAME_ICONS.roblox
      : NATA_GAME_CURRENCY_ICONS["roblox-robux"];
  }
  if (slug === "google-play") return NATA_OFFICIAL_GAME_ICONS["google-play"];
  if (slug === "steam-wallet") return NATA_OFFICIAL_GAME_ICONS["steam-wallet"];

  const ppob = resolvePpobBrandIcon(brand);
  if (ppob) return ppob;
  return NATA_OFFICIAL_GAME_ICONS[slug] ?? null;
}

/** Komponen ikon mata uang / item per nominal game & PPOB (transparan, bebas kotak kasar). */
export function NataItemCurrencyIcon({
  gameSlug,
  skuName,
  brand,
  alt,
  size = 28,
  className = "",
}: {
  gameSlug: string;
  skuName?: string | null;
  brand?: string | null;
  alt: string;
  size?: number;
  className?: string;
}) {
  const src = resolveGameItemIcon(gameSlug, skuName, brand);
  if (!src) return null;
  const isCurrency = src.startsWith("/images/nata-currencies/");
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={`${isCurrency ? "object-contain" : "rounded-md object-cover"} shrink-0 ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

/** Emblem Logo Brand NataGamestore (Perisai Crimson + Kilat N Emas). */
export function NataBrandEmblem({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="40" height="40" rx="11" fill="#E11D48" />
      <path
        d="M11 29V11H16.2L24.2 22.4V11H29V29H23.8L15.8 17.6V29H11Z"
        fill="#FFFFFF"
      />
      <path d="M27.5 7.5L32.5 11.5L28.5 14.5L27.5 7.5Z" fill="#FBBF24" />
    </svg>
  );
}

/** Ikon Aplikasi Game & Layanan PPOB berbentuk App-Icon Tile tajam. */
export function NataGameAppIcon({
  priority = false,
  slug,
  name,
  category,
  coverUrl,
  accentHex = "#E11D48",
  className = "h-full w-full",
}: {
  priority?:boolean;
  slug: string;
  name: string;
  category: NataGameCategory;
  coverUrl?: string;
  accentHex?: string;
  className?: string;
}) {
  const imageSrc = coverUrl || NATA_OFFICIAL_GAME_ICONS[slug];
  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={name}
        width={256}
        height={256}
        loading={priority?"eager":"lazy"}
        fetchPriority={priority?"high":"auto"}
        decoding="async"
        className={`${className} object-cover`}
      />
    );
  }

  switch (slug) {
    case "pulsa":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#0F1F1A" />
          <rect x="29" y="15" width="38" height="54" rx="8" fill="#10B981" />
          <rect x="34" y="22" width="28" height="36" rx="4" fill="#081310" />
          <circle cx="48" cy="63" r="2.5" fill="#081310" />
          <text
            x="48"
            y="84"
            textAnchor="middle"
            fill="#A7F3D0"
            fontWeight="800"
            fontSize="12"
            fontFamily="Manrope, sans-serif"
          >
            PULSA
          </text>
        </svg>
      );

    case "paket-data":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#101B18" />
          <path
            d="M22 43C36 27 60 27 74 43"
            stroke="#34D399"
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M32 53C41 43 55 43 64 53"
            stroke="#FBBF24"
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="48" cy="63" r="5" fill="#FFFFFF" />
          <text
            x="48"
            y="84"
            textAnchor="middle"
            fill="#D1FAE5"
            fontWeight="800"
            fontSize="12"
            fontFamily="Manrope, sans-serif"
          >
            KUOTA
          </text>
        </svg>
      );

    case "ewallet":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#101E19" />
          <rect x="18" y="23" width="60" height="42" rx="9" fill="#10B981" />
          <rect x="52" y="37" width="28" height="14" rx="4" fill="#064E3B" />
          <circle cx="62" cy="44" r="3" fill="#FBBF24" />
          <text
            x="48"
            y="84"
            textAnchor="middle"
            fill="#A7F3D0"
            fontWeight="800"
            fontSize="11"
            fontFamily="Manrope, sans-serif"
          >
            E-WALLET
          </text>
        </svg>
      );

    default: {
      const code = name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0] ?? "")
        .join("")
        .toUpperCase();
      const safeHex =
        /^#[0-9A-Fa-f]{6}$/.test(accentHex) && !accentHex.toLowerCase().startsWith("#38b")
          ? accentHex
          : "#E11D48";
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#141518" />
          <rect
            x="16"
            y="16"
            width="64"
            height="50"
            rx="12"
            fill={safeHex}
            fillOpacity="0.18"
            stroke={safeHex}
            strokeWidth="2.5"
          />
          <text
            x="48"
            y="49"
            textAnchor="middle"
            fill="#EDEDEF"
            fontWeight="800"
            fontSize="22"
            fontFamily="Manrope, sans-serif"
          >
            {code}
          </text>
          <text
            x="48"
            y="84"
            textAnchor="middle"
            fill="#8A8F98"
            fontWeight="700"
            fontSize="10"
            fontFamily="Manrope, sans-serif"
          >
            {category.toUpperCase()}
          </text>
        </svg>
      );
    }
  }
}

export interface NataDigitalStripItem {
  id: string;
  label: string;
  sub: string;
  slug: string;
  category: NataGameCategory;
  accentHex: string;
}

/** Daftar produk digital & PPOB ber-ikon resmi penuh untuk strip slide-out bawah beranda. */
export const NATA_DIGITAL_STRIP_ITEMS: NataDigitalStripItem[] = [
  { id: "telkomsel", label: "Pulsa & Kuota Telkomsel", sub: "Otomatis 24 Jam", slug: "telkomsel", category: "pulsa", accentHex: "#E11D48" },
  { id: "indosat", label: "Indosat IM3", sub: "Pulsa & Freedom Internet", slug: "indosat", category: "pulsa", accentHex: "#F59E0B" },
  { id: "xl", label: "XL Axiata", sub: "Pulsa & Xtra Combo", slug: "xl", category: "pulsa", accentHex: "#10B981" },
  { id: "pln", label: "Token Listrik PLN", sub: "Kode Stroom 20 Digit", slug: "token-pln", category: "pln", accentHex: "#FACC15" },
  { id: "dana", label: "Top-Up Saldo DANA", sub: "Proses Hitungan Detik", slug: "dana", category: "ewallet", accentHex: "#10B981" },
  { id: "gopay", label: "Top-Up Saldo GoPay", sub: "Customer & Driver", slug: "gopay", category: "ewallet", accentHex: "#10B981" },
  { id: "ovo", label: "Top-Up OVO Cash", sub: "QRIS 0% Biaya Admin", slug: "ovo", category: "ewallet", accentHex: "#E11D48" },
  { id: "shopeepay", label: "Top-Up ShopeePay", sub: "Langsung Masuk Saldo", slug: "shopeepay", category: "ewallet", accentHex: "#F59E0B" },
  { id: "linkaja", label: "Top-Up LinkAja", sub: "Otomatis 24 Jam", slug: "linkaja", category: "ewallet", accentHex: "#E11D48" },
  { id: "gplay", label: "Google Play Voucher", sub: "Redeem Resmi IDR", slug: "google-play", category: "voucher", accentHex: "#22C55E" },
  { id: "garena", label: "Garena Shell", sub: "33 - 330 Shell Instan", slug: "garena-shell", category: "voucher", accentHex: "#E11D48" },
  { id: "steam", label: "Steam Wallet IDR", sub: "Voucher Game PC", slug: "steam-wallet", category: "voucher", accentHex: "#CBD5E1" },
];
