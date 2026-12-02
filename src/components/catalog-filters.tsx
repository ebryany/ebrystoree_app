import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";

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
  onChange: (next: { q?: string; category?: string }) => void;
};

/**
 * Filter pencarian & kategori katalog marketplace tanpa kotak luar berlebihan:
 * - Bilah cari ramping dengan garis tipis arsitektur + fokus tegas.
 * - Chip kategori mengalir satu baris horizontal di mobile (swipeable) dan wrap rapi di desktop.
 */
export function CatalogFilters({ q, category, categories, placeholder, onChange }: Props) {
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
    <section aria-label="Pencarian dan kategori" className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: term.trim() });
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-border/90 bg-card/70 p-1 transition-colors focus-within:border-primary focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/30 sm:max-w-xl sm:gap-2"
        >
          <Search className="ml-2.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            name="q"
            maxLength={80}
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="min-h-11 min-w-0 flex-1 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {term ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => update({ q: "" })}
              aria-label="Hapus pencarian"
              className="min-h-11 min-w-11 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
          <Button type="submit" className="min-h-11 shrink-0 rounded-lg px-4 font-semibold">
            Cari
          </Button>
        </form>

        {q || category ? (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 w-fit shrink-0 self-end text-xs font-semibold text-muted-foreground hover:text-foreground sm:self-auto"
            onClick={() => update({ q: "", category: "" })}
          >
            Reset filter
          </Button>
        ) : null}
      </div>

      {categories.length > 0 ? (
        <div
          className="-mx-3 mt-4 flex flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label="Filter kategori"
        >
          <CategoryChip active={!category} onClick={() => update({ q: term.trim(), category: "" })}>
            Semua
          </CategoryChip>
          {(expanded || isCollapsedActiveHidden(categories, category)
            ? categories
            : categories.slice(0, 8)
          ).map((item) => (
            <CategoryChip
              key={item.id}
              active={category === item.slug}
              onClick={() =>
                update({ q: term.trim(), category: category === item.slug ? "" : item.slug })
              }
            >
              {formatCategoryLabel(item.name)}
            </CategoryChip>
          ))}
          {categories.length > 8 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold text-primary underline-offset-4 hover:underline"
            >
              {expanded
                ? "Sembunyikan kategori"
                : `Tampilkan ${categories.length - 8} kategori lagi`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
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
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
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
