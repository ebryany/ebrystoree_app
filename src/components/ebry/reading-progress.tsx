import { useEffect, useRef } from "react";

/**
 * Bilah progres baca tipis 2px di tepi atas layar.
 * Memakai CSS native `animation-timeline: scroll(root block)` bila didukung browser,
 * dan otomatis jatuh ke passive scroll listener pada browser yang belum mendukung.
 */
export function ReadingProgressBar() {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline", "scroll()")) return;

    const el = barRef.current;
    if (!el) return;

    let raf = 0;
    const sync = () => {
      raf = 0;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
      el.style.transform = `scaleX(${ratio})`;
    };

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(sync);
    };

    sync();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return <div ref={barRef} aria-hidden="true" className="ebry-reading-progress" />;
}
