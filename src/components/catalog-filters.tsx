import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search, X } from "@/components/icons/lucide-compat";

import { formatCategoryLabel } from "@/components/home/category-rail";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type CatalogCategory = { id: string; name: string; slug: string };

type Props = {
  q: string;
  category: string;
  categories: CatalogCategory[];
  placeholder: string;
  action?: string;
  tone?: "default" | "precision";
  onChange: (next: { q?: string; category?: string }) => void;
};

/**
 * Filter pencarian & kategori katalog marketplace tanpa kotak luar berlebihan:
 * - Bilah cari ramping dengan garis tipis arsitektur + fokus tegas.
 * - Chip kategori mengalir satu baris horizontal di mobile (swipeable) dan wrap rapi di desktop.
 * - `tone="precision"` menyelaraskan kontrol ke bahasa desain Dark Precision (Beranda & /produk).
 */
export function CatalogFilters({
  q,
  category,
  categories,
  placeholder,
  action,
  tone = "default",
  onChange,
}: Props) {
  const precision = tone === "precision";
  const [term, setTerm] = useState(q);
  const [expanded, setExpanded] = useState(false);
  const latest = useRef(q);
  const callback = useRef(onChange);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);
  useEffect(() => {
    latest.current = q;
    setTerm(q);
  }, [q]);
  useEffect(() => {
    if (term === latest.current) return;
    timer.current = setTimeout(() => callback.current({ q: term.trim() }), 350);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [term]);

  function update(next: { q?: string; category?: string }) {
    if (timer.current) clearTimeout(timer.current);
    if (next.q !== undefined) {
      latest.current = next.q;
      setTerm(next.q);
    }
    onChange(next);
  }

  return (
    <search aria-label="Pencarian dan kategori" className="block min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form
          role="search"
          method="get"
          action={action}
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: term.trim() });
          }}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 transition-colors sm:max-w-xl sm:gap-2",
            precision
              ? "rounded-full border border-[var(--home-border-strong)] bg-[var(--home-surface)] p-1.5 focus-within:border-[var(--home-ink)] focus-within:ring-2 focus-within:ring-[var(--home-border-strong)]"
              : "rounded-xl border border-border/90 bg-card/70 p-1 focus-within:border-primary focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/30",
          )}
        >
          <Search
            className={cn(
              "size-4 shrink-0",
              precision ? "ml-3 text-[var(--home-ink-muted)]" : "ml-2.5 text-muted-foreground",
            )}
            aria-hidden="true"
          />
          <Input
            type="search"
            name="q"
            maxLength={80}
            enterKeyHint="search"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className={cn(
              "min-h-11 min-w-0 flex-1 border-0 bg-transparent px-1 text-base shadow-none focus-visible:ring-0 sm:text-sm [&::-webkit-search-cancel-button]:appearance-none",
              precision && "text-[var(--home-ink)] placeholder:text-[var(--home-ink-muted)]",
            )}
          />
          {term ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => update({ q: "" })}
              aria-label="Hapus pencarian"
              className={cn(
                "min-h-11 min-w-11 shrink-0",
                precision
                  ? "rounded-full text-[var(--home-ink-muted)] hover:bg-[var(--home-control-secondary)] hover:text-[var(--home-ink)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
          {precision ? (
            <button
              type="submit"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-[var(--home-accent)] px-5 text-sm font-semibold tracking-[-0.01em] text-[var(--home-accent-ink)] transition-colors hover:bg-[var(--home-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Cari
            </button>
          ) : (
            <Button type="submit" className="min-h-11 shrink-0 rounded-lg px-4 font-semibold">
              Cari
            </Button>
          )}
        </form>

        {q || category ? (
          <button
            type="button"
            className={cn(
              "inline-flex min-h-11 w-fit shrink-0 items-center self-end rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:self-auto",
              precision
                ? "text-[var(--home-ink-muted)] hover:bg-[var(--home-control-secondary)] hover:text-[var(--home-ink)]"
                : "text-muted-foreground hover:bg-surface hover:text-foreground",
            )}
            onClick={() => update({ q: "", category: "" })}
          >
            Reset filter
          </button>
        ) : null}
      </div>

      {categories.length > 0 ? (
        <div
          className={cn(
            "mt-4 flex flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            precision ? "-mx-5 px-5 sm:-mx-8 sm:px-8" : "-mx-3 px-3 sm:-mx-6 sm:px-6",
          )}
          role="group"
          aria-label="Filter kategori"
        >
          <CategoryChip
            active={!category}
            precision={precision}
            onClick={() => update({ q: term.trim(), category: "" })}
          >
            Semua
          </CategoryChip>
          {(expanded || isCollapsedActiveHidden(categories, category)
            ? categories
            : categories.slice(0, 8)
          ).map((item) => (
            <CategoryChip
              key={item.id}
              active={category === item.slug}
              precision={precision}
              onClick={() =>
                update({ q: term.trim(), category: category === item.slug ? "" : item.slug })
              }
            >
              {formatCategoryLabel(item.name)}
            </CategoryChip>
          ))}
          {categories.length > 8 ? (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-3.5 py-2 text-xs font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                precision
                  ? "rounded-full text-[var(--home-accent-text)]"
                  : "rounded-lg text-primary",
              )}
            >
              {expanded
                ? "Sembunyikan kategori"
                : `Tampilkan ${categories.length - 8} kategori lagi`}
            </button>
          ) : null}
        </div>
      ) : null}
    </search>
  );
}

/** Kategori aktif berada di luar 8 pertama: daftar harus diperluas agar chip aktif terlihat. */
function isCollapsedActiveHidden(categories: CatalogCategory[], category: string): boolean {
  if (!category) return false;
  const index = categories.findIndex((item) => item.slug === category);
  return index >= 8;
}

function CategoryChip({
  active,
  precision,
  onClick,
  children,
}: {
  active: boolean;
  precision: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  if (precision) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm",
          active
            ? "border-[var(--home-ink)] bg-[var(--home-ink)] text-[var(--home-bg)]"
            : "border-[var(--home-border-strong)] bg-transparent text-[var(--home-ink-muted)] hover:border-[var(--home-ink)]/35 hover:bg-[var(--home-control-secondary)] hover:text-[var(--home-ink)]",
        )}
      >
        <span>{children}</span>
      </button>
    );
  }

  return (
    <Button
      type="button"
      variant={active ? "default" : "outline"}
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm",
        active
          ? "border-primary bg-primary text-primary-foreground shadow-none"
          : "border-border/90 bg-transparent text-muted-foreground shadow-none hover:border-foreground/30 hover:bg-surface/60 hover:text-foreground",
      )}
    >
      <span>{children}</span>
    </Button>
  );
}
