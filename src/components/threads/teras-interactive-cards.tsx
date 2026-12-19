import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  MoveHorizontal,
  Ticket,
} from "@/components/icons/lucide-compat";

import type {
  ThreadBeforeAfterPayload,
  ThreadScratchVoucherPayload,
  ThreadSpoilerPayload,
} from "@/lib/social-threads.shared";
import { cn, optimizedMediaUrl } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";

/**
 * 1. Spoiler Tap-to-Reveal Card (teks tersembunyi di balik lapisan frosted glass monokrom).
 */
export function ThreadSpoilerCard({ spoiler }: { spoiler: ThreadSpoilerPayload }) {
  const [revealed, setRevealed] = useState(false);
  const contentId = useId();

  if (!spoiler.text) return null;

  const heading = spoiler.label?.trim() || "Spoiler";

  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-border/75 bg-foreground/[0.025] dark:bg-white/[0.03]">
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3.5 py-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold text-foreground/85">
          {revealed ? (
            <Eye className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <EyeOff className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <span className="truncate">{heading}</span>
        </span>
        <button
          type="button"
          aria-expanded={revealed}
          aria-controls={contentId}
          onClick={() => setRevealed((v) => !v)}
          className="ios-press inline-flex min-h-7 shrink-0 items-center rounded-full border border-border/80 bg-card/85 px-2.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {revealed ? "Sembunyikan" : "Buka spoiler"}
        </button>
      </div>

      <div id={contentId} className="relative px-3.5 py-3">
        <p
          className={cn(
            "whitespace-pre-line break-words text-[14px] leading-relaxed text-foreground transition-[filter,opacity] duration-200 motion-reduce:transition-none",
            !revealed && "pointer-events-none select-none opacity-45 blur-[6px]",
          )}
          aria-hidden={!revealed}
        >
          {spoiler.text}
        </p>

        {!revealed ? (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="ios-press absolute inset-0 flex items-center justify-center bg-background/30 backdrop-blur-[2px] transition-colors hover:bg-background/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="teras-ios-glass-card inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-foreground">
              <Eye className="size-3.5" aria-hidden="true" />
              <span>Ketuk untuk membuka teks</span>
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Pembungkus buram spoiler opsional untuk galeri foto utas (`spoiler.blurMedia === true`).
 */
export function ThreadSpoilerMediaGate({
  enabled,
  label,
  children,
}: {
  enabled: boolean;
  label?: string;
  children: ReactNode;
}) {
  const [revealed, setRevealed] = useState(false);

  if (!enabled) return <>{children}</>;

  return (
    <div className="relative mt-2.5">
      <div
        className={cn(
          "transition-[filter] duration-200 motion-reduce:transition-none",
          !revealed && "pointer-events-none select-none overflow-hidden rounded-2xl blur-xl",
        )}
        aria-hidden={!revealed}
      >
        {children}
      </div>

      {!revealed ? (
        <button
          type="button"
          onClick={() => setRevealed(true)}
          className="ios-press absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-border/70 bg-background/55 px-4 text-center backdrop-blur-md transition-colors hover:bg-background/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-10 place-items-center rounded-full bg-foreground text-background shadow-xs">
            <EyeOff className="size-4" aria-hidden="true" />
          </span>
          <span className="text-xs font-semibold text-foreground">
            {label?.trim() || "Media disembunyikan (Spoiler)"}
          </span>
          <span className="text-[11px] text-muted-foreground">Ketuk untuk melihat foto</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setRevealed(false)}
          className="ios-press mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          <EyeOff className="size-3" aria-hidden="true" />
          <span>Sembunyikan lagi</span>
        </button>
      )}
    </div>
  );
}

/**
 * 2. Scratch-to-Reveal Voucher / Promo Card (kartu gosok iOS monokrom + tombol aksesibel keyboard).
 */
export function ThreadScratchVoucherCard({
  voucher,
}: {
  voucher: ThreadScratchVoucherPayload;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef(false);
  const strokesRef = useRef(0);

  const [scratched, setScratched] = useState(false);
  const [copied, setCopied] = useState(false);

  // Render subtle brushed-matte silver/charcoal foil on mount & resize
  const paintFoil = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || scratched) return;

    const rect = wrap.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width));
    const height = Math.max(68, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const isDark = document.documentElement.classList.contains("dark");

    // Clean monochrome brushed-matte foil (zero neon / AI slop gradients)
    const grad = ctx.createLinearGradient(0, 0, width, height);
    if (isDark) {
      grad.addColorStop(0, "#2b2d30");
      grad.addColorStop(0.5, "#36383c");
      grad.addColorStop(1, "#27292c");
    } else {
      grad.addColorStop(0, "#e5e7eb");
      grad.addColorStop(0.5, "#d4d7dc");
      grad.addColorStop(1, "#e2e4e9");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle hairline diagonal texture
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.045)";
    ctx.lineWidth = 1;
    for (let x = -height; x < width + height; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height, height);
      ctx.stroke();
    }

    // Crisp instructional text on foil
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.82)" : "rgba(24,24,27,0.78)";
    ctx.font = "600 12.5px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Gosok di sini untuk membuka kode", width / 2, height / 2);
  }, [scratched]);

  useEffect(() => {
    paintFoil();
  }, [paintFoil]);

  function scratchAt(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas || scratched) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dpr = canvas.width / rect.width;
    const x = (clientX - rect.left) * dpr;
    const y = (clientY - rect.top) * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(x, y, 22 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    strokesRef.current += 1;
    if (strokesRef.current % 6 === 0) {
      // Sample alpha channel sparsely (every 16th pixel) for zero-lag completion check
      try {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let cleared = 0;
        let total = 0;
        for (let i = 3; i < data.length; i += 64) {
          total += 1;
          if (data[i] < 40) cleared += 1;
        }
        if (total > 0 && cleared / total >= 0.4) {
          setScratched(true);
        }
      } catch {
        if (strokesRef.current >= 18) setScratched(true);
      }
    }
  }

  function handleCopyCode() {
    void navigator.clipboard?.writeText(voucher.code);
    setCopied(true);
    pushSocialToast({
      id: `voucher-copy:${voucher.code}`,
      kind: "copy",
      message: `Kode ${voucher.code} disalin`,
    });
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="teras-ios-glass-card mt-2.5 overflow-hidden p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-foreground dark:bg-white/[0.08]">
            <Ticket className="size-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">{voucher.title}</p>
            {voucher.hint ? (
              <p className="truncate text-[11px] text-muted-foreground">{voucher.hint}</p>
            ) : null}
          </div>
        </div>

        {!scratched ? (
          <button
            type="button"
            onClick={() => setScratched(true)}
            className="ios-press inline-flex min-h-7 shrink-0 items-center rounded-full border border-border/80 bg-background/80 px-2.5 text-[11px] font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Buka langsung
          </button>
        ) : (
          <span className="shrink-0 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[10.5px] font-semibold text-foreground/80 dark:bg-white/[0.08]">
            Terbuka
          </span>
        )}
      </div>

      {/* Area kupon gosok */}
      <div
        ref={wrapRef}
        className="relative mt-2.5 flex min-h-[68px] items-center justify-between gap-3 overflow-hidden rounded-xl border border-dashed border-border/80 bg-background/85 px-3.5 py-3"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Kode promo
          </p>
          <p
            className={cn(
              "mt-0.5 truncate font-mono text-base font-bold tracking-[0.08em] text-foreground",
              !scratched && "select-none",
            )}
          >
            {scratched ? voucher.code : "••••••••"}
          </p>
        </div>

        {scratched ? (
          <button
            type="button"
            onClick={handleCopyCode}
            aria-label={`Salin kode ${voucher.code}`}
            className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-foreground px-3.5 text-xs font-semibold text-background hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copied ? (
              <>
                <Check className="size-3.5" aria-hidden="true" />
                <span>Disalin</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden="true" />
                <span>Salin kode</span>
              </>
            )}
          </button>
        ) : null}

        {!scratched ? (
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            onPointerDown={(e) => {
              drawingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              scratchAt(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return;
              scratchAt(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              drawingRef.current = false;
            }}
            onPointerCancel={() => {
              drawingRef.current = false;
            }}
            className="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing"
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * 3. Before / After Interactive Image Slider (geser halus dengan pointer atau tombol panah keyboard).
 */
export function ThreadBeforeAfterCard({
  beforeAfter,
}: {
  beforeAfter: ThreadBeforeAfterPayload;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(50);
  const draggingRef = useRef(false);

  const beforeLabel = beforeAfter.beforeLabel?.trim() || "Sebelum";
  const afterLabel = beforeAfter.afterLabel?.trim() || "Sesudah";

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.max(4, Math.min(96, pct)));
  }, []);

  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-border/75 bg-surface">
      <div
        ref={containerRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientX(e.clientX);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="relative aspect-[16/10] w-full cursor-ew-resize select-none touch-none overflow-hidden bg-zinc-100 dark:bg-zinc-900"
      >
        {/* Layer bawah: Sesudah */}
        <img
          src={optimizedMediaUrl(beforeAfter.afterUrl, 640)}
          alt={afterLabel}
          loading="lazy"
          draggable={false}
          className="pointer-events-none size-full object-cover"
        />

        {/* Layer atas: Sebelum (diklip oleh posisi slider) */}
        <img
          src={optimizedMediaUrl(beforeAfter.beforeUrl, 640)}
          alt={beforeLabel}
          loading="lazy"
          draggable={false}
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
          className="pointer-events-none absolute inset-0 size-full object-cover"
        />

        {/* Label sudut frosted monokrom */}
        <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
          {beforeLabel}
        </span>
        <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
          {afterLabel}
        </span>

        {/* Garis pembatas vertikal + pegangan slider iOS frosted glass */}
        <div
          style={{ left: `${pos}%` }}
          className="pointer-events-none absolute inset-y-0 -translate-x-1/2"
        >
          <div className="h-full w-[1.5px] bg-white/90 shadow-[0_0_8px_rgb(0_0_0/45%)]" />
        </div>

        <button
          type="button"
          role="slider"
          aria-label={`Geser perbandingan ${beforeLabel} dan ${afterLabel}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pos)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setPos((p) => Math.max(4, p - 6));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setPos((p) => Math.min(96, p + 6));
            } else if (e.key === "Home") {
              e.preventDefault();
              setPos(4);
            } else if (e.key === "End") {
              e.preventDefault();
              setPos(96);
            }
          }}
          style={{ left: `${pos}%` }}
          className="absolute top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/60 text-white shadow-md backdrop-blur-md transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <MoveHorizontal className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
