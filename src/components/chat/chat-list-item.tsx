import { Check, CheckCheck, Pin } from "@/components/icons/lucide-compat";

import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { shortChatTime } from "./chat-time";

/**
 * Isi satu baris daftar percakapan 100% bergaya WhatsApp:
 * avatar 48px, nama lawan bicara, subjek ringkas, waktu kanan atas,
 * centang biru/abu status pesan terakhir, ikon pin, serta badge unread hijau WhatsApp.
 */
export function ChatListItemContent({
  title,
  subtitle,
  avatarUrl,
  preview,
  lastMessageAt,
  unread,
  unreadAria,
  previewPrefix,
  pinned = false,
  lastMessageMine = false,
  lastMessageRead = false,
  buyer = false,
}: {
  title: string;
  /** Konteks singkat (mis. subjek produk/jasa di bawah nama toko). */
  subtitle?: string | null;
  avatarUrl?: string | null;
  preview: string | null;
  lastMessageAt: string | null;
  unread: number;
  unreadAria?: string;
  /** Mis. "Anda:" bila pesan terakhir dikirim oleh pengguna sendiri. */
  previewPrefix?: string;
  pinned?: boolean;
  lastMessageMine?: boolean;
  lastMessageRead?: boolean;
  buyer?: boolean;
}) {
  const initial = (title.trim()[0] ?? "?").toUpperCase();
  const hasUnread = unread > 0;
  const img = isRenderableImageUrl(avatarUrl) ? avatarUrl : null;

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--wa-pill-active)] text-base font-semibold text-[var(--wa-pill-active-fg)] ring-1 ring-black/5 dark:ring-white/10"
      >
        {img ? (
          <img
            src={optimizedMediaUrl(img, 96)}
            alt=""
            width={48}
            height={48}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          initial
        )}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className={cn("truncate font-semibold leading-tight text-[var(--wa-in-fg)]", buyer ? "text-sm" : "text-[15.5px]")}>
            {title}
          </p>
          <span
            className={cn(
              "shrink-0 text-[12px] tabular-nums",
              hasUnread ? "font-semibold text-[var(--wa-action)]" : "text-[var(--wa-in-meta)]",
            )}
          >
            {lastMessageAt ? shortChatTime(lastMessageAt) : ""}
          </span>
        </div>

        {subtitle ? (
          <p className="mt-0.5 truncate text-[12px] font-medium text-[var(--wa-in-meta)]">
            {subtitle}
          </p>
        ) : null}

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p
            className={cn(
              "flex min-w-0 flex-1 items-center gap-1 leading-snug",
              buyer ? "text-sm" : "text-[13.5px]",
              hasUnread ? "font-medium text-[var(--wa-in-fg)]" : "text-[var(--wa-in-meta)]",
            )}
          >
            {lastMessageMine && preview ? (
              lastMessageRead ? (
                <CheckCheck
                  className="size-4 shrink-0 text-[var(--wa-tick-read)]"
                  aria-hidden="true"
                />
              ) : (
                <Check className="size-3.5 shrink-0 text-[var(--wa-in-meta)]" aria-hidden="true" />
              )
            ) : null}
            <span className="truncate">
              {!lastMessageMine && previewPrefix && preview ? (
                <span className="font-medium text-[var(--wa-in-meta)]">{previewPrefix} </span>
              ) : null}
              {preview || "Belum ada pesan"}
            </span>
          </p>

          <span className="flex shrink-0 items-center gap-1.5">
            {pinned ? (
              <Pin
                className="size-3.5 rotate-45 text-[var(--wa-in-meta)]"
                aria-label="Percakapan disematkan"
              />
            ) : null}
            {hasUnread ? (
              <span
                aria-label={unreadAria ?? `${unread} pesan belum dibaca`}
                className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--wa-unread)] px-1.5 text-[11px] font-bold text-[var(--wa-unread-fg)] tabular-nums"
              >
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </span>
        </div>
      </div>
    </div>
  );
}
