import { useEffect, useRef, useState } from "react";
import { MetaSmileyIcon } from "@/components/icons/meta-icons";

import {
  THREAD_REACTIONS,
  formatCompactCount,
  type ThreadReactionKey,
  type ThreadReactionSummary,
} from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";

const REACTION_BY_KEY = Object.fromEntries(THREAD_REACTIONS.map((r) => [r.key, r])) as Record<
  ThreadReactionKey,
  (typeof THREAD_REACTIONS)[number]
>;

/**
 * Multi-Emoji Reaction Wheel bergaya iOS frosted glass:
 * - Ketuk tombol reaksi (atau tahan tombol Suka) untuk memunculkan pil reaksi melayang di atas bar aksi.
 * - Tidak memakai pop-up modal layar penuh; menutup otomatis saat klik di luar atau tekan Escape.
 */
export function ThreadReactionWheelTrigger({
  summary,
  disabled = false,
  onReact,
  externalOpen,
  onExternalOpenChange,
}: {
  summary?: ThreadReactionSummary;
  disabled?: boolean;
  onReact: (reaction: ThreadReactionKey) => void;
  externalOpen?: boolean;
  onExternalOpenChange?: (next: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onExternalOpenChange?.(next);
  };

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const activeKey = summary?.viewerReaction ?? null;
  const activeMeta = activeKey ? REACTION_BY_KEY[activeKey] : null;
  const total = summary?.total ?? 0;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        aria-label={
          activeMeta
            ? `Reaksi Anda: ${activeMeta.label}. Ketuk untuk ubah reaksi`
            : "Pilih reaksi cepat"
        }
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        className={cn(
          "ios-press inline-flex h-8 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:h-9 sm:min-w-9 sm:gap-1 sm:px-2 sm:text-[13px]",
          activeMeta
            ? "border border-[#3B6300]/25 bg-[#EDF8C8] font-semibold text-[#3B6300] dark:border-[#C6F432]/30 dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
            : "text-foreground/75 hover:bg-surface hover:text-foreground",
        )}
      >
        {activeMeta ? (
          <span className="text-[15.5px] leading-none sm:text-[16px]" aria-hidden="true">
            {activeMeta.emoji}
          </span>
        ) : (
          <MetaSmileyIcon
            className="size-[17.5px] shrink-0 sm:size-[19px]"
            aria-hidden="true"
          />
        )}
        {total > 0 ? <span className="tabular-nums">{formatCompactCount(total)}</span> : null}
      </button>

      {open ? (
        <div
          role="toolbar"
          aria-label="Pilih reaksi emoji"
          className="teras-reaction-wheel absolute bottom-full -left-8 z-30 mb-2 flex max-w-[calc(100vw-1.5rem)] items-center gap-0.5 p-1 sm:left-1/2 sm:-translate-x-1/2"
        >
          {THREAD_REACTIONS.map((item) => {
            const selected = activeKey === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-label={item.label}
                aria-pressed={selected}
                title={item.label}
                onClick={() => {
                  onReact(item.key);
                  setOpen(false);
                }}
                className={cn(
                  "ios-press grid size-10 place-items-center rounded-full text-[19px] leading-none transition-transform duration-150 hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                  selected && "bg-[#EDF8C8] ring-1 ring-[#3B6300]/30 dark:bg-[#C6F432]/20 dark:ring-[#C6F432]/40",
                )}
              >
                <span aria-hidden="true">{item.emoji}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Strip pil ringkas untuk reaksi emoji yang sudah masuk pada utas (ketuk langsung untuk toggle 1-tap).
 */
export function ThreadReactionSummaryPills({
  summary,
  readOnly = false,
  onReact,
}: {
  summary?: ThreadReactionSummary;
  readOnly?: boolean;
  onReact: (reaction: ThreadReactionKey) => void;
}) {
  if (!summary || summary.total <= 0) return null;

  const activeEntries = THREAD_REACTIONS.map((r) => ({
    ...r,
    count: summary.counts[r.key] ?? 0,
  }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);

  if (activeEntries.length === 0) return null;

  return (
    <div
      aria-label="Ringkasan reaksi kiriman"
      className="mt-1.5 flex flex-wrap items-center gap-1.5"
    >
      {activeEntries.map((item) => {
        const mine = summary.viewerReaction === item.key;
        return (
          <button
            key={item.key}
            type="button"
            disabled={readOnly}
            aria-pressed={mine}
            aria-label={`${item.label}, ${item.count}`}
            onClick={() => onReact(item.key)}
            className={cn(
              "ios-press inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
              mine
                ? "border-[#3B6300]/25 bg-[#EDF8C8] text-[#3B6300] dark:border-[#C6F432]/30 dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                : "border-border bg-surface/65 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            <span className="text-[13px] leading-none" aria-hidden="true">
              {item.emoji}
            </span>
            <span>{formatCompactCount(item.count)}</span>
          </button>
        );
      })}
    </div>
  );
}
