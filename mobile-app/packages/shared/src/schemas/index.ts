import { z } from "zod";

export const uuidSchema = z.string().uuid();

export const cursorQuerySchema = z.object({
  cursor: z.string().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().max(30).optional(),
    emailNotificationsEnabled: z.boolean().optional(),
    whatsappNotificationsEnabled: z.boolean().optional(),
    bio: z.string().trim().max(300).optional(),
    handle: z
      .string()
      .trim()
      .regex(/^[a-z0-9._]{3,30}$/i, "Username hanya boleh huruf, angka, titik, atau garis bawah.")
      .optional(),
  })
  .strict();

export const registerPushTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(512),
    platform: z.enum(["android", "ios"]),
  })
  .strict();

export const revokePushTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(512),
  })
  .strict();

export const applySellerSchema = z
  .object({
    name: z.string().trim().min(3).max(80),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{3,60}$/, "Slug toko hanya boleh huruf kecil, angka, dan tanda hubung.")
      .optional(),
    description: z.string().trim().max(1000).optional(),
    contactPhone: z.string().trim().max(30).optional(),
    contactEmail: z.string().trim().email().max(160).optional(),
  })
  .strict();

export const catalogQuerySchema = cursorQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(80).optional(),
  sort: z.enum(["newest", "popular", "price_asc", "price_desc"]).default("newest"),
  official: z.enum(["true", "false"]).optional(),
  discount: z.enum(["true", "false"]).optional(),
});

export const createDigitalOrderSchema = z
  .object({
    productId: uuidSchema,
    variantId: uuidSchema.nullable().optional(),
    quantity: z.number().int().min(1).max(10).default(1),
    idempotencyKey: z.string().trim().min(8).max(64),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const applyCreditPaymentSchema = z
  .object({
    orderId: uuidSchema,
    maxCredit: z.number().int().min(0).optional(),
  })
  .strict();

export const cancelOrderSchema = z
  .object({
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const requestRefundSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
  })
  .strict();

export const createReviewSchema = z
  .object({
    productId: uuidSchema,
    orderId: uuidSchema,
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(3).max(1000),
  })
  .strict();

export const createPoRequestSchema = z
  .object({
    title: z.string().trim().min(5).max(150),
    description: z.string().trim().min(15).max(2000),
    budgetEstimate: z.number().int().min(10_000).max(500_000_000).optional(),
    deadlineDays: z.number().int().min(1).max(180).optional(),
  })
  .strict();

export const CHAT_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "🙏", "🔥"] as const;

export const CHAT_MAX_BYTES = 10 * 1024 * 1024;
export const CHAT_AUDIO_MAX_BYTES = 5 * 1024 * 1024;

export const chatFileEntrySchema = z.object({
  path: z.string().min(10).max(300),
  name: z.string().trim().min(1).max(160),
  mime: z.string().max(120),
  size: z.number().int().min(1).max(CHAT_MAX_BYTES),
});

export const chatAttachmentSchema = z.discriminatedUnion("kind", [
  chatFileEntrySchema.extend({ kind: z.enum(["image", "file"]) }),
  z.object({
    kind: z.literal("gallery"),
    items: z.array(chatFileEntrySchema).min(2).max(4),
  }),
  z.object({
    kind: z.literal("audio"),
    path: z.string().min(10).max(300),
    name: z.string().trim().min(1).max(160),
    mime: z.string().max(120),
    size: z.number().int().min(1).max(CHAT_AUDIO_MAX_BYTES),
    durationSec: z.number().int().min(1).max(300),
    waveform: z.array(z.number().int().min(0).max(100)).max(40).optional(),
  }),
  z.object({
    kind: z.literal("location"),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    label: z.string().trim().max(120).optional(),
    address: z.string().trim().max(260).optional(),
  }),
  z.object({
    kind: z.literal("product"),
    productId: uuidSchema,
    slug: z.string().max(160).optional(),
    name: z.string().max(200).optional(),
    price: z.number().optional(),
    discountPrice: z.number().nullable().optional(),
    thumbnailUrl: z.string().nullable().optional(),
    storeName: z.string().nullable().optional(),
  }),
  z.object({
    kind: z.literal("service"),
    serviceId: uuidSchema,
    name: z.string().max(200).optional(),
    price: z.number().optional(),
    durationDays: z.number().optional(),
    revisionLimit: z.number().optional(),
    storeName: z.string().nullable().optional(),
  }),
  z.object({
    kind: z.literal("service_offer"),
    offerId: uuidSchema,
    offerNumber: z.string().max(40).optional(),
    title: z.string().max(200),
    quotedTotal: z.number().int().min(10_000),
    paymentScheme: z.enum(["full", "dp_50_50", "custom_dp"]).optional(),
    dpPercent: z.number().int().min(10).max(100).optional(),
    dpAmount: z.number().int().min(1).optional(),
    finalAmount: z.number().int().min(0).optional(),
    estimatedDays: z.number().int().min(1).max(180).optional(),
    revisionLimit: z.number().int().min(0).max(20).optional(),
    status: z.string().max(40).optional(),
  }),
]);

export type ChatAttachmentDTO = z.infer<typeof chatAttachmentSchema>;

export const prepareChatUploadSchema = z
  .object({
    mimeType: z.string().trim().min(3).max(160),
    sizeBytes: z.number().int().min(1).max(CHAT_MAX_BYTES),
  })
  .strict();

export const signChatAttachmentsSchema = z
  .object({
    paths: z.array(z.string().min(10).max(300)).min(1).max(120),
  })
  .strict();

export const startChatSchema = z
  .object({
    storeId: uuidSchema,
    productId: uuidSchema.optional(),
    serviceId: uuidSchema.optional(),
    subject: z.string().trim().min(2).max(160),
    initialMessage: z.string().trim().min(1).max(2000),
    clientMessageId: z.string().trim().min(8).max(64).optional(),
  })
  .strict();

export const sendChatMessageSchema = z
  .object({
    body: z.string().trim().max(2000).default(""),
    attachment: chatAttachmentSchema.nullable().optional(),
    replyToId: uuidSchema.nullable().optional(),
    clientMessageId: z.string().trim().min(8).max(64).optional(),
  })
  .strict()
  .refine((v) => v.body.length > 0 || Boolean(v.attachment), {
    message: "Pesan atau lampiran tidak boleh kosong.",
  });

export const startOrderQrisSchema = z
  .object({
    provider: z.enum(["digitalpedia", "sumopod", "sennpayy"]).default("digitalpedia"),
    refresh: z.boolean().optional(),
  })
  .strict();

export const createManualTopupSchema = z
  .object({
    amount: z.number().int().min(10_000).max(1_000_000),
    methodId: z.string().trim().min(1).max(40),
  })
  .strict();

export const createQrisTopupSchema = z
  .object({
    amount: z.number().int().min(10_000).max(1_000_000),
    provider: z.enum(["digitalpedia", "sennpayy"]).optional(),
  })
  .strict();

export const prepareOrderProofSchema = z
  .object({
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
    sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
  })
  .strict();

export const submitOrderProofSchema = z
  .object({
    filePath: z.string().trim().min(10).max(300),
    originalFilename: z.string().trim().min(1).max(200),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
    sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
    senderName: z.string().trim().min(2).max(100),
    amountClaimed: z.number().int().min(0),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export const cancelOverdueServiceOrderSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const prepareTopupProofSchema = z
  .object({
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
    sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
  })
  .strict();

export const submitTopupProofSchema = z
  .object({
    filePath: z.string().trim().min(10).max(300),
    senderName: z.string().trim().min(2).max(100),
  })
  .strict();

export const editChatMessageSchema = z
  .object({
    body: z.string().trim().min(1).max(2000),
  })
  .strict();

export const reactChatMessageSchema = z
  .object({
    emoji: z.enum(CHAT_REACTION_EMOJIS),
  })
  .strict();

export const updateChatStatusSchema = z
  .object({
    status: z.enum(["open", "closed"]),
  })
  .strict();

export const terasPostMediaInputSchema = z
  .object({
    url: z.string().trim().min(5).max(500),
    alt: z.string().trim().max(160).default(""),
  })
  .strict();

export const createTerasPostSchema = z
  .object({
    body: z.string().trim().min(1).max(1000),
    parentId: uuidSchema.nullable().optional(),
    attachedProductId: uuidSchema.nullable().optional(),
    attachedServiceId: uuidSchema.nullable().optional(),
    media: z.array(terasPostMediaInputSchema).max(4).optional(),
    postKind: z.enum(["thread", "reel"]).optional(),
    videoUrl: z.string().trim().min(10).max(500).nullable().optional(),
    videoPosterUrl: z.string().trim().min(10).max(500).nullable().optional(),
    videoDurationSec: z.number().int().min(1).max(180).nullable().optional(),
  })
  .strict();

export const prepareReelUploadSchema = z
  .object({
    mimeType: z.enum(["video/mp4", "video/webm"]),
    sizeBytes: z.number().int().min(1024).max(30 * 1024 * 1024),
  })
  .strict();

export const reportTerasPostSchema = z
  .object({
    reason: z.enum(["spam", "scam", "harassment", "inappropriate", "other"]),
    details: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateTerasPostSchema = z
  .object({
    body: z.string().trim().min(1).max(1000),
  })
  .strict();

export const terasEngageSchema = z
  .object({
    action: z.enum(["like", "bookmark", "repost"]),
  })
  .strict();

export const TERAS_NOTE_MOOD_IDS = [
  "promo",
  "open_slot",
  "fast_respon",
  "kerja",
  "santai",
  "tanya",
] as const;

export const createTerasNoteSchema = z
  .object({
    body: z.string().trim().min(1).max(60),
    mood: z.enum(TERAS_NOTE_MOOD_IDS).nullable().optional(),
  })
  .strict();

export const createServiceOrderSchema = z
  .object({
    serviceId: uuidSchema,
    idempotencyKey: z.string().trim().min(8).max(80),
    expectedVersion: z.number().int().min(1),
    expectedTotal: z.number().int().min(0),
    requirements: z.string().trim().min(10).max(4000),
    agreementAccepted: z.literal(true),
  })
  .strict();

export const acceptServiceDeliveryMobileSchema = z
  .object({
    deliveryId: uuidSchema,
  })
  .strict();

export const requestServiceRevisionMobileSchema = z
  .object({
    deliveryId: uuidSchema,
    reason: z.string().trim().min(10).max(1000),
  })
  .strict();

export const openServiceComplaintMobileSchema = z
  .object({
    deliveryId: uuidSchema.nullable().optional(),
    reason: z.string().trim().min(10).max(1000),
  })
  .strict();

export const saveBankAccountSchema = z
  .object({
    bankName: z.string().trim().min(2).max(60),
    accountNumber: z
      .string()
      .trim()
      .regex(/^[0-9][0-9 -]{4,28}[0-9]$/, "Nomor rekening harus 6-25 digit."),
    accountHolderName: z.string().trim().min(2).max(100),
  })
  .strict();

export const requestWithdrawalSchema = z
  .object({
    grossAmount: z.number().int().min(1).max(2_000_000_000_000),
    idempotencyKey: z.string().trim().min(8).max(80),
  })
  .strict();

export const ingestStockCodesSchema = z
  .object({
    codes: z.array(z.string().trim().min(1).max(500)).min(1).max(500),
  })
  .strict();

export const uploadBase64ImageSchema = z
  .object({
    base64: z.string().trim().min(32).max(7_000_000),
    alt: z.string().trim().max(160).optional(),
  })
  .strict();

export const updateSellerStoreSchema = z
  .object({
    name: z.string().trim().min(3).max(80),
    description: z.string().trim().max(1000).optional(),
    logoUrl: z.string().trim().max(500).optional(),
    bannerUrl: z.string().trim().max(500).optional(),
    contactPhone: z.string().trim().max(30).optional(),
  })
  .strict();

export const saveSellerProductSchema = z
  .object({
    name: z.string().trim().min(3).max(160),
    shortDescription: z.string().trim().max(300).optional(),
    description: z.string().trim().max(5000).optional(),
    price: z.number().int().min(0).max(1_000_000_000),
    discountPrice: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    thumbnailUrl: z.string().trim().max(500).nullable().optional(),
    deliveryMode: z.enum(["file", "code"]).optional(),
    downloadLimit: z.number().int().min(1).max(100).default(5),
    validityDays: z.number().int().min(1).max(3650).default(365),
    categoryId: uuidSchema.nullable().optional(),
    submitForReview: z.boolean().optional(),
  })
  .strict();

export const sellerServiceMediaItemSchema = z
  .object({
    kind: z.enum(["image", "video"]),
    path: z
      .string()
      .trim()
      .min(5)
      .max(400)
      .startsWith("service-media/")
      .refine((v) => !v.includes(".."), "Path media tidak valid."),
    alt: z.string().trim().min(1).max(160),
    mime: z.enum([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/avif",
      "video/mp4",
      "video/webm",
    ]),
    size: z.number().int().min(1).max(26_214_400),
  })
  .strict();

export const saveSellerServiceSchema = z
  .object({
    id: uuidSchema.optional(),
    expectedVersion: z.number().int().min(1).optional(),
    name: z.string().trim().min(3).max(160),
    categoryId: uuidSchema,
    price: z.number().int().min(1).max(1_000_000_000),
    agreement: z
      .object({
        scope: z.string().trim().min(10).max(5000),
        deliverable: z.string().trim().min(3).max(5000),
        exclusions: z.string().trim().min(3).max(5000),
        requirements: z.string().trim().min(3).max(5000),
        durationDays: z.number().int().min(1).max(365),
        revisionLimit: z.number().int().min(0).max(50),
      })
      .strict(),
    media: z.array(sellerServiceMediaItemSchema).max(5).default([]),
    submitForReview: z.boolean().optional(),
  })
  .strict();

export const transitionSellerServiceSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    action: z.enum(["submit", "archive"]),
  })
  .strict();

export const sellerRejectServiceOrderSchema = z
  .object({
    reason: z.string().trim().min(10).max(1000),
  })
  .strict();

export const sellerDeliverServiceOrderSchema = z
  .object({
    summary: z.string().trim().min(5).max(2000),
    note: z.string().trim().max(2000).optional(),
    url: z.string().trim().url().max(1000).optional(),
  })
  .strict();

/* --------------------- Auth Native Google & OTP 2 Jalur --------------------- */

export const mobileGoogleAuthSchema = z
  .object({
    idToken: z.string().trim().min(40).max(8192),
    rawNonce: z.string().trim().min(16).max(256).optional(),
    mode: z.enum(["masuk", "daftar"]).default("masuk"),
  })
  .strict();

export const mobilePasswordLoginSchema = z
  .object({
    identifier: z.string().trim().min(4, "Masukkan email atau nomor WhatsApp.").max(160),
    password: z.string().min(8, "Kata sandi minimal 8 karakter.").max(200),
  })
  .strict();

export const requestRegisterOtpSchema = z
  .object({
    channel: z.enum(["email", "whatsapp"]),
    fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter.").max(120),
    email: z.string().trim().email("Format email tidak valid.").max(160).optional(),
    phone: z.string().trim().min(9, "Nomor WhatsApp minimal 9 digit.").max(24).optional(),
    password: z.string().min(8, "Kata sandi minimal 8 karakter.").max(200),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.channel === "email" && !val.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["email"],
        message: "Email wajib diisi untuk verifikasi OTP Email.",
      });
    }
    if (val.channel === "whatsapp" && !val.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phone"],
        message: "Nomor WhatsApp wajib diisi untuk verifikasi OTP WhatsApp.",
      });
    }
  });

export const verifyRegisterOtpSchema = z
  .object({
    challengeId: uuidSchema,
    code: z.string().trim().regex(/^\d{6}$/, "Kode OTP wajib 6 digit angka."),
    password: z.string().min(8, "Kata sandi minimal 8 karakter.").max(200),
  })
  .strict();

export const mobileGoogleDiagnosticSchema = z
  .object({
    code: z.string().trim().min(1).max(80),
    engine: z.string().trim().max(40).optional(),
    appVersion: z.string().trim().max(24).optional(),
    platform: z.enum(["android", "ios", "web"]).default("android"),
  })
  .strict();

/* --------------------- TerasPPOB (Pulsa, Data, Token PLN, E-Wallet, Game) --------------------- */

export const inquirePlnMobileSchema = z
  .object({
    customerNo: z
      .string()
      .trim()
      .regex(/^[0-9]{11,13}$/, "Nomor meter / ID pelanggan PLN harus 11 sampai 13 digit angka."),
  })
  .strict();

export const createPpobOrderMobileSchema = z
  .object({
    buyerSkuCode: z.string().trim().min(1, "Pilih produk PPOB terlebih dahulu.").max(80),
    customerNo: z.string().trim().min(5, "Nomor tujuan minimal 5 karakter.").max(64),
    categoryHint: z.string().trim().max(60).optional(),
    customerLabel: z.string().trim().max(120).optional(),
    idempotencyKey: z.string().trim().min(8).max(64),
    payWithCredit: z.boolean().optional(),
  })
  .strict();

/* --------------------- Story Teras (Foto, Video <= 30d, Kanvas Teks) --------------------- */

export const storyStickerInputSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("poll"),
      question: z.string().trim().min(2).max(120),
      options: z.array(z.string().trim().min(1).max(48)).min(2).max(4),
    })
    .strict(),
  z
    .object({
      type: z.literal("voucher"),
      title: z.string().trim().min(2).max(60),
      code: z.string().trim().min(2).max(32),
      hint: z.string().trim().max(90).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("mention"),
      handle: z
        .string()
        .trim()
        .regex(/^@?[a-zA-Z0-9._]{3,28}$/),
    })
    .strict(),
  z
    .object({
      type: z.literal("link"),
      label: z.string().trim().min(2).max(44),
      url: z
        .string()
        .trim()
        .max(300)
        .refine((u) => {
          if (!u || /[\s\u0000-\u001f\u007f]/.test(u)) return false;
          try {
            const p = new URL(u);
            if (p.protocol !== "https:" || p.username || p.password) return false;
            const h = p.hostname.toLowerCase().replace(/\.+$/, "");
            if (!h || !h.includes(".") || h.includes(":") || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
            if (/^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return false;
            return true;
          } catch {
            return false;
          }
        }, "Tautan stiker harus berupa URL HTTPS publik yang valid"),
    })
    .strict(),
]);

export const storyUploadImageSchema = z
  .object({
    base64: z.string().min(32).max(5_200_000),
  })
  .strict();

export const prepareStoryVideoSchema = z
  .object({
    mimeType: z.enum(["video/mp4", "video/webm"]),
    sizeBytes: z.number().int().min(1024).max(15 * 1024 * 1024),
  })
  .strict();

export const createStoryMobileSchema = z
  .object({
    storyType: z.enum(["image", "video", "text"]),
    mediaPath: z.string().trim().max(240).nullable().optional(),
    mediaMime: z.string().trim().max(64).nullable().optional(),
    durationSec: z.number().int().min(3).max(30).optional(),
    caption: z.string().trim().max(280).default(""),
    textStyle: z
      .object({
        preset: z.enum(["ink_teal", "obsidian", "paper", "amber_sand", "slate"]),
        font: z.enum(["display", "sans", "mono"]),
        align: z.enum(["center", "left"]),
      })
      .strict()
      .nullable()
      .optional(),
    stickers: z.array(storyStickerInputSchema).max(4).default([]),
    attachedProductId: uuidSchema.nullable().optional(),
    attachedServiceId: uuidSchema.nullable().optional(),
    audience: z.enum(["public", "followers"]).default("public"),
  })
  .strict();

export const reactStoryMobileSchema = z
  .object({
    reaction: z.enum(["heart", "fire", "clap", "bulb", "wow", "curious"]),
  })
  .strict();

export const voteStoryPollMobileSchema = z
  .object({
    optionIndex: z.number().int().min(0).max(3),
  })
  .strict();

export const replyStoryMobileSchema = z
  .object({
    body: z.string().trim().min(1, "Tulis balasan terlebih dahulu.").max(500),
  })
  .strict();

export const reportStoryMobileSchema = z
  .object({
    reason: z.enum(["spam", "scam", "harassment", "inappropriate"]),
  })
  .strict();

export const createServiceBriefMobileSchema = z
  .object({
    providerType: z.enum(["platform", "seller"]).default("platform"),
    title: z.string().trim().min(3, "Judul minimal 3 karakter.").max(160),
    categorySlug: z.string().trim().min(2).max(60).default("proposal"),
    briefDescription: z.string().trim().min(10, "Jelaskan kebutuhan minimal 10 karakter.").max(5000),
    storeId: uuidSchema.nullable().optional(),
    serviceId: uuidSchema.nullable().optional(),
    marketplaceServiceId: uuidSchema.nullable().optional(),
    inquiryId: uuidSchema.nullable().optional(),
    requestedDeadlineAt: z.string().datetime().nullable().optional(),
    budgetEstimate: z.number().int().min(10_000).max(500_000_000).nullable().optional(),
  })
  .strict();

export const sendServiceOfferMobileSchema = z
  .object({
    quotedTotal: z.number().int().min(10_000).max(500_000_000),
    paymentScheme: z.enum(["full", "dp_50_50", "custom_dp"]).default("dp_50_50"),
    dpPercent: z.number().int().min(10).max(100).default(50),
    estimatedDays: z.number().int().min(1).max(180).default(3),
    revisionLimit: z.number().int().min(0).max(20).default(2),
    scope: z.string().trim().min(5).max(3000).optional(),
    offerNote: z.string().trim().max(1500).optional(),
    expiresHours: z.number().int().min(6).max(336).default(72),
  })
  .strict();

export const respondServiceOfferMobileSchema = z
  .object({
    accept: z.boolean(),
    rejectReason: z.string().trim().max(500).optional(),
    idempotencyKey: z.string().trim().min(8).max(80).optional(),
  })
  .strict();

export interface ServiceOfferMobileDTO {
  id: string;
  offerNumber: string;
  providerType: "platform" | "seller";
  storeId: string | null;
  storeName: string | null;
  buyerId: string;
  title: string;
  categorySlug: string;
  briefDescription: string;
  requestedDeadlineAt: string | null;
  budgetEstimate: number | null;
  quotedTotal: number | null;
  paymentScheme: "full" | "dp_50_50" | "custom_dp";
  dpPercent: number;
  dpAmount: number | null;
  finalAmount: number | null;
  estimatedDays: number | null;
  revisionLimit: number;
  offerNote: string | null;
  status: "brief_submitted" | "offer_sent" | "offer_rejected" | "accepted" | "expired" | "cancelled";
  rejectReason: string | null;
  orderId: string | null;
  createdAt: string;
}

export interface OrderPaymentStageMobileDTO {
  id: string;
  orderId: string;
  stageNo: number;
  stageCode: "full" | "dp" | "milestone" | "final";
  title: string;
  amount: number;
  creditUsed: number;
  amountDue: number;
  status: "locked" | "payable" | "paid" | "refunded" | "cancelled";
  paymentId: string | null;
  paidAt: string | null;
}
