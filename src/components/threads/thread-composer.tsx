import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaAtSignIcon as AtSign,
  MetaBinocularsIcon as SearchCheck,
  MetaChartBarIcon as BarChart3,
  MetaChatsCircleIcon as MessagesSquare,
  MetaCheckIcon as Check,
  MetaCloseIcon as X,
  MetaEyeSlashIcon as EyeOff,
  MetaGiftIcon as Gift,
  MetaGlobeIcon as Globe,
  MetaImagePlusIcon as ImagePlus,
  MetaPlusIcon as Plus,
  MetaSlidersIcon as SplitSquareHorizontal,
  MetaSpinnerIcon as Loader2,
  MetaTagIcon as Tag,
  MetaTicketIcon as Ticket,
  MetaUsersIcon as Users,
  type MetaIconComponent,
} from "@/components/icons/meta-icons";
import { toast } from "sonner";
import { pushSocialToast } from "./social-toast";
import { TerasProductIcon, TerasReelsIcon } from "./teras-brand";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import {
  createThreadChain,
  prepareReelUpload,
  uploadThreadImage,
} from "@/lib/social-threads.functions";
import {
  REEL_MAX_BYTES,
  TERAS_BOUNTY_CATEGORIES,
  THREAD_MAX_CHAIN,
  THREAD_MAX_CHARS,
  THREAD_MAX_MEDIA,
  type AttachedCommerceItem,
  type SocialAuthor,
  type SocialMediaItem,
  type TerasBountyCategory,
  type ThreadPhotoHotspotInput,
  type ThreadPostItem,
  type ThreadPostKind,
  type ThreadReplyPolicy,
} from "@/lib/social-threads.shared";
import { cn, optimizedMediaUrl } from "@/lib/utils";
import { AuthorAvatar } from "./thread-card";
import { ThreadCommerceCard, ThreadCommercePickerDialog } from "./thread-commerce-card";

type DraftSegment = {
  key: string;
  body: string;
  media: SocialMediaItem[];
  commerce: AttachedCommerceItem | null;
};

function createEmptySegment(): DraftSegment {
  return {
    key:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : String(Math.random()),
    body: "",
    media: [],
    commerce: null,
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.readAsDataURL(file);
  });
}

function probeVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      const dur = Number.isFinite(v.duration)
        ? Math.max(1, Math.min(180, Math.round(v.duration)))
        : null;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    v.src = url;
  });
}

const POLICY_OPTIONS: Array<{
  value: ThreadReplyPolicy;
  label: string;
  shortLabel: string;
  icon: MetaIconComponent;
}> = [
  { value: "everyone", label: "Siapa saja bisa membalas", shortLabel: "Semua orang", icon: Globe },
  {
    value: "followers",
    label: "Hanya pengikut Anda yang bisa membalas",
    shortLabel: "Pengikut",
    icon: Users,
  },
  {
    value: "mentioned",
    label: "Hanya akun yang disebut (@) yang bisa membalas",
    shortLabel: "Yang disebut",
    icon: AtSign,
  },
];

/**
 * Kartu komposer cepat di atas linimasa (sintesis Referensi 2 & 3 dengan style Ebrystore):
 * - Desktop (`md+`): kartu elevated dengan input prompt + tombol Posting + baris chip aksi cepat (Foto, Reels, Produk, Cari Jasa).
 * - Mobile (`< md`): bilah kartu ringkas ramah sentuh dengan akses cepat Posting, Reels, dan Produk.
 */
export function InlineThreadPrompt({
  me,
  onOpenCompose,
  onOpenReel,
  onOpenWithCommerce,
}: {
  me: SocialAuthor | null;
  onOpenCompose: () => void;
  onOpenReel: () => void;
  onOpenWithCommerce: () => void;
}) {
  return (
    <section
      aria-label="Buat kiriman baru"
      className="border-b border-border/75 bg-card px-4 py-3.5 sm:px-5"
    >
      <div className="flex items-start gap-3">
        <span className="pt-0.5">
          <AuthorAvatar
            authorId={me?.id}
            displayName={me?.displayName ?? "Anda"}
            avatarUrl={me?.avatarUrl ?? null}
            size="md"
          />
        </span>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenCompose}
            className="flex min-h-10 w-full items-center rounded-xl px-1 text-left text-[14.5px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="truncate">Apa yang baru? Bagikan karya atau produk...</span>
          </button>

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] sm:gap-1.5 [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={onOpenCompose}
                aria-label="Unggah foto atau tulis utas"
                className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-transparent px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-border/80 hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <ImagePlus active className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                <span>Foto</span>
              </button>
              <button
                type="button"
                onClick={onOpenReel}
                aria-label="Buat Video Reels"
                className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-transparent px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-border/80 hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <TerasReelsIcon active className="size-4 text-[#3B6300] dark:text-[#C6F432]" />
                <span>Reels</span>
              </button>
              <button
                type="button"
                onClick={onOpenWithCommerce}
                aria-label="Posting dengan produk atau penawaran jasa"
                className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-transparent px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-border/80 hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <TerasProductIcon active className="size-4 text-[#3B6300] dark:text-[#C6F432]" />
                <span>Produk &amp; Jasa</span>
              </button>
              <button
                type="button"
                onClick={onOpenCompose}
                aria-label="Buat polling komunitas"
                className="ios-press hidden min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-transparent px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-border/80 hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:inline-flex"
              >
                <BarChart3 active className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                <span>Polling</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenCompose}
              className="ios-press inline-flex h-9 shrink-0 items-center rounded-full bg-[#C6F432] px-4 text-[12.5px] font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Posting
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Full Meta Threads + Reels + Creator Tools compose modal:
 * - Mode Utas (chain up to 5) or Mode Video Reel (direct signed upload MP4/WebM <= 30 MB)
 * - Attach Produk Digital / Jasa Seller
 * - Interactive Poll (2-4 options)
 * - Auto-DM Kata Kunci (otomatis mengirim kartu produk & pesan ke Chat)
 * - Freebie Lead-Magnet Lock (follow creator to unlock free resource link!)
 */
export function ThreadComposerModal({
  open,
  onOpenChange,
  me,
  replyTo = null,
  quotePost = null,
  initialMode = "thread",
  initialOpenCommerce = false,
  initialCommerceItem = null,
  initialBody = "",
  onPublished,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: SocialAuthor | null;
  replyTo?: ThreadPostItem | null;
  quotePost?: ThreadPostItem | null;
  initialMode?: ThreadPostKind;
  initialOpenCommerce?: boolean;
  initialCommerceItem?: AttachedCommerceItem | null;
  initialBody?: string;
  onPublished: (created: ThreadPostItem[]) => void;
}) {
  const navigate = useNavigate();
  const [postKind, setPostKind] = useState<ThreadPostKind>(initialMode);
  const [segments, setSegments] = useState<DraftSegment[]>(() => [createEmptySegment()]);
  const [replyPolicy, setReplyPolicy] = useState<ThreadReplyPolicy>("everyone");
  const [submitting, setSubmitting] = useState(false);
  const [uploadingSegKey, setUploadingSegKey] = useState<string | null>(null);
  const [commercePickerKey, setCommercePickerKey] = useState<string | null>(null);

  // Video Reel state
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  // Interactive creator tools (Poll, Auto-DM, Freebie, Spoiler, Scratch Voucher, Before/After)
  const [pollOpen, setPollOpen] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [autoDmOpen, setAutoDmOpen] = useState(false);
  const [autoDmKeyword, setAutoDmKeyword] = useState("");
  const [autoDmMessage, setAutoDmMessage] = useState("");
  const [freebieOpen, setFreebieOpen] = useState(false);
  const [freebieTitle, setFreebieTitle] = useState("");
  const [freebieUrl, setFreebieUrl] = useState("");
  const [spoilerOpen, setSpoilerOpen] = useState(false);
  const [spoilerLabel, setSpoilerLabel] = useState("");
  const [spoilerText, setSpoilerText] = useState("");
  const [spoilerBlurMedia, setSpoilerBlurMedia] = useState(false);
  const [scratchOpen, setScratchOpen] = useState(false);
  const [scratchTitle, setScratchTitle] = useState("");
  const [scratchCode, setScratchCode] = useState("");
  const [scratchHint, setScratchHint] = useState("");
  const [beforeAfterOpen, setBeforeAfterOpen] = useState(false);
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [afterUrl, setAfterUrl] = useState<string | null>(null);
  const [beforeLabel, setBeforeLabel] = useState("Sebelum");
  const [afterLabel, setAfterLabel] = useState("Sesudah");
  const [uploadingBaSlot, setUploadingBaSlot] = useState<"before" | "after" | null>(null);
  const [hotspotEditorOpen, setHotspotEditorOpen] = useState(false);
  const [photoHotspots, setPhotoHotspots] = useState<
    Array<ThreadPhotoHotspotInput & { itemName: string }>
  >([]);
  const [pendingHotspotCoord, setPendingHotspotCoord] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [bountyOpen, setBountyOpen] = useState(false);
  const [bountyTitle, setBountyTitle] = useState("");
  const [bountyCategory, setBountyCategory] = useState<TerasBountyCategory>("produk");
  const [bountyMin, setBountyMin] = useState("25000");
  const [bountyMax, setBountyMax] = useState("100000");
  const [bountyDeadline, setBountyDeadline] = useState("3");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const baInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadKeyRef = useRef<string | null>(null);
  const activeBaSlotRef = useRef<"before" | "after" | null>(null);

  const publishFn = useServerFn(createThreadChain);
  const uploadImgFn = useServerFn(uploadThreadImage);
  const prepareReelFn = useServerFn(prepareReelUpload);

  useEffect(() => {
    if (open) {
      const fresh = createEmptySegment();
      if (initialBody) fresh.body = initialBody;
      if (initialCommerceItem) fresh.commerce = initialCommerceItem;
      setPostKind(replyTo ? "thread" : initialMode);
      setSegments([fresh]);
      setReplyPolicy("everyone");
      setVideoUrl(null);
      setVideoPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setVideoDurationSec(null);
      setPollOpen(false);
      setPollOptions(["", ""]);
      setAutoDmOpen(false);
      setAutoDmKeyword("");
      setAutoDmMessage("");
      setFreebieOpen(false);
      setFreebieTitle("");
      setFreebieUrl("");
      setSpoilerOpen(false);
      setSpoilerLabel("");
      setSpoilerText("");
      setSpoilerBlurMedia(false);
      setScratchOpen(false);
      setScratchTitle("");
      setScratchCode("");
      setScratchHint("");
      setBeforeAfterOpen(false);
      setBeforeUrl(null);
      setAfterUrl(null);
      setBeforeLabel("Sebelum");
      setAfterLabel("Sesudah");
      setHotspotEditorOpen(false);
      setPhotoHotspots([]);
      setPendingHotspotCoord(null);
      setBountyOpen(false);
      setBountyTitle("");
      setBountyCategory("produk");
      setBountyMin("25000");
      setBountyMax("100000");
      setBountyDeadline("3");
      if (initialOpenCommerce && !initialCommerceItem) {
        setCommercePickerKey(fresh.key);
      }
    }
  }, [
    open,
    initialMode,
    initialOpenCommerce,
    initialCommerceItem,
    initialBody,
    replyTo,
    quotePost?.id,
  ]);

  const cleanPollOptions = pollOpen ? pollOptions.map((o) => o.trim()).filter(Boolean) : [];
  const hasSpoilerReady = Boolean(
    spoilerOpen && (spoilerText.trim().length > 0 || (spoilerBlurMedia && segments[0].media.length > 0)),
  );
  const hasScratchReady = Boolean(
    scratchOpen && scratchTitle.trim().length >= 2 && scratchCode.trim().length >= 2,
  );
  const hasBeforeAfterReady = Boolean(beforeAfterOpen && beforeUrl && afterUrl);
  const parsedBountyMin = Math.round(Number(bountyMin));
  const parsedBountyMax = Math.round(Number(bountyMax));
  const hasBountyReady = Boolean(
    bountyOpen &&
      bountyTitle.trim().length >= 4 &&
      Number.isFinite(parsedBountyMin) &&
      Number.isFinite(parsedBountyMax) &&
      parsedBountyMin >= 5000 &&
      parsedBountyMax >= parsedBountyMin,
  );

  const firstSegHasContent =
    segments[0].body.trim().length > 0 ||
    segments[0].media.length > 0 ||
    Boolean(videoUrl) ||
    cleanPollOptions.length >= 2 ||
    Boolean(freebieOpen && freebieTitle.trim() && freebieUrl.trim()) ||
    hasSpoilerReady ||
    hasScratchReady ||
    hasBeforeAfterReady ||
    hasBountyReady ||
    Boolean(segments[0].commerce) ||
    Boolean(quotePost);

  const canPublish =
    !submitting &&
    !uploadingSegKey &&
    !uploadingVideo &&
    !uploadingBaSlot &&
    (postKind === "reel" ? Boolean(videoUrl) : firstSegHasContent) &&
    segments
      .slice(1)
      .every((s) => s.body.trim().length > 0 || s.media.length > 0 || Boolean(s.commerce));

  async function handleImageSelect(files: FileList | null) {
    const segKey = activeUploadKeyRef.current;
    if (!files || !files.length || !segKey) return;
    const currentSeg = segments.find((s) => s.key === segKey);
    if (!currentSeg) return;
    const remaining = Math.max(0, THREAD_MAX_MEDIA - currentSeg.media.length);
    if (remaining <= 0) {
      toast.info(`Maksimal ${THREAD_MAX_MEDIA} gambar per utas.`);
      return;
    }

    const picked = Array.from(files).slice(0, remaining);
    setUploadingSegKey(segKey);
    try {
      const uploaded: SocialMediaItem[] = [];
      for (const file of picked) {
        if (file.size > 3 * 1024 * 1024) {
          toast.error(`${file.name} melebihi batas 3 MB.`);
          continue;
        }
        const base64 = await fileToBase64(file);
        const res = await uploadImgFn({ data: { base64 } });
        if (!res.ok) {
          toast.error(res.error);
          continue;
        }
        uploaded.push({ url: res.url, alt: file.name.slice(0, 120) });
      }
      if (uploaded.length) {
        setSegments((prev) =>
          prev.map((s) =>
            s.key === segKey
              ? { ...s, media: [...s.media, ...uploaded].slice(0, THREAD_MAX_MEDIA) }
              : s,
          ),
        );
      }
    } catch {
      toast.error("Gagal mengunggah gambar.");
    } finally {
      setUploadingSegKey(null);
      activeUploadKeyRef.current = null;
    }
  }

  async function handleReelVideoSelect(file: File | undefined) {
    if (!file) return;
    if (file.size > REEL_MAX_BYTES) {
      toast.error("Ukuran video Reels maksimal 30 MB.");
      return;
    }
    const mime = (file.type || "").split(";")[0]?.trim().toLowerCase();
    if (mime !== "video/mp4" && mime !== "video/webm") {
      toast.error("Format video Reels harus MP4 atau WebM.");
      return;
    }

    setUploadingVideo(true);
    try {
      const durationSec = await probeVideoDuration(file);
      const prep = await prepareReelFn({
        data: { mimeType: mime, sizeBytes: file.size },
      });
      if (!prep.ok) {
        toast.error(prep.error);
        return;
      }
      const { error: upErr } = await supabase.storage
        .from(prep.bucket)
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: prep.mimeType });
      if (upErr) {
        toast.error("Unggahan video gagal. Coba lagi.");
        return;
      }
      const localPreview = URL.createObjectURL(file);
      setVideoPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return localPreview;
      });
      setVideoUrl(prep.publicUrl);
      setVideoDurationSec(durationSec);
      setPostKind("reel");
      toast.success("Video Reels siap diterbitkan.");
    } catch {
      toast.error("Terjadi kendala saat mengunggah video.");
    } finally {
      setUploadingVideo(false);
    }
  }

  async function handleBeforeAfterFile(file: File | undefined) {
    const slot = activeBaSlotRef.current;
    if (!file || !slot) return;
    if (file.size > 3 * 1024 * 1024) {
      toast.error(`${file.name} melebihi batas 3 MB.`);
      return;
    }
    setUploadingBaSlot(slot);
    try {
      const base64 = await fileToBase64(file);
      const res = await uploadImgFn({ data: { base64 } });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (slot === "before") setBeforeUrl(res.url);
      else setAfterUrl(res.url);
    } catch {
      toast.error("Gagal mengunggah foto perbandingan.");
    } finally {
      setUploadingBaSlot(null);
      activeBaSlotRef.current = null;
    }
  }

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (!canPublish) return;
    if (autoDmOpen && (!autoDmKeyword.trim() || !autoDmMessage.trim())) {
      toast.error("Lengkapi kata kunci dan pesan balasan Auto-DM.");
      return;
    }
    if (freebieOpen && (!freebieTitle.trim() || !/^https?:\/\//i.test(freebieUrl.trim()))) {
      toast.error("Lengkapi judul dan tautan https:// untuk file gratis.");
      return;
    }
    if (spoilerOpen && !spoilerText.trim() && !spoilerBlurMedia) {
      toast.error("Isi teks spoiler atau aktifkan opsi buramkan foto.");
      return;
    }
    if (scratchOpen && (scratchTitle.trim().length < 2 || scratchCode.trim().length < 2)) {
      toast.error("Lengkapi judul dan kode untuk kartu gosok voucher.");
      return;
    }
    if (beforeAfterOpen && (!beforeUrl || !afterUrl)) {
      toast.error("Unggah kedua foto Sebelum dan Sesudah untuk slider perbandingan.");
      return;
    }
    if (bountyOpen && !hasBountyReady) {
      toast.error("Lengkapi judul kebutuhan (min 4 karakter) dan kisaran anggaran minimal Rp 5.000.");
      return;
    }

    const activeHotspots =
      segments[0].media.length > 0 && photoHotspots.length > 0
        ? photoHotspots.slice(0, 4).map(({ x, y, itemKind, itemId, label }) => ({
            x,
            y,
            itemKind,
            itemId,
            ...(label ? { label } : {}),
          }))
        : null;

    const parsedDeadline = Math.round(Number(bountyDeadline));
    const interactivePayload =
      spoilerOpen || scratchOpen || beforeAfterOpen || activeHotspots || bountyOpen
        ? {
            ...(spoilerOpen
              ? {
                  spoiler: {
                    ...(spoilerLabel.trim() ? { label: spoilerLabel.trim() } : {}),
                    ...(spoilerText.trim() ? { text: spoilerText.trim() } : {}),
                    ...(spoilerBlurMedia ? { blurMedia: true } : {}),
                  },
                }
              : {}),
            ...(scratchOpen
              ? {
                  scratchVoucher: {
                    title: scratchTitle.trim(),
                    code: scratchCode.trim(),
                    ...(scratchHint.trim() ? { hint: scratchHint.trim() } : {}),
                  },
                }
              : {}),
            ...(beforeAfterOpen && beforeUrl && afterUrl
              ? {
                  beforeAfter: {
                    beforeUrl,
                    afterUrl,
                    ...(beforeLabel.trim() ? { beforeLabel: beforeLabel.trim() } : {}),
                    ...(afterLabel.trim() ? { afterLabel: afterLabel.trim() } : {}),
                  },
                }
              : {}),
            ...(activeHotspots ? { photoHotspots: activeHotspots } : {}),
            ...(bountyOpen && hasBountyReady
              ? {
                  bounty: {
                    title: bountyTitle.trim(),
                    budgetMin: parsedBountyMin,
                    budgetMax: parsedBountyMax,
                    category: bountyCategory,
                    ...(Number.isFinite(parsedDeadline) && parsedDeadline >= 1 && parsedDeadline <= 90
                      ? { deadlineDays: parsedDeadline }
                      : {}),
                  },
                }
              : {}),
          }
        : null;

    setSubmitting(true);
    try {
      const res = await publishFn({
        data: {
          segments: segments.map((s, idx) => ({
            body: s.body.trim(),
            media: postKind === "reel" && idx === 0 ? [] : s.media,
            postKind: idx === 0 ? postKind : "thread",
            videoUrl: idx === 0 && postKind === "reel" ? videoUrl : null,
            videoDurationSec: idx === 0 && postKind === "reel" ? videoDurationSec : null,
            attachedProductId: s.commerce?.kind === "product" ? s.commerce.id : null,
            attachedServiceId: s.commerce?.kind === "service" ? s.commerce.id : null,
            pollOptions: idx === 0 && cleanPollOptions.length >= 2 ? cleanPollOptions : null,
            pollDurationHours: 24,
            autoDmKeyword: idx === 0 && autoDmOpen ? autoDmKeyword.trim() : null,
            autoDmMessage: idx === 0 && autoDmOpen ? autoDmMessage.trim() : null,
            freebieTitle: idx === 0 && freebieOpen ? freebieTitle.trim() : null,
            freebieUrl: idx === 0 && freebieOpen ? freebieUrl.trim() : null,
            freebieRequiresFollow: true,
            interactive: idx === 0 ? interactivePayload : null,
          })),
          parentId: replyTo ? replyTo.targetPostId : null,
          quotePostId: quotePost ? quotePost.targetPostId : null,
          replyPolicy,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      onPublished(res.posts);
      onOpenChange(false);

      // Tampilkan snackbar sosial setelah dialog komposer tertutup agar tidak tertahan modal-guard
      window.setTimeout(() => {
        if (res.autoDmTriggered) {
          const { inquiryId, keyword, storeName } = res.autoDmTriggered;
          pushSocialToast({
            id: `autodm:${inquiryId}`,
            kind: "reply",
            message: `Auto-DM "${keyword}" dari ${storeName} terkirim`,
            duration: 6000,
            action: {
              label: "Buka Chat",
              to: "/dashboard/chat/$id",
              params: { id: inquiryId },
            },
          });
        } else {
          const createdId = res.posts[0]?.id;
          pushSocialToast({
            id: createdId ? `published:${createdId}` : undefined,
            kind: replyTo ? "reply" : "post",
            message: replyTo
              ? "Balasan diterbitkan"
              : postKind === "reel"
                ? "Video Reels diterbitkan"
                : segments.length > 1
                  ? `${segments.length} utas berantai diterbitkan`
                  : "Kiriman diterbitkan",
            ...(createdId && !replyTo
              ? {
                  action: {
                    label: "Lihat",
                    to: "/dashboard/thread/$id",
                    params: { id: createdId },
                  },
                }
              : {}),
          });
        }
      }, 60);
    } catch {
      toast.error("Terjadi kendala saat menerbitkan kiriman.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      void handleSubmit();
    }
  }

  const activePolicy = POLICY_OPTIONS.find((p) => p.value === replyPolicy) ?? POLICY_OPTIONS[0];
  const modalTitle = replyTo
    ? `Balas @${replyTo.author.handle}`
    : quotePost
      ? "Kutip utas"
      : postKind === "reel"
        ? "Reels baru"
        : "Utas baru";

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="bottom-0 left-0 right-0 top-auto flex h-[88dvh] max-h-[88dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-[24px] rounded-b-none border-x-0 border-b-0 border-t border-border/80 bg-card p-0 text-foreground shadow-[var(--elev-3)] [&>button]:hidden sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:h-auto sm:max-h-[86dvh] sm:max-w-[580px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-border/80">
          {/* Mobile sheet grabber */}
          <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-border" />
          </div>

          <DialogHeader className="shrink-0 space-y-0 border-b border-border/75 bg-card px-4 py-3 sm:px-5">
            <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="ios-press inline-flex h-8 w-fit items-center rounded-lg px-2 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Batal
              </button>

              <DialogTitle className="truncate text-center font-display text-[15px] font-bold tracking-[-0.02em] text-foreground">
                {modalTitle}
              </DialogTitle>

              <div className="flex justify-end">
                {!replyTo && !quotePost ? (
                  <div
                    role="group"
                    aria-label="Mode kiriman"
                    className="inline-flex items-center rounded-lg border border-border/80 bg-surface p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={postKind === "thread"}
                      onClick={() => setPostKind("thread")}
                      className={cn(
                        "h-7 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        postKind === "thread"
                          ? "bg-[#0A0A0B] text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Utas
                    </button>
                    <button
                      type="button"
                      aria-pressed={postKind === "reel"}
                      onClick={() => {
                        setPostKind("reel");
                        setSegments((prev) => [prev[0]]);
                      }}
                      className={cn(
                        "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        postKind === "reel"
                          ? "bg-[#0A0A0B] text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <TerasReelsIcon className="size-3" />
                      <span>Reels</span>
                    </button>
                  </div>
                ) : (
                  <span className="w-[72px]" aria-hidden="true" />
                )}
              </div>
            </div>
            <DialogDescription className="sr-only">
              Tulis kiriman atau unggah video Reels, tambahkan polling, balasan otomatis Chat, tautan
              bonus gratis, atau lampirkan produk digital dan jasa Ebrystore.
            </DialogDescription>
          </DialogHeader>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleImageSelect(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm"
            className="hidden"
            onChange={(e) => {
              void handleReelVideoSelect(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-1 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-5 sm:py-4">
              {/* Parent preview when replying */}
              {replyTo ? (
                <div className="grid grid-cols-[36px_minmax(0,1fr)] gap-2.5 pb-2.5 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-3">
                  <div className="flex flex-col items-center">
                    <AuthorAvatar
                      displayName={replyTo.author.displayName}
                      avatarUrl={replyTo.author.avatarUrl}
                      size="md"
                    />
                    <span
                      className="mt-1.5 min-h-5 w-[1.5px] flex-1 rounded-full bg-border/65"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="min-w-0 pb-1.5">
                    <p className="text-[14.5px] font-semibold text-foreground">
                      {replyTo.author.handle}
                    </p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-[14.5px] leading-[1.42] text-foreground/85">
                      {replyTo.body}
                    </p>
                  </div>
                </div>
              ) : null}

              {/* Segments */}
              {segments.map((seg, idx) => {
                const isLast = idx === segments.length - 1;
                const showRail =
                  postKind === "thread" && (!isLast || segments.length < THREAD_MAX_CHAIN);
                const remaining = THREAD_MAX_CHARS - seg.body.length;

                return (
                  <div
                    key={seg.key}
                    className="grid grid-cols-[36px_minmax(0,1fr)] gap-2.5 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-3"
                  >
                    <div className="flex flex-col items-center">
                      <AuthorAvatar
                        displayName={me?.displayName ?? "Anda"}
                        avatarUrl={me?.avatarUrl ?? null}
                        size="md"
                      />
                      {showRail ? (
                        <span
                          className="mt-1.5 min-h-5 w-[1.5px] flex-1 rounded-full bg-border/65"
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>

                    <div className="min-w-0 pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14.5px] font-semibold leading-snug tracking-[-0.012em] text-foreground">
                          {me?.handle ?? "anda"}
                        </span>
                        <div className="flex items-center gap-2">
                          {seg.body.length > 0 ? (
                            <span
                              className={cn(
                                "font-mono text-[11.5px] tabular-nums",
                                remaining < 40
                                  ? "font-semibold text-destructive"
                                  : "text-muted-foreground/75",
                              )}
                            >
                              {remaining}
                            </span>
                          ) : null}
                          {segments.length > 1 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSegments((prev) => prev.filter((item) => item.key !== seg.key))
                              }
                              aria-label={`Hapus segmen utas ${idx + 1}`}
                              className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <textarea
                        autoFocus={idx === segments.length - 1}
                        value={seg.body}
                        maxLength={THREAD_MAX_CHARS}
                        onKeyDown={handleKeyDown}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSegments((prev) =>
                            prev.map((item) =>
                              item.key === seg.key ? { ...item, body: val } : item,
                            ),
                          );
                        }}
                        placeholder={
                          replyTo
                            ? replyTo.autoDm
                              ? `Ketik "${replyTo.autoDm.keyword}" atau balas @${replyTo.author.handle}...`
                              : `Balas @${replyTo.author.handle}...`
                            : postKind === "reel"
                              ? "Tulis keterangan Reels..."
                              : idx === 0
                                ? "Apa yang baru?"
                                : "Tulis lanjutan..."
                        }
                        aria-label={`Isi kiriman ${idx + 1}`}
                        className="threads-textarea mt-0.5 resize-none bg-transparent text-[15px] leading-[1.45] text-foreground outline-none placeholder:text-muted-foreground/70"
                      />

                      {/* Reels Video Uploader / Preview */}
                      {idx === 0 && postKind === "reel" ? (
                        <div className="mt-2">
                          {videoUrl ? (
                            <div className="relative max-w-[260px] overflow-hidden rounded-2xl border border-border/60 bg-black">
                              <video
                                src={videoPreviewUrl || videoUrl}
                                controls
                                playsInline
                                muted
                                className="max-h-72 w-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setVideoUrl(null);
                                  setVideoPreviewUrl((prev) => {
                                    if (prev) URL.revokeObjectURL(prev);
                                    return null;
                                  });
                                  setVideoDurationSec(null);
                                }}
                                aria-label="Hapus video Reels"
                                className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-black/75 text-white hover:bg-black"
                              >
                                <X className="size-4" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={uploadingVideo}
                              onClick={() => videoInputRef.current?.click()}
                              className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/85 bg-surface/55 px-4 py-6 text-center transition-colors hover:border-primary/45 hover:bg-surface disabled:opacity-60"
                            >
                              {uploadingVideo ? (
                                <>
                                  <Loader2
                                    className="size-5 animate-spin text-foreground"
                                    aria-hidden="true"
                                  />
                                  <span className="text-xs font-semibold text-foreground">
                                    Mengunggah video Reels...
                                  </span>
                                </>
                              ) : (
                                <>
                                  <TerasReelsIcon className="size-5 text-foreground/75" />
                                  <span className="text-[13px] font-semibold text-foreground">
                                    Pilih video pendek (MP4 / WebM)
                                  </span>
                                  <span className="text-[11.5px] text-muted-foreground">
                                    Maksimal 30 MB · ideal vertikal 9:16
                                  </span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      ) : null}

                      {/* Image previews */}
                      {postKind === "thread" && seg.media.length > 0 ? (
                        <div className="mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                          {seg.media.map((m, mIdx) => (
                            <div
                              key={`${m.url}-${mIdx}`}
                              className="relative size-28 shrink-0 overflow-hidden rounded-xl border border-border/55 bg-zinc-100 dark:bg-zinc-900"
                            >
                              <img
                                src={optimizedMediaUrl(m.url, 360)}
                                alt={m.alt || "Pratinjau gambar"}
                                className="size-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setSegments((prev) =>
                                    prev.map((item) =>
                                      item.key === seg.key
                                        ? {
                                            ...item,
                                            media: item.media.filter((_, i) => i !== mIdx),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                aria-label="Hapus gambar"
                                className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-black/70 text-white hover:bg-black"
                              >
                                <X className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Attached commerce preview */}
                      {seg.commerce ? (
                        <div className="mt-2.5">
                          <ThreadCommerceCard
                            item={seg.commerce}
                            compact
                            onRemove={() =>
                              setSegments((prev) =>
                                prev.map((item) =>
                                  item.key === seg.key ? { ...item, commerce: null } : item,
                                ),
                              )
                            }
                          />
                        </div>
                      ) : null}

                      {/* Interactive Poll Builder (monochrome editorial panel) */}
                      {idx === 0 && pollOpen ? (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <BarChart3
                                className="size-3.5 text-muted-foreground"
                                aria-hidden="true"
                              />
                              Polling 24 jam
                            </span>
                            <button
                              type="button"
                              onClick={() => setPollOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>
                          {pollOptions.map((opt, oIdx) => (
                            <div key={oIdx} className="flex items-center gap-1.5">
                              <input
                                type="text"
                                maxLength={60}
                                value={opt}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setPollOptions((prev) =>
                                    prev.map((x, i) => (i === oIdx ? v : x)),
                                  );
                                }}
                                placeholder={`Pilihan ${oIdx + 1}`}
                                className="h-9 flex-1 rounded-lg border border-border/80 bg-card px-3 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                              />
                              {pollOptions.length > 2 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPollOptions((prev) => prev.filter((_, i) => i !== oIdx))
                                  }
                                  aria-label={`Hapus pilihan ${oIdx + 1}`}
                                  className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06]"
                                >
                                  <X className="size-3.5" />
                                </button>
                              ) : null}
                            </div>
                          ))}
                          {pollOptions.length < 4 ? (
                            <button
                              type="button"
                              onClick={() => setPollOptions((prev) => [...prev, ""])}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-foreground/80 hover:text-foreground"
                            >
                              <Plus className="size-3.5" aria-hidden="true" />
                              Tambah pilihan
                            </button>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Auto-DM Keyword Trigger Builder (clean monochrome panel, zero emerald/Zap) */}
                      {idx === 0 && !replyTo && autoDmOpen ? (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <MessagesSquare
                                className="size-3.5 text-muted-foreground"
                                aria-hidden="true"
                              />
                              Balasan otomatis Chat
                            </span>
                            <button
                              type="button"
                              onClick={() => setAutoDmOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>
                          <input
                            type="text"
                            maxLength={32}
                            value={autoDmKeyword}
                            onChange={(e) => setAutoDmKeyword(e.target.value)}
                            placeholder="Kata kunci pemicu, mis. MAU atau TEMPLATE"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 font-mono text-xs uppercase text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={autoDmMessage}
                            onChange={(e) => setAutoDmMessage(e.target.value)}
                            placeholder="Pesan otomatis ke Chat saat ada yang membalas kata kunci..."
                            className="w-full resize-none rounded-lg border border-border/80 bg-card px-3 py-2 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                        </div>
                      ) : null}

                      {/* Freebie Lead Magnet Lock Builder (clean monochrome panel) */}
                      {idx === 0 && !replyTo && freebieOpen ? (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <Gift className="size-3.5 text-muted-foreground" aria-hidden="true" />
                              Tautan bonus gratis (khusus pengikut)
                            </span>
                            <button
                              type="button"
                              onClick={() => setFreebieOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>
                          <input
                            type="text"
                            maxLength={120}
                            value={freebieTitle}
                            onChange={(e) => setFreebieTitle(e.target.value)}
                            placeholder="Judul bonus, mis. Template Notion Keuangan"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                          <input
                            type="url"
                            maxLength={500}
                            value={freebieUrl}
                            onChange={(e) => setFreebieUrl(e.target.value)}
                            placeholder="https://... (tautan file atau halaman bonus)"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 font-mono text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                        </div>
                      ) : null}

                      {/* Spoiler Tap-to-Reveal Builder */}
                      {idx === 0 && !replyTo && spoilerOpen ? (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <EyeOff className="size-3.5 text-muted-foreground" aria-hidden="true" />
                              Spoiler (ketuk untuk membuka)
                            </span>
                            <button
                              type="button"
                              onClick={() => setSpoilerOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>
                          <input
                            type="text"
                            maxLength={60}
                            value={spoilerLabel}
                            onChange={(e) => setSpoilerLabel(e.target.value)}
                            placeholder="Label opsional, mis. Bocoran hasil atau Jawaban kuis"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                          <textarea
                            rows={2}
                            maxLength={320}
                            value={spoilerText}
                            onChange={(e) => setSpoilerText(e.target.value)}
                            placeholder="Teks tersembunyi yang baru tampil setelah diketuk pembaca..."
                            className="w-full resize-none rounded-lg border border-border/80 bg-card px-3 py-2 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                            <input
                              type="checkbox"
                              checked={spoilerBlurMedia}
                              onChange={(e) => setSpoilerBlurMedia(e.target.checked)}
                              className="size-4 rounded border-border accent-foreground"
                            />
                            <span>Buramkan juga foto lampiran hingga diketuk</span>
                          </label>
                        </div>
                      ) : null}

                      {/* Scratch-to-Reveal Voucher / Promo Builder */}
                      {idx === 0 && !replyTo && scratchOpen ? (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <Ticket className="size-3.5 text-muted-foreground" aria-hidden="true" />
                              Kartu gosok voucher / promo
                            </span>
                            <button
                              type="button"
                              onClick={() => setScratchOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>
                          <input
                            type="text"
                            maxLength={60}
                            value={scratchTitle}
                            onChange={(e) => setScratchTitle(e.target.value)}
                            placeholder="Judul promo, mis. Diskon 20% Template Presentasi"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                          <input
                            type="text"
                            maxLength={36}
                            value={scratchCode}
                            onChange={(e) => setScratchCode(e.target.value)}
                            placeholder="Kode voucher / kejutan, mis. TERAS20"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 font-mono text-xs uppercase text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                          <input
                            type="text"
                            maxLength={100}
                            value={scratchHint}
                            onChange={(e) => setScratchHint(e.target.value)}
                            placeholder="Catatan singkat opsional, mis. Berlaku sampai akhir pekan"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 text-xs text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                          />
                        </div>
                      ) : null}

                      {/* Before / After Interactive Slider Builder */}
                      {idx === 0 && !replyTo && beforeAfterOpen ? (
                        <div className="mt-2.5 space-y-2.5 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <SplitSquareHorizontal
                                className="size-3.5 text-muted-foreground"
                                aria-hidden="true"
                              />
                              Slider Sebelum / Sesudah
                            </span>
                            <button
                              type="button"
                              onClick={() => setBeforeAfterOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            {(["before", "after"] as const).map((slot) => {
                              const url = slot === "before" ? beforeUrl : afterUrl;
                              const lbl = slot === "before" ? beforeLabel : afterLabel;
                              const setLbl = slot === "before" ? setBeforeLabel : setAfterLabel;
                              const isUp = uploadingBaSlot === slot;
                              return (
                                <div key={slot} className="space-y-1.5">
                                  <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-dashed border-border/80 bg-card">
                                    {url ? (
                                      <>
                                        <img
                                          src={optimizedMediaUrl(url, 360)}
                                          alt={lbl}
                                          className="size-full object-cover"
                                        />
                                        <button
                                          type="button"
                                          aria-label={`Hapus foto ${lbl}`}
                                          onClick={() =>
                                            slot === "before" ? setBeforeUrl(null) : setAfterUrl(null)
                                          }
                                          className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-black/70 text-white hover:bg-black"
                                        >
                                          <X className="size-3.5" aria-hidden="true" />
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={Boolean(uploadingBaSlot)}
                                        onClick={() => {
                                          activeBaSlotRef.current = slot;
                                          baInputRef.current?.click();
                                        }}
                                        className="flex size-full flex-col items-center justify-center gap-1 px-2 text-center text-[11px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                                      >
                                        {isUp ? (
                                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                        ) : (
                                          <ImagePlus className="size-4" aria-hidden="true" />
                                        )}
                                        <span>
                                          {slot === "before" ? "Foto Sebelum" : "Foto Sesudah"}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                  <input
                                    type="text"
                                    maxLength={24}
                                    value={lbl}
                                    onChange={(e) => setLbl(e.target.value)}
                                    placeholder={slot === "before" ? "Sebelum" : "Sesudah"}
                                    aria-label={
                                      slot === "before"
                                        ? "Label foto sebelum"
                                        : "Label foto sesudah"
                                    }
                                    className="h-8 w-full rounded-lg border border-border/80 bg-card px-2.5 text-[11.5px] text-foreground outline-none focus-visible:border-primary"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      {/* Photo Hotspot Product Tagging Builder (ala Xiaohongshu) */}
                      {idx === 0 && !replyTo && hotspotEditorOpen && seg.media.length > 0 ? (
                        <div className="mt-2.5 space-y-2.5 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <Tag className="size-3.5 text-muted-foreground" aria-hidden="true" />
                              Titik produk di foto ({photoHotspots.length}/4)
                            </span>
                            <button
                              type="button"
                              onClick={() => setHotspotEditorOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Selesai
                            </button>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            Ketuk titik mana saja pada foto di bawah untuk menautkan produk/jasa
                            Ebrystore.
                          </p>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label="Ketuk foto untuk menandai posisi titik produk"
                            onClick={(e) => {
                              if (photoHotspots.length >= 4) {
                                toast.info("Maksimal 4 titik produk pada satu foto.");
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const x = Math.max(
                                8,
                                Math.min(92, Math.round(((e.clientX - rect.left) / rect.width) * 100)),
                              );
                              const y = Math.max(
                                8,
                                Math.min(92, Math.round(((e.clientY - rect.top) / rect.height) * 100)),
                              );
                              setPendingHotspotCoord({ x, y });
                              setCommercePickerKey("__hotspot__");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                if (photoHotspots.length >= 4) return;
                                setPendingHotspotCoord({ x: 50, y: 50 });
                                setCommercePickerKey("__hotspot__");
                              }
                            }}
                            className="relative cursor-crosshair overflow-hidden rounded-xl border border-border/70 bg-black/5"
                          >
                            <img
                              src={optimizedMediaUrl(seg.media[0].url, 640)}
                              alt="Pratinjau foto untuk titik produk"
                              className="max-h-56 w-full object-cover"
                            />
                            {photoHotspots.map((pin, pIdx) => (
                              <span
                                key={`${pin.itemId}-${pIdx}`}
                                style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                                className="pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-black/75 text-[10px] font-bold text-white shadow"
                              >
                                {pIdx + 1}
                              </span>
                            ))}
                          </div>
                          {photoHotspots.length > 0 ? (
                            <ul className="space-y-1">
                              {photoHotspots.map((pin, pIdx) => (
                                <li
                                  key={`${pin.itemId}-${pIdx}`}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-xs"
                                >
                                  <span className="truncate font-medium text-foreground">
                                    {pIdx + 1}. {pin.itemName}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Hapus titik ${pin.itemName}`}
                                    onClick={() =>
                                      setPhotoHotspots((prev) => prev.filter((_, i) => i !== pIdx))
                                    }
                                    className="text-muted-foreground hover:text-destructive"
                                  >
                                    <X className="size-3.5" aria-hidden="true" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Request / Bounty Board Builder ("Cari Produk / Jasa") */}
                      {idx === 0 && !replyTo && bountyOpen ? (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <SearchCheck
                                className="size-3.5 text-muted-foreground"
                                aria-hidden="true"
                              />
                              Cari Produk / Jasa (Bounty)
                            </span>
                            <button
                              type="button"
                              onClick={() => setBountyOpen(false)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Hapus
                            </button>
                          </div>
                          <input
                            type="text"
                            maxLength={100}
                            value={bountyTitle}
                            onChange={(e) => setBountyTitle(e.target.value)}
                            placeholder="Mis. Butuh jasa desain slide pitch deck 15 halaman"
                            className="h-9 w-full rounded-lg border border-border/80 bg-card px-3 text-xs text-foreground outline-none focus-visible:border-primary"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={bountyCategory}
                              onChange={(e) =>
                                setBountyCategory(e.target.value as TerasBountyCategory)
                              }
                              aria-label="Kategori kebutuhan"
                              className="h-9 rounded-lg border border-border/80 bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-primary"
                            >
                              {TERAS_BOUNTY_CATEGORIES.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              max={90}
                              value={bountyDeadline}
                              onChange={(e) => setBountyDeadline(e.target.value)}
                              placeholder="Target (hari)"
                              aria-label="Target pengerjaan dalam hari"
                              className="h-9 rounded-lg border border-border/80 bg-card px-3 text-xs tabular-nums text-foreground outline-none focus-visible:border-primary"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min={5000}
                              step={5000}
                              value={bountyMin}
                              onChange={(e) => setBountyMin(e.target.value)}
                              placeholder="Budget min (Rp)"
                              aria-label="Anggaran minimal Rupiah"
                              className="h-9 rounded-lg border border-border/80 bg-card px-3 text-xs tabular-nums text-foreground outline-none focus-visible:border-primary"
                            />
                            <input
                              type="number"
                              min={5000}
                              step={5000}
                              value={bountyMax}
                              onChange={(e) => setBountyMax(e.target.value)}
                              placeholder="Budget maks (Rp)"
                              aria-label="Anggaran maksimal Rupiah"
                              className="h-9 rounded-lg border border-border/80 bg-card px-3 text-xs tabular-nums text-foreground outline-none focus-visible:border-primary"
                            />
                          </div>
                        </div>
                      ) : null}

                      {/* Quote card preview */}
                      {idx === 0 && quotePost ? (
                        <div className="mt-2.5 rounded-xl border border-border/80 bg-surface/55 p-3">
                          <div className="flex items-center gap-2">
                            <AuthorAvatar
                              displayName={quotePost.author.displayName}
                              avatarUrl={quotePost.author.avatarUrl}
                              size="sm"
                            />
                            <span className="text-xs font-semibold text-foreground">
                              {quotePost.author.handle}
                            </span>
                          </div>
                          {quotePost.body ? (
                            <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                              {quotePost.body}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Toolbar alat kiriman terstruktur (alat utama + pemisah + alat kreator) */}
                      <div className="-ml-1.5 mt-2 flex flex-wrap items-center gap-0.5">
                        {postKind === "thread" ? (
                          <button
                            type="button"
                            disabled={
                              uploadingSegKey === seg.key || seg.media.length >= THREAD_MAX_MEDIA
                            }
                            onClick={() => {
                              activeUploadKeyRef.current = seg.key;
                              fileInputRef.current?.click();
                            }}
                            aria-label="Tambah foto"
                            title="Foto"
                            className={cn(
                              "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35",
                              seg.media.length > 0
                                ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                : "text-muted-foreground hover:bg-surface hover:text-foreground",
                            )}
                          >
                            {uploadingSegKey === seg.key ? (
                              <Loader2 className="size-[18px] animate-spin" aria-hidden="true" />
                            ) : (
                              <ImagePlus
                                active={seg.media.length > 0}
                                className="size-[18px]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => setCommercePickerKey(seg.key)}
                          aria-label="Tautkan produk atau jasa Ebrystore"
                          title="Produk atau jasa"
                          className={cn(
                            "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            seg.commerce
                              ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                              : "text-muted-foreground hover:bg-surface hover:text-foreground",
                          )}
                        >
                          <TerasProductIcon className="size-[18px]" />
                        </button>

                        {idx === 0 && !replyTo ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setPollOpen((v) => !v)}
                              aria-label="Buat polling"
                              aria-pressed={pollOpen}
                              title="Polling"
                              className={cn(
                                "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                pollOpen
                                  ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <BarChart3
                                active={pollOpen}
                                className="size-[18px]"
                                aria-hidden="true"
                              />
                            </button>

                            <button
                              type="button"
                              onClick={() => setAutoDmOpen((v) => !v)}
                              aria-label="Balasan otomatis Chat"
                              aria-pressed={autoDmOpen}
                              title="Balasan otomatis Chat"
                              className={cn(
                                "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                autoDmOpen
                                  ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <MessagesSquare
                                active={autoDmOpen}
                                className="size-[18px]"
                                aria-hidden="true"
                              />
                            </button>

                            <span
                              aria-hidden="true"
                              className="mx-1 h-4 w-px bg-border/75"
                            />

                            <button
                              type="button"
                              onClick={() => setFreebieOpen((v) => !v)}
                              aria-label="Tambah tautan bonus gratis"
                              aria-pressed={freebieOpen}
                              title="Bonus gratis"
                              className={cn(
                                "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                freebieOpen
                                  ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <Gift active={freebieOpen} className="size-[18px]" aria-hidden="true" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setSpoilerOpen((v) => !v)}
                              aria-label="Tambah spoiler ketuk untuk buka"
                              aria-pressed={spoilerOpen}
                              title="Spoiler"
                              className={cn(
                                "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                spoilerOpen
                                  ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <EyeOff active={spoilerOpen} className="size-[18px]" aria-hidden="true" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setScratchOpen((v) => !v)}
                              aria-label="Tambah kartu gosok voucher"
                              aria-pressed={scratchOpen}
                              title="Kartu gosok voucher"
                              className={cn(
                                "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                scratchOpen
                                  ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <Ticket active={scratchOpen} className="size-[18px]" aria-hidden="true" />
                            </button>

                            {postKind === "thread" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setBeforeAfterOpen((v) => !v)}
                                  aria-label="Tambah slider Sebelum dan Sesudah"
                                  aria-pressed={beforeAfterOpen}
                                  title="Sebelum / Sesudah"
                                  className={cn(
                                    "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    beforeAfterOpen
                                      ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                      : "text-muted-foreground hover:bg-surface hover:text-foreground",
                                  )}
                                >
                                  <SplitSquareHorizontal
                                    active={beforeAfterOpen}
                                    className="size-[18px]"
                                    aria-hidden="true"
                                  />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (seg.media.length === 0) {
                                      toast.info("Unggah minimal 1 foto terlebih dahulu untuk menandai titik produk.");
                                      return;
                                    }
                                    setHotspotEditorOpen((v) => !v);
                                  }}
                                  aria-label="Tandai titik produk pada foto"
                                  aria-pressed={hotspotEditorOpen || photoHotspots.length > 0}
                                  title="Titik produk di foto"
                                  className={cn(
                                    "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    hotspotEditorOpen || photoHotspots.length > 0
                                      ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                      : "text-muted-foreground hover:bg-surface hover:text-foreground",
                                  )}
                                >
                                  <Tag active={hotspotEditorOpen || photoHotspots.length > 0} className="size-[17px]" aria-hidden="true" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setBountyOpen((v) => !v)}
                                  aria-label="Buat permintaan Cari Produk atau Jasa"
                                  aria-pressed={bountyOpen}
                                  title="Cari Produk / Jasa (Bounty)"
                                  className={cn(
                                    "ios-press grid size-9 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    bountyOpen
                                      ? "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                                      : "text-muted-foreground hover:bg-surface hover:text-foreground",
                                  )}
                                >
                                  <SearchCheck
                                    active={bountyOpen}
                                    className="size-[18px]"
                                    aria-hidden="true"
                                  />
                                </button>
                              </>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Multi-post thread chain trigger */}
              {postKind === "thread" && segments.length < THREAD_MAX_CHAIN ? (
                <div className="grid grid-cols-[36px_minmax(0,1fr)] items-center gap-2.5 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-3">
                  <div className="flex justify-center opacity-45">
                    <AuthorAvatar
                      displayName={me?.displayName ?? "Anda"}
                      avatarUrl={me?.avatarUrl ?? null}
                      size="sm"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={
                      segments[segments.length - 1].body.trim().length === 0 &&
                      segments[segments.length - 1].media.length === 0 &&
                      !segments[segments.length - 1].commerce
                    }
                    onClick={() => setSegments((prev) => [...prev, createEmptySegment()])}
                    className="inline-flex min-h-8 w-fit items-center text-[13.5px] font-normal text-muted-foreground/85 transition-colors hover:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
                  >
                    <span>
                      {segments.length > 1
                        ? `Tambahkan ke utas (${segments.length}/${THREAD_MAX_CHAIN})`
                        : "Tambahkan ke utas"}
                    </span>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Sticky footer bersih selaras komposer Beranda */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/75 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:px-5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <activePolicy.icon className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{activePolicy.shortLabel} bisa membalas</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-64 rounded-xl border border-border/80 bg-card p-1.5 shadow-[var(--elev-3)]"
                >
                  {POLICY_OPTIONS.map((opt) => (
                    <DropdownMenuItem
                      key={opt.value}
                      className="min-h-10 justify-between gap-2.5 rounded-lg text-xs"
                      onSelect={() => setReplyPolicy(opt.value)}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <opt.icon className="size-4 shrink-0 text-muted-foreground" />
                        <span>{opt.label}</span>
                      </span>
                      {replyPolicy === opt.value ? (
                        <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      ) : null}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <button
                type="submit"
                disabled={!canPublish}
                className="ios-press inline-flex h-9 items-center gap-1.5 rounded-full bg-[#C6F432] px-5 text-[13px] font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {submitting ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{postKind === "reel" ? "Terbitkan" : "Posting"}</span>
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <input
        ref={baInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="sr-only"
        onChange={(e) => {
          void handleBeforeAfterFile(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />

      <ThreadCommercePickerDialog
        open={Boolean(commercePickerKey)}
        onOpenChange={(next) => {
          if (!next) {
            setCommercePickerKey(null);
            setPendingHotspotCoord(null);
          }
        }}
        onPick={(item) => {
          if (!commercePickerKey) return;
          if (commercePickerKey === "__hotspot__" && pendingHotspotCoord) {
            setPhotoHotspots((prev) =>
              [
                ...prev,
                {
                  x: pendingHotspotCoord.x,
                  y: pendingHotspotCoord.y,
                  itemKind: item.kind,
                  itemId: item.id,
                  label: item.name.slice(0, 40),
                  itemName: item.name,
                },
              ].slice(0, 4),
            );
            setPendingHotspotCoord(null);
            return;
          }
          setSegments((prev) =>
            prev.map((s) => (s.key === commercePickerKey ? { ...s, commerce: item } : s)),
          );
        }}
      />
    </>
  );
}
