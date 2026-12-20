/**
 * Ikon Branding Store NataGamestore + Artwork Ikon Aplikasi Game & Produk Digital.
 * Seluruh vektor dibuat lokal tanpa ketergantungan CDN pihak ketiga (OWASP A03)
 * dan bebas dari gradien biru-ungu AI slop.
 */
import type { NataGameCategory } from "@/lib/natagamestore/types";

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
  slug,
  name,
  category,
  coverUrl,
  accentHex = "#E11D48",
  className = "h-full w-full",
}: {
  slug: string;
  name: string;
  category: NataGameCategory;
  coverUrl?: string;
  accentHex?: string;
  className?: string;
}) {
  if (coverUrl) {
    return (
      <img
        src={coverUrl}
        alt={name}
        loading="lazy"
        className={`${className} object-cover`}
      />
    );
  }

  switch (slug) {
    case "free-fire":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#1C1412" />
          <path d="M0 64L96 36V96H0V64Z" fill="#B91C1C" />
          <path d="M48 16L62 42L54 44L60 66L38 40L46 38L48 16Z" fill="#FBBF24" />
          <text x="48" y="83" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="14" fontFamily="Sora, sans-serif">
            FREE FIRE
          </text>
        </svg>
      );

    case "mlbb":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#211812" />
          <polygon points="48,10 78,24 72,62 48,76 24,62 18,24" fill="#92400E" stroke="#FBBF24" strokeWidth="3" />
          <path d="M32 54L48 24L64 54H54L48 41L42 54H32Z" fill="#FEF3C7" />
          <text x="48" y="87" textAnchor="middle" fill="#FBBF24" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            MLBB
          </text>
        </svg>
      );

    case "google-play":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#FFFFFF" />
          <polygon points="24,18 60,48 24,78" fill="#10B981" />
          <polygon points="24,18 72,44 58,48" fill="#22C55E" />
          <polygon points="58,48 72,44 76,48 72,52" fill="#F59E0B" />
          <polygon points="24,78 58,48 72,52" fill="#EF4444" />
        </svg>
      );

    case "garena-shell":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#FFFFFF" />
          <circle cx="48" cy="42" r="24" fill="#DC2626" />
          <path d="M36 42C36 34 42 29 50 29C56 29 60 32 61 36H52C50 36 46 38 46 42C46 46 49 49 54 49H61V55H50C41 55 36 50 36 42Z" fill="#FFFFFF" />
          <text x="48" y="83" textAnchor="middle" fill="#DC2626" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            GARENA
          </text>
        </svg>
      );

    case "roblox":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#181920" />
          <g transform="rotate(14 48 42)">
            <rect x="26" y="20" width="44" height="44" rx="5" fill="#E2E8F0" />
            <rect x="42" y="36" width="12" height="12" rx="1.5" fill="#181920" />
          </g>
          <text x="48" y="84" textAnchor="middle" fill="#F8FAFC" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            ROBLOX
          </text>
        </svg>
      );

    case "pubg-mobile":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#1E1A12" />
          <rect x="14" y="16" width="68" height="46" rx="8" fill="#CA8A04" />
          <rect x="24" y="28" width="48" height="12" rx="3" fill="#1E1A12" />
          <text x="48" y="81" textAnchor="middle" fill="#FDE047" fontWeight="900" fontSize="14" fontFamily="Sora, sans-serif">
            PUBGM
          </text>
        </svg>
      );

    case "honor-of-kings":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#231411" />
          <path d="M22 58L30 26L48 42L66 26L74 58H22Z" fill="#F59E0B" />
          <circle cx="48" cy="24" r="5" fill="#EF4444" />
          <text x="48" y="81" textAnchor="middle" fill="#FEF3C7" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            HOK
          </text>
        </svg>
      );

    case "magic-chess-gogo":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#22171D" />
          <path d="M32 62H64L60 44L68 32L52 24L40 34L36 48L32 62Z" fill="#FBBF24" />
          <circle cx="52" cy="34" r="3" fill="#22171D" />
          <text x="48" y="82" textAnchor="middle" fill="#FDE68A" fontWeight="900" fontSize="12" fontFamily="Sora, sans-serif">
            MCGG
          </text>
        </svg>
      );

    case "valorant":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#1A1115" />
          <path d="M18 24L44 64H30L18 46V24Z" fill="#F43F5E" />
          <path d="M78 24V46L66 64H52L78 24Z" fill="#F43F5E" />
          <text x="48" y="83" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="12" fontFamily="Sora, sans-serif">
            VALORANT
          </text>
        </svg>
      );

    case "genshin-impact":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#1F1D26" />
          <path d="M48 14L55 37L78 44L55 51L48 74L41 51L18 44L41 37L48 14Z" fill="#F59E0B" />
          <circle cx="48" cy="44" r="6" fill="#FFFBEB" />
          <text x="48" y="87" textAnchor="middle" fill="#FEF3C7" fontWeight="800" fontSize="11" fontFamily="Sora, sans-serif">
            GENSHIN
          </text>
        </svg>
      );

    case "call-of-duty-mobile":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#171C16" />
          <circle cx="48" cy="42" r="22" stroke="#84CC16" strokeWidth="4" fill="none" />
          <path d="M48 14V26M48 58V70M20 42H32M64 42H76" stroke="#FBBF24" strokeWidth="3.5" />
          <text x="48" y="85" textAnchor="middle" fill="#ECFCCB" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            CODM
          </text>
        </svg>
      );

    case "steam-wallet":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#1B1F27" />
          <circle cx="56" cy="36" r="14" stroke="#E2E8F0" strokeWidth="5" fill="none" />
          <circle cx="34" cy="54" r="9" fill="#E2E8F0" />
          <line x1="39" y1="50" x2="48" y2="42" stroke="#E2E8F0" strokeWidth="6" />
          <text x="48" y="84" textAnchor="middle" fill="#E2E8F0" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            STEAM
          </text>
        </svg>
      );

    case "pulsa":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#12221D" />
          <rect x="30" y="16" width="36" height="52" rx="7" fill="#10B981" />
          <rect x="35" y="23" width="26" height="34" rx="3" fill="#0B1512" />
          <circle cx="48" cy="62" r="2.5" fill="#0B1512" />
          <text x="48" y="85" textAnchor="middle" fill="#A7F3D0" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            PULSA
          </text>
        </svg>
      );

    case "paket-data":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#141F1E" />
          <path d="M22 44C36 28 60 28 74 44" stroke="#34D399" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d="M32 54C41 44 55 44 64 54" stroke="#FBBF24" strokeWidth="6" strokeLinecap="round" fill="none" />
          <circle cx="48" cy="63" r="5" fill="#FFFFFF" />
          <text x="48" y="85" textAnchor="middle" fill="#D1FAE5" fontWeight="900" fontSize="13" fontFamily="Sora, sans-serif">
            KUOTA
          </text>
        </svg>
      );

    case "token-pln":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#241E10" />
          <polygon points="54,14 26,50 46,50 40,74 70,38 50,38" fill="#FACC15" />
          <text x="48" y="87" textAnchor="middle" fill="#FEF08A" fontWeight="900" fontSize="12" fontFamily="Sora, sans-serif">
            TOKEN PLN
          </text>
        </svg>
      );

    case "ewallet":
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#12211C" />
          <rect x="18" y="24" width="60" height="40" rx="8" fill="#10B981" />
          <rect x="52" y="38" width="28" height="14" rx="4" fill="#064E3B" />
          <circle cx="62" cy="45" r="3" fill="#FBBF24" />
          <text x="48" y="84" textAnchor="middle" fill="#A7F3D0" fontWeight="900" fontSize="12" fontFamily="Sora, sans-serif">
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
      const safeHex = /^#[0-9A-Fa-f]{6}$/.test(accentHex) ? accentHex : "#E11D48";
      return (
        <svg viewBox="0 0 96 96" className={className} role="img" aria-label={name}>
          <rect width="96" height="96" fill="#212433" />
          <rect x="16" y="16" width="64" height="50" rx="12" fill={safeHex} fillOpacity="0.22" stroke={safeHex} strokeWidth="2.5" />
          <text x="48" y="49" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="22" fontFamily="Sora, sans-serif">
            {code}
          </text>
          <text x="48" y="84" textAnchor="middle" fill="#CBD5E1" fontWeight="700" fontSize="10" fontFamily="Manrope, sans-serif">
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

/** Daftar produk digital & PPOB untuk strip animasi slide-out di bagian bawah beranda. */
export const NATA_DIGITAL_STRIP_ITEMS: NataDigitalStripItem[] = [
  { id: "pulsa", label: "Pulsa All Operator", sub: "Otomatis 24 Jam", slug: "pulsa", category: "pulsa", accentHex: "#10B981" },
  { id: "data", label: "Paket Data 5G", sub: "Kuota Harian & Bulanan", slug: "paket-data", category: "data", accentHex: "#34D399" },
  { id: "pln", label: "Token Listrik PLN", sub: "Kode Stroom 20 Digit", slug: "token-pln", category: "pln", accentHex: "#FACC15" },
  { id: "ewallet", label: "Saldo E-Wallet", sub: "DANA · GoPay · OVO", slug: "ewallet", category: "ewallet", accentHex: "#10B981" },
  { id: "gplay", label: "Google Play Voucher", sub: "Redeem Resmi IDR", slug: "google-play", category: "voucher", accentHex: "#22C55E" },
  { id: "garena", label: "Garena Shell", sub: "33 - 330 Shell Instan", slug: "garena-shell", category: "voucher", accentHex: "#E11D48" },
  { id: "roblox", label: "Roblox Gift Card", sub: "Kode SN Langsung", slug: "roblox", category: "voucher", accentHex: "#94A3B8" },
  { id: "steam", label: "Steam Wallet IDR", sub: "Voucher Game PC", slug: "steam-wallet", category: "voucher", accentHex: "#CBD5E1" },
  { id: "mlbb", label: "Diamond MLBB", sub: "Weekly Pass & Instan", slug: "mlbb", category: "game", accentHex: "#F59E0B" },
  { id: "ff", label: "Diamond Free Fire", sub: "Proses Hitungan Detik", slug: "free-fire", category: "game", accentHex: "#E11D48" },
];
