import { Link } from "@tanstack/react-router";
import { BadgeCheck } from "lucide-react";

import type { SuggestedCreator } from "@/lib/social-threads.shared";
import { AuthorAvatar } from "./thread-card";

/**
 * Strip ringkas "Kreator & toko" hanya untuk viewport `< xl` (di layar `xl+`,
 * daftar kreator sudah tampil dengan aksi Ikuti di panel kanan agar tidak duplikat).
 * Tanpa ring dekoratif ala Stories karena Teras tidak memiliki fitur Stories.
 */
export function TerasActiveStrip({ creators }: { creators: SuggestedCreator[] }) {
  if (creators.length === 0) return null;

  return (
    <section
      aria-label="Kreator dan toko aktif"
      className="border-b border-border bg-card px-3.5 py-2.5 sm:px-5 xl:hidden"
    >
      <div className="flex items-center gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {creators.map((creator) => {
          const label = creator.verifiedStore?.name ?? creator.displayName;
          return (
            <Link
              key={creator.id}
              to="/u/$handle"
              params={{ handle: creator.handle }}
              className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-control border border-border bg-surface/65 px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AuthorAvatar
                authorId={creator.id}
                displayName={creator.displayName}
                avatarUrl={creator.avatarUrl}
                size="sm"
              />
              <span className="max-w-[116px] truncate">{label}</span>
              {creator.verifiedStore ? (
                <BadgeCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              ) : null}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
