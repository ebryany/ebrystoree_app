/**
 * Server-only: Standard Web Push Engine (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
 * memakai `node:crypto` bawaan Node.js tanpa dependensi eksternal tambahan.
 *
 * Keamanan:
 * - Anti-SSRF ketat: hanya mengizinkan endpoint HTTPS milik layanan push browser resmi
 *   (Google FCM Web, Mozilla Autopush, Apple Web Push, Windows WNS) tanpa kredensial,
 *   tanpa port non-443, tanpa alamat IP/loopback/internal, dan `redirect: "error"`.
 * - Validasi kriptografi ketat pada kunci langganan (`p256dh` = 65 byte titik P-256 tak
 *   terkompresi, `auth` = 16 byte).
 * - Kunci privat VAPID dibaca hanya dari environment server (`WEB_PUSH_VAPID_PRIVATE_KEY`)
 *   dan tidak pernah dikirim ke browser atau log.
 */

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

export const WEB_PUSH_TOKEN_PREFIX = "webpush:";

const REQUEST_TIMEOUT_MS = 10_000;
const RECORD_SIZE = 4096;
const MAX_PAYLOAD_BYTES = 3400;

export type WebPushVapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export type WebPushSubscriptionData = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
};

export type WebPushPayloadInput = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  renotify?: boolean;
  data?: Record<string, string>;
};

const EXACT_ALLOWED_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

const SUFFIX_ALLOWED_PUSH_HOSTS = [
  ".push.services.mozilla.com",
  ".notify.windows.com",
  ".push.apple.com",
];

function decodeBase64Flexible(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 256) return null;
  if (!/^[A-Za-z0-9+/_=-]+$/.test(trimmed)) return null;
  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  try {
    return Buffer.from(normalized + "=".repeat(padLen), "base64");
  } catch {
    return null;
  }
}

export function toBase64Url(input: Buffer | Uint8Array | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/** Validasi ketat endpoint push browser untuk mencegah SSRF ke jaringan internal/loopback. */
export function isAllowedWebPushEndpoint(rawEndpoint: string): boolean {
  if (typeof rawEndpoint !== "string") return false;
  const trimmed = rawEndpoint.trim();
  if (!trimmed || trimmed.length > 1024 || /\p{Cc}/u.test(trimmed)) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== "443") return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }
  // Tolak alamat IP mentah (IPv4 / IPv6)
  if (/^[0-9.]+$/.test(host) || host.includes(":")) return false;

  if (EXACT_ALLOWED_PUSH_HOSTS.has(host)) return true;
  return SUFFIX_ALLOWED_PUSH_HOSTS.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/** Validasi struktur dan panjang kunci kriptografi langganan Web Push (P-256 + auth 16 byte). */
export function validateWebPushSubscription(raw: unknown): WebPushSubscriptionData | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof obj.endpoint !== "string" || !isAllowedWebPushEndpoint(obj.endpoint)) {
    return null;
  }
  if (!obj.keys || typeof obj.keys.p256dh !== "string" || typeof obj.keys.auth !== "string") {
    return null;
  }
  const pubBuf = decodeBase64Flexible(obj.keys.p256dh);
  const authBuf = decodeBase64Flexible(obj.keys.auth);
  if (!pubBuf || pubBuf.length !== 65 || pubBuf[0] !== 0x04) return null;
  if (!authBuf || authBuf.length !== 16) return null;

  return {
    endpoint: obj.endpoint.trim(),
    keys: {
      p256dh: toBase64Url(pubBuf),
      auth: toBase64Url(authBuf),
    },
  };
}

export function isWebPushToken(token: string | null | undefined): boolean {
  return typeof token === "string" && token.startsWith(WEB_PUSH_TOKEN_PREFIX);
}

export function encodeWebPushToken(sub: WebPushSubscriptionData): string {
  return `${WEB_PUSH_TOKEN_PREFIX}${JSON.stringify({
    endpoint: sub.endpoint,
    keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  })}`;
}

export function decodeWebPushToken(token: string): WebPushSubscriptionData | null {
  if (!isWebPushToken(token)) return null;
  try {
    const parsed = JSON.parse(token.slice(WEB_PUSH_TOKEN_PREFIX.length));
    return validateWebPushSubscription(parsed);
  } catch {
    return null;
  }
}

/** Generate pasangan kunci VAPID P-256 baru (format base64url 65-byte pub + 32-byte priv). */
export function generateVapidKeyPair(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    publicKey: toBase64Url(ecdh.getPublicKey()),
    privateKey: toBase64Url(ecdh.getPrivateKey()),
  };
}

function buildVapidPrivateKeyObject(cfg: WebPushVapidConfig): KeyObject | null {
  const pubBuf = decodeBase64Flexible(cfg.publicKey);
  const privBuf = decodeBase64Flexible(cfg.privateKey);
  if (!pubBuf || pubBuf.length !== 65 || pubBuf[0] !== 0x04) return null;
  if (!privBuf || privBuf.length !== 32) return null;
  try {
    return createPrivateKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: toBase64Url(pubBuf.subarray(1, 33)),
        y: toBase64Url(pubBuf.subarray(33, 65)),
        d: toBase64Url(privBuf),
      },
      format: "jwk",
    });
  } catch {
    return null;
  }
}

/** Membaca konfigurasi VAPID Web Push dari environment server secara fail-closed. */
export function readWebPushConfig(): WebPushVapidConfig | null {
  const publicKey = process.env["WEB_PUSH_VAPID_PUBLIC_KEY"]?.trim() ?? "";
  const privateKey = process.env["WEB_PUSH_VAPID_PRIVATE_KEY"]?.trim() ?? "";
  const subject =
    process.env["WEB_PUSH_VAPID_SUBJECT"]?.trim() || "mailto:support@ebrystore.my.id";
  if (!publicKey || !privateKey) return null;
  if (!subject.startsWith("mailto:") && !subject.startsWith("https://")) return null;

  const candidate: WebPushVapidConfig = { publicKey, privateKey, subject };
  if (!buildVapidPrivateKeyObject(candidate)) return null;
  return candidate;
}

/** Membangun header `Authorization: vapid t=..., k=...` sesuai RFC 8292 (ES256 IEEE-P1363). */
export function buildVapidAuthorizationHeader(
  cfg: WebPushVapidConfig,
  endpoint: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const aud = new URL(endpoint).origin;
  const keyObj = buildVapidPrivateKeyObject(cfg);
  if (!keyObj) {
    throw new Error("INVALID_VAPID_KEY");
  }
  const header = toBase64Url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = toBase64Url(
    JSON.stringify({
      aud,
      exp: nowSec + 12 * 3600,
      sub: cfg.subject,
    }),
  );
  const signingInput = `${header}.${claims}`;
  const sig = sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: keyObj,
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${signingInput}.${toBase64Url(sig)}, k=${cfg.publicKey}`;
}

/**
 * Enkripsi payload Web Push sesuai RFC 8291 + RFC 8188 (`Content-Encoding: aes128gcm`).
 */
export function encryptWebPushPayload(
  sub: WebPushSubscriptionData,
  plaintextUtf8: string,
): Buffer {
  const uaPublic = decodeBase64Flexible(sub.keys.p256dh);
  const authSecret = decodeBase64Flexible(sub.keys.auth);
  if (!uaPublic || uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("INVALID_SUBSCRIPTION_P256DH");
  }
  if (!authSecret || authSecret.length !== 16) {
    throw new Error("INVALID_SUBSCRIPTION_AUTH");
  }

  let plaintextBuf = Buffer.from(plaintextUtf8, "utf8");
  if (plaintextBuf.length > MAX_PAYLOAD_BYTES) {
    plaintextBuf = plaintextBuf.subarray(0, MAX_PAYLOAD_BYTES);
  }

  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // 65 byte titik tak terkompresi
  const ecdhSecret = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdhSecret, authSecret, keyInfo, 32));

  const salt = randomBytes(16);
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12),
  );

  // Delimiter record final RFC 8188 = 0x02
  const padded = Buffer.concat([plaintextBuf, Buffer.from([0x02])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1 + 65);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);

  return Buffer.concat([header, ciphertext]);
}

/** Mengubah metadata notifikasi menjadi jalur internal yang aman untuk dibuka saat klik notifikasi. */
export function resolveWebPushTargetUrl(data: Record<string, string>): string {
  const explicit = (data["actionUrl"] ?? "").trim();
  if (
    explicit.startsWith("/") &&
    !explicit.startsWith("//") &&
    explicit.length <= 240 &&
    !/[\r\n\0]/.test(explicit)
  ) {
    return explicit === "/seller/penarikan" ? "/seller/keuangan" : explicit;
  }

  const threadId = (data["threadId"] ?? "").trim();
  const relatedType = (data["relatedType"] ?? "").toLowerCase();
  const relatedId = (data["relatedId"] ?? "").trim();
  const type = (data["type"] ?? "").toLowerCase();
  const recipientRole = (data["recipientRole"] ?? "").toLowerCase();
  const safeId = /^[a-zA-Z0-9_-]{4,64}$/.test(relatedId) ? relatedId : "";
  const safeThreadId = /^[a-zA-Z0-9_-]{4,64}$/.test(threadId) ? threadId : "";

  if (data["kind"] === "chat" || relatedType === "product_inquiry" || type === "product_inquiry") {
    const id = safeThreadId || safeId;
    if (recipientRole === "admin") return id ? `/admin/chat/${id}` : "/admin/chat";
    if (recipientRole === "seller") return id ? `/seller/chat/${id}` : "/seller/chat";
    return id ? `/dashboard/chat/${id}` : "/dashboard/chat";
  }
  if (relatedType === "credit_topups") {
    if (type === "topup.proof_submitted" || recipientRole === "admin") return "/admin/topups";
    return "/dashboard/saldo";
  }
  if (relatedType === "credit_ledger") {
    return "/dashboard/saldo";
  }
  if (relatedType === "payment") {
    if (type === "payment.proof_submitted" || recipientRole === "admin") {
      return safeId ? `/admin/payments/${safeId}` : "/admin/payments";
    }
    return "/dashboard/pesanan";
  }
  if (relatedType === "refund") {
    if (
      recipientRole === "admin" ||
      type === "refund.requested" ||
      type === "refund.ready_to_process"
    ) {
      return safeId ? `/admin/refunds/${safeId}` : "/admin/refunds";
    }
    return type === "refund_completed" ? "/dashboard/saldo" : "/dashboard/pesanan";
  }
  if (relatedType === "payout") {
    if (
      recipientRole === "admin" ||
      type === "payout.ready_for_transfer" ||
      type === "payout.ready_for_completion"
    ) {
      return safeId ? `/admin/payouts/${safeId}` : "/admin/payouts";
    }
    return "/seller/keuangan";
  }
  if (relatedType === "admin_task") {
    return safeId ? `/admin/tasks/${safeId}` : "/admin/tasks";
  }
  if (relatedType === "digital_product") {
    return "/seller/produk";
  }
  if (relatedType === "store") {
    if (type.startsWith("admin_seller.") || type === "admin.seller_negative_balance" || recipientRole === "admin") {
      return safeId ? `/admin/seller/${safeId}` : "/admin/seller";
    }
    return "/seller";
  }
  if (relatedType === "po" || relatedType === "custom_order" || relatedType === "po_payment" || type.includes("po_")) {
    if (recipientRole === "admin") return safeId ? `/admin/po/${safeId}` : "/admin/po";
    return safeId ? `/dashboard/po/${safeId}` : "/dashboard/po";
  }
  if (relatedType === "order" || relatedType === "service_order") {
    if (recipientRole === "admin" || type.startsWith("admin.")) {
      return safeId ? `/admin/orders/${safeId}` : "/admin/orders";
    }
    if (recipientRole === "operator" || type.startsWith("assignment.")) {
      return safeId ? `/operator/${safeId}` : "/operator";
    }
    if (type === "seller.earnings_released" || type === "seller.refund_debited") {
      return "/seller/keuangan";
    }
    if (
      recipientRole === "seller" ||
      type.startsWith("seller.") ||
      type === "service.ordered" ||
      type === "service.revision_requested" ||
      type === "service.complaint_opened" ||
      type === "service.accepted" ||
      type === "service.extension_approved" ||
      type === "service.extension_rejected" ||
      type === "service.response_reminder"
    ) {
      return type.startsWith("service.") || type.includes("complaint")
        ? "/seller/jasa-pesanan"
        : "/seller/pesanan";
    }
    return safeId ? `/dashboard/pesanan/${safeId}` : "/dashboard/pesanan";
  }
  if (type.includes("credit") || type.includes("topup") || type.includes("wallet") || type.includes("saldo")) {
    return "/dashboard/saldo";
  }
  if (type.includes("order") || type.includes("payment") || type.includes("refund")) {
    return safeId ? `/dashboard/pesanan/${safeId}` : "/dashboard/pesanan";
  }
  return "/dashboard/notifikasi";
}

export async function sendWebPushNotification(
  cfg: WebPushVapidConfig,
  sub: WebPushSubscriptionData,
  payload: WebPushPayloadInput,
): Promise<{ ok: true; messageId: string } | { ok: false; invalidToken: boolean; error: string }> {
  if (!isAllowedWebPushEndpoint(sub.endpoint)) {
    return { ok: false, invalidToken: true, error: "BLOCKED_ENDPOINT" };
  }

  let encryptedBody: Buffer;
  let authorization: string;
  try {
    const wirePayload = JSON.stringify({
      title: payload.title.slice(0, 120),
      body: payload.body.slice(0, 260),
      url: payload.url.startsWith("/") && !payload.url.startsWith("//")
        ? payload.url
        : "/dashboard/notifikasi",
      tag: payload.tag ? payload.tag.slice(0, 64) : "ebrystore",
      renotify: typeof payload.renotify === "boolean" ? payload.renotify : false,
      data: payload.data ?? {},
    });
    encryptedBody = encryptWebPushPayload(sub, wirePayload);
    authorization = buildVapidAuthorizationHeader(cfg, sub.endpoint);
  } catch {
    return { ok: false, invalidToken: false, error: "CRYPTO_ERROR" };
  }

  const topic = payload.tag ? payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) : "";
  const headers: Record<string, string> = {
    Authorization: authorization,
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: "86400",
    Urgency: "high",
  };
  if (topic) {
    headers["Topic"] = topic;
  }

  try {
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers,
      body: new Uint8Array(encryptedBody),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (res.status >= 200 && res.status < 300) {
      const loc = res.headers.get("location")?.trim() || `webpush-${res.status}`;
      return { ok: true, messageId: loc.slice(0, 180) };
    }
    const invalidToken = res.status === 404 || res.status === 410;
    return { ok: false, invalidToken, error: `HTTP_${res.status}` };
  } catch {
    return { ok: false, invalidToken: false, error: "NETWORK_ERROR" };
  }
}
