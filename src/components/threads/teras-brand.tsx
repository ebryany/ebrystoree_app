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
