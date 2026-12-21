import { cn } from "@/lib/utils";

export type EbryBrandMarkProps = {
  /**
   * - `badge`: Squircle Pure Obsidian (#0A0A0B) + 3-Bar Kinetic Speed E (Electric Lime + Putih).
   * - `mark`: Monogram 3-Bar transparan (Electric Lime + currentColor adaptif Light/Dark).
   */
  variant?: "badge" | "mark";
  className?: string;
};

/**
 * Logo & App Icon resmi Ebrystore — Konsep 03 "3-Bar Kinetic Speed E".
 * Tiga bilah kapsul horizontal melambangkan 3 pilar ekosistem Ebrystore
 * (Teras Sosial, Marketplace Digital, dan Transaksi Escrow Instan).
 */
export function EbryBrandMark({ variant = "badge", className }: EbryBrandMarkProps) {
  if (variant === "mark") {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        className={cn("size-7 shrink-0", className)}
      >
        <rect x="18" y="12.5" width="40" height="9" rx="4.5" fill="#C6F432" />
        <rect x="6" y="27.5" width="32" height="9" rx="4.5" fill="currentColor" />
        <rect x="6" y="42.5" width="44" height="9" rx="4.5" fill="currentColor" />
      </svg>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid size-8 shrink-0 place-items-center overflow-hidden rounded-[22%] bg-[#0A0A0B] ring-1 ring-inset ring-white/12",
        className,
      )}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        shapeRendering="geometricPrecision"
        className="size-[76%]"
      >
        <rect x="18" y="12.5" width="40" height="9" rx="4.5" fill="#C6F432" />
        <rect x="6" y="27.5" width="32" height="9" rx="4.5" fill="#FFFFFF" />
        <rect x="6" y="42.5" width="44" height="9" rx="4.5" fill="#FFFFFF" />
      </svg>
    </span>
  );
}
