/**
 * Server-only: Mesin Bot WhatsApp Menu Interaktif (100% deterministik, 0 token AI).
 *
 * Fitur utama:
 * - State navigasi menu disimpan di PostgreSQL (`wa_cs_sessions.menu_state_json`)
 *   sehingga konsisten di semua worker (`ebrystore` 3000 & `ebrystore-worker2` 3001).
 * - Hemat kuota kirim OpenWA: tiap aksi pembeli menghasilkan tepat 1 pesan
 *   (1 gambar ber-caption lengkap atau 1 teks ringkas).
 * - Mendukung Menu Utama (1-6), katalog produk digital bernomor + paginasi,
 *   foto produk JPEG sebelum bayar, pemilihan varian, Guest Checkout QRIS,
 *   jasa & layanan rekber, cek & batalkan pesanan belum dibayar (anti-IDOR),
 *   stok ready & promo, panduan/artikel bantuan, serta eskalasi admin manusia.
 */
import { SITE_ORIGIN } from "./seo-url";
import { sendOpenWaAlbum, sendOpenWaImage, sendOpenWaText } from "./openwa.server";
import {
  cancelWaGuestUnpaidOrder,
  checkWaBuyerOrderStatus,
  createWaGuestDigitalCheckoutAndQris,
  getWaProductPreview,
  getWaServicePreview,
  listWaBuyerOrders,
  listWaMenuProducts,
  searchWaCatalog,
  searchWaHelpArticles,
} from "./wa-commerce-checkout.server";
import {
  formatIdrPlain,
  formatWaProductPreviewCaption,
  formatWaQrisCaption,
  type WaCommerceConfigDTO,
} from "./wa-commerce-copy";
import {
  loadCatalogImageAsWaJpegBase64,
  loadServiceMediaAsWaJpegBase64,
} from "./wa-commerce-media.server";
import {
  renderWaOrderReceiptImage,
  resolveWaReceiptPaymentMethodLabel,
} from "./wa-order-receipt-image.server";

export type WaMenuScreen =
  | "main"
  | "products"
  | "ready_promo"
  | "product_detail"
  | "services"
  | "service_detail"
  | "orders"
  | "help"
  | "search_results";

export type WaMenuListRef = {
  kind: "product" | "marketplace_service" | "academic_service" | "article";
  id: string;
  slug: string;
  name: string;
};

export type WaMenuState = {
  screen: WaMenuScreen;
  page?: number;
  query?: string;
  items?: WaMenuListRef[];
  activeProductId?: string;
  activeProductSlug?: string;
  activeProductName?: string;
  activeProductIsReady?: boolean;
  variants?: Array<{ id: string; name: string; price: number }>;
  orders?: Array<{ id: string; orderNumber: string; status: string }>;
  updatedAt?: string;
};

export type WaMenuTurnContext = {
  sessionId: string;
  openWaSessionId: string;
  chatId: string;
  phoneDigits: string;
  pushName: string | null;
  inboundText: string;
  cfg: WaCommerceConfigDTO;
  currentState: WaMenuState;
  dryRun?: boolean;
};

export type WaMenuActionOutcome = {
  handled: boolean;
  replyText: string;
  messageType: "text" | "image" | "album" | "qris";
  waMessageId: string | null;
  nextState: WaMenuState;
  actionTag: string;
  escalated?: boolean;
};

const MENU_TRIGGER_RE = /^(?:0|menu|\/menu|mulai|start|\/start|home|utama)$/i;
const GREETING_RE =
  /^(?:halo+|hallo+|hai+|hi+|hey+|p+|kak|min|admin\s+kak|permisi|ass?alam\w*(?:\s+wr\s+wb)?|selamat\s+(?:pagi|siang|sore|malam))[\s!?.]*$/i;
const BUY_RE = /^(?:beli|order|pesan|checkout|bayar|gas|ya|oke\s+beli)(?:\s+(\d{1,2}))?[\s!?.]*$/i;
const CANCEL_RE = /^(?:batal|batalkan|cancel)(?:\s+(\d{1,2}))?[\s!?.]*$/i;
const CHECK_ORDER_RE = /^(?:cek|cek\s+order|cek\s+pesanan|status|pesanan|order\s+saya)[\s!?.]*$/i;
const ADMIN_RE = /^(?:admin|cs|hubungi\s+admin|bicara\s+admin|bantuan\s+admin)[\s!?.]*$/i;
const NEXT_PAGE_RE = /^(?:l|lanjut|next|berikutnya)$/i;
const PREV_PAGE_RE = /^(?:b|sebelumnya|prev|kembali)$/i;
const SEARCH_PREFIX_RE = /^(?:cari|search|find)\s+(.+)$/i;

const ORDER_STATUS_ID: Record<string, string> = {
  awaiting_payment: "Menunggu Pembayaran",
  payment_under_review: "Verifikasi Pembayaran",
  paid: "Lunas (Diproses)",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  refunded: "Dana Dikembalikan",
  in_progress: "Sedang Dikerjakan",
  waiting_customer_review: "Menunggu Konfirmasi Pembeli",
};

/** Apakah teks merupakan perintah cepat menu (juga dipakai untuk debounce cepat 700ms). */
export function isQuickMenuCommand(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (/^\d{1,2}$/.test(clean)) return true;
  return (
    MENU_TRIGGER_RE.test(clean) ||
    BUY_RE.test(clean) ||
    CANCEL_RE.test(clean) ||
    CHECK_ORDER_RE.test(clean) ||
    NEXT_PAGE_RE.test(clean) ||
    PREV_PAGE_RE.test(clean) ||
    SEARCH_PREFIX_RE.test(clean)
  );
}

/** Apakah teks secara eksplisit meminta membuka kembali Menu Utama (bisa bangun dari human_handover). */
export function isExplicitMenuWakeCommand(text: string): boolean {
  return MENU_TRIGGER_RE.test(text.trim());
}

/** Parse state menu dari JSONB database secara aman. */
export function parseWaMenuState(raw: unknown): WaMenuState {
  if (!raw || typeof raw !== "object") return { screen: "main" };
  const obj = raw as Partial<WaMenuState>;
  const validScreens: WaMenuScreen[] = [
    "main",
    "products",
    "ready_promo",
    "product_detail",
    "services",
    "service_detail",
    "orders",
    "help",
    "search_results",
  ];
  const screen: WaMenuScreen = validScreens.includes(obj.screen as WaMenuScreen)
    ? (obj.screen as WaMenuScreen)
    : "main";
  return {
    screen,
    page: typeof obj.page === "number" && Number.isFinite(obj.page) ? Math.max(0, Math.trunc(obj.page)) : 0,
    query: typeof obj.query === "string" ? obj.query : undefined,
    items: Array.isArray(obj.items) ? obj.items.slice(0, 12) : undefined,
    activeProductId: typeof obj.activeProductId === "string" ? obj.activeProductId : undefined,
    activeProductSlug: typeof obj.activeProductSlug === "string" ? obj.activeProductSlug : undefined,
    activeProductName: typeof obj.activeProductName === "string" ? obj.activeProductName : undefined,
    activeProductIsReady: typeof obj.activeProductIsReady === "boolean" ? obj.activeProductIsReady : undefined,
    variants: Array.isArray(obj.variants) ? obj.variants.slice(0, 10) : undefined,
    orders: Array.isArray(obj.orders) ? obj.orders.slice(0, 8) : undefined,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
  };
}

/** Susun teks Menu Utama yang ringkas, rapi, dan bebas AI slop. */
export function formatWaMainMenu(welcomeText?: string | null): string {
  const intro =
    welcomeText && welcomeText.trim()
      ? welcomeText.trim().slice(0, 320)
      : "Halo kak, selamat datang di Ebrystore.\nBalas angka di bawah ini ya:";
  return [
    "*Ebrystore WhatsApp Bot*",
    intro,
    "",
    "1. Produk Digital (Akun, Voucher & File)",
    "2. Jasa & Layanan (Jasa Seller & Akademik)",
    "3. Cek & Batalkan Pesanan Saya",
    "4. Stok Ready & Promo Hari Ini",
    "5. Cara Order, Rekber & Garansi",
    "6. Hubungi Admin Manusia",
    "",
    "Ketik *CARI <nama>* untuk cari cepat, atau *0* kapan saja untuk ke menu ini.",
  ].join("\n");
}

function cleanFreeTextForSearch(raw: string): string {
  return raw
    .replace(/[?!.,/\\()[\]{}"']/g, " ")
    .replace(
      /\b(halo|hallo|hai|hi|kak|min|admin|permisi|mau|ingin|tanya|nanya|ada|gak|ga|nggak|enggak|tidak|ready|stok|stock|harga|berapa|brp|dong|deh|sih|ya|kah|tolong|bisa|lihat|liat|foto|gambar|contoh|beli|order|pesan|produk|jasa|yang|yg|di|ebrystore|apa|aja|saja)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function formatPriceBrief(price: number, discountPrice: number | null): string {
  if (typeof discountPrice === "number" && discountPrice > 0 && discountPrice < price) {
    return `${formatIdrPlain(discountPrice)} (promo)`;
  }
  return formatIdrPlain(price);
}

async function deliverText(
  ctx: WaMenuTurnContext,
  text: string,
  nextState: WaMenuState,
  actionTag: string,
  extra?: { escalated?: boolean },
): Promise<WaMenuActionOutcome> {
  let waMessageId: string | null = null;
  if (!ctx.dryRun) {
    const sent = await sendOpenWaText(ctx.openWaSessionId, ctx.chatId, text);
    waMessageId = sent.messageId;
  }
  return {
    handled: true,
    replyText: text,
    messageType: "text",
    waMessageId,
    nextState: { ...nextState, updatedAt: new Date().toISOString() },
    actionTag,
    escalated: extra?.escalated,
  };
}

async function openProductDetailScreen(
  ctx: WaMenuTurnContext,
  slugOrId: string,
): Promise<WaMenuActionOutcome> {
  const product = await getWaProductPreview(slugOrId);
  if (!product) {
    return deliverText(
      ctx,
      "Maaf kak, produk itu sudah tidak tersedia atau stoknya berubah.\nBalas *1* untuk lihat katalog produk atau *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_product_not_found",
    );
  }

  const baseCaption = formatWaProductPreviewCaption({
    name: product.name,
    price: product.price,
    discountPrice: product.discountPrice,
    stockLabel: product.stockLabel,
    shortDescription: product.shortDescription,
    variants: [],
  });

  const extraLines: string[] = [];
  const variantState: Array<{ id: string; name: string; price: number }> = [];

  if (product.variants.length > 0) {
    extraLines.push("");
    extraLines.push("Pilihan varian:");
    product.variants.slice(0, 8).forEach((v, idx) => {
      const vp =
        typeof v.discountPrice === "number" && v.discountPrice > 0 && v.discountPrice < v.price
          ? v.discountPrice
          : v.price;
      variantState.push({ id: v.id, name: v.name, price: vp });
      extraLines.push(`${idx + 1}. ${v.name} - ${formatIdrPlain(vp)}`);
    });
    extraLines.push("");
    if (product.isReady) {
      extraLines.push(
        `Balas angka varian (*1-${variantState.length}*) untuk langsung terbitkan QRIS pembayaran.`,
      );
    } else {
      extraLines.push("Stok produk ini sedang kosong kak. Balas *4* untuk produk ready.");
    }
  } else {
    extraLines.push("");
    if (product.isReady) {
      extraLines.push(
        ctx.cfg.allow_wa_digital_checkout
          ? "Balas *BELI* (atau *BELI 2* untuk 2 pcs) agar QRIS langsung dikirim."
          : `Order langsung di: ${product.publicUrl}`,
      );
    } else {
      extraLines.push("Stok produk ini sedang kosong kak. Balas *4* untuk lihat produk ready.");
    }
  }
  extraLines.push("Balas *0* untuk kembali ke Menu Utama.");

  const fullCaption = `${baseCaption}\n${extraLines.join("\n")}`.slice(0, 1020);
  const nextState: WaMenuState = {
    screen: "product_detail",
    activeProductId: product.id,
    activeProductSlug: product.slug,
    activeProductName: product.name,
    activeProductIsReady: product.isReady,
    variants: variantState,
    updatedAt: new Date().toISOString(),
  };

  if (!ctx.dryRun && ctx.cfg.send_product_preview_images && product.thumbnailUrl) {
    const media = await loadCatalogImageAsWaJpegBase64(product.thumbnailUrl);
    if (media) {
      const sent = await sendOpenWaImage(ctx.openWaSessionId, {
        chatId: ctx.chatId,
        base64: media.base64,
        mimetype: media.mimetype,
        filename: media.filename,
        caption: fullCaption,
      });
      return {
        handled: true,
        replyText: `[Foto produk: ${product.name}]\n${fullCaption}`,
        messageType: "image",
        waMessageId: sent.messageId,
        nextState,
        actionTag: "menu_product_detail_image",
      };
    }
  }

  return deliverText(ctx, fullCaption, nextState, "menu_product_detail_text");
}

async function openServiceDetailScreen(
  ctx: WaMenuTurnContext,
  idOrSlug: string,
): Promise<WaMenuActionOutcome> {
  const service = await getWaServicePreview(idOrSlug);
  if (!service) {
    return deliverText(
      ctx,
      "Maaf kak, layanan tersebut tidak ditemukan.\nBalas *2* untuk daftar jasa atau *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_service_not_found",
    );
  }

  const lines: string[] = [
    `*${service.name}*`,
    `Mulai: ${formatIdrPlain(service.price)} | Toko: ${service.storeName}`,
  ];
  if (service.summary) lines.push(service.summary.slice(0, 220));
  if (service.packages.length > 0) {
    lines.push("");
    lines.push("Paket tersedia:");
    for (const pkg of service.packages.slice(0, 4)) {
      const eta = pkg.estimatedDays ? ` (${pkg.estimatedDays} hari)` : "";
      lines.push(`- ${pkg.name}: ${formatIdrPlain(pkg.price)}${eta}`);
    }
  }
  lines.push("");
  lines.push("Pemesanan jasa memakai Rekber otomatis Ebrystore (dana aman sampai pekerjaan selesai):");
  lines.push(service.checkoutUrl);
  lines.push("");
  lines.push("Balas *6* jika ingin konsultasi dengan admin, atau *0* untuk Menu Utama.");

  const caption = lines.join("\n").slice(0, 1020);
  const nextState: WaMenuState = {
    screen: "service_detail",
    updatedAt: new Date().toISOString(),
  };

  if (!ctx.dryRun && ctx.cfg.send_product_preview_images && service.mediaRefs.length > 0) {
    const loaded: Array<{ base64: string; mimetype: "image/jpeg"; filename: string; caption?: string }> = [];
    for (const mRef of service.mediaRefs.slice(0, 3)) {
      const img = mRef.startsWith("service-media:")
        ? await loadServiceMediaAsWaJpegBase64(mRef.slice("service-media:".length))
        : await loadCatalogImageAsWaJpegBase64(mRef);
      if (img) loaded.push(img);
    }
    if (loaded.length >= 2) {
      loaded[0]!.caption = caption;
      const sent = await sendOpenWaAlbum(ctx.openWaSessionId, ctx.chatId, loaded);
      return {
        handled: true,
        replyText: `[Album jasa: ${service.name}]\n${caption}`,
        messageType: "album",
        waMessageId: sent.messageIds?.[0] ?? sent.messageId ?? null,
        nextState,
        actionTag: "menu_service_detail_album",
      };
    }
    if (loaded.length === 1) {
      const sent = await sendOpenWaImage(ctx.openWaSessionId, {
        chatId: ctx.chatId,
        base64: loaded[0]!.base64,
        mimetype: loaded[0]!.mimetype,
        filename: loaded[0]!.filename,
        caption,
      });
      return {
        handled: true,
        replyText: `[Foto jasa: ${service.name}]\n${caption}`,
        messageType: "image",
        waMessageId: sent.messageId,
        nextState,
        actionTag: "menu_service_detail_image",
      };
    }
  }

  return deliverText(ctx, caption, nextState, "menu_service_detail_text");
}

async function runMenuDigitalCheckout(
  ctx: WaMenuTurnContext,
  productId: string,
  variantId: string | null,
  quantity: number,
): Promise<WaMenuActionOutcome> {
  if (!ctx.cfg.allow_wa_digital_checkout) {
    const p = await getWaProductPreview(productId);
    return deliverText(
      ctx,
      p
        ? `Checkout langsung di WA sedang nonaktif sementara kak. Silakan pesan di:\n${p.publicUrl}\n\nBalas *0* untuk Menu Utama.`
        : "Checkout langsung di WA sedang nonaktif sementara kak. Balas *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_checkout_disabled",
    );
  }

  if (ctx.dryRun) {
    const p = await getWaProductPreview(productId);
    const qty = Math.max(1, Math.min(10, quantity));
    const unit = p ? (p.discountPrice ?? p.price) : 0;
    return {
      handled: true,
      replyText: `[Simulasi QRIS] Order SIMULASI-EBR untuk ${p?.name ?? productId} (${qty}x), estimasi ${formatIdrPlain(unit * qty)}. Balas *CEK* atau *BATAL* atau *0* Menu Utama.`,
      messageType: "qris",
      waMessageId: null,
      nextState: { screen: "orders", updatedAt: new Date().toISOString() },
      actionTag: "menu_checkout_dry_run",
    };
  }

  const idemp = `wamenu-${ctx.sessionId.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const checkout = await createWaGuestDigitalCheckoutAndQris({
    sessionId: ctx.sessionId,
    chatId: ctx.chatId,
    phoneDigits: ctx.phoneDigits,
    guestName: ctx.pushName,
    csSessionName: ctx.cfg.cs_session_name,
    productId,
    variantId,
    quantity,
    idempotencyKey: idemp,
  });

  if (!checkout.ok) {
    const extraLink = checkout.fallbackCheckoutUrl ? `\nLink web: ${checkout.fallbackCheckoutUrl}` : "";
    return deliverText(
      ctx,
      `${checkout.error}${extraLink}\n\nBalas *3* untuk cek/batalkan pesanan tertunda, atau *0* untuk Menu Utama.`,
      ctx.currentState,
      "menu_checkout_failed",
    );
  }

  const baseCaption = formatWaQrisCaption({
    orderNumber: checkout.orderNumber,
    itemName: checkout.itemName,
    quantity: checkout.quantity,
    totalPayment: checkout.totalPayment,
    hasUniqueCodeOrFee: checkout.hasUniqueCodeOrFee,
    expiredAt: checkout.expiredAt,
    orderUrl: checkout.orderUrl,
  });
  const caption = [
    baseCaption,
    "",
    "Begitu pembayaran terkonfirmasi, akses/produk otomatis dikirim ke WA ini.",
    "Balas *CEK* untuk cek status, *BATAL* jika batal order, atau *0* Menu Utama.",
  ]
    .join("\n")
    .slice(0, 1020);

  const nextState: WaMenuState = {
    screen: "orders",
    activeProductId: productId,
    orders: [
      {
        id: checkout.orderId,
        orderNumber: checkout.orderNumber,
        status: "awaiting_payment",
      },
    ],
    updatedAt: new Date().toISOString(),
  };

  // Catat active_order_id pada sesi
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabaseAdmin as any)
    .from("wa_cs_sessions")
    .update({ active_order_id: checkout.orderId, active_product_id: productId })
    .eq("id", ctx.sessionId);

  if (checkout.qrPngBase64) {
    let mediaBase64 = checkout.qrPngBase64;
    let mediaMime: "image/png" | "image/jpeg" = "image/png";
    let mediaFilename = `qris-${checkout.orderNumber}.png`;
    try {
      const ticketImg = await renderWaOrderReceiptImage({
        variant: "awaiting_payment",
        orderNumber: checkout.orderNumber,
        buyerName: ctx.pushName || "Pembeli WhatsApp",
        timestampIso: new Date().toISOString(),
        expiredAtIso: checkout.expiredAt,
        paymentMethodLabel: resolveWaReceiptPaymentMethodLabel("qris", checkout.provider),
        items: [{ name: checkout.itemName, quantity: checkout.quantity, total: checkout.subtotal }],
        subtotal: checkout.subtotal,
        gatewayExtraFee: checkout.gatewayExtraFee,
        totalPayable: checkout.totalPayment,
        hasUniqueCodeOrFee: checkout.hasUniqueCodeOrFee,
        qrPngBase64: checkout.qrPngBase64,
      });
      mediaBase64 = ticketImg.base64;
      mediaMime = ticketImg.mimetype;
      mediaFilename = ticketImg.filename;
    } catch (err) {
      console.warn("[wa-menu] gagal komposisi struk+QRIS, kirim QRIS murni:", (err as Error)?.message);
    }

    const sent = await sendOpenWaImage(ctx.openWaSessionId, {
      chatId: ctx.chatId,
      base64: mediaBase64,
      mimetype: mediaMime,
      filename: mediaFilename,
      caption,
    });
    return {
      handled: true,
      replyText: `[Struk+QRIS ${checkout.orderNumber} total ${checkout.totalPayment}]\n${caption}`,
      messageType: "qris",
      waMessageId: sent.messageId,
      nextState,
      actionTag: "menu_checkout_qris_sent",
    };
  }

  return deliverText(ctx, caption, nextState, "menu_checkout_text_sent");
}

async function openProductsListScreen(
  ctx: WaMenuTurnContext,
  page: number,
  onlyReadyOrPromo: boolean,
): Promise<WaMenuActionOutcome> {
  const { items, hasMore } = await listWaMenuProducts({
    page,
    pageSize: 8,
    onlyReadyOrPromo,
  });

  if (items.length === 0) {
    return deliverText(
      ctx,
      onlyReadyOrPromo
        ? "Belum ada produk digital yang ready saat ini kak.\nBalas *1* untuk lihat seluruh katalog atau *0* untuk Menu Utama."
        : "Katalog produk digital sedang kosong atau sudah mencapai halaman terakhir.\nBalas *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_products_empty",
    );
  }

  const title = onlyReadyOrPromo
    ? "*Stok Ready & Promo Hari Ini*"
    : `*Katalog Produk Digital (Hal. ${page + 1})*`;

  const lines = [title, ""];
  const refs: WaMenuListRef[] = [];
  items.forEach((p, idx) => {
    refs.push({ kind: "product", id: p.id, slug: p.slug, name: p.name });
    lines.push(`${idx + 1}. ${p.name} - ${formatPriceBrief(p.price, p.discountPrice)} (${p.stockLabel})`);
  });
  lines.push("");
  lines.push(`Balas angka *1-${items.length}* untuk lihat foto & beli.`);
  const navParts: string[] = [];
  if (!onlyReadyOrPromo && hasMore) navParts.push("*L* Lanjut");
  if (!onlyReadyOrPromo && page > 0) navParts.push("*B* Sebelumnya");
  navParts.push("*CARI <nama>*");
  navParts.push("*0* Menu Utama");
  lines.push(navParts.join(" · "));

  return deliverText(
    ctx,
    lines.join("\n"),
    {
      screen: onlyReadyOrPromo ? "ready_promo" : "products",
      page,
      items: refs,
    },
    onlyReadyOrPromo ? "menu_ready_promo" : "menu_products_list",
  );
}

async function openServicesListScreen(ctx: WaMenuTurnContext): Promise<WaMenuActionOutcome> {
  if (!ctx.cfg.allow_wa_service_guidance) {
    return deliverText(
      ctx,
      `Katalog jasa sedang dialihkan ke website resmi kak:\n${SITE_ORIGIN}/jasa\n\nBalas *0* untuk Menu Utama.`,
      { screen: "main" },
      "menu_services_disabled",
    );
  }

  const res = await searchWaCatalog({ query: "", type: "service", limit: 4 });
  const items = res.items.slice(0, 8);
  if (items.length === 0) {
    return deliverText(
      ctx,
      `Belum ada jasa yang tayang saat ini. Cek berkala di ${SITE_ORIGIN}/jasa ya kak.\nBalas *0* untuk Menu Utama.`,
      { screen: "main" },
      "menu_services_empty",
    );
  }

  const lines = ["*Jasa & Layanan Ebrystore (Rekber Aman)*", ""];
  const refs: WaMenuListRef[] = [];
  items.forEach((s, idx) => {
    const kind = s.kind === "academic_service" ? "academic_service" : "marketplace_service";
    refs.push({ kind, id: s.id, slug: s.slug, name: s.name });
    const pricePart = s.price > 0 ? `mulai ${formatIdrPlain(s.price)}` : "lihat paket";
    lines.push(`${idx + 1}. ${s.name} - ${pricePart}`);
  });
  lines.push("");
  lines.push(`Balas angka *1-${items.length}* untuk lihat contoh & link rekber.`);
  lines.push("Balas *CARI <jasa>* · *0* Menu Utama.");

  return deliverText(
    ctx,
    lines.join("\n"),
    { screen: "services", items: refs },
    "menu_services_list",
  );
}

async function openOrdersScreen(ctx: WaMenuTurnContext): Promise<WaMenuActionOutcome> {
  if (ctx.dryRun) {
    return deliverText(
      ctx,
      "*Pesanan Saya (Simulasi)*\nBelum ada pesanan asli pada mode simulasi dashboard.\n\nBalas *0* untuk Menu Utama.",
      { screen: "orders", orders: [] },
      "menu_orders_dry_run",
    );
  }

  const orders = await listWaBuyerOrders(ctx.phoneDigits, 5);
  if (orders.length === 0) {
    return deliverText(
      ctx,
      "Belum ada pesanan yang tercatat untuk nomor WhatsApp ini kak.\nBalas *1* untuk lihat Produk Digital atau *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_orders_empty",
    );
  }

  // Cek sinkronisasi status terbaru ke gateway bila pesanan terbaru masih awaiting_payment
  if (orders[0]?.status === "awaiting_payment") {
    const checked = await checkWaBuyerOrderStatus({
      phoneDigits: ctx.phoneDigits,
      orderNumber: orders[0].orderNumber,
    }).catch(() => null);
    if (checked && checked.found && checked.orderStatus) {
      orders[0].status = checked.orderStatus;
    }
  }

  const lines = ["*Pesanan Terbaru Kamu*", ""];
  let hasUnpaid = false;
  orders.forEach((o, idx) => {
    if (o.status === "awaiting_payment") hasUnpaid = true;
    const statusLabel = ORDER_STATUS_ID[o.status] ?? o.status;
    lines.push(`${idx + 1}. *${o.orderNumber}* - ${o.itemSummary}`);
    lines.push(`   ${formatIdrPlain(o.total)} | ${statusLabel}`);
  });
  lines.push("");
  if (hasUnpaid) {
    lines.push("Balas *CEK* untuk segarkan status pembayaran.");
    lines.push("Balas *BATAL* (atau *BATAL 1*) untuk membatalkan pesanan yang belum dibayar.");
  }
  lines.push("Balas *0* untuk kembali ke Menu Utama.");

  return deliverText(
    ctx,
    lines.join("\n"),
    {
      screen: "orders",
      orders: orders.map((o) => ({ id: o.orderId, orderNumber: o.orderNumber, status: o.status })),
    },
    "menu_orders_list",
  );
}

async function openHelpScreen(ctx: WaMenuTurnContext): Promise<WaMenuActionOutcome> {
  const { items: articles } = await searchWaHelpArticles("", 4);
  const lines = [
    "*Cara Order, Rekber & Garansi Ebrystore*",
    "",
    "- *Produk Digital*: Pilih produk di Menu *1* atau *4*, lihat foto & harga, balas *BELI* untuk menerima QRIS. Begitu lunas, akses/kode otomatis terkirim ke WA ini.",
    "- *Jasa & Akademik*: Memakai sistem Rekber otomatis di website; dana baru diteruskan ke seller setelah hasil sesuai.",
    "- *Garansi*: Mengikuti deskripsi tiap produk. Jika ada kendala setelah bayar, ketik *6* agar admin segera membantu.",
    "- *Batal Order*: Pesanan yang belum dibayar bisa dibatalkan langsung lewat perintah *BATAL*.",
  ];

  const refs: WaMenuListRef[] = [];
  if (articles.length > 0) {
    lines.push("");
    lines.push("Panduan lengkap:");
    articles.forEach((a, idx) => {
      refs.push({ kind: "article", id: a.slug, slug: a.slug, name: a.title });
      lines.push(`${idx + 1}. ${a.title}`);
    });
    lines.push("");
    lines.push(`Balas angka *1-${articles.length}* untuk baca ringkasan panduan, atau *0* Menu Utama.`);
  } else {
    lines.push("");
    lines.push(`Pusat bantuan lengkap: ${SITE_ORIGIN}/bantuan`);
    lines.push("Balas *0* untuk kembali ke Menu Utama.");
  }

  return deliverText(ctx, lines.join("\n"), { screen: "help", items: refs }, "menu_help");
}

async function openSearchResultsScreen(
  ctx: WaMenuTurnContext,
  keyword: string,
): Promise<WaMenuActionOutcome> {
  const q = keyword.trim().slice(0, 60);
  if (!q) {
    return deliverText(
      ctx,
      "Tulis kata kuncinya ya kak, contoh: *CARI canva* atau *CARI hotmail*.\nBalas *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_search_empty_query",
    );
  }

  const res = await searchWaCatalog({ query: q, type: "all", limit: 6 });
  const items = res.items.slice(0, 8);
  if (items.length === 0) {
    return deliverText(
      ctx,
      `Maaf kak, pencarian "*${q}*" belum ketemu di katalog Ebrystore.\n\n${formatWaMainMenu(ctx.cfg.menu_welcome_text)}`,
      { screen: "main" },
      "menu_search_no_results",
    );
  }

  // Jika tepat 1 produk digital cocok, langsung kirim foto & detailnya agar pembeli tidak perlu klik 2x
  if (items.length === 1 && items[0]!.kind === "product") {
    return openProductDetailScreen(ctx, items[0]!.slug || items[0]!.id);
  }
  if (items.length === 1 && items[0]!.kind !== "product") {
    return openServiceDetailScreen(ctx, items[0]!.id);
  }

  const lines = [`*Hasil Pencarian "${q}"*`, ""];
  const refs: WaMenuListRef[] = [];
  items.forEach((item, idx) => {
    refs.push({ kind: item.kind, id: item.id, slug: item.slug, name: item.name });
    const tag = item.kind === "product" ? "Produk" : "Jasa";
    lines.push(`${idx + 1}. [${tag}] ${item.name} - ${formatPriceBrief(item.price, item.discountPrice)}`);
  });
  lines.push("");
  lines.push(`Balas angka *1-${items.length}* untuk lihat foto & detail.`);
  lines.push("Balas *0* untuk kembali ke Menu Utama.");

  return deliverText(
    ctx,
    lines.join("\n"),
    { screen: "search_results", query: q, items: refs },
    "menu_search_results",
  );
}

async function handleCancelCommand(
  ctx: WaMenuTurnContext,
  indexArg: number | null,
): Promise<WaMenuActionOutcome> {
  if (ctx.dryRun) {
    return deliverText(
      ctx,
      "Mode simulasi: pembatalan pesanan hanya berjalan untuk pesanan asli di WhatsApp.\nBalas *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_cancel_dry_run",
    );
  }

  const orders = await listWaBuyerOrders(ctx.phoneDigits, 5);
  const unpaid = orders.filter((o) => o.status === "awaiting_payment");
  if (unpaid.length === 0) {
    return deliverText(
      ctx,
      "Tidak ada pesanan yang menunggu pembayaran untuk dibatalkan kak.\nBalas *3* untuk cek riwayat pesanan atau *0* untuk Menu Utama.",
      { screen: "main" },
      "menu_cancel_none_unpaid",
    );
  }

  let target = unpaid[0]!;
  if (indexArg !== null && indexArg >= 1) {
    const stateOrder = ctx.currentState.orders?.[indexArg - 1];
    if (stateOrder) {
      const matched = unpaid.find((o) => o.orderId === stateOrder.id);
      if (matched) target = matched;
    } else if (orders[indexArg - 1] && orders[indexArg - 1]!.status === "awaiting_payment") {
      target = orders[indexArg - 1]!;
    }
  }

  const res = await cancelWaGuestUnpaidOrder({
    orderId: target.orderId,
    phoneDigits: ctx.phoneDigits,
  });

  if (!res.ok) {
    return deliverText(ctx, res.error, ctx.currentState, "menu_cancel_failed");
  }

  return deliverText(
    ctx,
    `Pesanan *${res.orderNumber}* sudah dibatalkan ya kak. Kamu tidak perlu membayar tagihan tersebut.\n\nBalas *1* untuk lihat Produk Digital atau *0* untuk Menu Utama.`,
    { screen: "main" },
    "menu_cancel_success",
  );
}

async function handleEscalateToAdmin(ctx: WaMenuTurnContext): Promise<WaMenuActionOutcome> {
  if (!ctx.dryRun) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const muteUntil = new Date(Date.now() + ctx.cfg.human_takeover_mute_minutes * 60_000).toISOString();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabaseAdmin as any)
      .from("wa_cs_sessions")
      .update({
        mode: "human_handover",
        muted_until: muteUntil,
        escalation_reason: "Pembeli memilih menu Hubungi Admin Manusia.",
      })
      .eq("id", ctx.sessionId);
  }
  return deliverText(
    ctx,
    "Chat ini sudah diteruskan ke admin manusia Ebrystore ya kak, mohon tunggu balasan admin.\n\nJika ingin kembali memakai menu bot otomatis kapan saja, cukup ketik *MENU* atau *0*.",
    { screen: "main" },
    "menu_escalate_admin",
    { escalated: true },
  );
}

/**
 * Jalankan mesin Bot Menu Interaktif.
 * Mengembalikan `{ handled: false }` bila di mode `hybrid`/`ai_only` pesan merupakan pertanyaan
 * bebas yang sebaiknya dijawab oleh 9Router AI.
 */
export async function handleWaMenuTurn(ctx: WaMenuTurnContext): Promise<WaMenuActionOutcome | { handled: false }> {
  const raw = ctx.inboundText.trim();
  const mode = ctx.cfg.bot_mode;

  // 1. Perintah global: Menu Utama (berlaku di semua mode!)
  if (MENU_TRIGGER_RE.test(raw)) {
    return deliverText(
      ctx,
      formatWaMainMenu(ctx.cfg.menu_welcome_text),
      { screen: "main" },
      "menu_main",
    );
  }

  // Di mode `ai_only`, hanya perintah eksplisit `menu` yang membuka menu; sisanya ke 9Router
  if (mode === "ai_only") {
    return { handled: false };
  }

  // 2. Perintah global: Cari, Cek Order, Batal Order, Hubungi Admin
  const searchMatch = raw.match(SEARCH_PREFIX_RE);
  if (searchMatch?.[1]) {
    return openSearchResultsScreen(ctx, searchMatch[1]);
  }
  if (CHECK_ORDER_RE.test(raw)) {
    return openOrdersScreen(ctx);
  }
  const cancelMatch = raw.match(CANCEL_RE);
  if (cancelMatch) {
    const idx = cancelMatch[1] ? Number(cancelMatch[1]) : null;
    return handleCancelCommand(ctx, Number.isFinite(idx) ? idx : null);
  }
  if (ADMIN_RE.test(raw)) {
    return handleEscalateToAdmin(ctx);
  }

  // 3. Perintah khusus saat berada di layar `product_detail` (BELI / pilih varian)
  const state = ctx.currentState;
  const buyMatch = raw.match(BUY_RE);
  if (buyMatch && state.screen === "product_detail" && state.activeProductId) {
    const qty = Math.max(1, Math.min(10, Number(buyMatch[1] ?? 1) || 1));
    if (state.variants && state.variants.length > 0) {
      const list = state.variants
        .map((v, idx) => `${idx + 1}. ${v.name} - ${formatIdrPlain(v.price)}`)
        .join("\n");
      return deliverText(
        ctx,
        `Pilih varian *${state.activeProductName ?? "produk"}* dulu ya kak:\n${list}\n\nBalas angka *1-${state.variants.length}* untuk langsung terbitkan QRIS.`,
        state,
        "menu_choose_variant_prompt",
      );
    }
    return runMenuDigitalCheckout(ctx, state.activeProductId, null, qty);
  }

  // 4. Paginasi daftar produk (`L` / `B`)
  if (state.screen === "products") {
    if (NEXT_PAGE_RE.test(raw)) {
      return openProductsListScreen(ctx, (state.page ?? 0) + 1, false);
    }
    if (PREV_PAGE_RE.test(raw)) {
      return openProductsListScreen(ctx, Math.max(0, (state.page ?? 0) - 1), false);
    }
  }

  // 5. Input angka (`1..10`) sesuai layar aktif
  if (/^\d{1,2}$/.test(raw)) {
    const num = Number(raw);

    if (state.screen === "main") {
      if (num === 1) return openProductsListScreen(ctx, 0, false);
      if (num === 2) return openServicesListScreen(ctx);
      if (num === 3) return openOrdersScreen(ctx);
      if (num === 4) return openProductsListScreen(ctx, 0, true);
      if (num === 5) return openHelpScreen(ctx);
      if (num === 6) return handleEscalateToAdmin(ctx);
      return deliverText(
        ctx,
        `Pilihan angka *1-6* ya kak.\n\n${formatWaMainMenu(ctx.cfg.menu_welcome_text)}`,
        { screen: "main" },
        "menu_invalid_main_choice",
      );
    }

    if (state.screen === "product_detail" && state.activeProductId && state.variants && state.variants.length > 0) {
      const chosen = state.variants[num - 1];
      if (!chosen) {
        return deliverText(
          ctx,
          `Pilih angka varian *1-${state.variants.length}* ya kak, atau balas *0* untuk Menu Utama.`,
          state,
          "menu_invalid_variant_choice",
        );
      }
      return runMenuDigitalCheckout(ctx, state.activeProductId, chosen.id, 1);
    }

    if (
      (state.screen === "products" ||
        state.screen === "ready_promo" ||
        state.screen === "services" ||
        state.screen === "search_results") &&
      state.items &&
      state.items.length > 0
    ) {
      const chosen = state.items[num - 1];
      if (!chosen) {
        return deliverText(
          ctx,
          `Pilih angka *1-${state.items.length}* ya kak, atau balas *0* untuk Menu Utama.`,
          state,
          "menu_invalid_list_choice",
        );
      }
      if (chosen.kind === "product") {
        return openProductDetailScreen(ctx, chosen.slug || chosen.id);
      }
      return openServiceDetailScreen(ctx, chosen.id);
    }

    if (state.screen === "help" && state.items && state.items.length > 0) {
      const chosen = state.items[num - 1];
      if (!chosen) {
        return deliverText(
          ctx,
          `Pilih angka *1-${state.items.length}* untuk panduan, atau *0* untuk Menu Utama.`,
          state,
          "menu_invalid_help_choice",
        );
      }
      const found = await searchWaHelpArticles(chosen.name, 1);
      const art = found.items[0];
      const msg = art
        ? `*${art.title}*\n\n${art.summary}\n\nBaca selengkapnya: ${art.url}\n\nBalas *0* untuk kembali ke Menu Utama.`
        : `Buka panduan lengkap di ${SITE_ORIGIN}/artikel/${chosen.slug}\n\nBalas *0* untuk Menu Utama.`;
      return deliverText(ctx, msg, state, "menu_help_article");
    }

    // Jika angka tidak cocok dengan layar saat ini -> anggap navigasi Menu Utama (1-6)
    if (num >= 1 && num <= 6) {
      return handleWaMenuTurn({ ...ctx, currentState: { screen: "main" } });
    }
  }

  // 6. Sapaan singkat -> tampilkan Menu Utama langsung
  if (GREETING_RE.test(raw)) {
    return deliverText(
      ctx,
      formatWaMainMenu(ctx.cfg.menu_welcome_text),
      { screen: "main" },
      "menu_greeting",
    );
  }

  // 7. Di mode `hybrid`, pesan bebas/pertanyaan diserahkan ke 9Router AI!
  if (mode === "hybrid") {
    return { handled: false };
  }

  // 8. Di mode `menu_only`, teks bebas otomatis dicari ke katalog live (0 token AI!)
  const cleanedQuery = cleanFreeTextForSearch(raw);
  if (cleanedQuery.length >= 2) {
    const res = await searchWaCatalog({ query: cleanedQuery, type: "all", limit: 6 });
    if (res.items.length > 0) {
      return openSearchResultsScreen(ctx, cleanedQuery);
    }
  }

  return deliverText(
    ctx,
    formatWaMainMenu(ctx.cfg.menu_welcome_text),
    { screen: "main" },
    "menu_fallback_main",
  );
}
