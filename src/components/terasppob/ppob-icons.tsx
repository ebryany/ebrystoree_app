import { Gamepad2, Zap } from "lucide-react";

import iconData from "@/assets/ppob/data.webp";
import iconEwallet from "@/assets/ppob/ewallet.webp";
import iconGame from "@/assets/ppob/game.webp";
import iconPln from "@/assets/ppob/pln.webp";
import iconPulsa from "@/assets/ppob/pulsa.webp";
import iconRiwayat from "@/assets/ppob/riwayat.webp";
import iconTopup from "@/assets/ppob/topup.webp";
import iconVoucher from "@/assets/ppob/voucher.webp";
import type { PpobGroupKey } from "@/lib/terasppob";
import { cn } from "@/lib/utils";

export const PPOB_GROUP_ICONS: Record<PpobGroupKey, string> = {
  pulsa: iconPulsa,
  data: iconData,
  pln: iconPln,
  ewallet: iconEwallet,
  games: iconGame,
  lainnya: iconVoucher,
};

export const PPOB_UTILITY_ICONS = {
  riwayat: iconRiwayat,
  topup: iconTopup,
} as const;

/** Ikon ilustrasi kategori dekoratif (label teks selalu ada di sebelahnya). */
export function PpobIllustration({
  src,
  className,
}: {
  src: string;
  className?: string;
}) {
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={96}
      height={96}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn("select-none object-contain", className)}
    />
  );
}

type BadgeSpec = {
  short: string;
  bg: string;
  fg: string;
  icon?: "pln" | "game";
};

const BADGE_RULES: Array<{ test: RegExp; spec: BadgeSpec }> = [
  { test: /by\.?\s?u/i, spec: { short: "byU", bg: "oklch(0.2 0.01 260)", fg: "oklch(0.95 0.005 95)" } },
  { test: /telkomsel|simpati|kartu as|\bloop\b/i, spec: { short: "T", bg: "oklch(0.57 0.22 25)", fg: "oklch(0.99 0.005 95)" } },
  { test: /indosat|im3|mentari|ooredoo/i, spec: { short: "IM3", bg: "oklch(0.86 0.17 92)", fg: "oklch(0.25 0.03 260)" } },
  { test: /axis/i, spec: { short: "AX", bg: "oklch(0.42 0.16 302)", fg: "oklch(0.99 0.005 95)" } },
  { test: /\bxl\b|xl axiata/i, spec: { short: "XL", bg: "oklch(0.47 0.15 255)", fg: "oklch(0.99 0.005 95)" } },
  { test: /\btri\b|three|^3$|\(3\)/i, spec: { short: "3", bg: "oklch(0.22 0.02 330)", fg: "oklch(0.7 0.22 355)" } },
  { test: /smartfren|smart\b/i, spec: { short: "SF", bg: "oklch(0.55 0.21 12)", fg: "oklch(0.99 0.005 95)" } },
  { test: /\bpln\b|listrik/i, spec: { short: "PLN", bg: "oklch(0.52 0.12 235)", fg: "oklch(0.88 0.17 95)", icon: "pln" } },
  { test: /dana/i, spec: { short: "DANA", bg: "oklch(0.62 0.16 245)", fg: "oklch(0.99 0.005 95)" } },
  { test: /\bovo\b/i, spec: { short: "OVO", bg: "oklch(0.4 0.15 292)", fg: "oklch(0.99 0.005 95)" } },
  { test: /gopay|go pay|gojek/i, spec: { short: "GP", bg: "oklch(0.68 0.13 222)", fg: "oklch(0.99 0.005 95)" } },
  { test: /shopee/i, spec: { short: "SP", bg: "oklch(0.64 0.2 36)", fg: "oklch(0.99 0.005 95)" } },
  { test: /linkaja|link aja/i, spec: { short: "LA", bg: "oklch(0.58 0.21 25)", fg: "oklch(0.99 0.005 95)" } },
  { test: /mobile legend|free fire|pubg|genshin|valorant|higgs|game/i, spec: { short: "G", bg: "oklch(0.33 0.05 200)", fg: "oklch(0.95 0.005 95)", icon: "game" } },
];

function resolveBadge(brand: string): BadgeSpec {
  const clean = brand.trim();
  for (const rule of BADGE_RULES) {
    if (rule.test.test(clean)) return rule.spec;
  }
  const initials = clean
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return { short: initials || "?", bg: "oklch(0.36 0.02 215)", fg: "oklch(0.96 0.004 215)" };
}

/** Badge bulat warna brand operator / penyedia (bukan logo resmi). */
export function OperatorBadge({
  brand,
  size = 36,
  className,
}: {
  brand: string;
  size?: number;
  className?: string;
}) {
  const spec = resolveBadge(brand);
  const fontSize = spec.short.length >= 4 ? size * 0.26 : spec.short.length === 3 ? size * 0.3 : size * 0.42;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-display font-bold leading-none ring-2 ring-white/10",
        className,
      )}
      style={{
        width: size,
        height: size,
        backgroundColor: spec.bg,
        color: spec.fg,
        fontSize,
      }}
    >
      {spec.icon === "pln" ? (
        <Zap style={{ width: size * 0.5, height: size * 0.5 }} fill="currentColor" strokeWidth={1.5} />
      ) : spec.icon === "game" ? (
        <Gamepad2 style={{ width: size * 0.52, height: size * 0.52 }} strokeWidth={2} />
      ) : (
        spec.short
      )}
    </span>
  );
}
