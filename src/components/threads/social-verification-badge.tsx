import { Award, BadgeCheck, GraduationCap, Sparkles } from "@/components/icons/lucide-compat";

import {
  SOCIAL_CUSTOM_BADGE_META,
  SOCIAL_VERIFICATION_META,
  type SocialCustomBadge,
  type SocialVerificationTier,
} from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";

type BadgeSize = "xs" | "sm" | "md" | "lg";

const SIZE_MAP: Record<BadgeSize, string> = {
  xs: "size-3.5",
  sm: "size-4",
  md: "size-[18px]",
  lg: "size-5",
};

/**
 * Lencana verifikasi identitas resmi Teras & Klip (Centang Biru, Centang Emas Brand Resmi,
 * dan Resmi Ebrystore). Hanya dirender ketika `tier` aktif dari server (`social_profiles`).
 */
export function SocialVerificationBadge({
  tier,
  label,
  size = "sm",
  showLabel = false,
  inverted = false,
  className,
}: {
  tier?: SocialVerificationTier | null;
  label?: string | null;
  size?: BadgeSize;
  showLabel?: boolean;
  /** Gunakan pada latar gelap seperti overlay video Klip. */
  inverted?: boolean;
  className?: string;
}) {
  if (!tier || tier === "none") return null;

  const meta = SOCIAL_VERIFICATION_META[tier];
  const resolvedLabel = label?.trim() || meta.label;
  const iconClass =
    tier === "verified_blue"
      ? inverted
        ? "fill-sky-400 text-slate-950"
        : "fill-sky-500 text-white"
      : tier === "official_brand"
        ? inverted
          ? "fill-amber-400 text-slate-950"
          : "fill-amber-500 text-white"
        : inverted
          ? "fill-emerald-400 text-slate-950"
          : "fill-primary text-primary-foreground";

  const pillClass =
    tier === "verified_blue"
      ? inverted
        ? "bg-sky-500/20 text-sky-200 border-sky-400/35"
        : "bg-sky-50 text-sky-800 border-sky-200/90 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-800/70"
      : tier === "official_brand"
        ? inverted
          ? "bg-amber-500/20 text-amber-200 border-amber-400/35"
          : "bg-amber-50 text-amber-800 border-amber-200/90 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/70"
        : inverted
          ? "bg-emerald-500/25 text-emerald-200 border-emerald-400/35"
          : "bg-primary/10 text-primary border-primary/25";

  if (showLabel) {
    return (
      <span
        title={`${resolvedLabel} - ${meta.description}`}
        aria-label={resolvedLabel}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none",
          pillClass,
          className,
        )}
      >
        <BadgeCheck className={cn(SIZE_MAP[size], "shrink-0", iconClass)} aria-hidden="true" />
        <span className="truncate">{resolvedLabel}</span>
      </span>
    );
  }

  return (
    <span
      title={`${resolvedLabel} - ${meta.description}`}
      aria-label={resolvedLabel}
      role="img"
      className={cn("inline-flex shrink-0 items-center", className)}
    >
      <BadgeCheck className={cn(SIZE_MAP[size], iconClass)} aria-hidden="true" />
    </span>
  );
}

/** Lencana sekunder komunitas yang dikurasi Super Admin pada halaman profil. */
export function SocialCustomBadgeChips({
  badges,
  className,
}: {
  badges?: SocialCustomBadge[] | null;
  className?: string;
}) {
  if (!badges || badges.length === 0) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {badges.map((key) => {
        const meta = SOCIAL_CUSTOM_BADGE_META[key];
        if (!meta) return null;
        const Icon =
          key === "top_creator" ? Award : key === "verified_mentor" ? GraduationCap : Sparkles;
        return (
          <span
            key={key}
            title={meta.description}
            className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-foreground/85"
          >
            <Icon className="size-3 text-primary" aria-hidden="true" />
            <span>{meta.label}</span>
          </span>
        );
      })}
    </div>
  );
}
