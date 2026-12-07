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

  // Portal admin/operator/SOC dilarang di aplikasi mobile publik.
  if (
    path.startsWith("/admin") ||
    path.startsWith("/operator") ||
    path.startsWith("/as/see") ||
    path.startsWith("/see/as")
  ) {
    return null;
  }

  // Buyer routes
  if (path === "/dashboard") return "/(buyer)/teras";
  if (path === "/dashboard/notifikasi") return "/notifications";
  if (path === "/dashboard/saldo") return "/wallet";
  if (path === "/dashboard/produk-saya") return "/(buyer)/orders?tab=library";
  if (path === "/dashboard/pesanan") return "/(buyer)/orders";
  if (path === "/dashboard/chat") return "/(buyer)/chat";
  if (path === "/dashboard/po") return "/po";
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
  if (path === "/seller/keuangan") return "/(seller)/finance";

  const sellerChat = /^\/seller\/chat\/([^/]+)$/.exec(path);
  if (sellerChat && UUID_RE.test(sellerChat[1])) return `/chat/${sellerChat[1]}?mode=seller`;

  // Public storefront routes
  const prod = /^\/produk\/([^/]+)$/.exec(path);
  if (prod && SLUG_RE.test(prod[1])) return `/product/${prod[1]}`;

  const svc = /^\/jasa\/([^/]+)$/.exec(path);
  if (svc && UUID_RE.test(svc[1])) return `/service/${svc[1]}`;

  const store = /^\/toko\/([^/]+)$/.exec(path);
  if (store && SLUG_RE.test(store[1])) return `/store/${store[1]}`;

  return null;
}

const OFF_PLATFORM_RE =
  /(wa\.me\/|whatsapp|telegram|t\.me\/|transfer\s+langsung|rekening\s+pribadi|bayar\s+di\s+luar|nomor\s+wa\b|no\s+wa\b|dana\s+pribadi|gopay\s+pribadi)/i;

export function detectOffPlatformRisk(text: string): boolean {
  return OFF_PLATFORM_RE.test(text);
}

const RPC_ERROR_MAP: Record<string, string> = {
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
};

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

  for (const [code, friendly] of Object.entries(RPC_ERROR_MAP)) {
    if (raw.includes(code)) return friendly;
  }

  // Blokir kebocoran pesan teknis Postgres / PostgREST / HTTP stack
  if (
    /(PGRST|SQLSTATE|relation\s+"|column\s+"|violates\s+|JWT|ECONNREFUSED|fetch failed|SyntaxError|TypeError|stack|\b(column|relation|table|schema|function|operator)\b[\s\S]*does not exist|syntax error at or near)/i.test(
      raw,
    )
  ) {
    return fallback;
  }

  return raw.length <= 180 ? raw : fallback;
}
