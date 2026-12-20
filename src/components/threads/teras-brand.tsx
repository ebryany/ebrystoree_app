import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type DuotoneIconProps = {
  className?: string;
  active?: boolean;
  style?: CSSProperties;
};

const BODY_STYLE: CSSProperties = {
  fill: "var(--ebry-ic-body, currentColor)",
  fillOpacity: "var(--ebry-ic-body-opacity, 0.3)",
};

const DETAIL_FILL_STYLE: CSSProperties = {
  fill: "var(--ebry-ic-detail, currentColor)",
  fillOpacity: "var(--ebry-ic-detail-opacity, 1)",
};

const DETAIL_STROKE_STYLE: CSSProperties = {
  stroke: "var(--ebry-ic-detail, currentColor)",
  strokeOpacity: "var(--ebry-ic-detail-opacity, 1)",
};

function mergeActive(active?: boolean, style?: CSSProperties): CSSProperties | undefined {
  return active ? ({ "--ebry-ic-body-opacity": 0.62, ...style } as CSSProperties) : style;
}

/**
 * Custom geometric monogram for Teras (Ebrystore's social-commerce feed):
 * architectural rounded porch canopy arching cleanly into a bold "T" pillar.
 */
export function TerasMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      className={cn("size-5", className)}
    >
      <path
        d="M4.5 7.25C4.5 5.455 5.955 4 7.75 4h8.5c1.795 0 3.25 1.455 3.25 3.25v1.1a1.4 1.4 0 0 1-1.4 1.4h-.85A1.25 1.25 0 0 1 16 8.5v-.9a.6.6 0 0 0-.6-.6h-1.9v11.6a1.4 1.4 0 0 1-1.4 1.4h-.2a1.4 1.4 0 0 1-1.4-1.4V7H8.6a.6.6 0 0 0-.6.6v.9a1.25 1.25 0 0 1-1.25 1.25H5.9a1.4 1.4 0 0 1-1.4-1.4v-1.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Monochrome social wordmark lockup ("[Mark] Teras") for the mobile top bar. */
export function TerasWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex select-none items-center gap-1.5 text-foreground", className)}>
      <TerasMark className="size-[21px] shrink-0" />
      <span className="font-display text-[19px] font-bold leading-none tracking-[-0.035em]">
        Teras
      </span>
    </span>
  );
}

/** Asymmetric 2-bar Precision Duotone menu trigger icon. */
export function SocialMenuIcon({ className, active, style }: DuotoneIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergeActive(active, style)}
      className={cn("size-[22px]", className)}
    >
      <rect x="3.5" y="7" width="17" height="2.4" rx="1.2" style={DETAIL_FILL_STYLE} />
      <rect x="3.5" y="14.6" width="11.5" height="2.4" rx="1.2" style={BODY_STYLE} />
      <rect x="3.5" y="14.6" width="7.2" height="2.4" rx="1.2" style={DETAIL_FILL_STYLE} />
    </svg>
  );
}

/** Ikon Reels bergaya Ebry Precision Duotone (body squircle filled + clapper bar + play solid). */
export function TerasReelsIcon({ className, active, style }: DuotoneIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergeActive(active, style)}
      className={cn("size-4", className)}
    >
      <rect x="3" y="3" width="18" height="18" rx="4.2" style={BODY_STYLE} />
      <path
        d="M3 8.4h18M9.4 3.1 7.6 8.4M15.8 3.1 14 8.4"
        strokeWidth="2"
        strokeLinecap="round"
        style={DETAIL_STROKE_STYLE}
      />
      <path
        d="M10.1 11.95a.85.85 0 0 1 1.28-.73l3.9 2.34a.85.85 0 0 1 0 1.46l-3.9 2.34a.85.85 0 0 1-1.28-.73v-4.68Z"
        style={DETAIL_FILL_STYLE}
      />
    </svg>
  );
}

/** Ikon Produk & Penawaran Jasa bergaya Ebry Precision Duotone (tas belanja filled + gagang solid). */
export function TerasProductIcon({ className, active, style }: DuotoneIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergeActive(active, style)}
      className={cn("size-4", className)}
    >
      <path
        d="M5.8 8.2h12.4c1.1 0 1.95.84 2.05 1.93l.64 7.52a2.5 2.5 0 0 1-2.49 2.75H5.6a2.5 2.5 0 0 1-2.49-2.75l.64-7.52A2.06 2.06 0 0 1 5.8 8.2Z"
        style={BODY_STYLE}
      />
      <path
        d="M8.6 8.4V6.8a3.4 3.4 0 0 1 6.8 0v1.6"
        strokeWidth="2.1"
        strokeLinecap="round"
        style={DETAIL_STROKE_STYLE}
      />
      <rect x="8.8" y="12.2" width="6.4" height="2.2" rx="1.1" style={DETAIL_FILL_STYLE} />
    </svg>
  );
}

/** Ikon Story Teras bergaya Ebry Precision Duotone (kartu portrait filled + 3 busur segmen solid). */
export function TerasStoryIcon({ className, active, style }: DuotoneIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergeActive(active, style)}
      className={cn("size-4", className)}
    >
      <rect x="7.4" y="6.6" width="9.2" height="10.8" rx="2.4" style={BODY_STYLE} />
      <path
        d="M5.1 6.8A9 9 0 0 1 16.5 4.2"
        strokeWidth="2.1"
        strokeLinecap="round"
        style={DETAIL_STROKE_STYLE}
      />
      <path
        d="M19.9 7.6A9 9 0 0 1 18.8 18"
        strokeWidth="2.1"
        strokeLinecap="round"
        style={DETAIL_STROKE_STYLE}
      />
      <path
        d="M15.6 20.3A9 9 0 0 1 3.3 10.6"
        strokeWidth="2.1"
        strokeLinecap="round"
        style={DETAIL_STROKE_STYLE}
      />
      <path
        d="M9.9 10.2h4.2M12 10.2v4"
        strokeWidth="2"
        strokeLinecap="round"
        style={DETAIL_STROKE_STYLE}
      />
    </svg>
  );
}

/**
 * Cincin segmen avatar Story Teras:
 * membagi lingkaran menjadi N busur terpisah sesuai jumlah slide aktif (maks 8 segmen visual).
 */
export function TerasStoryRing({
  segments,
  unseenCount,
  promo = false,
  size = 44,
  strokeWidth = 2.4,
  className,
  children,
}: {
  segments: number;
  unseenCount: number;
  promo?: boolean;
  size?: number;
  strokeWidth?: number;
  className?: string;
  children: React.ReactNode;
}) {
  const count = Math.max(1, Math.min(8, Math.round(segments)));
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const gap = count === 1 ? 0 : Math.min(5.5, circumference / (count * 5));
  const segLen = Math.max(2, (circumference - gap * count) / count);
  const seenSegments = Math.max(
    0,
    count - Math.min(count, Math.ceil((unseenCount / Math.max(1, segments)) * count)),
  );

  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -rotate-90"
      >
        {Array.from({ length: count }).map((_, idx) => {
          const isUnseen = idx >= seenSegments && unseenCount > 0;
          const offset = -(idx * (segLen + gap));
          const strokeClass = isUnseen
            ? promo
              ? "stroke-[#D99A1E] dark:stroke-[#F4B93C]"
              : "stroke-[#3B6300] dark:stroke-[#C6F432]"
            : "stroke-border/90";
          return (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${segLen} ${circumference - segLen}`}
              strokeDashoffset={offset}
              className={cn("transition-colors", strokeClass)}
            />
          );
        })}
      </svg>
      <span className="relative z-10 grid place-items-center">{children}</span>
    </span>
  );
}

/** Ikon Kanvas Teks Story bergaya Ebry Precision Duotone (kartu portrait filled + huruf A solid). */
export function StoryCanvasTextIcon({ className, active, style }: DuotoneIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergeActive(active, style)}
      className={cn("size-4", className)}
    >
      <rect x="4.5" y="3" width="15" height="18" rx="3.2" style={BODY_STYLE} />
      <path
        d="M8.5 15.6 11.4 8.6h1.2l2.9 7M9.6 13.4h4.8"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={DETAIL_STROKE_STYLE}
      />
    </svg>
  );
}

/** Ikon Stiker Interaktif Story bergaya Ebry Precision Duotone. */
export function StoryStickerIcon({ className, active, style }: DuotoneIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={mergeActive(active, style)}
      className={cn("size-4", className)}
    >
      <path
        d="M15.5 3.5H8.5A4.5 4.5 0 0 0 4 8v7.5A4.5 4.5 0 0 0 8.5 20H13l7-7V8a4.5 4.5 0 0 0-4.5-4.5Z"
        style={BODY_STYLE}
      />
      <path
        d="M13 20v-4.2A2.8 2.8 0 0 1 15.8 13H20l-7 7Z"
        style={DETAIL_FILL_STYLE}
      />
    </svg>
  );
}
