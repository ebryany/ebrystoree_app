import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
} from "motion/react";

import { cn } from "@/lib/utils";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Kurva ease-out tenang yang sama dengan panel tab beranda (tanpa pantulan). */
export const HOME_CALM_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export type OnceRevealState = "static" | "armed" | "played";

/**
 * 0. useOnceReveal: pemicu demo satu kali saat elemen masuk layar.
 * - `static`: SSR, reduced motion, atau elemen sudah terlihat saat halaman dibuka. Tampil final, tanpa animasi.
 * - `armed`: elemen masih di bawah layar. Disiapkan ke keadaan awal (tak terlihat oleh pengguna).
 * - `played`: elemen masuk layar. Animasi berjalan sekali lalu observer dilepas.
 * HTML statis selalu berisi keadaan akhir, sehingga konten tidak pernah tersangkut tersembunyi.
 */
export function useOnceReveal<T extends Element>(amount = 0.5) {
  const ref = useRef<T | null>(null);
  const reduced = Boolean(useReducedMotion());
  const [state, setState] = useState<OnceRevealState>("static");

  useIsomorphicLayoutEffect(() => {
    if (reduced) {
      setState("static");
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) return;

    setState("armed");
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setState("played");
        observer.disconnect();
      },
      { threshold: amount },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [amount, reduced]);

  return { ref, state };
}

/** Transisi standar untuk `useOnceReveal`: instan saat dipersiapkan, tenang saat diputar. */
export function onceRevealTransition(
  state: OnceRevealState,
  delay = 0,
  duration = 0.32,
) {
  return state === "armed" ? { duration: 0 } : { duration, delay, ease: HOME_CALM_EASE };
}

/**
 * Kit Motion Primitives lokal untuk Landing Page SaaS Ebrystore:
 * - Diport dari pola motion-primitives.com & transitions.dev ke token OKLCH Ebrystore.
 * - 0 dependency npm baru, 100% SSR-safe, dan hormat `prefers-reduced-motion`.
 */

/**
 * 1. ScrollProgressBar (2px hairline):
 * Memakai CSS Scroll-Driven Animation murni (`animation-timeline: scroll(root)` dengan timing `linear`)
 * untuk sinkronisasi 1:1 di GPU compositor thread; fallback ke `motion/react` `useScroll`
 * hanya bila browser belum mendukung `animation-timeline: scroll()`.
 */
export function ScrollProgressBar({ className }: { className?: string }) {
  const reduced = Boolean(useReducedMotion());
  const [useJsFallback, setUseJsFallback] = useState(false);

  useEffect(() => {
    if (typeof CSS === "undefined") return;
    if (!CSS.supports("animation-timeline", "scroll()")) {
      setUseJsFallback(true);
    }
  }, []);

  if (reduced) return null;

  if (useJsFallback) {
    return <ScrollProgressBarJsFallback className={className} />;
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        "ebry-scroll-progress-bar pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-primary",
        className,
      )}
    />
  );
}

function ScrollProgressBarJsFallback({ className }: { className?: string }) {
  const { scrollYProgress } = useScroll();
  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX: scrollYProgress }}
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-primary will-change-transform",
        className,
      )}
    />
  );
}

/**
 * 2. SlidingNumber (SSR-safe 100%):
 * Di SSR & render pertama, merender angka terformat langsung sebagai teks datar (`25`, `1.240`)
 * sehingga HTML statis, SEO, dan snapshot test selalu utuh. Setelah mount & masuk viewport,
 * meluncur halus dengan spring fisika tanpa kurva easing lambat.
 */
export function SlidingNumber({
  value,
  prefix = "",
  suffix = "",
  className,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const reduced = Boolean(useReducedMotion());
  const elRef = useRef<HTMLSpanElement | null>(null);
  const [display, setDisplay] = useState(value);
  const animatedRef = useRef(false);

  const springVal = useSpring(value, {
    stiffness: 180,
    damping: 26,
    mass: 0.6,
  });

  useEffect(() => {
    setDisplay(value);
    springVal.jump(value);
  }, [springVal, value]);

  useEffect(() => {
    if (reduced || value <= 1 || animatedRef.current) return;
    const node = elRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    let unsubscribe: (() => void) | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || animatedRef.current) return;
        animatedRef.current = true;
        observer.disconnect();
        const start = Math.max(0, Math.floor(value * 0.6));
        springVal.jump(start);
        unsubscribe = springVal.on("change", (latest) => {
          setDisplay(Math.round(latest));
        });
        springVal.set(value);
      },
      { threshold: 0.25 },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
      unsubscribe?.();
    };
  }, [reduced, springVal, value]);

  return (
    <span ref={elRef} className={cn("tabular-nums", className)}>
      {`${prefix}${display.toLocaleString("id-ID")}${suffix}`}
    </span>
  );
}

/**
 * 3. BorderTrail (Motion Primitives pattern):
 * Satu jalur aksen ink-teal halus yang bergerak di tepi kontainer aktif via CSS `offset-path`.
 * Dipakai hemat (maks 1 elemen fokus per viewport) dan berhenti otomatis di `prefers-reduced-motion`.
 */
export function BorderTrail({
  className,
  size = 72,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]"
    >
      <div
        className={cn("ebry-border-trail-beam aspect-square rounded-full", className)}
        style={{ width: size }}
      />
    </div>
  );
}

/**
 * 4. SpotlightCard (Motion Primitives pattern):
 * Sorotan radial sangat halus yang mengikuti kursor via CSS custom property (0 React re-render).
 * Hanya aktif pada perangkat pointer presisi (`@media (hover: hover)`).
 */
export function SpotlightCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMouseMove}
      className={cn("ebry-spotlight-surface relative overflow-hidden", className)}
    >
      {children}
    </div>
  );
}

/**
 * 5. TransitionPanel (Motion Primitives + transitions.dev):
 * Pergantian panel tab tajam (<= 180ms) berbasis compositor `opacity + translateY` tanpa bounce.
 */
export function TransitionPanel({
  activeKey,
  children,
  className,
}: {
  activeKey: string;
  children: ReactNode;
  className?: string;
}) {
  const reduced = Boolean(useReducedMotion());

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={activeKey}
        initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduced ? undefined : { opacity: 0, y: -6 }}
        transition={reduced ? { duration: 0 } : { duration: 0.18, ease: "linear" }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * 6. ProgressiveBlurEdge (Motion Primitives pattern):
 * Tepi fade halus untuk marquee/rail horizontal agar konten tidak terpotong kasar.
 */
export function ProgressiveBlurEdge({
  direction,
  className,
}: {
  direction: "left" | "right";
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-y-0 z-10 w-10 sm:w-16",
        direction === "left"
          ? "left-0 bg-gradient-to-r from-background via-background/80 to-transparent"
          : "right-0 bg-gradient-to-l from-background via-background/80 to-transparent",
        className,
      )}
    />
  );
}
