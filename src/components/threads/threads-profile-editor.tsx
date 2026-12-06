import { useEffect, useId, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Camera, ImagePlus, Trash2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { updateMySocialProfile } from "@/lib/social-threads.functions";
import type { SocialAuthor } from "@/lib/social-threads.shared";
import {
  THREADS_PROFILE_IMAGE_LIMIT,
  THREADS_PROFILE_IMAGE_TYPES,
  threadsProfileImageExtension,
} from "@/lib/threads-profile-media";
import { cn, isRenderableImageUrl } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";

type MediaKind = "avatar" | "banner";
type Selection = { file: File; path: string; uploaded: boolean };

function useImagePreview(selection: Selection | undefined) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  const file = selection?.file;
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview && preview.file === file ? preview.url : undefined;
}

/**
 * Editor profil Teras secara inline (tanpa pop-up/modal) bergaya Teras x iOS frosted glass.
 * Digunakan langsung di halaman Pengaturan saat pengguna memilih "Edit profil".
 */
export function TerasProfileEditorInline({
  creator,
  onCancel,
  onSaved,
}: {
  creator: SocialAuthor;
  onCancel: () => void;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const saveProfile = useServerFn(updateMySocialProfile);
  const prefix = useId();

  const [saving, setSaving] = useState(false);
  const [displayName, setDisplayName] = useState(creator.displayName);
  const [handle, setHandle] = useState(creator.handle);
  const [bio, setBio] = useState(creator.bio);
  const [avatar, setAvatar] = useState<Selection>();
  const [banner, setBanner] = useState<Selection>();
  const [removeBanner, setRemoveBanner] = useState(false);
  const [error, setError] = useState<string>();
  const [fileError, setFileError] = useState<{ kind: MediaKind; message: string }>();

  useEffect(() => {
    setDisplayName(creator.displayName);
    setHandle(creator.handle);
    setBio(creator.bio);
  }, [creator.displayName, creator.handle, creator.bio]);

  const avatarSrc =
    useImagePreview(avatar) ?? (isRenderableImageUrl(creator.avatarUrl) ? creator.avatarUrl : null);
  const bannerSrc =
    useImagePreview(banner) ??
    (!removeBanner && isRenderableImageUrl(creator.bannerUrl) ? creator.bannerUrl : null);

  function pick(kind: MediaKind, file?: File) {
    if (!file) return;
    const ext = threadsProfileImageExtension(file.type);
    if (!ext || !file.size || file.size > THREADS_PROFILE_IMAGE_LIMIT) {
      setFileError({
        kind,
        message: "Pilih gambar JPG, PNG, WEBP, atau AVIF berukuran maksimal 2 MB.",
      });
      return;
    }
    const draft = {
      file,
      path: `${creator.id}/${kind === "banner" ? "banner-" : ""}${crypto.randomUUID()}.${ext}`,
      uploaded: false,
    };
    setFileError(undefined);
    setError(undefined);
    if (kind === "avatar") setAvatar(draft);
    else {
      setBanner(draft);
      setRemoveBanner(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || fileError) return;
    setSaving(true);
    setError(undefined);
    try {
      for (const [draft, setDraft] of [
        [avatar, setAvatar],
        [banner, setBanner],
      ] as const) {
        if (!draft || draft.uploaded) continue;
        const result = await supabase.storage.from("avatars").upload(draft.path, draft.file, {
          contentType: draft.file.type,
          upsert: false,
        });
        if (result.error) throw new Error("Gambar gagal diunggah. Coba lagi.");
        setDraft({ ...draft, uploaded: true });
      }
      const result = await saveProfile({
        data: {
          handle,
          displayName,
          bio,
          ...(avatar ? { avatarPath: avatar.path } : {}),
          ...(banner ? { bannerPath: banner.path } : removeBanner ? { bannerPath: null } : {}),
        },
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      for (const key of [
        "social-bootstrap",
        "threads-bootstrap",
        "my-threads-profile",
        "threads-feed",
        "threads-profile-bookmarks",
        "my-profile",
        "customer-summary",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      void router.invalidate();
      pushSocialToast({
        id: "profile-updated",
        kind: "info",
        message: "Profil Teras diperbarui",
      });
      if (onSaved) onSaved();
      else onCancel();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message === "Gambar gagal diunggah. Coba lagi."
          ? cause.message
          : "Profil belum bisa disimpan. Coba lagi.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-labelledby={`${prefix}-heading`}
      aria-busy={saving}
      className="space-y-5"
    >
      <h2 id={`${prefix}-heading`} className="sr-only">
        Edit Profil Teras
      </h2>

      {/* Kartu media profil: foto & sampul Teras bergaya iOS glass */}
      <fieldset disabled={saving} className="teras-ios-glass-card overflow-hidden p-4 sm:p-5">
        <legend className="sr-only">Foto dan sampul profil Teras</legend>

        <div className="relative pb-9">
          <div className="relative aspect-[3/1] overflow-hidden rounded-2xl border border-border/60 bg-foreground/[0.04] dark:bg-white/[0.05]">
            {bannerSrc ? (
              <img
                src={bannerSrc}
                alt="Pratinjau sampul profil Teras"
                className="size-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex size-full items-center justify-center px-4 text-center text-xs font-medium text-muted-foreground/80">
                Sampul profil opsional
              </div>
            )}

            <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
              <label
                htmlFor={`${prefix}-banner`}
                className="ios-press inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-black/55 px-3 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/75 has-focus-visible:ring-2 has-focus-visible:ring-white"
              >
                <ImagePlus className="size-3.5" aria-hidden="true" />
                <span>{bannerSrc ? "Ganti sampul" : "Tambah sampul"}</span>
                <input
                  id={`${prefix}-banner`}
                  name="banner"
                  type="file"
                  className="sr-only"
                  accept={Object.keys(THREADS_PROFILE_IMAGE_TYPES).join(",")}
                  aria-describedby={`${prefix}-help`}
                  aria-invalid={fileError?.kind === "banner" ? "true" : "false"}
                  onChange={(event) => {
                    pick("banner", event.currentTarget.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
              </label>

              {bannerSrc ? (
                <button
                  type="button"
                  aria-label="Hapus sampul profil"
                  onClick={() => {
                    setBanner(undefined);
                    setRemoveBanner(true);
                    if (fileError?.kind === "banner") setFileError(undefined);
                  }}
                  className="ios-press grid size-9 place-items-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <label
            htmlFor={`${prefix}-avatar`}
            className="ios-press absolute bottom-0 left-3 grid size-[76px] cursor-pointer place-items-center rounded-full border-[3px] border-background bg-surface-selected text-xl font-bold text-foreground shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt=""
                className="size-full rounded-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              creator.displayName.trim()[0]?.toUpperCase()
            )}
            <span className="absolute -bottom-0.5 -right-0.5 grid size-7 place-items-center rounded-full border-2 border-background bg-foreground text-background shadow-xs">
              <Camera className="size-3.5" aria-hidden="true" />
            </span>
            <span className="sr-only">Ganti foto profil Teras</span>
            <input
              id={`${prefix}-avatar`}
              name="avatar"
              type="file"
              className="sr-only"
              accept={Object.keys(THREADS_PROFILE_IMAGE_TYPES).join(",")}
              aria-describedby={`${prefix}-help`}
              aria-invalid={fileError?.kind === "avatar" ? "true" : "false"}
              onChange={(event) => {
                pick("avatar", event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </label>
        </div>

        <p id={`${prefix}-help`} className="mt-1 text-xs text-muted-foreground">
          Format JPG, PNG, WEBP, atau AVIF maksimal 2 MB per gambar.
        </p>

        {fileError ? (
          <p role="alert" className="mt-2 text-xs font-medium text-destructive">
            {fileError.message}
          </p>
        ) : null}
      </fieldset>

      {/* Grup input bergaya iOS Settings inset */}
      <fieldset disabled={saving} className="teras-ios-glass-card overflow-hidden">
        <legend className="sr-only">Identitas publik Teras</legend>

        <div className="divide-y divide-border/55">
          <div className="px-4 py-3.5 sm:px-5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${prefix}-name`}
                className="text-xs font-semibold text-muted-foreground"
              >
                Nama tampilan
              </label>
              <span className="text-[11px] tabular-nums text-muted-foreground/80">
                {displayName.length}/60
              </span>
            </div>
            <input
              id={`${prefix}-name`}
              name="displayName"
              type="text"
              required
              minLength={2}
              maxLength={60}
              autoComplete="name"
              enterKeyHint="next"
              value={displayName}
              onChange={(event) => {
                setDisplayName(event.target.value);
                if (error) setError(undefined);
              }}
              placeholder="Nama yang tampil di profil Teras"
              className="mt-1.5 min-h-11 w-full rounded-xl border border-transparent bg-foreground/[0.035] px-3 text-base font-medium text-foreground transition-colors placeholder:text-muted-foreground/65 focus:border-border focus:bg-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.045] dark:focus:bg-background"
            />
          </div>

          <div className="px-4 py-3.5 sm:px-5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${prefix}-handle`}
                className="text-xs font-semibold text-muted-foreground"
              >
                Username Teras
              </label>
              <span className="text-[11px] tabular-nums text-muted-foreground/80">
                {handle.length}/28
              </span>
            </div>
            <p id={`${prefix}-handle-hint`} className="mt-0.5 text-[11.5px] text-muted-foreground">
              Dipakai pada alamat profil Anda (huruf kecil, angka, garis bawah).
            </p>
            <div className="relative mt-1.5">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-muted-foreground"
              >
                @
              </span>
              <input
                id={`${prefix}-handle`}
                name="handle"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                required
                minLength={3}
                maxLength={28}
                aria-describedby={`${prefix}-handle-hint`}
                value={handle}
                onChange={(event) => {
                  setHandle(event.target.value);
                  if (error) setError(undefined);
                }}
                placeholder="username_anda"
                className="min-h-11 w-full rounded-xl border border-transparent bg-foreground/[0.035] pl-8 pr-3 text-base font-medium text-foreground transition-colors placeholder:text-muted-foreground/65 focus:border-border focus:bg-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.045] dark:focus:bg-background"
              />
            </div>
          </div>

          <div className="px-4 py-3.5 sm:px-5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${prefix}-bio`}
                className="text-xs font-semibold text-muted-foreground"
              >
                Bio singkat
              </label>
              <span className="text-[11px] tabular-nums text-muted-foreground/80">
                {bio.length}/160
              </span>
            </div>
            <textarea
              id={`${prefix}-bio`}
              name="bio"
              rows={3}
              maxLength={160}
              value={bio}
              onChange={(event) => {
                setBio(event.target.value);
                if (error) setError(undefined);
              }}
              placeholder="Ceritakan singkat tentang Anda atau toko Anda di Teras"
              className="mt-1.5 min-h-[84px] w-full resize-y rounded-xl border border-transparent bg-foreground/[0.035] px-3 py-2.5 text-base leading-relaxed text-foreground transition-colors placeholder:text-muted-foreground/65 focus:border-border focus:bg-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.045] dark:focus:bg-background"
            />
          </div>
        </div>
      </fieldset>

      {error ? (
        <p
          role="alert"
          className="rounded-2xl border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm font-medium text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className={cn(
            "ios-press inline-flex min-h-12 items-center justify-center rounded-2xl border border-border/80 bg-card/80 px-5 text-sm font-semibold text-foreground backdrop-blur-md transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={saving}
          className="ios-press inline-flex min-h-12 items-center justify-center rounded-2xl bg-foreground px-6 text-sm font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:bg-white dark:text-black"
        >
          {saving ? "Menyimpan profil..." : "Simpan perubahan"}
        </button>
      </div>
    </form>
  );
}
