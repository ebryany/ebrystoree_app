import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";

import { cn } from "@/lib/utils";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const SAAS_EASE = [0.16, 1, 0.3, 1] as const;

type RevealPhase = "ssr" | "hidden" | "visible";

const RevealGroupContext = createContext<{
  phase: RevealPhase;
  reduced: boolean;
}>({ phase: "ssr", reduced: false });

/**
 * Kontainer scroll-reveal bergaya SaaS yang aman untuk SSR & hydration:
 * - Di SSR: langsung terlihat penuh (tidak pernah menyisakan opacity: 0 di HTML statis).
 * - Di browser: elemen di bawah lipatan viewport disiapkan di posisi awal, lalu langsung
 *   beranimasi halus dengan kurva eksponensial begitu masuk layar saat pengguna menggulir.
 */
export function ScrollRevealSection({
  children,
  className,
  amount = 0.12,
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
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setPhase("visible");
      return;
    }

    const rect = el.getBoundingClientRect();
    const alreadyInView = rect.top < window.innerHeight * 0.9 && rect.bottom > 0;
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
      { threshold: amount, rootMargin: "0px 0px -40px 0px" },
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
 * Reveal teks editorial dengan clip-mask (judul meluncur naik halus saat di-scroll).
 */
export function ScrollLineMask({
  children,
  delay = 0,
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

  const isVisible = phase === "visible";

  return (
    <div className={cn("overflow-hidden", className)}>
      <motion.div
        initial={false}
        animate={isVisible ? { y: "0%", opacity: 1 } : { y: "105%", opacity: 0.01 }}
        transition={{
          duration: 0.72,
          delay: isVisible ? delay : 0,
          ease: SAAS_EASE,
        }}
        className="will-change-[transform,opacity]"
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Garis tipis arsitektur 1px yang menggambar dirinya dari kiri ke kanan saat di-scroll.
 */
export function ScrollHairline({
  delay = 0.08,
  className,
}: {
  delay?: number;
  className?: string;
}) {
  const { phase, reduced } = useContext(RevealGroupContext);

  if (reduced || phase === "ssr") {
    return <div aria-hidden="true" className={cn("h-px w-full bg-border", className)} />;
  }

  const isVisible = phase === "visible";

  return (
    <motion.div
      aria-hidden="true"
      initial={false}
      animate={{ scaleX: isVisible ? 1 : 0 }}
      transition={{
        duration: 0.85,
        delay: isVisible ? delay : 0,
        ease: SAAS_EASE,
      }}
      style={{ transformOrigin: "left" }}
      className={cn("h-px w-full bg-border will-change-transform", className)}
    />
  );
}

/**
 * Item stagger presisi yang meluncur naik secara bertahap begitu section masuk viewport.
 */
export function ScrollRevealItem({
  children,
  index = 0,
  stepDelay = 0.075,
  yOffset = 34,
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

  const isVisible = phase === "visible";

  return (
    <motion.div
      initial={false}
      animate={isVisible ? { opacity: 1, y: 0 } : { opacity: 0, y: yOffset }}
      transition={{
        duration: 0.66,
        delay: isVisible ? Math.min(index, 8) * stepDelay : 0,
        ease: SAAS_EASE,
      }}
      className={cn("will-change-[transform,opacity]", className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Gerak perspektif 3D langsung tersinkron ke scrollbar (useScroll + useSpring):
 * elemen meluncur naik dan membuka sudut 3D-nya secara halus saat digulir masuk.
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

  const smooth = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 26,
    mass: 0.35,
  });

  const rotateX = useTransform(smooth, [0, 1], [8, 0]);
  const y = useTransform(smooth, [0, 1], [42, 0]);
  const scale = useTransform(smooth, [0, 1], [0.955, 1]);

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
