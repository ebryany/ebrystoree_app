import { useState } from "react";

import { TerasMark } from "@/components/threads/teras-brand";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
import type { PpobGroupKey } from "@/lib/terasppob";
import { cn, optimizedMediaUrl } from "@/lib/utils";

export type PpobIconKey = PpobGroupKey | "riwayat" | "topup" | "semua" | "toko";

/**
 * Logo aplikasi resmi Ebrystore (mengambil `site_logo_url` dari pengaturan situs
 * persis seperti navbar global, dengan fallback emblem monokrom hitam `TerasMark`).
 */
export function EbryAppBadge({
  size = 28,
  shape = "square",
  className,
}: {
  size?: number;
  shape?: "square" | "circle";
  className?: string;
}) {
  const settings = useWebsiteSettings();
  const logoUrl = String(settings.site_logo_url ?? "").trim();
  const [imgFailed, setImgFailed] = useState(false);
  const src =
    logoUrl && !imgFailed ? optimizedMediaUrl(logoUrl, size > 48 ? 128 : 96, "webp") : "";

  if (src) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid shrink-0 place-items-center overflow-hidden bg-white shadow-[0_2px_6px_rgba(15,23,42,0.10)] ring-1 ring-black/10",
          shape === "circle" ? "rounded-full" : "rounded-[10px]",
          className,
        )}
        style={{ width: size, height: size }}
      >
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          decoding="async"
          onError={() => setImgFailed(true)}
          className="size-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center bg-[#111418] text-white shadow-[0_2px_6px_rgba(17,20,24,0.22)]",
        shape === "circle" ? "rounded-full" : "rounded-[10px]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <TerasMark className="size-[58%]" />
    </span>
  );
}

/**
 * Emblem standar QRIS bersih berlatar putih (ikon metode pembayaran QRIS resmi di popup & konfirmasi).
 */
export function QrisBrandBadge({
  size = 38,
  shape = "square",
  className,
}: {
  size?: number;
  shape?: "square" | "circle";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center overflow-hidden bg-white shadow-xs ring-1 ring-black/10",
        shape === "circle" ? "rounded-full" : "rounded-xl",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 36 36" fill="none" className="size-full">
        <rect x="4.5" y="4.5" width="9.5" height="9.5" rx="2" stroke="#111418" strokeWidth="2.4" />
        <rect x="7.8" y="7.8" width="2.9" height="2.9" rx="0.6" fill="#111418" />
        <rect x="22" y="4.5" width="9.5" height="9.5" rx="2" stroke="#111418" strokeWidth="2.4" />
        <rect x="25.3" y="7.8" width="2.9" height="2.9" rx="0.6" fill="#DC2626" />
        <rect x="4.5" y="22" width="9.5" height="9.5" rx="2" stroke="#111418" strokeWidth="2.4" />
        <rect x="7.8" y="25.3" width="2.9" height="2.9" rx="0.6" fill="#111418" />
        <rect x="17" y="16.8" width="3.2" height="3.2" rx="0.7" fill="#111418" />
        <path
          d="M22.5 22.5H27.2V26.8H31.5V31.5H22.5V22.5Z"
          fill="#111418"
        />
        <rect x="28.3" y="22.5" width="3.2" height="3.2" rx="0.6" fill="#DC2626" />
      </svg>
    </span>
  );
}

/**
 * Ikon fitur vektor berlapis tajam selaras tema terang monokrom (tanpa aksen hijau).
 */
export function PpobFeatureIcon({
  kind,
  className,
}: {
  kind: PpobIconKey;
  className?: string;
}) {
  const cls = cn("select-none shrink-0", className);

  switch (kind) {
    case "pulsa":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <rect x="11" y="5" width="26" height="38" rx="6" fill="#0EA5E9" />
          <rect x="13.5" y="9" width="21" height="27" rx="3.5" fill="#E0F7FF" />
          <rect x="20" y="6.8" width="8" height="1.8" rx="0.9" fill="#0369A1" />
          <circle cx="24" cy="39.3" r="1.6" fill="#BAE6FD" />
          <text
            x="24"
            y="26.5"
            textAnchor="middle"
            fill="#0284C7"
            fontSize="13.5"
            fontWeight="800"
            fontFamily="Sora, system-ui, sans-serif"
          >
            Rp
          </text>
        </svg>
      );

    case "data":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <rect x="11" y="5" width="26" height="38" rx="6" fill="#F97316" />
          <rect x="13.5" y="9" width="21" height="27" rx="3.5" fill="#1D4ED8" />
          <rect x="20" y="6.8" width="8" height="1.8" rx="0.9" fill="#9A3412" />
          <circle cx="24" cy="39.3" r="1.6" fill="#FED7AA" />
          <path d="M21 15.5L16.5 21H20.5V29H22.5V21H25.5L21 15.5Z" fill="#FFFFFF" />
          <path d="M27 30.5L31.5 25H27.5V17H25.5V25H22.5L27 30.5Z" fill="#FDBA74" />
        </svg>
      );

    case "pln":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <rect x="6" y="6" width="36" height="36" rx="9" fill="#FACC15" />
          <path
            d="M11 33.5C13.5 31.8 16 31.8 18.5 33.5C21 35.2 23.5 35.2 26 33.5C28.5 31.8 31 31.8 33.5 33.5C35 34.5 36.2 34.5 37 33.8"
            stroke="#0284C7"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M11 38C13.5 36.3 16 36.3 18.5 38C21 39.7 23.5 39.7 26 38C28.5 36.3 31 36.3 33.5 38"
            stroke="#0284C7"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path d="M26.5 9.5L15.5 24.5H23.5L21 34.5L33 19.5H25L26.5 9.5Z" fill="#DC2626" />
        </svg>
      );

    case "ewallet":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <rect x="9" y="10" width="24" height="14" rx="4" fill="#DBEAFE" transform="rotate(-6 9 10)" />
          <rect x="7" y="15" width="34" height="24" rx="6" fill="#0284C7" />
          <path d="M7 21C7 17.686 9.686 15 13 15H35C38.314 15 41 17.686 41 21V22H7V21Z" fill="#0369A1" />
          <rect x="29" y="23" width="13" height="9" rx="4.5" fill="#075985" />
          <circle cx="33.5" cy="27.5" r="2.3" fill="#FDE047" />
        </svg>
      );

    case "games":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <path
            d="M14.5 15H33.5C38.2 15 41.8 19.2 41.2 24L40 31.8C39.5 35 36.4 36.7 33.6 35.1L29.6 32.8C28.7 32.3 27.6 32 26.5 32H21.5C20.4 32 19.3 32.3 18.4 32.8L14.4 35.1C11.6 36.7 8.5 35 8 31.8L6.8 24C6.2 19.2 9.8 15 14.5 15Z"
            fill="#1E293B"
          />
          <rect x="14.5" y="19.5" width="3" height="9" rx="1.2" fill="#F8FAFC" />
          <rect x="11.5" y="22.5" width="9" height="3" rx="1.2" fill="#F8FAFC" />
          <circle cx="32.5" cy="20.5" r="2" fill="#F59E0B" />
          <circle cx="36" cy="24" r="2" fill="#EF4444" />
          <circle cx="29" cy="24" r="2" fill="#38BDF8" />
          <circle cx="32.5" cy="27.5" r="2" fill="#A855F7" />
        </svg>
      );

    case "lainnya":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <path
            d="M8 14C8 11.8 9.8 10 12 10H36C38.2 10 40 11.8 40 14V20C37.8 20 36 21.8 36 24C36 26.2 37.8 28 40 28V34C40 36.2 38.2 38 36 38H12C9.8 38 8 36.2 8 34V28C10.2 28 12 26.2 12 24C12 21.8 10.2 20 8 20V14Z"
            fill="#111418"
          />
          <circle cx="19" cy="19.5" r="2.6" stroke="#F3C04B" strokeWidth="2.4" />
          <circle cx="29" cy="28.5" r="2.6" stroke="#F3C04B" strokeWidth="2.4" />
          <path d="M29.5 18L18.5 30" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="35.5" cy="14.5" r="2" fill="#F3C04B" />
        </svg>
      );

    case "riwayat":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <path
            d="M11 8C11 6.9 11.9 6 13 6H31C32.1 6 33 6.9 33 8V40L29.5 37.5L26 40L22 37.5L18.5 40L15 37.5L11 40V8Z"
            fill="#1E293B"
          />
          <rect x="16" y="13" width="12" height="2.8" rx="1.4" fill="#FFFFFF" />
          <rect x="16" y="19" width="12" height="2.8" rx="1.4" fill="#CBD5E1" />
          <rect x="16" y="25" width="8" height="2.8" rx="1.4" fill="#CBD5E1" />
          <circle cx="33" cy="31" r="8.5" fill="#F3C04B" stroke="#FFFFFF" strokeWidth="2.2" />
          <path
            d="M33 27V31.5L36 33"
            stroke="#111418"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "topup":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <rect x="7" y="11" width="30" height="24" rx="6" fill="#111418" />
          <rect x="11" y="16" width="16" height="3.2" rx="1.6" fill="#94A3B8" />
          <rect x="11" y="22" width="10" height="3" rx="1.5" fill="#475569" />
          <circle cx="34" cy="31" r="9" fill="#F3C04B" stroke="#FFFFFF" strokeWidth="2.2" />
          <path
            d="M34 26.8V35.2M29.8 31H38.2"
            stroke="#111418"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case "toko":
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <path
            d="M10 17H38L36 38C35.8 39.7 34.4 41 32.7 41H15.3C13.6 41 12.2 39.7 12 38L10 17Z"
            fill="#111418"
          />
          <path
            d="M17 17V14C17 10.1 20.1 7 24 7C27.9 7 31 10.1 31 14V17"
            stroke="#64748B"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <circle cx="19" cy="23" r="2.2" fill="#F3C04B" />
          <circle cx="29" cy="23" r="2.2" fill="#F3C04B" />
        </svg>
      );

    case "semua":
    default:
      return (
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cls}>
          <circle cx="17.5" cy="17.5" r="4.2" fill="#64748B" />
          <circle cx="30.5" cy="17.5" r="4.2" fill="#64748B" />
          <circle cx="17.5" cy="30.5" r="4.2" fill="#64748B" />
          <circle cx="30.5" cy="30.5" r="4.2" fill="#111418" />
        </svg>
      );
  }
}

type BrandKind =
  | "telkomsel"
  | "byu"
  | "xl"
  | "axis"
  | "tri"
  | "indosat"
  | "smartfren"
  | "pln"
  | "dana"
  | "ovo"
  | "gopay"
  | "shopee"
  | "linkaja"
  | "qris"
  | "bca"
  | "bri"
  | "bni"
  | "mandiri"
  | "bsi"
  | "seabank"
  | "jago"
  | "cimb"
  | "mlbb"
  | "freefire"
  | "pubg"
  | "valorant"
  | "genshin"
  | "roblox"
  | "steam"
  | "netflix"
  | "spotify"
  | "youtube"
  | "googleplay"
  | "generic";

function resolveBrandKind(brand: string): BrandKind {
  const b = brand.trim().toLowerCase();
  if (/qris/.test(b)) return "qris";
  if (/\bbca\b|bank central asia/.test(b)) return "bca";
  if (/\bbri\b|briva|bank rakyat/.test(b)) return "bri";
  if (/\bbni\b|bank negara/.test(b)) return "bni";
  if (/mandiri|livin/.test(b)) return "mandiri";
  if (/\bbsi\b|syariah indonesia/.test(b)) return "bsi";
  if (/seabank|sea bank/.test(b)) return "seabank";
  if (/jago/.test(b)) return "jago";
  if (/cimb|niaga/.test(b)) return "cimb";
  if (/by\.?\s?u/.test(b)) return "byu";
  if (/telkomsel|simpati|kartu as|\bloop\b/.test(b)) return "telkomsel";
  if (/indosat|im3|mentari|ooredoo/.test(b)) return "indosat";
  if (/axis/.test(b)) return "axis";
  if (/\bxl\b|xl axiata/.test(b)) return "xl";
  if (/\btri\b|three|^3$|\(3\)/.test(b)) return "tri";
  if (/smartfren|smart\b/.test(b)) return "smartfren";
  if (/\bpln\b|listrik/.test(b)) return "pln";
  if (/dana/.test(b)) return "dana";
  if (/\bovo\b/.test(b)) return "ovo";
  if (/gopay|go pay|gojek/.test(b)) return "gopay";
  if (/shopee/.test(b)) return "shopee";
  if (/linkaja|link aja/.test(b)) return "linkaja";
  if (/mobile legend|mlbb/.test(b)) return "mlbb";
  if (/free fire|\bff\b/.test(b)) return "freefire";
  if (/pubg/.test(b)) return "pubg";
  if (/valorant/.test(b)) return "valorant";
  if (/genshin/.test(b)) return "genshin";
  if (/roblox/.test(b)) return "roblox";
  if (/steam/.test(b)) return "steam";
  if (/netflix/.test(b)) return "netflix";
  if (/spotify/.test(b)) return "spotify";
  if (/youtube/.test(b)) return "youtube";
  if (/google play|play store/.test(b)) return "googleplay";
  return "generic";
}

/**
 * Emblem resmi operator, bank, QRIS, e-wallet, game, dan layanan digital berlatar putih bersih
 * agar setiap produk & metode pembayaran langsung dikenali sesuai logo aplikasinya.
 */
export function OperatorBadge({
  brand,
  size = 36,
  shape = "circle",
  className,
}: {
  brand: string;
  size?: number;
  shape?: "circle" | "square";
  className?: string;
}) {
  const kind = resolveBrandKind(brand);
  if (kind === "qris") {
    return <QrisBrandBadge size={size} shape={shape} className={className} />;
  }

  const initials = brand
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center overflow-hidden bg-white shadow-xs ring-1 ring-black/10",
        shape === "square" ? "rounded-xl" : "rounded-full",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 36 36" fill="none" className="size-full">
        {kind === "telkomsel" ? (
          <>
            <path d="M18 4L29 10.8V21.5L18 32L7 21.5V10.8L18 4Z" fill="#E11D2E" />
            <path d="M18 4L29 10.8L18 18L7 10.8L18 4Z" fill="#FB7185" fillOpacity="0.35" />
            <path d="M12.5 13.5H23.5V16.6H19.7V25.2H16.3V16.6H12.5V13.5Z" fill="#FFFFFF" />
          </>
        ) : kind === "xl" ? (
          <>
            <path d="M23 7L29 7L19 29H13L23 7Z" fill="#1D4ED8" fillOpacity="0.14" />
            <text
              x="18"
              y="23.5"
              textAnchor="middle"
              fill="#1D4ED8"
              fontSize="15"
              fontWeight="900"
              fontFamily="Sora, system-ui, sans-serif"
            >
              XL
            </text>
            <path d="M23.5 9.5L28 14" stroke="#0EA5E9" strokeWidth="2.8" strokeLinecap="round" />
          </>
        ) : kind === "tri" ? (
          <>
            <text
              x="18"
              y="25.5"
              textAnchor="middle"
              fill="#111827"
              fontSize="21"
              fontWeight="900"
              fontFamily="Sora, system-ui, sans-serif"
            >
              3
            </text>
            <circle cx="26.5" cy="10.5" r="3" fill="#EC4899" />
          </>
        ) : kind === "axis" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#6D28D9" />
            <text
              x="18"
              y="22"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="10.5"
              fontWeight="800"
              fontFamily="Sora, system-ui, sans-serif"
            >
              AXIS
            </text>
          </>
        ) : kind === "indosat" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#FACC15" />
            <text
              x="18"
              y="22.5"
              textAnchor="middle"
              fill="#DC2626"
              fontSize="11.5"
              fontWeight="900"
              fontFamily="Sora, system-ui, sans-serif"
            >
              IM3
            </text>
          </>
        ) : kind === "byu" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#0F172A" />
            <text
              x="18"
              y="22"
              textAnchor="middle"
              fill="#38BDF8"
              fontSize="10.5"
              fontWeight="800"
              fontFamily="Sora, system-ui, sans-serif"
            >
              by.U
            </text>
          </>
        ) : kind === "smartfren" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#E11D48" />
            <text
              x="18"
              y="22.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="12"
              fontWeight="900"
              fontFamily="Sora, system-ui, sans-serif"
            >
              SF
            </text>
          </>
        ) : kind === "pln" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="7" fill="#FACC15" />
            <path d="M20 7L12 19.5H18L16 29L25 16H19L20 7Z" fill="#DC2626" />
            <path d="M8 29.5C11 28 14 31 17 29.5C20 28 23 31 28 29.5" stroke="#0284C7" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : kind === "dana" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#118EEA" />
            <path d="M9 17.5C12.5 14 15.5 14 18 17C20.5 20 23.5 20 27 16.5V21C23.5 24.5 20.5 24.5 18 21.5C15.5 18.5 12.5 18.5 9 22V17.5Z" fill="#FFFFFF" />
          </>
        ) : kind === "ovo" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#4C3494" />
            <text x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="800" fontFamily="Sora, system-ui, sans-serif">
              OVO
            </text>
          </>
        ) : kind === "gopay" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#00AED6" />
            <rect x="10" y="12.5" width="16" height="11" rx="3" fill="#FFFFFF" />
            <circle cx="22" cy="18" r="1.8" fill="#00AED6" />
          </>
        ) : kind === "shopee" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#EE4D2D" />
            <text x="18" y="23" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              S
            </text>
          </>
        ) : kind === "linkaja" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#E11D2E" />
            <text x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              LA
            </text>
          </>
        ) : kind === "bca" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#00529C" />
            <text x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              BCA
            </text>
          </>
        ) : kind === "bri" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#00529C" />
            <rect x="6" y="25.5" width="24" height="2.6" rx="1.3" fill="#F97316" />
            <text x="18" y="21.5" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              BRI
            </text>
          </>
        ) : kind === "bni" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#F15A23" />
            <text x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              BNI
            </text>
          </>
        ) : kind === "mandiri" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#003D79" />
            <path d="M7 13.5C13 10.5 23 10.5 29 13.5" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" />
            <text x="18" y="24.5" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="800" fontFamily="Sora, system-ui, sans-serif">
              MDR
            </text>
          </>
        ) : kind === "bsi" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#111418" />
            <circle cx="26.5" cy="9.5" r="2.6" fill="#F59E0B" />
            <text x="17.5" y="22.5" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              BSI
            </text>
          </>
        ) : kind === "seabank" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#EE4D2D" />
            <text x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              SEA
            </text>
          </>
        ) : kind === "jago" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#FACC15" />
            <text x="18" y="22" textAnchor="middle" fill="#111418" fontSize="10" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              Jago
            </text>
          </>
        ) : kind === "cimb" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#DC2626" />
            <text x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              CIMB
            </text>
          </>
        ) : kind === "mlbb" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#1E293B" />
            <text x="18" y="22" textAnchor="middle" fill="#F3C04B" fontSize="10" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              MLBB
            </text>
          </>
        ) : kind === "freefire" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#111418" />
            <text x="18" y="22.5" textAnchor="middle" fill="#F97316" fontSize="12" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              FF
            </text>
          </>
        ) : kind === "pubg" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#111418" />
            <text x="18" y="22" textAnchor="middle" fill="#FACC15" fontSize="9.5" fontWeight="900" fontFamily="Sora, system-ui, sans-serif">
              PUBG
            </text>
          </>
        ) : kind === "valorant" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#FA4454" />
            <path d="M9.5 11.5L17.5 24.5H13L9.5 18.8V11.5ZM26.5 11.5V19L22.2 24.5H17.8L26.5 11.5Z" fill="#FFFFFF" />
          </>
        ) : kind === "genshin" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#2563EB" />
            <path d="M18 8.5L20.5 15.5L27.5 18L20.5 20.5L18 27.5L15.5 20.5L8.5 18L15.5 15.5L18 8.5Z" fill="#FFFFFF" />
          </>
        ) : kind === "roblox" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#111418" />
            <rect x="11" y="11" width="14" height="14" rx="2.5" transform="rotate(14 18 18)" fill="#FFFFFF" />
            <rect x="15.8" y="15.8" width="4.4" height="4.4" rx="0.8" transform="rotate(14 18 18)" fill="#111418" />
          </>
        ) : kind === "steam" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#171A21" />
            <circle cx="22.5" cy="14" r="4" stroke="#FFFFFF" strokeWidth="2.2" />
            <circle cx="13.5" cy="22" r="3" fill="#FFFFFF" />
            <path d="M15.8 20.5L20.2 16.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
          </>
        ) : kind === "netflix" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#111418" />
            <path d="M12.5 26V10H16L20.5 20.5V10H23.5V26H20L15.5 15.5V26H12.5Z" fill="#E50914" />
          </>
        ) : kind === "spotify" ? (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#111418" />
            <path d="M11 14.5C15.5 13 21 13.3 25.5 15.3" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M12 18.5C15.8 17.3 20.4 17.6 24.2 19.3" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
            <path d="M13 22.3C16.2 21.4 19.8 21.6 22.8 23" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
          </>
        ) : kind === "youtube" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#FF0000" />
            <path d="M15 13L24 18L15 23V13Z" fill="#FFFFFF" />
          </>
        ) : kind === "googleplay" ? (
          <>
            <rect x="3" y="3" width="30" height="30" rx="8" fill="#111418" />
            <path d="M13 10.5L25.5 18L13 25.5V10.5Z" fill="#F3C04B" />
          </>
        ) : (
          <>
            <circle cx="18" cy="18" r="14.5" fill="#111418" />
            <text
              x="18"
              y="22.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="12"
              fontWeight="800"
              fontFamily="Sora, system-ui, sans-serif"
            >
              {initials || "PP"}
            </text>
          </>
        )}
      </svg>
    </span>
  );
}
