import { cn } from "@/lib/utils";

/**
 * Geometric monogram mark for Teras (Ebrystore's social-commerce feed).
 * Layered horizontal terrace bars forming an architectural "T".
 */
export function TerasMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("size-5", className)}
    >
      <rect x="3" y="4.5" width="18" height="3.2" rx="1.6" fill="currentColor" />
      <rect x="6.5" y="10.4" width="11" height="3.2" rx="1.6" fill="currentColor" opacity="0.88" />
      <rect x="10.2" y="16.3" width="3.6" height="3.6" rx="1.2" fill="currentColor" />
    </svg>
  );
}
