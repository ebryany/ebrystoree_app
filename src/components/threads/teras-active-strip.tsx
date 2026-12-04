import { Link } from "@tanstack/react-router";
import { BadgeCheck } from "lucide-react";

import type { SuggestedCreator } from "@/lib/social-threads.shared";
import { AuthorAvatar } from "./thread-card";
import { SocialVerificationBadge } from "./social-verification-badge";

/**
 * Avatar Rail ringkas "Kreator & toko" hanya untuk viewport `< xl` (di layar `xl+`,
 * daftar kreator sudah tampil dengan aksi Ikuti di panel kanan agar tidak duplikat).
 * Tanpa ring dekoratif palsu ala Stories karena Teras tidak memiliki fitur Stories.
 */
export function TerasActiveStrip({ creators }: { creators: SuggestedCreator[] }) {
  if (creators.length === 0) return null;

  return (
    <section
      data-teras-active-strip=""
      aria-label="Kreator dan toko aktif"
      className="border-b border-border/55 bg-card pb-2.5 pt-1 xl:hidden"
    >
      <div className="teras-avatar-rail flex items-start gap-2.5 overflow-x-auto overscroll-x-contain px-3.5 pr-8 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {creators.map((creator) => {
          const label = creator.verifiedStore?.name ?? creator.displayName;
          const hasTier = Boolean(creator.verificationTier && creator.verificationTier !== "none");
          return (
            <Link
              key={creator.id}
              to="/u/$handle"
              params={{ handle: creator.handle }}
              className="ios-press group flex w-[68px] shrink-0 flex-col items-center gap-1.5 rounded-xl py-0.5 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="relative inline-flex">
                <AuthorAvatar
                  authorId={creator.id}
                  displayName={creator.displayName}
                  avatarUrl={creator.avatarUrl}
                  size="rail"
                />
                {hasTier ? (
                  <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-card shadow-xs ring-1 ring-card">
                    <SocialVerificationBadge
                      tier={creator.verificationTier}
                      label={creator.verificationLabel}
                      size="xs"
                    />
                  </span>
                ) : creator.verifiedStore ? (
                  <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-card shadow-xs ring-1 ring-card">
                    <BadgeCheck className="size-3.5 text-primary" aria-hidden="true" />
                  </span>
                ) : null}
              </span>
              <span className="w-full truncate text-[11px] font-medium leading-tight text-foreground/90 transition-colors group-hover:text-foreground">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
