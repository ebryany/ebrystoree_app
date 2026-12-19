import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  Share2,
  X,
} from "@/components/icons/lucide-compat";

import { formatRupiah } from "@/lib/format";
import { buildPublicThreadUrl, type ThreadPostItem } from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";

type ShareCardTheme = "paper" | "obsidian" | "studio";
type ShareCardFormat = "feed" | "story";

const SHARE_THEMES: Array<{
  id: ShareCardTheme;
  label: string;
  swatch: string;
  canvasBg: string;
  canvasBgEnd?: string;
  frameStroke: string;
  cardBg: string;
  cardBorder: string;
  shadowColor: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  accent: string;
  surfaceBg: string;
  surfaceBorder: string;
  divider: string;
  footerInk: string;
}> = [
  {
    id: "paper",
    label: "Kertas",
    swatch: "#F1F4F7",
    canvasBg: "#EEF2F5",
    frameStroke: "rgba(15, 36, 40, 0.06)",
    cardBg: "#FFFFFF",
    cardBorder: "#DDE4EA",
    shadowColor: "rgba(15, 28, 34, 0.08)",
    inkPrimary: "#0F191C",
    inkSecondary: "#37484E",
    inkMuted: "#687A80",
    accent: "#0E6F64",
    surfaceBg: "#F6F8FA",
    surfaceBorder: "#E2E8EE",
    divider: "#E8EEF2",
    footerInk: "#66787E",
  },
  {
    id: "obsidian",
    label: "Tinta",
    swatch: "#141A1F",
    canvasBg: "#0D1114",
    frameStroke: "rgba(255, 255, 255, 0.06)",
    cardBg: "#151B20",
    cardBorder: "rgba(255, 255, 255, 0.09)",
    shadowColor: "rgba(0, 0, 0, 0.45)",
    inkPrimary: "#F4F7F8",
    inkSecondary: "#CBD5D9",
    inkMuted: "#84969E",
    accent: "#38CBB8",
    surfaceBg: "#1C242B",
    surfaceBorder: "rgba(255, 255, 255, 0.08)",
    divider: "rgba(255, 255, 255, 0.08)",
    footerInk: "#7E9199",
  },
  {
    id: "studio",
    label: "Studio",
    swatch: "#0D3833",
    canvasBg: "#0C312D",
    canvasBgEnd: "#071E1C",
    frameStroke: "rgba(255, 255, 255, 0.09)",
    cardBg: "#FFFFFF",
    cardBorder: "rgba(255, 255, 255, 0.25)",
    shadowColor: "rgba(3, 18, 16, 0.36)",
    inkPrimary: "#0F191C",
    inkSecondary: "#37484E",
    inkMuted: "#687A80",
    accent: "#0E6F64",
    surfaceBg: "#F4F8F7",
    surfaceBorder: "#DCE7E4",
    divider: "#E5ECEA",
    footerInk: "rgba(232, 245, 242, 0.72)",
  },
];

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapMultilineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const paragraphs = text.replace(/\r\n/g, "\n").trim().split("\n");
  const lines: string[] = [];
  let truncated = false;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx].trim();
    if (!para) {
      if (lines.length > 0 && lines.length < maxLines) {
        lines.push("");
      }
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const word = words[wIdx];
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) {
            truncated = true;
            break;
          }
        }
        current = word;
      }
    }
    if (truncated) break;
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines && pIdx < paragraphs.length - 1) {
        truncated = true;
        break;
      }
    }
  }

  if (lines.length > maxLines) {
    lines.length = maxLines;
    truncated = true;
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1].trimEnd();
    while (last.length > 1 && ctx.measureText(`${last}...`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}...`;
  }

  return lines;
}

function loadCanvasImage(
  src: string | null | undefined,
  widthPreset: 128 | 1200,
): Promise<HTMLImageElement | null> {
  if (!src || !isRenderableImageUrl(src)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = window.setTimeout(() => resolve(null), 4500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = optimizedMediaUrl(src, widthPreset);
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.clip();
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function drawVerificationGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = Math.max(2.5, radius * 0.22);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.4, cy + radius * 0.04);
  ctx.lineTo(cx - radius * 0.1, cy + radius * 0.34);
  ctx.lineTo(cx + radius * 0.44, cy - radius * 0.28);
  ctx.stroke();
  ctx.restore();
}

function formatEditorialDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Merender kartu kutipan editorial resolusi tinggi (1080x1350 Feed 4:5 atau 1080x1920 Story 9:16)
 * dengan foto avatar asli, lampiran foto/produk asli, tipografi adaptif, dan 3 tema kurasi
 * tanpa dekorasi brosur AI.
 */
async function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  post: ThreadPostItem,
  shareUrl: string,
  themeId: ShareCardTheme,
  format: ShareCardFormat,
): Promise<boolean> {
  const theme = SHARE_THEMES.find((t) => t.id === themeId) ?? SHARE_THEMES[0];
  const W = 1080;
  const H = format === "story" ? 1920 : 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => window.setTimeout(r, 400))]);
  }

  const primaryMediaUrl = post.media[0]?.url ?? post.videoPosterUrl ?? null;
  const commerceThumbUrl =
    post.attachedCommerce?.kind === "product" ? post.attachedCommerce.thumbnailUrl : null;

  const [avatarImg, mediaImg, commerceImg] = await Promise.all([
    loadCanvasImage(post.author.avatarUrl, 128),
    loadCanvasImage(primaryMediaUrl, 1200),
    loadCanvasImage(commerceThumbUrl, 128),
  ]);

  const fontDisplay = `"Sora", "Manrope", system-ui, -apple-system, sans-serif`;
  const fontBody = `"Manrope", system-ui, -apple-system, sans-serif`;
  const fontMono = `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace`;

  // 1. Kanvas latar bersih (gradient halus hanya untuk tema Studio, flat matte untuk Kertas & Tinta)
  if (theme.canvasBgEnd) {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, theme.canvasBg);
    grad.addColorStop(1, theme.canvasBgEnd);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = theme.canvasBg;
  }
  ctx.fillRect(0, 0, W, H);

  // Garis tepi editorial sangat halus (framing studio, tanpa dot-grid/glow)
  ctx.strokeStyle = theme.frameStroke;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 32);
  ctx.stroke();

  // 2. Hitung tinggi konten dinamis agar kartu selalu seimbang secara optik
  const cardX = 84;
  const cardW = W - 168;
  const padX = 64;
  const padY = 60;
  const innerW = cardW - padX * 2;

  const rawBody =
    post.body.trim() ||
    (post.postKind === "reel"
      ? "Tonton video Reels terbaru di Teras Ebrystore."
      : "Lihat kiriman terbaru di Teras Ebrystore.");

  const hasMedia = Boolean(mediaImg);
  const hasCommerce = Boolean(post.attachedCommerce);
  const hasAutoDm = !hasCommerce && Boolean(post.autoDm);

  let bodyFontSize = 36;
  let bodyLineHeight = 52;
  let maxLines = 8;
  if (!hasMedia && !hasCommerce && rawBody.length <= 100) {
    bodyFontSize = 48;
    bodyLineHeight = 66;
    maxLines = 5;
  } else if (!hasMedia && rawBody.length <= 200) {
    bodyFontSize = 40;
    bodyLineHeight = 56;
    maxLines = 7;
  } else if (hasMedia) {
    bodyFontSize = 32;
    bodyLineHeight = 46;
    maxLines = format === "story" ? 6 : 4;
  }

  ctx.font = `500 ${bodyFontSize}px ${fontBody}`;
  const bodyLines = wrapMultilineText(ctx, rawBody, innerW, maxLines);

  const headerH = 92;
  const bodyBlockH = bodyLines.length * bodyLineHeight;
  const mediaH = hasMedia ? (format === "story" ? 490 : 380) : 0;
  const commerceH = hasCommerce ? 152 : 0;
  const autoDmH = hasAutoDm ? 86 : 0;
  const footerH = 74;

  const gapAfterHeader = 40;
  const gapAfterBody = hasMedia || hasCommerce || hasAutoDm ? 36 : 44;
  const gapMediaToCommerce = hasMedia && (hasCommerce || hasAutoDm) ? 28 : 0;
  const gapBeforeFooter = 44;

  const contentTotalH =
    padY +
    headerH +
    gapAfterHeader +
    bodyBlockH +
    gapAfterBody +
    mediaH +
    gapMediaToCommerce +
    commerceH +
    autoDmH +
    gapBeforeFooter +
    footerH +
    36;

  const minCardH = format === "story" ? 760 : 680;
  const maxCardH = format === "story" ? 1360 : 1080;
  const cardH = Math.max(minCardH, Math.min(maxCardH, contentTotalH));
  const cardY = Math.round((H - cardH) / 2) - (format === "story" ? 12 : 14);

  // 3. Kartu editorial utama dengan ambient shadow lembut + hairline border
  ctx.save();
  ctx.shadowColor = theme.shadowColor;
  ctx.shadowBlur = 44;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = theme.cardBg;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 34);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 34);
  ctx.stroke();

  const innerX = cardX + padX;
  let cursorY = cardY + padY;

  // 4. Header Penulis: Avatar + Nama + Centang Verifikasi + Handle & Tanggal + Tanda Teras minimalis
  const avSize = 76;
  if (avatarImg) {
    drawCoverImage(ctx, avatarImg, innerX, cursorY + 4, avSize, avSize, avSize / 2);
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(innerX + avSize / 2, cursorY + 4 + avSize / 2, avSize / 2, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(innerX + avSize / 2, cursorY + 4 + avSize / 2, avSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 32px ${fontDisplay}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      (post.author.displayName.trim()[0] || "E").toUpperCase(),
      innerX + avSize / 2,
      cursorY + 4 + avSize / 2 + 1,
    );
  }

  const authorTextX = innerX + avSize + 24;
  const maxAuthorW = innerW - avSize - 170;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = theme.inkPrimary;
  ctx.font = `700 32px ${fontDisplay}`;

  let authorName = post.author.displayName.trim() || post.author.handle;
  while (authorName.length > 2 && ctx.measureText(authorName).width > maxAuthorW) {
    authorName = `${authorName.slice(0, -2).trimEnd()}...`;
  }
  ctx.fillText(authorName, authorTextX, cursorY + 38);

  const nameWidth = ctx.measureText(authorName).width;
  const hasTier = Boolean(post.author.verificationTier && post.author.verificationTier !== "none");
  if (hasTier || post.author.verifiedStore) {
    const badgeColor =
      post.author.verificationTier === "verified_blue"
        ? "#0284C7"
        : post.author.verificationTier === "official_brand"
          ? "#D97706"
          : theme.accent;
    drawVerificationGlyph(ctx, authorTextX + nameWidth + 22, cursorY + 28, 13, badgeColor);
  }

  const dateStr = formatEditorialDate(post.createdAt);
  const subMeta = [
    `@${post.author.handle}`,
    post.author.verifiedStore ? post.author.verifiedStore.name : null,
    dateStr || null,
  ]
    .filter(Boolean)
    .join(" · ");

  ctx.fillStyle = theme.inkMuted;
  ctx.font = `500 22px ${fontBody}`;
  let trimmedMeta = subMeta;
  while (trimmedMeta.length > 4 && ctx.measureText(trimmedMeta).width > maxAuthorW + 40) {
    trimmedMeta = `${trimmedMeta.slice(0, -2).trimEnd()}...`;
  }
  ctx.fillText(trimmedMeta, authorTextX, cursorY + 72);

  // Wordmark minimalis di sudut kanan header
  ctx.textAlign = "right";
  ctx.fillStyle = theme.accent;
  ctx.font = `700 22px ${fontDisplay}`;
  ctx.fillText("Teras", innerX + innerW, cursorY + 36);
  ctx.fillStyle = theme.inkMuted;
  ctx.font = `500 18px ${fontBody}`;
  ctx.fillText("Ebrystore", innerX + innerW, cursorY + 62);
  ctx.textAlign = "left";

  cursorY += headerH + gapAfterHeader;

  // 5. Isi Kiriman dengan pewarnaan halus untuk #hashtag & @mention
  ctx.font = `500 ${bodyFontSize}px ${fontBody}`;
  for (const line of bodyLines) {
    if (!line) {
      cursorY += Math.round(bodyLineHeight * 0.55);
      continue;
    }
    const tokens = line.split(/(\s+)/);
    let xPos = innerX;
    for (const token of tokens) {
      const isHighlight = /^[@#][a-zA-Z0-9._-]+/.test(token);
      ctx.fillStyle = isHighlight ? theme.accent : theme.inkPrimary;
      ctx.fillText(token, xPos, cursorY + bodyFontSize * 0.82);
      xPos += ctx.measureText(token).width;
    }
    cursorY += bodyLineHeight;
  }

  cursorY += gapAfterBody;

  // 6. Foto Lampiran Nyata (bila ada)
  if (mediaImg && mediaH > 0) {
    drawCoverImage(ctx, mediaImg, innerX, cursorY, innerW, mediaH, 24);
    ctx.strokeStyle = theme.surfaceBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, innerX, cursorY, innerW, mediaH, 24);
    ctx.stroke();
    cursorY += mediaH + gapMediaToCommerce;
  }

  // 7. Kartu Produk / Jasa Terlampir (clean hairline surface)
  if (post.attachedCommerce) {
    const c = post.attachedCommerce;
    const boxH = commerceH;
    ctx.fillStyle = theme.surfaceBg;
    drawRoundedRect(ctx, innerX, cursorY, innerW, boxH, 22);
    ctx.fill();
    ctx.strokeStyle = theme.surfaceBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, innerX, cursorY, innerW, boxH, 22);
    ctx.stroke();

    const thumbSize = 104;
    const thumbX = innerX + 24;
    const thumbY = cursorY + (boxH - thumbSize) / 2;

    if (commerceImg) {
      drawCoverImage(ctx, commerceImg, thumbX, thumbY, thumbSize, thumbSize, 18);
    } else {
      ctx.fillStyle = theme.cardBg;
      drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 18);
      ctx.fill();
      ctx.strokeStyle = theme.surfaceBorder;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.font = `700 32px ${fontDisplay}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.kind === "product" ? "P" : "J", thumbX + thumbSize / 2, thumbY + thumbSize / 2 + 1);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }

    const metaX = thumbX + thumbSize + 24;
    const metaW = innerW - thumbSize - 72;

    ctx.fillStyle = theme.accent;
    ctx.font = `600 20px ${fontBody}`;
    const eyebrow = [
      c.kind === "product" ? "Produk digital" : "Jasa seller",
      c.storeName ?? null,
    ]
      .filter(Boolean)
      .join(" · ");
    ctx.fillText(eyebrow, metaX, cursorY + 48);

    ctx.fillStyle = theme.inkPrimary;
    ctx.font = `700 27px ${fontDisplay}`;
    const titleLine = wrapMultilineText(ctx, c.name, metaW, 1)[0] ?? c.name;
    ctx.fillText(titleLine, metaX, cursorY + 88);

    const price =
      c.kind === "product" ? (c.discountPrice ?? c.price) : c.price;
    ctx.fillStyle = theme.inkPrimary;
    ctx.font = `700 28px ${fontDisplay}`;
    ctx.fillText(formatRupiah(price), metaX, cursorY + 128);
  } else if (post.autoDm) {
    const boxH = autoDmH;
    ctx.fillStyle = theme.surfaceBg;
    drawRoundedRect(ctx, innerX, cursorY, innerW, boxH, 18);
    ctx.fill();
    ctx.strokeStyle = theme.surfaceBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Strip aksen tipis kiri
    ctx.fillStyle = theme.accent;
    drawRoundedRect(ctx, innerX + 16, cursorY + 18, 6, boxH - 36, 3);
    ctx.fill();

    ctx.fillStyle = theme.inkSecondary;
    ctx.font = `600 24px ${fontBody}`;
    const dmLine = wrapMultilineText(
      ctx,
      `Balas "${post.autoDm.keyword}" untuk terima info otomatis di Chat`,
      innerW - 56,
      1,
    )[0];
    ctx.fillText(dmLine ?? "", innerX + 38, cursorY + 51);
  }

  // 8. Footer Kartu (hairline divider + metrik bermakna + short URL)
  const footerLineY = cardY + cardH - 96;
  ctx.strokeStyle = theme.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerX, footerLineY);
  ctx.lineTo(innerX + innerW, footerLineY);
  ctx.stroke();

  const stats: string[] = [];
  if (post.likesCount > 0) stats.push(`${post.likesCount} suka`);
  if (post.repliesCount > 0) stats.push(`${post.repliesCount} balasan`);
  if (post.repostsCount + post.quotesCount > 0) {
    stats.push(`${post.repostsCount + post.quotesCount} repost`);
  }

  const footerTextY = footerLineY + 54;
  ctx.fillStyle = theme.inkMuted;
  ctx.font = `600 22px ${fontBody}`;
  ctx.textAlign = "left";
  ctx.fillText(
    stats.length > 0 ? stats.join("  ·  ") : `Kiriman oleh @${post.author.handle}`,
    innerX,
    footerTextY,
  );

  const shortUrl = shareUrl
    .replace(/^https?:\/\//, "")
    .replace(/\?.*$/, "")
    .slice(0, 34);
  ctx.textAlign = "right";
  ctx.fillStyle = theme.accent;
  ctx.font = `500 20px ${fontMono}`;
  ctx.fillText(shortUrl, innerX + innerW, footerTextY);

  // 9. Tanda kaki studio sangat tenang di bawah kartu
  ctx.textAlign = "center";
  ctx.fillStyle = theme.footerInk;
  ctx.font = `500 20px ${fontBody}`;
  ctx.fillText("Teras Komunitas · app.ebrystore.my.id", W / 2, H - 64);
  ctx.textAlign = "left";

  return true;
}

/**
 * Modal Bagikan & Studio Kartu Share PNG berbasis native `<dialog>`:
 * - Mengikuti `modern-web-guidance: dialog` (`showModal()`, `closedby="any"` + Safari fallback).
 * - Pratinjau PNG live dengan 3 tema kurasi (Kertas, Tinta, Studio) & 2 rasio (4:5 Feed, 9:16 Story).
 * - Unduh PNG, Salin Gambar ke Clipboard, Salin Tautan Publik, & bagikan ke Threads / WhatsApp / X.
 */
export function ThreadShareModal({
  post,
  viewerHandle,
  onClose,
}: {
  post: ThreadPostItem | null;
  viewerHandle?: string | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();

  const [theme, setTheme] = useState<ShareCardTheme>("paper");
  const [format, setFormat] = useState<ShareCardFormat>("feed");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copyingImage, setCopyingImage] = useState(false);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://app.ebrystore.my.id";
  const shareUrl = post ? buildPublicThreadUrl(origin, post.targetPostId, viewerHandle) : "";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (post) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [post]);

  useEffect(() => {
    if (!post) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    setRendering(true);
    const canvas = canvasRef.current ?? document.createElement("canvas");
    canvasRef.current = canvas;

    void renderShareCardToCanvas(canvas, post, shareUrl, theme, format)
      .then((ok) => {
        if (cancelled) return;
        if (!ok) {
          setPreviewUrl(null);
          return;
        }
        try {
          setPreviewUrl(canvas.toDataURL("image/png"));
        } catch {
          setPreviewUrl(null);
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [post, shareUrl, theme, format]);

  if (!post) return null;

  const shareText = post.attachedCommerce
    ? `${post.body.slice(0, 140)} (${post.attachedCommerce.name}) di Ebrystore:\n${shareUrl}`
    : `${post.body.slice(0, 180) || "Lihat kiriman ini di Teras Ebrystore"}\n${shareUrl}`;

  const isOutsideContent = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  function handleDownloadPng() {
    if (!previewUrl || !post) return;
    const postId = post.id;
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = `teras-${post.author.handle}-${format}.png`;
    a.click();
    dialogRef.current?.close();
    window.setTimeout(() => {
      pushSocialToast({
        id: `share-png:${postId}`,
        kind: "info",
        message: "Kartu share PNG diunduh",
      });
    }, 60);
  }

  async function handleCopyImage() {
    const canvas = canvasRef.current;
    if (!canvas || !post || copyingImage) return;
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
      handleDownloadPng();
      return;
    }
    setCopyingImage(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (!blob) throw new Error("Blob kosong");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      pushSocialToast({
        id: `share-img-copy:${post.id}`,
        kind: "copy",
        message: "Gambar kartu disalin ke clipboard",
      });
    } catch {
      handleDownloadPng();
    } finally {
      setCopyingImage(false);
    }
  }

  function handleCopyPublicLink() {
    if (!post) return;
    void navigator.clipboard?.writeText(shareUrl);
    setCopiedLink(true);
    pushSocialToast({
      id: `share-link:${post.id}`,
      kind: "copy",
      message: "Tautan publik disalin",
    });
    window.setTimeout(() => setCopiedLink(false), 2000);
  }

  async function handleNativeShare() {
    if (!post || typeof navigator === "undefined" || !navigator.share) return;
    try {
      await navigator.share({
        title: `Kiriman @${post.author.handle} di Teras Ebrystore`,
        text: post.body.slice(0, 140),
        url: shareUrl,
      });
    } catch {
      // Pengguna membatalkan dialog bagikan bawaan perangkat
    }
  }

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        setCopiedLink(false);
        onClose();
      }}
      onPointerDown={(e) => {
        if (!("closedBy" in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isOutsideContent(e);
        }
      }}
      onPointerUp={(e) => {
        if (
          !("closedBy" in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          isOutsideContent(e)
        ) {
          dialogRef.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-[24px] border-x-0 border-b-0 border-t border-border/80 bg-card p-0 text-foreground shadow-[var(--elev-3)] backdrop:bg-black/55 backdrop:backdrop-blur-[2px] sm:inset-auto sm:m-auto sm:max-h-[90dvh] sm:max-w-[740px] sm:rounded-2xl sm:border"
    >
      {/* Grabber mobile */}
      <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
        <span className="h-1 w-9 rounded-full bg-border" />
      </div>

      {/* Header ringkas */}
      <div className="flex items-center justify-between gap-3 border-b border-border/75 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h1
            id={titleId}
            className="font-display text-[15.5px] font-bold tracking-[-0.02em] text-foreground"
          >
            Bagikan Kiriman
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            Kartu PNG editorial dan tautan publik untuk @{post.author.handle}
          </p>
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => dialogRef.current?.close()}
          aria-label="Tutup dialog bagikan"
          className="ios-press grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground transition-colors hover:bg-surface-selected hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid max-h-[calc(92dvh-4.25rem)] grid-cols-1 overflow-y-auto overscroll-contain sm:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Kolom Kiri: Panggung Pratinjau Kartu PNG + Pemilih Tema & Rasio */}
        <div className="flex flex-col justify-between gap-3.5 border-b border-border/75 bg-surface/65 p-4 sm:border-b-0 sm:border-r sm:p-5">
          <div className="relative flex min-h-[260px] flex-1 items-center justify-center rounded-xl border border-border/70 bg-background/60 p-3 sm:min-h-[340px]">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={`Pratinjau kartu share kiriman @${post.author.handle}`}
                className={cn(
                  "max-h-[300px] w-auto rounded-lg object-contain shadow-sm transition-opacity duration-150 sm:max-h-[350px]",
                  rendering && "opacity-55",
                )}
              />
            ) : (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                <span>Menyiapkan pratinjau...</span>
              </div>
            )}
          </div>

          {/* Kontrol Tema & Rasio */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5" role="group" aria-label="Pilih tema kartu">
              {SHARE_THEMES.map((t) => {
                const active = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTheme(t.id)}
                    className={cn(
                      "ios-press inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active
                        ? "border-primary/45 bg-card text-foreground shadow-2xs"
                        : "border-transparent bg-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground",
                    )}
                  >
                    <span
                      className="size-3 rounded-full border border-black/15"
                      style={{ backgroundColor: t.swatch }}
                      aria-hidden="true"
                    />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              className="inline-flex rounded-lg border border-border/80 bg-card p-0.5"
              role="group"
              aria-label="Pilih rasio kartu"
            >
              {(
                [
                  { id: "feed", label: "4:5" },
                  { id: "story", label: "9:16" },
                ] as const
              ).map((f) => {
                const active = format === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFormat(f.id)}
                    className={cn(
                      "h-7 rounded-md px-2.5 text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Kolom Kanan: Aksi Unduh, Salin Tautan, & Bagikan */}
        <div className="flex flex-col justify-between gap-4 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:p-5">
          <div className="space-y-4">
            {/* Aksi Kartu PNG */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                Kartu Gambar ({format === "story" ? "1080×1920" : "1080×1350"} PNG)
              </p>
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={!previewUrl || rendering}
                className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Download className="size-4" aria-hidden="true" />
                <span>Unduh Kartu PNG</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyImage()}
                disabled={!previewUrl || rendering || copyingImage}
                className="ios-press inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-border/80 bg-surface/65 px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {copyingImage ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ImageIcon className="size-3.5 text-primary" aria-hidden="true" />
                )}
                <span>Salin Gambar</span>
              </button>
            </div>

            {/* Tautan Publik */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                Tautan Publik
              </p>
              <div className="flex items-center gap-1.5 rounded-xl border border-border/80 bg-surface/55 p-1.5">
                <Link2 className="ml-2 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Tautan publik utas"
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 bg-transparent px-1 font-mono text-[11.5px] text-foreground outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopyPublicLink}
                  className="ios-press inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border/80 bg-card px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {copiedLink ? (
                    <>
                      <Check className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Disalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden="true" />
                      <span>Salin</span>
                    </>
                  )}
                </button>
              </div>
              <span role="status" className="sr-only">
                {copiedLink ? "Tautan publik disalin" : ""}
              </span>
            </div>

            {/* Kanal Sosial */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                Bagikan Langsung
              </p>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`https://www.threads.net/intent/post?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ios-press inline-flex min-h-10 items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>Threads</span>
                  <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ios-press inline-flex min-h-10 items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>WhatsApp</span>
                  <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </a>
                <a
                  href={`https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ios-press inline-flex min-h-10 items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>X / Twitter</span>
                  <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </a>
                {canNativeShare ? (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="ios-press inline-flex min-h-10 items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span>Lainnya</span>
                    <Share2 className="size-3.5 text-primary" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Tautan dapat dibuka siapa saja tanpa perlu login, lengkap dengan kartu produk jika
            terlampir.
          </p>
        </div>
      </div>
    </dialog>
  );
}
