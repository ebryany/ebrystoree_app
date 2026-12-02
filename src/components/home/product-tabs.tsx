import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import {
  PRODUCT_GRID,
  ProductTile,
  SeeAllLink,
  type ProductTileItem,
} from "@/components/ebry/product-shelf";
import { formatCategoryLabel } from "@/components/home/category-rail";
import { ScrollRevealItem, ScrollRevealSection } from "@/components/home/scroll-choreography";
import { SectionHeader } from "@/components/home/section-header";
import { cn } from "@/lib/utils";

export type ProductTab = {
  key: string;
  label: string;
  items: ProductTileItem[];
  ranked?: boolean;
  /** Slug kategori untuk tautan "Lihat semua". */
  kategori?: string;
};

const MAX_ITEMS = 12;

/**
 * Koleksi produk bertab satu baris dengan indikator spring dan transisi panel halus.
 * Mengikuti Modern Web Guidance (tabs & motion):
 * - Selalu satu baris horizontal dengan fade tepi (scroll-driven + fallback IntersectionObserver).
 * - Indikator tab aktif memakai garis bawah border 3px (terlihat di forced-colors)
 *   dan ukuran teks tetap konstan agar tab tidak melompat saat berpindah.
 * - AnimatePresence memakai initial={false} sehingga SSR selalu terlihat penuh tanpa opacity: 0.
 * - Tanpa aria-controls redundan; tab terpilih digulir masuk viewport tablist otomatis.
 */
export function ProductTabs({ tabs }: { tabs: ProductTab[] }) {
  const [active, setActive] = useState(0);
  const reduced = useReducedMotion();
  const tablistRef = useRef<HTMLDivElement>(null);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const base = useId();

  useEffect(() => {
    const scroller = tablistRef.current;
    if (!scroller || typeof CSS === "undefined" || CSS.supports("animation-timeline", "scroll()")) {
      return;
    }
    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === first) {
            scroller.classList.toggle("more-start", entry.intersectionRatio < 1);
          }
          if (entry.target === last) {
            scroller.classList.toggle("more-end", entry.intersectionRatio < 1);
          }
        }
      },
      { root: scroller, threshold: 1, rootMargin: "1px" },
    );
    observer.observe(first);
    observer.observe(last);
    return () => observer.disconnect();
  }, [tabs.length]);

  if (!tabs.length) return null;
  const currentIndex = Math.min(active, tabs.length - 1);
  const current = tabs[currentIndex];

  function selectTab(next: number, moveFocus: boolean) {
    setActive(next);
    const el = refs.current[next];
    if (moveFocus) el?.focus();
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectTab((currentIndex + 1) % tabs.length, true);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectTab((currentIndex - 1 + tabs.length) % tabs.length, true);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectTab(0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      selectTab(tabs.length - 1, true);
    }
  }

  return (
    <ScrollRevealSection>
      <section aria-labelledby={`${base}-heading`}>
        <ScrollRevealItem index={0}>
          <SectionHeader
            id={`${base}-heading`}
            title="Jelajahi produk digital"
            desc="Siap unduh otomatis di akun setelah pembayaran diverifikasi."
            action={<SeeAllLink to="/produk" kategori={current.kategori} />}
          />
        </ScrollRevealItem>

        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Koleksi produk"
          onKeyDown={onKey}
          className="ebry-tab-scroller -mx-3 mb-5 flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border px-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          {tabs.map((tab, i) => {
            const selected = tab.key === current.key;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                id={`${base}-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(i, false)}
                className={cn(
                  "relative inline-flex min-h-11 shrink-0 snap-start items-center gap-1.5 whitespace-nowrap px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
                  selected ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{formatCategoryLabel(tab.label)}</span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[11px] tabular-nums",
                    selected
                      ? "bg-surface-selected text-primary"
                      : "bg-surface text-muted-foreground",
                  )}
                >
                  {Math.min(tab.items.length, MAX_ITEMS)}
                </span>
                {selected ? (
                  <motion.span
                    layoutId="ebry-product-tab-indicator"
                    transition={
                      reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }
                    }
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 bottom-0 border-b-[3px] border-primary"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${current.key}`}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.ul
              key={current.key}
              role="list"
              initial={reduced ? false : { opacity: 0.72, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0.72, y: -4 }}
              transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className={PRODUCT_GRID}
            >
              {current.items.slice(0, MAX_ITEMS).map((item, i) => (
                <li key={item.id} className="min-w-0">
                  <ScrollRevealItem index={i % 6} stepDelay={0.045} yOffset={22} className="h-full">
                    <ProductTile item={item} rank={current.ranked ? i + 1 : undefined} />
                  </ScrollRevealItem>
                </li>
              ))}
            </motion.ul>
          </AnimatePresence>

          <div className="mt-6 flex justify-center">
            <Link
              to="/produk"
              search={current.kategori ? ({ kategori: current.kategori } as never) : undefined}
              className="ebry-spring-lift inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-card px-6 text-sm font-semibold text-foreground shadow-[var(--elev-1)] transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Lihat semua produk
            </Link>
          </div>
        </div>
      </section>
    </ScrollRevealSection>
  );
}
