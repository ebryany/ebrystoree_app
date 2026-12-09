import { useId, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  Clock,
  Loader2,
  MessageSquareText,
  Plus,
  Store,
  Trash2,
  X,
} from "lucide-react";

import {
  deleteMyTerasNote,
  listActiveTerasNotes,
  saveMyTerasNote,
} from "@/lib/social-threads.functions";
import {
  TERAS_NOTE_MAX_CHARS,
  TERAS_NOTE_MOODS,
  formatNoteRemainingTime,
  formatRelativeThreadTime,
  type SocialAuthor,
  type TerasNoteItem,
  type TerasNoteMood,
} from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";
import { SocialVerificationBadge } from "./social-verification-badge";
import { AuthorAvatar } from "./thread-card";

const MOOD_LABEL: Record<TerasNoteMood, string> = Object.fromEntries(
  TERAS_NOTE_MOODS.map((m) => [m.id, m.label]),
) as Record<TerasNoteMood, string>;

/**
 * Strip "Teras Notes 24 Jam" bergaya iOS frosted glass (monokrom bersih, tanpa pop-up):
 * - Slot pertama adalah catatan aktif milik pengguna (ketuk untuk tulis/ubah inline di bawah strip).
 * - Slot berikutnya adalah catatan aktif 24 jam dari akun diikuti & komunitas Teras.
 */
export function TerasNotesStrip({
  me,
  onFollowCreator,
  onReplyToNote,
}: {
  me: SocialAuthor | null;
  onFollowCreator?: (userId: string) => void;
  onReplyToNote?: (note: TerasNoteItem) => void;
}) {
  const queryClient = useQueryClient();
  const fieldId = useId();
  const fetchNotes = useServerFn(listActiveTerasNotes);
  const saveNoteFn = useServerFn(saveMyTerasNote);
  const deleteNoteFn = useServerFn(deleteMyTerasNote);

  const notesQ = useQuery({
    queryKey: ["teras-notes"],
    queryFn: () => fetchNotes(),
    enabled: Boolean(me),
    staleTime: 30_000,
  });

  const myNote = notesQ.data?.myNote ?? null;
  const communityNotes = notesQ.data?.notes ?? [];

  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedNote, setSelectedNote] = useState<TerasNoteItem | null>(null);
  const [draftBody, setDraftBody] = useState("");
  const [draftMood, setDraftMood] = useState<TerasNoteMood | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function openMyEditor() {
    setSelectedNote(null);
    setFormError(null);
    if (!editorOpen) {
      setDraftBody(myNote?.body ?? "");
      setDraftMood(myNote?.mood ?? null);
    }
    setEditorOpen((prev) => !prev);
  }

  function handleSelectCommunityNote(note: TerasNoteItem) {
    setEditorOpen(false);
    setSelectedNote((prev) => (prev?.userId === note.userId ? null : note));
  }

  async function handleSaveNote(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = draftBody.trim();
    if (!cleaned || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const res = await saveNoteFn({
        data: {
          body: cleaned,
          mood: draftMood,
        },
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setEditorOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["teras-notes"] });
      pushSocialToast({
        id: "teras-note-saved",
        kind: "info",
        message: "Catatan 24 jam dibagikan",
      });
    } catch {
      setFormError("Catatan belum bisa disimpan. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteNote() {
    if (deleting) return;
    setDeleting(true);
    setFormError(null);
    try {
      const res = await deleteNoteFn({});
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setDraftBody("");
      setDraftMood(null);
      setEditorOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["teras-notes"] });
      pushSocialToast({
        id: "teras-note-deleted",
        kind: "delete",
        message: "Catatan Teras dihapus",
      });
    } catch {
      setFormError("Catatan gagal dihapus. Coba lagi.");
    } finally {
      setDeleting(false);
    }
  }

  if (!me) return null;

  const showRailFade = communityNotes.length >= 4;

  return (
    <section
      aria-label="Catatan Teras 24 jam"
      className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-0.5 sm:px-4.5">
        <h2 className="font-display text-[13px] font-bold tracking-[-0.01em] text-foreground">
          Catatan 24 Jam
        </h2>
        <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
          {communityNotes.length > 0
            ? `${communityNotes.length + (myNote ? 1 : 0)} aktif`
            : "Status singkat"}
        </span>
      </div>
      <div
        className={cn(
          "flex min-w-0 max-w-full items-start gap-3 overflow-x-auto overscroll-x-contain px-4 pb-3.5 pt-2.5 [scroll-snap-type:inline_proximity] [scrollbar-width:none] sm:px-4.5 [&::-webkit-scrollbar]:hidden",
          showRailFade && "teras-avatar-rail",
        )}
      >
        {/* Slot 1: Catatan pengguna sendiri */}
        <button
          type="button"
          onClick={openMyEditor}
          aria-expanded={editorOpen}
          aria-label={myNote ? "Ubah catatan 24 jam Anda" : "Tulis catatan 24 jam di Teras"}
          className="ios-press group flex w-[84px] shrink-0 snap-start flex-col items-center rounded-2xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="relative mb-1.5 flex min-h-[42px] w-full items-end justify-center">
            <div
              className={cn(
                "teras-note-bubble relative max-w-[84px] px-2.5 py-1.5 text-[11px] leading-[1.25] transition-colors",
                myNote
                  ? "font-medium text-foreground"
                  : "text-muted-foreground group-hover:text-foreground",
                editorOpen && "border-primary/50 ring-1 ring-primary/25",
              )}
            >
              {myNote?.mood ? (
                <span className="mb-0.5 block truncate text-[9.5px] font-semibold uppercase tracking-[0.04em] text-primary">
                  {MOOD_LABEL[myNote.mood]}
                </span>
              ) : null}
              <span className="line-clamp-2 break-words">
                {myNote ? myNote.body : "Catatan..."}
              </span>
            </div>
          </div>

          <div className="relative">
            <span
              className={cn(
                "block rounded-full p-[2px]",
                myNote ? "ring-2 ring-primary/80" : "ring-1 ring-border",
              )}
            >
              <AuthorAvatar
                authorId={me.id}
                displayName={me.displayName}
                avatarUrl={me.avatarUrl}
                size="rail"
              />
            </span>
            {!myNote ? (
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 grid size-5 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-xs transition-opacity group-hover:opacity-90"
              >
                <Plus className="size-3" strokeWidth={2.6} />
              </span>
            ) : null}
          </div>
          <span className="mt-1.5 w-full truncate text-[11.5px] font-semibold text-foreground">
            {myNote ? "Catatan Anda" : "Tambah"}
          </span>
        </button>

        {/* Slot 2..N: Catatan aktif komunitas & akun diikuti */}
        {communityNotes.map((note) => {
          const isSelected = selectedNote?.userId === note.userId;
          const hasTier = Boolean(
            note.author.verificationTier && note.author.verificationTier !== "none",
          );
          return (
            <button
              key={note.userId}
              type="button"
              onClick={() => handleSelectCommunityNote(note)}
              aria-expanded={isSelected}
              aria-label={`Lihat catatan 24 jam dari @${note.author.handle}`}
              className="ios-press group flex w-[84px] shrink-0 snap-start flex-col items-center rounded-2xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="relative mb-1.5 flex min-h-[42px] w-full items-end justify-center">
                <div
                  className={cn(
                    "teras-note-bubble relative max-w-[84px] px-2.5 py-1.5 text-[11px] font-medium leading-[1.25] text-foreground transition-colors",
                    isSelected && "border-primary/50 ring-1 ring-primary/25",
                  )}
                >
                  {note.mood ? (
                    <span className="mb-0.5 block truncate text-[9.5px] font-semibold uppercase tracking-[0.04em] text-primary">
                      {MOOD_LABEL[note.mood]}
                    </span>
                  ) : null}
                  <span className="line-clamp-2 break-words">{note.body}</span>
                </div>
              </div>

              <div className="relative">
                <span
                  className={cn(
                    "block rounded-full p-[2px] transition-shadow",
                    isSelected ? "ring-2 ring-primary" : "ring-2 ring-primary/65",
                  )}
                >
                  <AuthorAvatar
                    authorId={note.author.id}
                    displayName={note.author.displayName}
                    avatarUrl={note.author.avatarUrl}
                    size="rail"
                  />
                </span>
                {hasTier ? (
                  <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-card ring-1 ring-border/70">
                    <SocialVerificationBadge
                      tier={note.author.verificationTier}
                      label={note.author.verificationLabel}
                      size="xs"
                    />
                  </span>
                ) : note.author.verifiedStore ? (
                  <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full bg-card ring-1 ring-border/70">
                    <BadgeCheck className="size-3.5 text-primary" aria-hidden="true" />
                  </span>
                ) : null}
              </div>

              <span className="mt-1.5 w-full truncate text-[11.5px] font-medium text-muted-foreground group-hover:text-foreground">
                {note.author.handle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Komposer Catatan Inline (Tanpa Pop-up) bergaya iOS Frosted Glass */}
      {editorOpen ? (
        <div className="px-4 pb-3.5 sm:px-5">
          <form
            onSubmit={(e) => void handleSaveNote(e)}
            aria-busy={saving || deleting}
            className="teras-ios-glass-card space-y-3 p-3.5 sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={fieldId} className="text-xs font-semibold text-foreground">
                {myNote ? "Perbarui catatan 24 jam" : "Tulis catatan 24 jam"}
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {draftBody.length}/{TERAS_NOTE_MAX_CHARS}
                </span>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  aria-label="Tutup editor catatan"
                  className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <input
              id={fieldId}
              type="text"
              autoFocus
              required
              maxLength={TERAS_NOTE_MAX_CHARS}
              value={draftBody}
              onChange={(e) => {
                setDraftBody(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Mis. Lagi buka 2 slot desain, atau promo voucher hari ini..."
              className="min-h-11 w-full rounded-xl border border-border/75 bg-background/90 px-3.5 text-base font-medium text-foreground placeholder:text-muted-foreground/70 focus:border-foreground/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-[14.5px]"
            />

            <div
              role="group"
              aria-label="Status singkat opsional"
              className="flex flex-wrap items-center gap-1.5"
            >
              {TERAS_NOTE_MOODS.map((m) => {
                const active = draftMood === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraftMood((cur) => (cur === m.id ? null : m.id))}
                    className={cn(
                      "ios-press inline-flex min-h-8 items-center rounded-full border px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border/75 bg-background/70 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {formError ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {formError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
                <Clock className="size-3" aria-hidden="true" />
                {myNote
                  ? `Aktif · ${formatNoteRemainingTime(myNote.expiresAt)}`
                  : "Otomatis terhapus dalam 24 jam"}
              </span>

              <div className="flex items-center gap-2">
                {myNote ? (
                  <button
                    type="button"
                    disabled={saving || deleting}
                    onClick={() => void handleDeleteNote()}
                    className="ios-press inline-flex min-h-9 items-center gap-1 rounded-full border border-destructive/30 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>Hapus</span>
                  </button>
                ) : null}

                <button
                  type="submit"
                  disabled={saving || deleting || draftBody.trim().length === 0}
                  className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-xs font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                  <span>Bagikan</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}

      {/* Kartu Detail Catatan Pengguna Lain (Inline, Tanpa Pop-up) */}
      {selectedNote ? (
        <div className="px-4 pb-3.5 sm:px-5">
          <div className="teras-ios-glass-card space-y-3 p-3.5 sm:p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Link
                  to="/u/$handle"
                  params={{ handle: selectedNote.author.handle }}
                  className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <AuthorAvatar
                    authorId={selectedNote.author.id}
                    displayName={selectedNote.author.displayName}
                    avatarUrl={selectedNote.author.avatarUrl}
                    size="sm"
                  />
                </Link>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      to="/u/$handle"
                      params={{ handle: selectedNote.author.handle }}
                      className="truncate text-[13.5px] font-semibold text-foreground hover:underline"
                    >
                      @{selectedNote.author.handle}
                    </Link>
                    {selectedNote.mood ? (
                      <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[10.5px] font-semibold text-foreground/80 dark:bg-white/[0.08]">
                        {MOOD_LABEL[selectedNote.mood]}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {formatRelativeThreadTime(selectedNote.createdAt)} ·{" "}
                    {formatNoteRemainingTime(selectedNote.expiresAt)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedNote(null)}
                aria-label="Tutup pratinjau catatan"
                className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            <p className="text-[14.5px] font-medium leading-snug text-foreground">
              {selectedNote.body}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              {onReplyToNote ? (
                <button
                  type="button"
                  onClick={() => {
                    onReplyToNote(selectedNote);
                    setSelectedNote(null);
                  }}
                  className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-xs font-semibold text-background hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MessageSquareText className="size-3.5" aria-hidden="true" />
                  <span>Tanggapi di Teras</span>
                </button>
              ) : null}

              {selectedNote.author.verifiedStore ? (
                <Link
                  to="/toko/$slug"
                  params={{ slug: selectedNote.author.verifiedStore.slug }}
                  className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-background/70 px-3 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Store className="size-3.5" aria-hidden="true" />
                  <span>Toko</span>
                </Link>
              ) : null}

              {onFollowCreator && !selectedNote.author.isSelf ? (
                <button
                  type="button"
                  onClick={() => onFollowCreator(selectedNote.author.id)}
                  className="ios-press inline-flex min-h-9 items-center rounded-full border border-border/80 bg-background/70 px-3 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {selectedNote.author.isFollowedByMe ? "Mengikuti" : "Ikuti"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
