import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "@/components/icons/lucide-compat";

import { ReadingProgressBar } from "@/components/ebry/reading-progress";
import { useSectionScrollspy } from "@/hooks/use-section-scrollspy";
import { PageShell } from "@/components/page-shell";
import { cn } from "@/lib/utils";

export const DOC_UPDATED_AT = "2 Desember 2026";

export type DocTocItem = {
  id: string;
  label: string;
};

export function DocPage({
  title,
  intro,
  toc = [],
  children,
}: {
  title: string;
  intro: string;
  toc?: DocTocItem[];
  children: ReactNode;
}) {
  const activeId = useSectionScrollspy(toc.map((item) => item.id));

  return (
    <PageShell>
      <ReadingProgressBar />
      <div className="min-h-[60vh] bg-background">
        <div className="mx-auto w-full max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10 lg:px-8">
          <header className="border-b border-border/80 pb-8">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Kembali ke beranda
            </Link>
            <h1 className="mt-4 font-display text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {intro}
            </p>
            <p className="mt-3 text-xs font-medium text-muted-foreground">
              Terakhir diperbarui: {DOC_UPDATED_AT}
            </p>
          </header>

          <div
            className={cn(
              "mt-8",
              toc.length > 0 &&
              "grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-12",
            )}
          >
            {toc.length > 0 ? (
              <aside className="hidden lg:block">
                <nav
                  aria-label="Daftar isi"
                  className="ebry-scrollspy-nav sticky top-24 space-y-1 border-l border-border/80 pl-4"
                >
                  <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Daftar isi
                  </p>
                  {toc.map((item) => {
                    const isActive = activeId === item.id;
                    return (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        aria-current={isActive ? "true" : undefined}
                        className={cn(
                          "block border-b-2 border-transparent py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isActive && "target-current",
                        )}
                      >
                        {item.label}
                      </a>
                    );
                  })}
                </nav>
              </aside>
            ) : null}

            <div className="min-w-0 max-w-3xl divide-y divide-border/80">{children}</div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

export function DocSection({
  id,
  heading,
  children,
}: {
  id?: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <section id={id} tabIndex={id ? -1 : undefined} className="scroll-mt-28 py-7 first:pt-0">
      <h2 className="font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl">
        {heading}
      </h2>
      <div className="mt-3 space-y-3 text-sm leading-7 text-muted-foreground">{children}</div>
    </section>
  );
}
