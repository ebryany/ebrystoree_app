import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Camera, ImagePlus } from "lucide-react";
import { pushSocialToast } from "./social-toast";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { updateMySocialProfile } from "@/lib/social-threads.functions";
import type { SocialAuthor } from "@/lib/social-threads.shared";
import {
  THREADS_PROFILE_IMAGE_LIMIT,
  THREADS_PROFILE_IMAGE_TYPES,
  threadsProfileImageExtension,
} from "@/lib/threads-profile-media";
import { isRenderableImageUrl } from "@/lib/utils";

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

export function ThreadsProfileEditor({
  creator,
  open,
  onOpenChange,
}: {
  creator: SocialAuthor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      {open ? (
        <DialogContent
          className="max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-6"
          onOpenAutoFocus={() => {
            trigger.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            if (trigger.current?.isConnected) {
              trigger.current.focus();
              event.preventDefault();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Edit profil Threads</DialogTitle>
            <DialogDescription>Foto, banner dan bio tampil di profil publikmu.</DialogDescription>
          </DialogHeader>
          <ProfileEditorForm
            creator={creator}
            saving={saving}
            onSaving={setSaving}
            onClose={() => onOpenChange(false)}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function ProfileEditorForm({
  creator,
  saving,
  onSaving,
  onClose,
}: {
  creator: SocialAuthor;
  saving: boolean;
  onSaving: (saving: boolean) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const saveProfile = useServerFn(updateMySocialProfile);
  const prefix = useId();
  const [displayName, setDisplayName] = useState(creator.displayName);
  const [handle, setHandle] = useState(creator.handle);
  const [bio, setBio] = useState(creator.bio);
  const [avatar, setAvatar] = useState<Selection>();
  const [banner, setBanner] = useState<Selection>();
  const [removeBanner, setRemoveBanner] = useState(false);
  const [error, setError] = useState<string>();
  const [fileError, setFileError] = useState<{ kind: MediaKind; message: string }>();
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
    onSaving(true);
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
        "my-threads-profile",
        "threads-feed",
        "threads-profile-bookmarks",
        "my-profile",
        "customer-summary",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      void router.invalidate();
      onClose();
      window.setTimeout(() => {
        pushSocialToast({
          id: "profile-updated",
          kind: "info",
          message: "Profil Teras diperbarui",
        });
      }, 60);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message === "Gambar gagal diunggah. Coba lagi."
          ? cause.message
          : "Profil belum bisa disimpan. Coba lagi.",
      );
    } finally {
      onSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4" aria-busy={saving}>
      <fieldset className="space-y-2" disabled={saving}>
        <legend className="sr-only">Gambar profil</legend>
        <div className="relative pb-8">
          <div className="aspect-[3/1] overflow-hidden rounded-xl border border-border bg-surface-selected">
            {bannerSrc ? (
              <img
                src={bannerSrc}
                alt="Pratinjau banner"
                className="size-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : null}
          </div>
          <label
            htmlFor={`${prefix}-banner`}
            className="absolute right-2 top-2 grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-lg bg-card px-2 text-foreground shadow-sm has-focus-visible:ring-2 peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
          >
            <ImagePlus className="size-5" aria-hidden="true" />
            <span className="sr-only">{bannerSrc ? "Ganti banner" : "Unggah banner"}</span>
            <input
              id={`${prefix}-banner`}
              name="banner"
              type="file"
              className="sr-only"
              accept={Object.keys(THREADS_PROFILE_IMAGE_TYPES).join(",")}
              aria-describedby={`${prefix}-help`}
              aria-invalid={fileError?.kind === "banner" || undefined}
              onChange={(event) => {
                pick("banner", event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </label>
          <label
            htmlFor={`${prefix}-avatar`}
            className="absolute bottom-0 left-3 grid size-20 cursor-pointer place-items-center rounded-full border-4 border-card bg-surface-selected text-xl font-bold text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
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
            <span className="absolute bottom-0 right-0 grid size-8 place-items-center rounded-full bg-primary text-primary-foreground">
              <Camera className="size-4" aria-hidden="true" />
            </span>
            <span className="sr-only">Ganti foto profil</span>
            <input
              id={`${prefix}-avatar`}
              name="avatar"
              type="file"
              className="sr-only"
              accept={Object.keys(THREADS_PROFILE_IMAGE_TYPES).join(",")}
              aria-describedby={`${prefix}-help`}
              aria-invalid={fileError?.kind === "avatar" || undefined}
              onChange={(event) => {
                pick("avatar", event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p id={`${prefix}-help`} className="text-xs text-muted-foreground">
            JPG, PNG, WEBP, atau AVIF. Maksimal 2 MB per gambar.
          </p>
          {bannerSrc ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => {
                setBanner(undefined);
                setRemoveBanner(true);
                if (fileError?.kind === "banner") setFileError(undefined);
              }}
            >
              Hapus banner
            </Button>
          ) : null}
        </div>
        {fileError ? (
          <p role="alert" className="text-sm text-destructive">
            {fileError.message}
          </p>
        ) : null}
      </fieldset>
      <fieldset className="grid gap-3" disabled={saving}>
        <legend className="sr-only">Identitas publik</legend>
        <label className="grid gap-1 text-sm font-medium">
          Nama tampilan
          <Input
            name="displayName"
            required
            minLength={2}
            maxLength={60}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            className="min-h-12 text-base"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Username
          <Input
            name="handle"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            minLength={3}
            maxLength={28}
            value={handle}
            onChange={(event) => setHandle(event.target.value)}
            className="min-h-12 text-base"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Bio
          <textarea
            name="bio"
            rows={2}
            maxLength={160}
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            className="min-h-16 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </fieldset>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={saving} className="min-h-12 w-full">
        {saving ? "Menyimpan profil…" : "Simpan perubahan"}
      </Button>
    </form>
  );
}
