/**
 * Guard keamanan bersama: validasi URL eksternal, deep-link notifikasi internal,
 * deteksi ajakan transaksi luar platform, dan pemetaan pesan error ramah UI.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

/** Hanya izinkan URL https:// yang valid untuk dibuka di browser sistem. */
export function safeExternalHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const BLOCKED_PORTAL_PREFIXES = [
  "/admin",
  "/operator",
  "/as/see",
  "/as/ai",
  "/as/scale",
  "/as/portal-handoff",
  "/as/feb",
  "/see/as",
];

function isBlockedPortalPath(path: string): boolean {
  return BLOCKED_PORTAL_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * Validasi ketat `action_url` notifikasi dari server/FCM menjadi rute Expo Router internal.
 * Menolak skema berbahaya, URL eksternal, traversal (`..`), maupun portal admin/operator.
 */
export function resolveMobileDeepLink(actionUrl: string | null | undefined): string | null {
  if (!actionUrl) return null;
  const raw = actionUrl.trim();
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("..") || raw.includes("\\")) {
    return null;
  }
  const [pathname] = raw.split(/[?#]/, 1);
  const path = pathname.replace(/\/+$/, "") || "/";

  // Portal admin/operator/SOC/AI/Scale dilarang di aplikasi mobile publik.
  if (isBlockedPortalPath(path)) return null;

  // Buyer routes
  if (path === "/dashboard") return "/(buyer)/teras";
  if (path === "/dashboard/notifikasi") return "/notifications";
  if (path === "/dashboard/saldo") return "/wallet";
  if (path === "/dashboard/produk-saya") return "/(buyer)/orders?tab=library";
  if (path === "/dashboard/pesanan") return "/(buyer)/orders";
  if (path === "/dashboard/chat") return "/(buyer)/chat";
  if (path === "/dashboard/po") return "/po";
  if (path === "/onboarding-store" || path === "/buka-toko" || path === "/seller/onboarding") {
    return "/onboarding-store";
  }

  const buyerPo = /^\/dashboard\/po\/([^/]+)$/.exec(path);
  if (buyerPo && UUID_RE.test(buyerPo[1])) return "/po";
  if (path === "/dashboard/profil") return "/(buyer)/account";

  const buyerOrder = /^\/dashboard\/pesanan\/([^/]+)$/.exec(path);
  if (buyerOrder && UUID_RE.test(buyerOrder[1])) return `/order/${buyerOrder[1]}`;

  const buyerServiceOrder = /^\/dashboard\/jasa\/([^/]+)$/.exec(path);
  if (buyerServiceOrder && UUID_RE.test(buyerServiceOrder[1])) {
    return `/service-order/${buyerServiceOrder[1]}`;
  }

  const buyerChat = /^\/dashboard\/chat\/([^/]+)$/.exec(path);
  if (buyerChat && UUID_RE.test(buyerChat[1])) return `/chat/${buyerChat[1]}?mode=customer`;

  const thread = /^\/dashboard\/thread\/([^/]+)$/.exec(path);
  if (thread && UUID_RE.test(thread[1])) return `/thread/${thread[1]}`;

  // Seller routes
  if (path === "/seller") return "/(seller)";
  if (path === "/seller/pesanan") return "/(seller)/orders?tab=products";
  if (path === "/seller/jasa-pesanan") return "/(seller)/orders?tab=services";
  if (path === "/seller/produk" || path === "/seller/jasa") return "/(seller)/catalog";
  if (path === "/seller/chat") return "/(seller)/chat";
  if (path === "/seller/keuangan" || path === "/seller/penarikan") return "/(seller)/finance";

  const sellerOrder = /^\/seller\/pesanan\/([^/]+)$/.exec(path);
  if (sellerOrder && UUID_RE.test(sellerOrder[1])) return "/(seller)/orders?tab=products";

  const sellerServiceOrder = /^\/seller\/jasa-pesanan\/([^/]+)$/.exec(path);
  if (sellerServiceOrder && UUID_RE.test(sellerServiceOrder[1])) {
    return "/(seller)/orders?tab=services";
  }

  const sellerChat = /^\/seller\/chat\/([^/]+)$/.exec(path);
  if (sellerChat && UUID_RE.test(sellerChat[1])) return `/chat/${sellerChat[1]}?mode=seller`;

  // Public storefront routes
  if (path === "/terasppob") return "/terasppob";
  const prod = /^\/produk\/([^/]+)$/.exec(path);
  if (prod && SLUG_RE.test(prod[1])) return `/product/${prod[1]}`;

  const svc = /^\/jasa\/([^/]+)$/.exec(path);
  if (svc && UUID_RE.test(svc[1])) return `/service/${svc[1]}`;

  const store = /^\/toko\/([^/]+)$/.exec(path);
  if (store && SLUG_RE.test(store[1])) return `/store/${store[1]}`;

  return null;
}

function metaString(meta: Record<string, unknown> | null | undefined, key: string): string {
  const v = meta?.[key];
  return typeof v === "string" ? v.trim() : "";
}

export interface NotificationRouteInput {
  type?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
  actionUrl?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Menentukan rute mobile untuk satu notifikasi: `action_url`, lalu `metadata.target_url`,
 * lalu fallback aman berdasarkan `related_type`/`related_id` yang tervalidasi.
 * Hasilnya selalu rute internal tetap atau `null`; portal admin/operator diblokir.
 */
export function resolveNotificationFallbackRoute(input: NotificationRouteInput): string | null {
  const meta =
    input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata)
      ? input.metadata
      : null;
  const type = (input.type ?? "").toLowerCase();
  const targetUrl = metaString(meta, "target_url");

  if (type.startsWith("admin") || type.startsWith("operator")) return null;
  for (const url of [input.actionUrl ?? "", targetUrl]) {
    const path = url.trim().split(/[?#]/, 1)[0] ?? "";
    if (path && isBlockedPortalPath(path)) return null;
  }

  const direct = resolveMobileDeepLink(input.actionUrl ?? null) ?? resolveMobileDeepLink(targetUrl);
  if (direct) return direct;

  const relatedType = (input.relatedType ?? "").trim().toLowerCase();
  const relatedId = (input.relatedId ?? "").trim();
  const hasUuid = UUID_RE.test(relatedId);
  const recipientRole = metaString(meta, "recipient_role").toLowerCase();
  const isSeller = recipientRole === "seller" || type.startsWith("seller.");
  const isService = type.includes("service") || relatedType === "service_order";

  switch (relatedType) {
    case "store":
      return type.includes("approved") ? "/(seller)" : "/onboarding-store";
    case "social_post":
      return hasUuid ? `/thread/${relatedId}` : "/(buyer)/teras";
    case "social_profile":
      return "/(buyer)/account";
    case "product_inquiry":
      if (hasUuid) return `/chat/${relatedId}?mode=${isSeller ? "seller" : "customer"}`;
      return isSeller ? "/(seller)/chat" : "/(buyer)/chat";
    case "payment":
    case "refund": {
      const orderId = metaString(meta, "order_id");
      return UUID_RE.test(orderId) ? `/order/${orderId}` : "/wallet";
    }
    case "credit_ledger":
    case "credit_topups":
    case "credit_topup":
      return "/wallet";
    case "payout":
      return "/(seller)/finance";
    case "custom_order":
    case "po_payment":
      return "/po";
    case "digital_product":
    case "product": {
      const slug = metaString(meta, "slug");
      return slug && SLUG_RE.test(slug) ? `/product/${slug}` : "/(seller)/catalog";
    }
    case "order":
    case "service_order":
    case "digital_order":
      if (isSeller) return isService ? "/(seller)/orders?tab=services" : "/(seller)/orders";
      if (hasUuid) return isService ? `/service-order/${relatedId}` : `/order/${relatedId}`;
      return "/(buyer)/orders";
    default:
      return null;
  }
}

const OFF_PLATFORM_RE =
  /(wa\.me\/|whatsapp|telegram|t\.me\/|transfer\s+langsung|rekening\s+pribadi|bayar\s+di\s+luar|nomor\s+wa\b|no\s+wa\b|dana\s+pribadi|gopay\s+pribadi)/i;

export function detectOffPlatformRisk(text: string): boolean {
  return OFF_PLATFORM_RE.test(text);
}

const RPC_ERROR_MAP: Record<string, string> = {
  USER_ORDER_PENDING:
    "Anda masih memiliki pesanan belum dibayar untuk produk ini. Selesaikan atau batalkan pesanan sebelumnya di menu Pesanan terlebih dahulu.",
  SUPPLIER_UNAVAILABLE: "Produk ini belum bisa dipesan saat ini. Coba beberapa saat lagi.",
  INVALID_SUPPLIER_QUANTITY: "Produk ini hanya bisa dipesan 1 unit per pesanan.",
  PRODUCT_UNAVAILABLE: "Produk tidak tersedia atau sudah tidak diterbitkan.",
  VARIANT_UNAVAILABLE: "Variasi yang dipilih sudah tidak tersedia. Pilih variasi lain.",
  VARIANT_REQUIRED: "Pilih variasi produk terlebih dahulu.",
  VARIANT_UNSUPPORTED: "Variasi tidak didukung untuk tipe produk ini.",
  STORE_SUSPENDED: "Toko penjual sedang ditangguhkan. Pesanan belum dapat diproses saat ini.",
  STORE_INACTIVE: "Toko sedang tidak aktif.",
  SELF_PURCHASE_DENIED: "Anda tidak dapat membeli produk atau layanan milik toko sendiri.",
  INVALID_IDEMPOTENCY_KEY: "Permintaan checkout tidak valid. Muat ulang lalu coba lagi.",
  MIN_QRIS_REMAINDER:
    "Sisa tagihan setelah potongan saldo kurang dari minimal pembayaran QRIS (Rp 500). Isi saldo atau bayar penuh via QRIS.",
  ORDER_BELOW_MINIMUM: "Nominal pesanan belum mencapai batas minimum transaksi.",
  SERVICE_UNAVAILABLE: "Layanan tidak tersedia atau sudah tidak diterbitkan.",
  PACKAGE_UNAVAILABLE: "Paket layanan sudah tidak tersedia.",
  PAYMENT_EXPIRED: "Batas waktu pembayaran sudah lewat.",
  REUPLOAD_LIMIT_REACHED: "Batas unggah ulang bukti pembayaran sudah tercapai.",
  MANUAL_PAYMENT_UNAVAILABLE: "Pembayaran transfer manual sedang tidak tersedia.",
  MANUAL_ONLY: "Tagihan ini memakai QRIS, bukan transfer manual.",
  INVALID_PROOF: "Bukti pembayaran tidak valid. Unggah JPG, PNG, WEBP, atau PDF maksimal 5 MB.",
  PROOF_REQUIRED: "Bukti pembayaran yang diajukan belum tersedia.",
  PROOF_ALREADY_SUBMITTED: "Bukti transfer sudah dikirim dan sedang menunggu verifikasi.",
  AMOUNT_MISMATCH: "Nominal bukti berbeda dari tagihan. Periksa kembali nominal transfer Anda.",
  REASON_REQUIRED: "Alasan wajib diisi.",
  REFUND_WINDOW_CLOSED: "Masa pengajuan refund untuk pesanan ini sudah lewat.",
  INVALID_REFUND_AMOUNT: "Nominal refund tidak valid.",
  SERVICE_POST_ACCEPTANCE_REFUND_UNAVAILABLE:
    "Pesanan jasa yang sudah diterima tidak dapat diajukan refund.",
  DIGITAL_POST_ACCEPTANCE_REFUND_UNAVAILABLE:
    "Pesanan produk digital yang sudah dikonfirmasi diterima tidak dapat diajukan refund.",
  USE_SERVICE_COMPLAINT:
    "Gunakan fitur komplain di detail pesanan jasa untuk mengajukan sengketa atau refund.",
  NO_PAID_PAYMENT: "Belum ada pembayaran lunas pada pesanan ini.",
  ORDER_NOT_PAYABLE: "Pesanan ini sudah dibatalkan atau sudah selesai sehingga tidak dapat dibayar.",
  CREDIT_SETTLE_FAILED: "Saldo belum berhasil melunasi pesanan. Muat ulang lalu coba lagi.",
  CHECKOUT_DISABLED: "Checkout sedang dinonaktifkan sementara oleh admin.",
  FEATURE_DISABLED: "Fitur ini sedang dinonaktifkan sementara oleh admin.",
  DELIVERY_NOT_READY: "Produk belum sepenuhnya tersedia. Konfirmasi setelah produk dapat diakses.",
  REFUND_ACTIVE:
    "Pengajuan refund sedang diproses. Akses unduhan, kode, atau konfirmasi ditangguhkan sementara.",
  RECEIPT_REQUIRED: "Dana belum dapat dilepas sebelum pembeli mengonfirmasi penerimaan.",
  REVOKED: "Hak akses produk ini sudah dicabut.",
  EXPIRED: "Masa berlaku akses ini sudah habis.",
  LIMIT_REACHED: "Kuota unduhan berkas ini sudah habis.",
  FILE_UNAVAILABLE: "Berkas produk belum tersedia. Hubungi admin atau penjual.",
  OVERDUE_NOT_REACHED: "Tenggat pengerjaan belum terlewati sehingga pesanan belum dapat dibatalkan.",
  SELF_APPROVAL_FORBIDDEN: "Anda tidak dapat memproses atau menyetujui transaksi milik sendiri.",
  UNAUTHENTICATED: "Sesi login Anda sudah berakhir. Silakan masuk kembali.",
  FORBIDDEN: "Anda tidak memiliki izin untuk melakukan tindakan ini.",
  NOT_FOUND: "Data yang dicari tidak ditemukan.",
  OUT_OF_STOCK: "Stok produk sedang habis.",
  INSUFFICIENT_BALANCE: "Saldo tidak mencukupi untuk transaksi ini.",
  INSUFFICIENT_CREDIT: "Saldo akun tidak mencukupi.",
  EDIT_WINDOW_EXPIRED: "Batas waktu edit pesan (15 menit) sudah berakhir.",
  STORE_NOT_ACTIVE: "Toko Anda belum aktif atau sedang ditangguhkan.",
  DUAL_CONTROL_REQUIRED: "Tindakan ini memerlukan persetujuan dua pihak.",
  INVALID_STATE: "Status transaksi saat ini tidak mengizinkan tindakan tersebut.",
  DOWNLOAD_LIMIT_REACHED: "Kuota unduhan berkas ini sudah habis.",
  RATE_LIMITED: "Terlalu banyak permintaan. Coba lagi sebentar.",
  PRICE_CHANGED: "Harga layanan baru saja diperbarui. Muat ulang halaman sebelum melanjutkan.",
  VERSION_CONFLICT: "Data telah diperbarui pihak lain. Muat ulang halaman sebelum menyimpan.",
  SLUG_TAKEN: "Alamat URL toko (slug) sudah dipakai toko lain. Silakan pilih alamat lain.",
  INVALID_STORE_NAME: "Nama toko harus berisi 3 hingga 80 karakter.",
  INVALID_STORE_SLUG:
    "Slug toko harus 3 hingga 60 karakter huruf kecil, angka, atau tanda hubung (-).",
  PPOB_SERVICE_PAUSED: "Layanan TerasPPOB sedang dalam pemeliharaan sementara. Coba lagi nanti.",
  PPOB_SKU_UNAVAILABLE: "Produk ini sedang tidak tersedia atau gangguan dari operator. Pilih nominal lain.",
  PPOB_SKU_IN_CUTOFF:
    "Produk sedang berada pada jam cut-off harian operator. Coba kembali setelah jam cut-off berakhir.",
  PPOB_RESELLER_DAILY_LIMIT:
    "Batas transaksi harian Reseller Digiflazz Anda telah tercapai. Hubungi admin untuk penyesuaian limit.",
  INVALID_TARGET_NUMBER: "Nomor tujuan tidak valid. Periksa kembali nomor HP atau ID pelanggan Anda.",
  SKU_NOT_FOUND: "Produk PPOB tidak ditemukan di katalog.",
};

const RPC_ERROR_ENTRIES = Object.entries(RPC_ERROR_MAP).sort((a, b) => b[0].length - a[0].length);

/**
 * Jangan pernah membocorkan pesan error mentah SQL/PostgREST/SDK ke UI mobile.
 */
export function toSafeUiErrorMessage(
  err: unknown,
  fallback = "Terjadi kendala sementara. Periksa koneksi lalu coba lagi.",
): string {
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err && typeof err.message === "string"
        ? err.message
        : "";
  if (!raw) return fallback;

  for (const [code, friendly] of RPC_ERROR_ENTRIES) {
    if (raw.includes(code)) return friendly;
  }

  // Blokir kebocoran pesan teknis Postgres / PostgREST / RLS / HTTP stack
  if (
    /(PGRST|SQLSTATE|permission denied|row-level security|insufficient_privilege|duplicate key value|check constraint|relation\s+"|column\s+"|violates\s+|JWT|ECONNREFUSED|fetch failed|SyntaxError|TypeError|stack|\b(column|relation|table|schema|function|operator)\b[\s\S]*does not exist|syntax error at or near)/i.test(
      raw,
    )
  ) {
    return fallback;
  }

  return raw.length <= 180 ? raw : fallback;
}
