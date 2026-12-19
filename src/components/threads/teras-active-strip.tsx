import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck } from "@/components/icons/lucide-compat";

import type { SuggestedCreator } from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";
import { AuthorAvatar } from "./thread-card";
import { SocialVerificationBadge } from "./social-verification-badge";

/**
 * Kartu geser horizontal "Saran untuk diikuti" di sela linimasa hanya untuk viewport `< xl`
 * (di layar `xl+`, daftar kreator tampil di panel kanan agar tidak duplikat).
 * Tanpa ring dekoratif palsu ala Stories.
 */
export function TerasActiveStrip({
  creators,
  onFollow,
}: {
  creators: SuggestedCreator[];
  onFollow?: (userId: string) => void;
}) {
  const [followedIds, setFollowedIds] = useState<Record<string, boolean>>({});

  if (creators.length === 0) return null;

  return (
    <section
      aria-label="Saran kreator dan toko untuk diikuti"
      className="min-w-0 max-w-full overflow-hidden border-b border-border/75 bg-card py-4 xl:hidden"
    >
      <div className="mb-2.5 flex items-center justify-between px-4 sm:px-6">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Saran untuk diikuti
        </h2>
        <span className="text-[11px] text-muted-foreground">Kreator &amp; toko</span>
      </div>
      <div className="teras-avatar-rail flex min-w-0 max-w-full items-stretch gap-2.5 overflow-x-auto overscroll-x-contain px-4 pr-8 sm:px-6 [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {creators.map((creator) => {
          const label = creator.verifiedStore?.name ?? creator.displayName;
          const hasTier = Boolean(creator.verificationTier && creator.verificationTier !== "none");
          const isFollowed = followedIds[creator.id] ?? creator.isFollowedByMe;

          return (
            <div
              key={creator.id}
              className="flex w-[144px] shrink-0 snap-start flex-col items-center rounded-xl border border-border/80 bg-surface/45 px-3 pb-3 pt-3.5 text-center"
            >
              <Link
                to="/u/$handle"
                params={{ handle: creator.handle }}
                className="group flex w-full flex-col items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="relative inline-flex">
                  <AuthorAvatar
                    authorId={creator.id}
                    displayName={creator.displayName}
                    avatarUrl={creator.avatarUrl}
                    size="rail"
                  />
                  {hasTier ? (
                    <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-card ring-1 ring-card">
                      <SocialVerificationBadge
                        tier={creator.verificationTier}
                        label={creator.verificationLabel}
                        size="xs"
                      />
                    </span>
                  ) : creator.verifiedStore ? (
                    <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-card ring-1 ring-card">
                      <BadgeCheck className="size-3.5 text-primary" aria-hidden="true" />
                    </span>
                  ) : null}
                </span>

                <span className="mt-2 w-full truncate text-[13px] font-semibold leading-tight text-foreground group-hover:underline">
                  {label}
                </span>
                <span className="mt-0.5 w-full truncate text-[11.5px] text-muted-foreground">
                  @{creator.handle}
                </span>
              </Link>

              {onFollow ? (
                <button
                  type="button"
                  onClick={() => {
                    setFollowedIds((prev) => ({ ...prev, [creator.id]: !isFollowed }));
                    onFollow(creator.id);
                  }}
                  className={cn(
                    "ios-press mt-2.5 inline-flex h-8 w-full items-center justify-center rounded-full text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isFollowed
                      ? "border border-border bg-card text-muted-foreground hover:text-foreground"
                      : "bg-primary text-primary-foreground hover:opacity-92",
                  )}
                >
                  {isFollowed ? "Mengikuti" : "Ikuti"}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
