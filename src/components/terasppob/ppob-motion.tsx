import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Copy } from "@/components/icons/lucide-compat";

import { cn } from "@/lib/utils";

/**
 * Rolling numeric counter untuk saldo & total transaksi di TerasPPOB.
 * Terinspirasi dari Motion-Primitives SlidingNumber, SSR-safe, dan otomatis
 * mematikan animasi geser saat `prefers-reduced-motion: reduce`.
 */
export function PpobSlidingRupiah({
  value,
  hidden = false,
  className,
}: {
  value: number;
  hidden?: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const formatted = hidden
    ? "\u2022\u2022\u2022\u2022"
    : Math.max(0, Math.round(value)).toLocaleString("id-ID");

  if (reduced || hidden) {
    return (
      <span
        className={cn("inline-block whitespace-nowrap leading-[1.12] tabular-nums", className)}
        aria-label={hidden ? "Saldo disembunyikan" : `Rp${formatted}`}
      >
        {formatted}
      </span>
    );
  }

  return (
    <span
      className={cn("inline-flex items-baseline whitespace-nowrap leading-[1.12] tabular-nums", className)}
      aria-label={`Rp${formatted}`}
    >
      {formatted.split("").map((ch, idx) => {
        const isDigit = /^[0-9]$/.test(ch);
        if (!isDigit) {
          return (
            <span key={`sep-${idx}`} aria-hidden="true">
              {ch}
            </span>
          );
        }
        return (
          <span
            key={`slot-${idx}`}
            aria-hidden="true"
            className="relative inline-grid place-items-center overflow-y-clip px-[0.02em]"
          >
            {/* Penjaga lebar & tinggi glyph asli agar angka tidak pernah terpotong horizontal/vertikal */}
            <span className="invisible col-start-1 row-start-1 select-none">{ch}</span>
            <AnimatePresence initial={false}>
              <motion.span
                key={`${idx}-${ch}`}
                initial={{ y: "60%", opacity: 0 }}
                animate={{ y: "0%", opacity: 1 }}
                exit={{ y: "-60%", opacity: 0 }}
                transition={{ type: "spring", stiffness: 360, damping: 32, mass: 0.7 }}
                className="col-start-1 row-start-1 inline-block"
              >
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}

/**
 * Transisi layar bertipe spring (terinspirasi Transitions.dev) yang tetap halus
 * dan mematuhi `prefers-reduced-motion` (fade singkat 120ms tanpa geser).
 */
export function PpobSpringStage({
  stageKey,
  direction = "forward",
  children,
  className,
}: {
  stageKey: string;
  direction?: "forward" | "back";
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const offset = reduced ? 0 : direction === "forward" ? 14 : -14;

  return (
    <motion.div
      key={stageKey}
      initial={{ opacity: 0, x: offset }}
      animate={{ opacity: 1, x: 0 }}
      transition={
        reduced
          ? { duration: 0.12, ease: "easeOut" }
          : { type: "spring", stiffness: 380, damping: 34, mass: 0.75 }
      }
      className={cn("w-full min-w-0", className)}
    >
      {children}
    </motion.div>
  );
}

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

let lastCopyAnnouncement = "";

/**
 * Tombol salin aksesibel sesuai standar modern-web-guidance (`copy-button`):
 * - Live region `role="status"` berada DI LUAR `<button>` (bukan di dalam anak tombol)
 * - Gelembung status disembunyikan/ditampilkan via `opacity` (bukan `display: none`)
 * - Tombol tidak pernah di-`disabled` saat umpan balik tampil agar fokus keyboard terjaga
 * - Pengulangan pesan menambah `\u00A0` agar VoiceOver tetap mengumumkan salinan ulang
 */
export function PpobCopyButton({
  value,
  label,
  compact = false,
  className,
}: {
  value: string;
  label: string;
  compact?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    const clean = value.trim();
    if (!clean) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);

    let ok = false;
    try {
      await navigator.clipboard.writeText(clean);
      ok = true;
    } catch {
      ok = legacyCopyText(clean);
    }

    let message = ok ? "Disalin" : "Gagal menyalin";
    if (message === lastCopyAnnouncement) message += "\u00A0";
    lastCopyAnnouncement = message;

    setState(ok ? "copied" : "failed");
    setAnnouncement("");
    window.requestAnimationFrame(() => setAnnouncement(message));

    timerRef.current = window.setTimeout(() => {
      setState("idle");
      setAnnouncement("");
    }, 2000);
  }, [value]);

  const showBubble = state !== "idle" && announcement.length > 0;

  return (
    <span className="relative inline-flex shrink-0 items-center">
      <button
        type="button"
        onClick={() => void handleCopy()}
        data-copied={state === "copied" ? "" : undefined}
        data-failed={state === "failed" ? "" : undefined}
        aria-label={compact ? `Salin ${label}` : undefined}
        className={cn(
          "inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--ppob-line-strong)] bg-[var(--ppob-card)] px-3 text-xs font-semibold text-[var(--ppob-text)] transition-[background-color,border-color,transform] duration-150 hover:border-[var(--ppob-select)]/60 hover:bg-[var(--ppob-hover-strong)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]",
          state === "copied" && "border-[var(--ppob-select)] bg-[var(--ppob-green-tint)] text-[var(--ppob-go-text)]",
          state === "failed" && "border-[var(--ppob-danger)] text-[var(--ppob-danger)]",
          compact && "px-2.5",
          className,
        )}
      >
        {state === "copied" ? (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        {!compact ? <span>{state === "copied" ? "Disalin" : label}</span> : null}
      </button>
      <span
        role="status"
        data-visible={showBubble ? "true" : "false"}
        className={cn(
          "ppob-copy-tip absolute -top-8 right-0 z-20 whitespace-nowrap rounded-lg border px-2 py-0.5 text-[11px] font-semibold shadow-md",
          state === "failed"
            ? "border-[var(--ppob-danger)]/40 bg-[var(--ppob-danger-soft)] text-[var(--ppob-danger)]"
            : "border-[var(--ppob-select)]/35 bg-[var(--ppob-green-tint)] text-[var(--ppob-go-text)]",
        )}
      >
        {announcement}
      </span>
    </span>
  );
}
