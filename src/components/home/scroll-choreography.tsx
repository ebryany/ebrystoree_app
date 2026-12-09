import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";

import { cn } from "@/lib/utils";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

type RevealPhase = "ssr" | "native" | "hidden" | "visible";

const RevealGroupContext = createContext<{
  phase: RevealPhase;
  reduced: boolean;
}>({ phase: "ssr", reduced: false });

function supportsNativeViewTimeline(): boolean {
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return false;
  return CSS.supports("(animation-timeline: view()) and (animation-range: entry)");
}

/**
 * Kontainer scroll-driven modern untuk Landing Page SaaS Ebrystore:
 * - Di SSR: langsung terlihat penuh (tidak pernah menyisakan opacity: 0 di HTML statis).
 * - Di browser modern (Chrome/Edge/Safari/Firefox Baseline 2026): menyerahkan gerak ke
 *   CSS Scroll-Driven Animations (`animation-timeline: view()` + `linear` 1:1 di compositor thread GPU,
 *   tanpa time-based easing dan tanpa listener JS).
 * - Di browser lama: fallback ringan berbasis IntersectionObserver tanpa durasi easing yang lambat.
 */
export function ScrollRevealSection({
  children,
  className,
  amount = 0.1,
  once = true,
}: {
  children: ReactNode;
  className?: string;
  amount?: number;
  once?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = Boolean(useReducedMotion());
  const [phase, setPhase] = useState<RevealPhase>("ssr");

  useIsomorphicLayoutEffect(() => {
    if (reduced || typeof window === "undefined") {
      setPhase("visible");
      return;
    }

    if (supportsNativeViewTimeline()) {
      setPhase("native");
      return;
    }

    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setPhase("visible");
      return;
    }

    const rect = el.getBoundingClientRect();
    const alreadyInView = rect.top < window.innerHeight * 0.92 && rect.bottom > 0;
    if (alreadyInView) {
      setPhase("visible");
      if (once) return;
    } else {
      setPhase("hidden");
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setPhase("visible");
            if (once) observer.disconnect();
          } else if (!once && entry.boundingClientRect.top > window.innerHeight * 0.95) {
            setPhase("hidden");
          }
        }
      },
      { threshold: amount, rootMargin: "0px 0px -24px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [amount, once, reduced]);

  return (
    <RevealGroupContext.Provider value={{ phase, reduced }}>
      <div ref={ref} className={className}>
        {children}
      </div>
    </RevealGroupContext.Provider>
  );
}

/**
 * Reveal judul editorial 1:1 mengikuti scroll (`ebry-scroll-view-reveal` linear)
 * dengan fallback compositor cepat pada browser tanpa `animation-timeline: view()`.
 */
export function ScrollLineMask({
  children,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const { phase, reduced } = useContext(RevealGroupContext);

  if (reduced || phase === "ssr") {
    return <div className={className}>{children}</div>;
  }

  if (phase === "native") {
    return <div className={cn("ebry-scroll-view-reveal", className)}>{children}</div>;
  }

  const isVisible = phase === "visible";

  return (
    <motion.div
      initial={false}
      animate={isVisible ? { y: 0, opacity: 1 } : { y: 14, opacity: 0.05 }}
      transition={{ duration: 0.2, ease: "linear" }}
      className={cn("will-change-[transform,opacity]", className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Garis arsitektur 1px yang menggambar dari kiri ke kanan 1:1 mengikuti scroll (`view()` linear).
 */
export function ScrollHairline({
  className,
}: {
  delay?: number;
  className?: string;
}) {
  const { phase, reduced } = useContext(RevealGroupContext);

  if (reduced || phase === "ssr") {
    return <div aria-hidden="true" className={cn("h-px w-full bg-border", className)} />;
  }

  if (phase === "native") {
    return (
      <div
        aria-hidden="true"
        className={cn("ebry-scroll-hairline-draw h-px w-full bg-border", className)}
      />
    );
  }

  const isVisible = phase === "visible";

  return (
    <motion.div
      aria-hidden="true"
      initial={false}
      animate={{ scaleX: isVisible ? 1 : 0 }}
      transition={{ duration: 0.22, ease: "linear" }}
      style={{ transformOrigin: "left" }}
      className={cn("h-px w-full bg-border will-change-transform", className)}
    />
  );
}

/**
 * Item reveal scroll-driven 1:1 (tanpa time-based stagger/easing yang lambat).
 */
export function ScrollRevealItem({
  children,
  yOffset = 20,
  className,
}: {
  children: ReactNode;
  index?: number;
  stepDelay?: number;
  yOffset?: number;
  className?: string;
}) {
  const { phase, reduced } = useContext(RevealGroupContext);

  if (reduced || phase === "ssr") {
    return <div className={className}>{children}</div>;
  }

  if (phase === "native") {
    return <div className={cn("ebry-scroll-view-reveal", className)}>{children}</div>;
  }

  const isVisible = phase === "visible";

  return (
    <motion.div
      initial={false}
      animate={isVisible ? { opacity: 1, y: 0 } : { opacity: 0.05, y: Math.min(yOffset, 20) }}
      transition={{ duration: 0.2, ease: "linear" }}
      className={cn("will-change-[transform,opacity]", className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Gerak perspektif 3D langsung tersinkron 1:1 ke scrollbar (`useScroll` + `useTransform` langsung,
 * tanpa delay easing / lag spring): setiap piksel scroll langsung membuka sudut 3D bingkai pratinjau.
 */
export function ScrollDepthFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = Boolean(useReducedMotion());
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "center center"],
  });

  const rotateX = useTransform(scrollYProgress, [0, 1], [6, 0]);
  const y = useTransform(scrollYProgress, [0, 1], [28, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.97, 1]);

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div ref={ref} style={{ perspective: 1300 }} className={className}>
      <motion.div
        style={{
          rotateX,
          y,
          scale,
          transformOrigin: "center bottom",
        }}
        className="will-change-transform"
      >
        {children}
      </motion.div>
    </div>
  );
}
