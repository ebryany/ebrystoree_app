import { cn } from "@/lib/utils";

/**
 * Custom geometric monogram for Teras (Ebrystore's social-commerce feed):
 * architectural rounded porch canopy arching cleanly into a bold "T" pillar.
 * Crisp 1-color monochrome silhouette designed for 20px to 48px without gradients or boxes.
 */
export function TerasMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-5", className)}>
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

/** Asymmetric 2-line social menu trigger icon inspired by Meta Threads. */
export function SocialMenuIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      aria-hidden="true"
      className={cn("size-[22px]", className)}
    >
      <path d="M4 8.5h16" />
      <path d="M4 15.5h10.5" />
    </svg>
  );
}

/** Ikon Reels modern (squircle clapperboard + play triangle ala Instagram / iOS). */
export function TerasReelsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-4", className)}>
      <rect x="3" y="3" width="18" height="18" rx="5.5" stroke="currentColor" strokeWidth="1.9" />
      <path d="M3.4 9h17.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M9.6 3.3 7.7 8.8M15.8 3.3 13.9 8.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M10.35 12.15a.8.8 0 0 1 1.21-.68l3.7 2.22a.8.8 0 0 1 0 1.38l-3.7 2.22a.8.8 0 0 1-1.21-.69v-4.45Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Ikon Produk kustom bergaya Apple Store bag yang bersih & proporsional (tanpa garis senyum). */
export function TerasProductIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-4", className)}>
      <path
        d="M6.35 8.25h11.3c1.15 0 2.05.88 2.15 2.02l.66 7.48a2.5 2.5 0 0 1-2.49 2.75H6.03a2.5 2.5 0 0 1-2.49-2.75l.66-7.48a2.16 2.16 0 0 1 2.15-2.02Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M8.75 8.25V6.85a3.25 3.25 0 0 1 6.5 0v1.4"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Ikon khas Story Teras Ebrystore:
 * memadukan cincin 3-segmen melingkar (gaya WhatsApp Status) dengan bingkai kartu portrait
 * membulat (gaya Facebook Stories) dan siluet kanopi "T" Teras di pusat.
 */
export function TerasStoryIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-4", className)}>
      {/* 3 segmen busur khas status melingkar */}
      <path
        d="M5.2 6.8A9 9 0 0 1 16.5 4.2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M19.8 7.5A9 9 0 0 1 18.8 18"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M15.6 20.2A9 9 0 0 1 3.3 10.6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      {/* Kartu portrait mini + monogram T Teras di tengah */}
      <rect
        x="8"
        y="7"
        width="8"
        height="10"
        rx="2.3"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M10.25 10.2h3.5M12 10.2v3.7"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Cincin segmen avatar Story Teras (gaya WhatsApp Status x Ebrystore Ink-Teal):
 * - Membagi lingkaran menjadi N busur terpisah sesuai jumlah slide aktif (maks 8 segmen visual).
 * - Belum dilihat: ink-teal (`text-primary`) atau amber promo (`text-[#D99A1E] dark:text-[#F4B93C]`).
 * - Sudah dilihat: abu-abu halus (`text-border`).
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
  const seenSegments = Math.max(0, count - Math.min(count, Math.ceil((unseenCount / Math.max(1, segments)) * count)));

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
              : "stroke-primary"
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

/** Ikon Kanvas Teks Story (kartu portrait dengan huruf Aa geometris). */
export function StoryCanvasTextIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-4", className)}>
      <rect x="4.5" y="3" width="15" height="18" rx="4" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M8.5 15.2 11.4 8.8h.2l2.9 6.4M9.4 13.3h4.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Ikon Stiker Interaktif Story (sudut lipat minimalis). */
export function StoryStickerIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-4", className)}>
      <path
        d="M15.5 3.5H8.5A4.5 4.5 0 0 0 4 8v7.5A4.5 4.5 0 0 0 8.5 20H13l7-7V8a4.5 4.5 0 0 0-4.5-4.5Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M13 20v-4.2A2.8 2.8 0 0 1 15.8 13H20"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
