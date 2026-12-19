import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight } from "@/components/icons/lucide-compat";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { SeeAllLink, type ProductTileItem } from "@/components/ebry/product-shelf";
import { formatCategoryLabel } from "@/components/home/category-rail";
import { HomeButton } from "@/components/home/home-astryx";
import { HomeProductCard } from "@/components/home/home-product-card";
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

/** Grid galeri produk beranda yang lebih lega (2 kolom HP -> 5 kolom layar lebar). */
const HOME_PRODUCT_GRID =
  "grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5";

/**
 * Koleksi produk bertab bergaya Astryx hairline tab strip:
 * - Selalu satu baris horizontal dengan fade tepi.
 * - Indikator garis bawah 2px tegas dengan ukuran teks konstan (tanpa lompatan).
 * - Memakai HomeProductCard galeri yang bersih dan lega, serta Astryx Button di footer.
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

  const allProductsHref = current.kategori
    ? `/produk?kategori=${encodeURIComponent(current.kategori)}`
    : "/produk";

  return (
    <ScrollRevealSection>
      <section aria-labelledby={`${base}-heading`}>
        <ScrollRevealItem index={0}>
          <SectionHeader
            id={`${base}-heading`}
            title="Produk digital"
            desc="File langsung tersedia di akun setelah pembayaran terverifikasi."
            action={<SeeAllLink to="/produk" kategori={current.kategori} />}
          />
        </ScrollRevealItem>

        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Koleksi produk"
          onKeyDown={onKey}
          className="ebry-tab-scroller -mx-3 mb-6 flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-[var(--home-border)] px-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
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
                  "relative inline-flex min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
                  selected
                    ? "text-[var(--home-ink)]"
                    : "text-[var(--home-ink-muted)] hover:text-[var(--home-ink)]",
                )}
              >
                <span>{formatCategoryLabel(tab.label)}</span>
                <span className="text-xs font-medium tabular-nums text-[var(--home-ink-muted)]">
                  {Math.min(tab.items.length, MAX_ITEMS)}
                </span>
                {selected ? (
                  <motion.span
                    layoutId="ebry-product-tab-indicator"
                    transition={
                      reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }
                    }
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 bottom-0 border-b-2 border-[var(--home-accent)]"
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
              initial={reduced ? false : { opacity: 0.8, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0.8, y: -4 }}
              transition={reduced ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className={HOME_PRODUCT_GRID}
            >
              {current.items.slice(0, MAX_ITEMS).map((item, i) => (
                <li key={item.id} className="min-w-0">
                  <HomeProductCard item={item} rank={current.ranked ? i + 1 : undefined} />
                </li>
              ))}
            </motion.ul>
          </AnimatePresence>

          <div className="mt-7 flex justify-center">
            <HomeButton
              variant="secondary"
              size="md"
              href={allProductsHref}
              label="Lihat semua produk"
              endContent={<ArrowRight className="size-4" aria-hidden="true" />}
            />
          </div>
        </div>
      </section>
    </ScrollRevealSection>
  );
}
