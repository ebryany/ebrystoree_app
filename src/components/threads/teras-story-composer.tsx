import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlignCenter,
  AlignLeft,
  BarChart3,
  BriefcaseBusiness,
  Check,
  Film,
  Globe,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Ticket,
  Trash2,
  Users,
  X,
} from "@/components/icons/lucide-compat";

import { supabase } from "@/integrations/supabase/client";
import { formatRupiah } from "@/lib/format";
import { searchShareableCatalog } from "@/lib/inquiries.functions";
import {
  createSocialStory,
  prepareStoryVideoUpload,
  uploadStoryImage,
} from "@/lib/social-stories.functions";
import {
  DEFAULT_STORY_TEXT_STYLE,
  STORY_AUDIENCE_OPTIONS,
  STORY_CANVAS_PRESETS,
  STORY_MAX_CAPTION_CHARS,
  STORY_MAX_IMAGE_BYTES,
  STORY_MAX_TEXT_CHARS,
  STORY_MAX_VIDEO_BYTES,
  STORY_MAX_VIDEO_DURATION_SEC,
  getStoryCanvasPreset,
  type StoryAudience,
  type StoryCanvasAlign,
  type StoryCanvasFont,
  type StoryMediaType,
  type StorySticker,
  type StoryTextStyle,
} from "@/lib/social-stories.shared";
import type { AttachedCommerceItem, SocialAuthor } from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl, toSafeUiErrorMessage } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";
import { StoryCanvasTextIcon, StoryStickerIcon, TerasStoryIcon } from "./teras-brand";
import { AuthorAvatar } from "./thread-card";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Gagal membaca berkas gambar."));
    reader.readAsDataURL(file);
  });
}

function probeVideoDurationSec(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 4000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    video.src = objectUrl;
  });
}

export type StoryComposerStickerPanel = "none" | "commerce" | "poll" | "voucher";

export function TerasStoryComposer({
  open,
  onOpenChange,
  me,
  initialMode = "image",
  initialStickerPanel = "none",
  onPublished,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: SocialAuthor | null;
  initialMode?: StoryMediaType;
  initialStickerPanel?: StoryComposerStickerPanel;
  onPublished?: (storyId: string) => void;
}) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const uploadImgFn = useServerFn(uploadStoryImage);
  const prepareVidFn = useServerFn(prepareStoryVideoUpload);
  const createStoryFn = useServerFn(createSocialStory);
  const searchCatalogFn = useServerFn(searchShareableCatalog);

  const [mode, setMode] = useState<StoryMediaType>(initialMode);
  const [caption, setCaption] = useState("");
  const [audience, setAudience] = useState<StoryAudience>("public");
  const [textStyle, setTextStyle] = useState<StoryTextStyle>(DEFAULT_STORY_TEXT_STYLE);

  // Media state (pratinjau lokal memakai Blob URL karena proxy /api/public/social-story default-deny sebelum terbit)
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);
  const [uploadedMime, setUploadedMime] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(15);
  const [uploading, setUploading] = useState(false);

  // Stiker interaktif
  const [stickerPanel, setStickerPanel] = useState<StoryComposerStickerPanel>(initialStickerPanel);
  const [attachedCommerce, setAttachedCommerce] = useState<AttachedCommerceItem | null>(null);
  const [catalogTab, setCatalogTab] = useState<"product" | "service">("product");
  const [catalogQuery, setCatalogQuery] = useState("");

  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);

  const [voucherEnabled, setVoucherEnabled] = useState(false);
  const [voucherTitle, setVoucherTitle] = useState("");
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherHint, setVoucherHint] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const catalogQ = useQuery({
    queryKey: ["story-commerce-picker", catalogQuery.trim()],
    queryFn: () => searchCatalogFn({ data: { q: catalogQuery.trim() } }),
    enabled: open && stickerPanel === "commerce",
    staleTime: 30_000,
  });

  // Sinkronkan native <dialog> Top Layer dengan state open
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (!el.open) {
        el.returnValue = "";
        el.showModal();
      }
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  // Sinkronkan initialMode dan initialStickerPanel ketika composer baru dibuka
  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setStickerPanel(initialStickerPanel);
      setFormError(null);
    }
  }, [open, initialMode, initialStickerPanel]);

  // Pastikan Blob URL selalu dibersihkan saat berubah atau unmount
  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  function clearMedia() {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setLocalPreviewUrl(null);
    setUploadedPath(null);
    setUploadedMime(null);
    setVideoDurationSec(15);
    if (imageInputRef.current) imageInputRef.current.value = "";
    if (videoInputRef.current) videoInputRef.current.value = "";
  }

  function resetDraft() {
    clearMedia();
    setCaption("");
    setAudience("public");
    setTextStyle(DEFAULT_STORY_TEXT_STYLE);
    setStickerPanel("none");
    setAttachedCommerce(null);
    setPollEnabled(false);
    setPollQuestion("");
    setPollOptions(["", ""]);
    setVoucherEnabled(false);
    setVoucherTitle("");
    setVoucherCode("");
    setVoucherHint("");
    setFormError(null);
  }

  function handleModeChange(next: StoryMediaType) {
    if (next === mode) return;
    clearMedia();
    setMode(next);
    setFormError(null);
  }

  async function handleImageSelected(file: File | undefined) {
    if (!file) return;
    setFormError(null);
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
      setFormError("Format foto Story harus JPG, PNG, WEBP, atau AVIF.");
      return;
    }
    if (file.size > STORY_MAX_IMAGE_BYTES) {
      setFormError("Ukuran foto Story maksimal 3 MB.");
      return;
    }

    const preview = URL.createObjectURL(file);
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setLocalPreviewUrl(preview);
    setUploadedPath(null);
    setUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await uploadImgFn({ data: { base64 } });
      if (!res.ok) {
        URL.revokeObjectURL(preview);
        setLocalPreviewUrl(null);
        setFormError(res.error);
        return;
      }
      setUploadedPath(res.mediaPath);
      setUploadedMime(res.mediaMime);
    } catch (err) {
      URL.revokeObjectURL(preview);
      setLocalPreviewUrl(null);
      setFormError(toSafeUiErrorMessage(err, "Gagal mengunggah foto Story."));
    } finally {
      setUploading(false);
    }
  }

  async function handleVideoSelected(file: File | undefined) {
    if (!file) return;
    setFormError(null);
    if (file.type !== "video/mp4" && file.type !== "video/webm") {
      setFormError("Video Story harus berformat MP4 atau WebM.");
      return;
    }
    if (file.size > STORY_MAX_VIDEO_BYTES) {
      setFormError("Ukuran video Story maksimal 15 MB.");
      return;
    }

    const dur = await probeVideoDurationSec(file);
    if (dur !== null && dur > STORY_MAX_VIDEO_DURATION_SEC + 0.6) {
      setFormError(`Durasi video maksimal ${STORY_MAX_VIDEO_DURATION_SEC} detik.`);
      return;
    }

    const preview = URL.createObjectURL(file);
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setLocalPreviewUrl(preview);
    setUploadedPath(null);
    setUploading(true);
    try {
      const prep = await prepareVidFn({
        data: {
          mimeType: file.type as "video/mp4" | "video/webm",
          sizeBytes: file.size,
        },
      });
      if (!prep.ok) {
        URL.revokeObjectURL(preview);
        setLocalPreviewUrl(null);
        setFormError(prep.error);
        return;
      }

      const { error: upErr } = await supabase.storage
        .from(prep.bucket)
        .uploadToSignedUrl(prep.mediaPath, prep.token, file, {
          contentType: prep.mediaMime,
        });
      if (upErr) {
        URL.revokeObjectURL(preview);
        setLocalPreviewUrl(null);
        setFormError("Gagal mengunggah berkas video Story. Coba lagi.");
        return;
      }

      setUploadedPath(prep.mediaPath);
      setUploadedMime(prep.mediaMime);
      setVideoDurationSec(
        dur !== null
          ? Math.min(STORY_MAX_VIDEO_DURATION_SEC, Math.max(3, Math.round(dur)))
          : 15,
      );
    } catch (err) {
      URL.revokeObjectURL(preview);
      setLocalPreviewUrl(null);
      setFormError(toSafeUiErrorMessage(err, "Gagal mengunggah video Story."));
    } finally {
      setUploading(false);
    }
  }

  function buildStickersPayload(): StorySticker[] {
    const out: StorySticker[] = [];
    if (pollEnabled) {
      const q = pollQuestion.trim();
      const opts = pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4);
      if (q.length >= 2 && opts.length >= 2) {
        out.push({ type: "poll", question: q, options: opts });
      }
    }
    if (voucherEnabled) {
      const title = voucherTitle.trim();
      const code = voucherCode.trim().toUpperCase();
      const hint = voucherHint.trim();
      if (title.length >= 2 && code.length >= 2) {
        out.push({ type: "voucher", title, code, ...(hint ? { hint } : {}) });
      }
    }
    return out;
  }

  async function handlePublish() {
    if (submitting || uploading) return;
    setFormError(null);

    const trimmedCaption = caption.trim();
    if (mode === "text" && trimmedCaption.length < 1) {
      setFormError("Tulis teks Story terlebih dahulu.");
      return;
    }
    if ((mode === "image" || mode === "video") && !uploadedPath) {
      setFormError(
        mode === "video"
          ? "Pilih dan unggah video Story terlebih dahulu."
          : "Pilih dan unggah foto Story terlebih dahulu.",
      );
      return;
    }
    if (pollEnabled) {
      const validOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
      if (pollQuestion.trim().length < 2 || validOpts.length < 2) {
        setFormError("Lengkapi pertanyaan dan minimal 2 opsi polling, atau matikan stiker polling.");
        return;
      }
    }
    if (voucherEnabled) {
      if (voucherTitle.trim().length < 2 || voucherCode.trim().length < 2) {
        setFormError("Lengkapi judul dan kode voucher, atau matikan stiker voucher.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await createStoryFn({
        data: {
          storyType: mode,
          mediaPath: mode === "text" ? null : uploadedPath,
          mediaMime: mode === "text" ? null : uploadedMime,
          durationSec: mode === "video" ? videoDurationSec : undefined,
          caption: trimmedCaption,
          textStyle: mode === "text" ? textStyle : null,
          stickers: buildStickersPayload(),
          attachedProductId: attachedCommerce?.kind === "product" ? attachedCommerce.id : null,
          attachedServiceId: attachedCommerce?.kind === "service" ? attachedCommerce.id : null,
          audience: audience === "followers" ? "followers" : "public",
        },
      });

      if (!res.ok) {
        setFormError(res.error);
        return;
      }

      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
      if (me?.id) {
        void queryClient.invalidateQueries({ queryKey: ["creator-stories", me.id] });
      }
      pushSocialToast({
        kind: "post",
        message: "Story Teras diterbitkan dan aktif selama 24 jam",
        actorName: me?.displayName ?? null,
        actorHandle: me?.handle ?? null,
        actorAvatarUrl: me?.avatarUrl ?? null,
      });
      resetDraft();
      onOpenChange(false);
      onPublished?.(res.storyId);
    } catch (err) {
      setFormError(toSafeUiErrorMessage(err, "Story gagal diterbitkan. Coba lagi."));
    } finally {
      setSubmitting(false);
    }
  }

  const activePreset = getStoryCanvasPreset(textStyle.preset);
  const maxChars = mode === "text" ? STORY_MAX_TEXT_CHARS : STORY_MAX_CAPTION_CHARS;
  const activeStickersPreview = buildStickersPayload();
  const canPublish =
    !uploading &&
    !submitting &&
    (mode === "text" ? caption.trim().length > 0 : Boolean(uploadedPath));

  const products = catalogQ.data?.products ?? [];
  const services = catalogQ.data?.services ?? [];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => onOpenChange(false)}
      onClick={(e) => {
        // Safari fallback backdrop click (modern-web-guidance: dialog)
        const el = dialogRef.current;
        if (!el || e.target !== el) return;
        const rect = el.getBoundingClientRect();
        const inside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        if (!inside) el.close();
      }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-[24px] rounded-b-none border-x-0 border-b-0 border-t border-border/80 bg-card p-0 text-foreground shadow-[var(--elev-3)] backdrop:bg-black/65 backdrop:backdrop-blur-[2px] open:flex open:flex-col sm:inset-auto sm:m-auto sm:max-h-[88dvh] sm:w-[min(840px,calc(100vw-2rem))] sm:rounded-2xl sm:border sm:border-border/80"
    >
      {/* Mobile sheet grab handle */}
      <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
        <span className="h-1 w-9 rounded-full bg-border" />
      </div>

      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/80 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-border/80 bg-surface text-primary">
            <TerasStoryIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate font-display text-[15px] font-bold tracking-[-0.02em] text-foreground"
            >
              Buat Story Teras
            </h2>
            <p className="truncate text-[11.5px] text-muted-foreground">
              Tayang 24 jam di beranda dan profil Anda (maks. 10 Story aktif).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Tutup pembuat Story"
          className="ios-press grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground transition-colors hover:bg-surface-selected hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {/* Body 2-kolom desktop, vertikal ringkas mobile */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto overscroll-contain sm:grid-cols-[minmax(250px,300px)_minmax(0,1fr)] sm:overflow-hidden">
        {/* Kolom Kiri: Pratinjau Langsung 9:16 */}
        <div className="flex flex-col items-center justify-center border-b border-border/75 bg-surface/55 p-4 sm:border-b-0 sm:border-r sm:p-5">
          <div
            className={cn(
              "relative aspect-[9/16] w-[200px] overflow-hidden rounded-2xl border border-border/80 shadow-[var(--elev-2)] sm:w-[248px]",
              mode === "text" ? activePreset.bgClass : "bg-[#0F1417]",
            )}
          >
            {/* Segmented progress dummy */}
            <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex gap-1">
              <span className="h-[2.5px] flex-1 rounded-full bg-white/90" />
            </div>

            {/* Header author pratinjau */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-gradient-to-b from-black/55 via-black/20 to-transparent px-3 pb-5 pt-5">
              <AuthorAvatar
                displayName={me?.displayName ?? "Anda"}
                avatarUrl={me?.avatarUrl ?? null}
                size="sm"
              />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-white">
                  {me?.displayName ?? "Akun Anda"}
                </p>
                <p className="truncate text-[10px] text-white/75">Baru saja · 24 jam</p>
              </div>
            </div>

            {/* Stage content */}
            {mode === "text" ? (
              <div
                className={cn(
                  "flex size-full flex-col justify-center px-5 py-14",
                  textStyle.align === "left" ? "items-start text-left" : "items-center text-center",
                )}
              >
                <p
                  className={cn(
                    "whitespace-pre-wrap break-words text-[17px] leading-[1.35]",
                    activePreset.textClass,
                    textStyle.font === "display" && "font-display font-bold tracking-[-0.02em]",
                    textStyle.font === "sans" && "font-sans font-semibold",
                    textStyle.font === "mono" && "font-mono text-[14.5px] font-medium",
                  )}
                >
                  {caption.trim() || "Tulis pembaruan singkat, promo produk, atau kabar hari ini..."}
                </p>
              </div>
            ) : localPreviewUrl ? (
              mode === "video" ? (
                <video
                  src={localPreviewUrl}
                  width={1080}
                  height={1920}
                  muted
                  playsInline
                  controls
                  className="size-full object-cover"
                />
              ) : (
                <img
                  src={localPreviewUrl}
                  alt="Pratinjau foto Story"
                  className="size-full object-cover"
                />
              )
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center text-white/70">
                <span className="grid size-11 place-items-center rounded-2xl border border-white/15 bg-white/10">
                  {mode === "video" ? (
                    <Film className="size-5" aria-hidden="true" />
                  ) : (
                    <ImagePlus className="size-5" aria-hidden="true" />
                  )}
                </span>
                <p className="text-xs font-semibold text-white/90">
                  {mode === "video" ? "Belum ada video" : "Belum ada foto"}
                </p>
                <p className="text-[11px] text-white/65">
                  {mode === "video" ? "MP4/WebM maks. 30 detik & 15 MB" : "JPG/PNG/WEBP maks. 3 MB"}
                </p>
              </div>
            )}

            {/* Overlay pratinjau stiker & caption */}
            <div className="pointer-events-none absolute inset-x-2.5 bottom-3 z-20 flex flex-col gap-2">
              {attachedCommerce ? (
                <div className="flex items-center gap-2 rounded-xl border border-white/20 bg-black/65 px-2.5 py-2 text-white backdrop-blur-md">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/15">
                    <ShoppingBag className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold">{attachedCommerce.name}</p>
                    <p className="text-[10.5px] font-semibold tabular-nums text-emerald-300">
                      {formatRupiah(
                        attachedCommerce.kind === "product"
                          ? (attachedCommerce.discountPrice ?? attachedCommerce.price)
                          : attachedCommerce.price,
                      )}
                    </p>
                  </div>
                </div>
              ) : null}

              {activeStickersPreview.map((st, i) =>
                st.type === "poll" ? (
                  <div
                    key={`poll-${i}`}
                    className="rounded-xl border border-white/20 bg-black/65 p-2.5 text-white backdrop-blur-md"
                  >
                    <p className="text-[11px] font-semibold leading-snug">{st.question}</p>
                    <div className="mt-1.5 space-y-1">
                      {st.options.map((opt, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[10.5px]"
                        >
                          {opt}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : st.type === "voucher" ? (
                  <div
                    key={`voucher-${i}`}
                    className="rounded-xl border border-amber-300/40 bg-black/70 px-2.5 py-2 text-white backdrop-blur-md"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                      {st.title}
                    </p>
                    <p className="mt-0.5 font-mono text-xs font-bold tracking-wider">{st.code}</p>
                  </div>
                ) : null,
              )}

              {mode !== "text" && caption.trim() ? (
                <p className="line-clamp-3 rounded-xl bg-black/55 px-2.5 py-1.5 text-[11px] leading-snug text-white backdrop-blur-sm">
                  {caption.trim()}
                </p>
              ) : null}
            </div>

            {uploading ? (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-black/65 text-white backdrop-blur-[2px]">
                <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                <span className="text-xs font-semibold">Mengunggah media...</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Kolom Kanan: Kontrol Studio */}
        <div className="flex min-h-0 flex-col sm:overflow-y-auto sm:overscroll-contain">
          <div className="space-y-4 p-4 sm:p-5">
            {/* Segmented Mode Picker */}
            <div>
              <span className="mb-1.5 block text-[11.5px] font-semibold text-muted-foreground">
                Format Story
              </span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border/80 bg-surface/65 p-1">
                {(
                  [
                    { id: "image", label: "Foto", Icon: ImagePlus },
                    { id: "video", label: "Video 30d", Icon: Film },
                    { id: "text", label: "Kanvas Teks", Icon: StoryCanvasTextIcon },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleModeChange(id)}
                      className={cn(
                        "ios-press inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "bg-card text-foreground shadow-[var(--elev-1)]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Area Unggah atau Gaya Kanvas */}
            {mode === "image" ? (
              <div className="space-y-2">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => void handleImageSelected(e.target.files?.[0])}
                  className="sr-only"
                  aria-label="Pilih foto Story"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => imageInputRef.current?.click()}
                    className="ios-press inline-flex min-h-10 items-center gap-2 rounded-xl border border-border/80 bg-surface/60 px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <ImagePlus className="size-4 text-primary" aria-hidden="true" />
                    <span>{uploadedPath ? "Ganti foto" : "Pilih foto (maks. 3 MB)"}</span>
                  </button>
                  {uploadedPath ? (
                    <button
                      type="button"
                      onClick={clearMedia}
                      className="ios-press inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border/80 px-3 text-xs font-medium text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Metadata EXIF/lokasi otomatis dihapus di server sebelum tayang.
                </p>
              </div>
            ) : mode === "video" ? (
              <div className="space-y-2">
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={(e) => void handleVideoSelected(e.target.files?.[0])}
                  className="sr-only"
                  aria-label="Pilih video Story"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => videoInputRef.current?.click()}
                    className="ios-press inline-flex min-h-10 items-center gap-2 rounded-xl border border-border/80 bg-surface/60 px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <Film className="size-4 text-primary" aria-hidden="true" />
                    <span>{uploadedPath ? "Ganti video" : "Pilih video MP4/WebM"}</span>
                  </button>
                  {uploadedPath ? (
                    <span className="rounded-lg border border-border/80 bg-surface px-2.5 py-1 text-[11px] font-semibold tabular-nums text-foreground">
                      Durasi {videoDurationSec} dtk
                    </span>
                  ) : null}
                  {uploadedPath ? (
                    <button
                      type="button"
                      onClick={clearMedia}
                      className="ios-press inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border/80 px-3 text-xs font-medium text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Maksimal 30 detik dan 15 MB. Mendukung streaming hemat kuota.
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-border/80 bg-surface/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-muted-foreground">
                    Warna kanvas
                  </span>
                  <div className="flex items-center gap-1.5">
                    {STORY_CANVAS_PRESETS.map((preset) => {
                      const active = textStyle.preset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setTextStyle((s) => ({ ...s, preset: preset.id }))}
                          aria-label={`Tema kanvas ${preset.label}`}
                          title={preset.label}
                          style={{ backgroundColor: preset.swatch }}
                          className={cn(
                            "grid size-7 place-items-center rounded-full border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active ? "border-primary ring-2 ring-primary/40" : "border-border",
                          )}
                        >
                          {active ? (
                            <Check
                              className={cn(
                                "size-3.5",
                                preset.id === "paper" ? "text-[#0F191C]" : "text-white",
                              )}
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "display", label: "Judul" },
                        { id: "sans", label: "Bersih" },
                        { id: "mono", label: "Mono" },
                      ] as ReadonlyArray<{ id: StoryCanvasFont; label: string }>
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTextStyle((s) => ({ ...s, font: f.id }))}
                        className={cn(
                          "rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
                          textStyle.font === f.id
                            ? "bg-primary text-primary-foreground"
                            : "bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "center", label: "Rata tengah", Icon: AlignCenter },
                        { id: "left", label: "Rata kiri", Icon: AlignLeft },
                      ] as ReadonlyArray<{
                        id: StoryCanvasAlign;
                        label: string;
                        Icon: typeof AlignCenter;
                      }>
                    ).map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        aria-label={label}
                        onClick={() => setTextStyle((s) => ({ ...s, align: id }))}
                        className={cn(
                          "grid size-7 place-items-center rounded-lg transition-colors",
                          textStyle.align === id
                            ? "bg-primary text-primary-foreground"
                            : "bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Teks / Keterangan */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                <label htmlFor="story-caption-input" className="font-semibold text-muted-foreground">
                  {mode === "text" ? "Isi Story" : "Keterangan (opsional)"}
                </label>
                <span className="tabular-nums text-muted-foreground">
                  {caption.length}/{maxChars}
                </span>
              </div>
              <textarea
                id="story-caption-input"
                rows={mode === "text" ? 4 : 2}
                maxLength={maxChars}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={
                  mode === "text"
                    ? "Bagikan kabar singkat, stok baru, atau diskon hari ini..."
                    : "Tambahkan keterangan singkat di bagian bawah Story..."
                }
                className="w-full resize-none rounded-xl border border-border/80 bg-surface/40 px-3 py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/30"
              />
            </div>

            {/* Stiker Interaktif */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-muted-foreground">
                <StoryStickerIcon className="size-3.5 text-primary" />
                <span>Stiker Interaktif</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setStickerPanel((p) => (p === "commerce" ? "none" : "commerce"))
                  }
                  className={cn(
                    "ios-press inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
                    attachedCommerce || stickerPanel === "commerce"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/80 bg-card text-foreground hover:bg-surface",
                  )}
                >
                  <ShoppingBag className="size-3.5" aria-hidden="true" />
                  <span>{attachedCommerce ? "Produk terpasang" : "Produk / Jasa"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!pollEnabled) setPollEnabled(true);
                    setStickerPanel((p) => (p === "poll" ? "none" : "poll"));
                  }}
                  className={cn(
                    "ios-press inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
                    pollEnabled || stickerPanel === "poll"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/80 bg-card text-foreground hover:bg-surface",
                  )}
                >
                  <BarChart3 className="size-3.5" aria-hidden="true" />
                  <span>Polling</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!voucherEnabled) setVoucherEnabled(true);
                    setStickerPanel((p) => (p === "voucher" ? "none" : "voucher"));
                  }}
                  className={cn(
                    "ios-press inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
                    voucherEnabled || stickerPanel === "voucher"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/80 bg-card text-foreground hover:bg-surface",
                  )}
                >
                  <Ticket className="size-3.5" aria-hidden="true" />
                  <span>Voucher</span>
                </button>
              </div>

              {/* Chip produk terpasang */}
              {attachedCommerce && stickerPanel !== "commerce" ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-surface/50 px-3 py-2 text-xs">
                  <span className="truncate font-semibold text-foreground">
                    {attachedCommerce.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedCommerce(null)}
                    aria-label="Hapus lampiran produk"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {/* Inline Panel: Katalog Produk & Jasa (tanpa nested modal) */}
              {stickerPanel === "commerce" ? (
                <div className="space-y-2.5 rounded-xl border border-border/80 bg-surface/45 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCatalogTab("product")}
                        className={cn(
                          "rounded-lg px-2.5 py-1 text-[11.5px] font-semibold",
                          catalogTab === "product"
                            ? "bg-primary text-primary-foreground"
                            : "bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Produk ({products.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCatalogTab("service")}
                        className={cn(
                          "rounded-lg px-2.5 py-1 text-[11.5px] font-semibold",
                          catalogTab === "service"
                            ? "bg-primary text-primary-foreground"
                            : "bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Jasa ({services.length})
                      </button>
                    </div>
                    {attachedCommerce ? (
                      <button
                        type="button"
                        onClick={() => setAttachedCommerce(null)}
                        className="text-[11px] font-semibold text-destructive hover:underline"
                      >
                        Lepas lampiran
                      </button>
                    ) : null}
                  </div>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={catalogQuery}
                      onChange={(e) => setCatalogQuery(e.target.value)}
                      placeholder="Cari produk atau jasa..."
                      className="h-9 w-full rounded-lg border border-border/80 bg-card pl-8 pr-3 text-xs text-foreground outline-none focus-visible:border-primary"
                    />
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
                    {catalogQ.isPending ? (
                      <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
                        <Loader2 className="mr-1.5 size-3.5 animate-spin text-primary" />
                        Memuat katalog...
                      </div>
                    ) : catalogTab === "product" ? (
                      products.length === 0 ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                          Produk tidak ditemukan.
                        </p>
                      ) : (
                        products.slice(0, 12).map((p: any) => (
                          <button
                            key={p.productId}
                            type="button"
                            onClick={() => {
                              setAttachedCommerce({
                                kind: "product",
                                id: p.productId,
                                slug: p.slug,
                                name: p.name,
                                price: p.price,
                                discountPrice: p.discountPrice,
                                thumbnailUrl: p.thumbnailUrl,
                                storeId: null,
                                storeName: p.storeName,
                                storeSlug: null,
                              });
                              setStickerPanel("none");
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg border border-border/60 bg-card p-2 text-left transition-colors hover:border-primary/50"
                          >
                            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-surface text-primary">
                              {isRenderableImageUrl(p.thumbnailUrl) ? (
                                <img
                                  src={optimizedMediaUrl(p.thumbnailUrl!, 96)}
                                  alt=""
                                  className="size-full object-cover"
                                />
                              ) : (
                                <Package className="size-3.5" aria-hidden="true" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-foreground">
                                {p.name}
                              </span>
                              <span className="block truncate text-[11px] tabular-nums text-muted-foreground">
                                {formatRupiah(p.discountPrice ?? p.price)}
                              </span>
                            </span>
                          </button>
                        ))
                      )
                    ) : services.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        Jasa tidak ditemukan.
                      </p>
                    ) : (
                      services.slice(0, 12).map((s: any) => (
                        <button
                          key={s.serviceId}
                          type="button"
                          onClick={() => {
                            setAttachedCommerce({
                              kind: "service",
                              id: s.serviceId,
                              name: s.name,
                              price: s.price,
                              durationDays: s.durationDays,
                              revisionLimit: s.revisionLimit,
                              storeId: null,
                              storeName: s.storeName,
                              storeSlug: null,
                            });
                            setStickerPanel("none");
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg border border-border/60 bg-card p-2 text-left transition-colors hover:border-primary/50"
                        >
                          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface text-primary">
                            <BriefcaseBusiness className="size-3.5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold text-foreground">
                              {s.name}
                            </span>
                            <span className="block truncate text-[11px] tabular-nums text-muted-foreground">
                              {formatRupiah(s.price)} · {s.durationDays} hari
                            </span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}

              {/* Inline Panel: Polling */}
              {stickerPanel === "poll" ? (
                <div className="space-y-2 rounded-xl border border-border/80 bg-surface/45 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">Stiker Polling</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPollEnabled(false);
                        setPollQuestion("");
                        setPollOptions(["", ""]);
                        setStickerPanel("none");
                      }}
                      className="text-[11px] font-semibold text-destructive hover:underline"
                    >
                      Hapus polling
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={120}
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="Ajukan pertanyaan singkat..."
                    className="h-9 w-full rounded-lg border border-border/80 bg-card px-2.5 text-xs outline-none focus-visible:border-primary"
                  />
                  <div className="space-y-1.5">
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          maxLength={48}
                          value={opt}
                          onChange={(e) =>
                            setPollOptions((prev) =>
                              prev.map((v, i) => (i === idx ? e.target.value : v)),
                            )
                          }
                          placeholder={`Opsi ${idx + 1}`}
                          className="h-8 flex-1 rounded-lg border border-border/80 bg-card px-2.5 text-xs outline-none focus-visible:border-primary"
                        />
                        {pollOptions.length > 2 ? (
                          <button
                            type="button"
                            aria-label={`Hapus opsi ${idx + 1}`}
                            onClick={() =>
                              setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-card hover:text-destructive"
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {pollOptions.length < 4 ? (
                      <button
                        type="button"
                        onClick={() => setPollOptions((prev) => [...prev, ""])}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:underline"
                      >
                        <Plus className="size-3" aria-hidden="true" />
                        <span>Tambah opsi</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Inline Panel: Voucher */}
              {stickerPanel === "voucher" ? (
                <div className="space-y-2 rounded-xl border border-border/80 bg-surface/45 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">Stiker Voucher</span>
                    <button
                      type="button"
                      onClick={() => {
                        setVoucherEnabled(false);
                        setVoucherTitle("");
                        setVoucherCode("");
                        setVoucherHint("");
                        setStickerPanel("none");
                      }}
                      className="text-[11px] font-semibold text-destructive hover:underline"
                    >
                      Hapus voucher
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={voucherTitle}
                      onChange={(e) => setVoucherTitle(e.target.value)}
                      placeholder="Judul (mis. Diskon 20%)"
                      className="h-9 rounded-lg border border-border/80 bg-card px-2.5 text-xs outline-none focus-visible:border-primary"
                    />
                    <input
                      type="text"
                      maxLength={32}
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                      placeholder="Kode (mis. TERAS20)"
                      className="h-9 rounded-lg border border-border/80 bg-card px-2.5 font-mono text-xs uppercase outline-none focus-visible:border-primary"
                    />
                  </div>
                  <input
                    type="text"
                    maxLength={90}
                    value={voucherHint}
                    onChange={(e) => setVoucherHint(e.target.value)}
                    placeholder="Keterangan singkat (opsional, mis. Berlaku hari ini)"
                    className="h-8 w-full rounded-lg border border-border/80 bg-card px-2.5 text-xs outline-none focus-visible:border-primary"
                  />
                </div>
              ) : null}
            </div>

            {/* Audiens */}
            <div>
              <span className="mb-1.5 block text-[11.5px] font-semibold text-muted-foreground">
                Siapa yang bisa menonton
              </span>
              <div className="grid grid-cols-2 gap-2">
                {STORY_AUDIENCE_OPTIONS.map((opt) => {
                  const active = audience === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAudience(opt.value)}
                      className={cn(
                        "flex items-center gap-2 rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-primary bg-primary/8 text-foreground"
                          : "border-border/80 bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.value === "public" ? (
                        <Globe className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      ) : (
                        <Users className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-foreground">
                          {opt.label}
                        </span>
                        <span className="block truncate text-[10.5px] text-muted-foreground">
                          {opt.value === "public" ? "Semua anggota" : "Khusus pengikut"}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {formError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs font-medium text-destructive"
              >
                {formError}
              </div>
            ) : null}
          </div>

          {/* Sticky Footer */}
          <div className="mt-auto flex shrink-0 items-center justify-end gap-2 border-t border-border/80 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:px-5">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="ios-press inline-flex min-h-10 items-center justify-center rounded-xl border border-border/80 bg-card px-4 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!canPublish}
              onClick={() => void handlePublish()}
              className="ios-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span>Menerbitkan...</span>
                </>
              ) : (
                <span>Terbitkan Story</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
