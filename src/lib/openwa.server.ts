/**
 * Server-only HTTP client untuk gateway self-hosted `rmyndharis/OpenWA` (v0.35+).
 *
 * Keamanan:
 * - Base URL dan API key dibaca ketat dari environment server (`OPENWA_BASE_URL`
 *   dan `OPENWA_API_KEY`) sehingga antarmuka admin tidak pernah bisa membelokkan
 *   request ke host internal sembarangan (zero SSRF).
 * - Seluruh request memakai timeout eksplisit dan `redirect: "error"`.
 * - Pesan error yang dikembalikan disanitasi agar API key/detail internal tidak bocor.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export type OpenWaSessionStatus =
  | "created"
  | "initializing"
  | "qr_ready"
  | "authenticating"
  | "ready"
  | "disconnected"
  | "action_required"
  | "failed";

export type OpenWaAccountRestriction = {
  type?: string;
  message?: string;
  expiresAt?: string | null;
} | null;

export type OpenWaSessionDTO = {
  id: string;
  name: string;
  status: OpenWaSessionStatus;
  phone: string | null;
  pushName: string | null;
  connectedAt: string | null;
  lastActive: string | null;
  lastError: string | null;
  restriction: OpenWaAccountRestriction;
  engineLoaded: boolean;
};

export type OpenWaHealthDTO = {
  ok: boolean;
  configured: boolean;
  baseUrlLabel: string;
  statusText: string;
};

export type OpenWaRuntimeEnv = {
  baseUrl: string;
  apiKey: string;
  baseUrlLabel: string;
};

const REQUEST_TIMEOUT_MS = 12_000;

/**
 * Validasi `OPENWA_BASE_URL` dari environment server:
 * - Diizinkan: `http://127.0.0.1:<port>` atau `http://localhost:<port>` untuk VPS lokal,
 *   ATAU `https://<public-host>` (tanpa kredensial embedded).
 * - Ditolak: link-local metadata `169.254.169.254`, skema non-http(s), atau `http://` ke host non-loopback.
 */
export function parseSafeOpenWaBaseUrl(rawUrl: string | undefined): {
  ok: true;
  baseUrl: string;
  label: string;
} | {
  ok: false;
  reason: string;
} {
  const value = (rawUrl ?? "").trim();
  if (!value) {
    return { ok: false, reason: "OPENWA_BASE_URL belum dikonfigurasi." };
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, reason: "Format OPENWA_BASE_URL tidak valid." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "OPENWA_BASE_URL tidak boleh memuat kredensial." };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host.startsWith("169.254.") || host === "metadata.google.internal") {
    return { ok: false, reason: "Host metadata tidak diizinkan." };
  }
  const isLoopback = host === "127.0.0.1" || host === "localhost";
  if (parsed.protocol === "http:") {
    if (!isLoopback) {
      return { ok: false, reason: "HTTP polos hanya diizinkan untuk loopback 127.0.0.1 / localhost." };
    }
  } else if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Protokol OPENWA_BASE_URL harus http (loopback) atau https." };
  }

  const normalized = parsed.origin + parsed.pathname.replace(/\/+$/, "");
  return {
    ok: true,
    baseUrl: normalized,
    label: isLoopback ? `${parsed.hostname}:${parsed.port || "2785"} (lokal VPS)` : parsed.host,
  };
}

export function readOpenWaRuntimeEnv(): OpenWaRuntimeEnv | null {
  const apiKey = (process.env.OPENWA_API_KEY ?? "").trim();
  if (!apiKey) return null;
  const parsed = parseSafeOpenWaBaseUrl(process.env.OPENWA_BASE_URL || "http://127.0.0.1:2785");
  if (!parsed.ok) return null;
  return {
    baseUrl: parsed.baseUrl,
    apiKey,
    baseUrlLabel: parsed.label,
  };
}

export class OpenWaError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 500, code = "OPENWA_ERROR") {
    super(message);
    this.name = "OpenWaError";
    this.status = status;
    this.code = code;
  }
}

async function openWaRequest<T>(
  env: OpenWaRuntimeEnv,
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const url = `${env.baseUrl}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        "X-API-Key": env.apiKey,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      redirect: "error",
      signal: controller.signal,
    });

    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }

    if (!res.ok) {
      const msg =
        typeof (json as { message?: unknown })?.message === "string"
          ? String((json as { message?: string }).message)
          : Array.isArray((json as { message?: unknown })?.message)
            ? ((json as { message: string[] }).message[0] ?? `HTTP ${res.status}`)
            : `Gateway OpenWA merespons HTTP ${res.status}`;
      throw new OpenWaError(msg.slice(0, 220), res.status, `OPENWA_HTTP_${res.status}`);
    }

    return json as T;
  } catch (err) {
    if (err instanceof OpenWaError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new OpenWaError("Koneksi ke OpenWA timeout.", 504, "OPENWA_TIMEOUT");
    }
    throw new OpenWaError("Gateway OpenWA tidak dapat dijangkau.", 503, "OPENWA_UNREACHABLE");
  } finally {
    clearTimeout(timer);
  }
}

export async function checkOpenWaHealth(): Promise<OpenWaHealthDTO> {
  const env = readOpenWaRuntimeEnv();
  if (!env) {
    return {
      ok: false,
      configured: false,
      baseUrlLabel: "Belum dikonfigurasi",
      statusText: "OPENWA_API_KEY belum disetel di server",
    };
  }
  try {
    const res = await openWaRequest<{ status?: string; details?: Record<string, unknown> }>(
      env,
      "/api/health/ready",
      { timeoutMs: 5_000 },
    );
    const ready = res?.status === "ok";
    return {
      ok: ready,
      configured: true,
      baseUrlLabel: env.baseUrlLabel,
      statusText: ready ? "Terhubung (Siap)" : "Gateway belum siap",
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      baseUrlLabel: env.baseUrlLabel,
      statusText: err instanceof OpenWaError ? err.message : "Tidak dapat menjangkau OpenWA",
    };
  }
}

export async function listOpenWaSessions(): Promise<OpenWaSessionDTO[]> {
  const env = readOpenWaRuntimeEnv();
  if (!env) return [];
  const data = await openWaRequest<OpenWaSessionDTO[] | { data?: OpenWaSessionDTO[] }>(
    env,
    "/api/sessions",
  );
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.data)) return data.data;
  return [];
}

export async function getOpenWaSession(sessionId: string): Promise<OpenWaSessionDTO | null> {
  const env = readOpenWaRuntimeEnv();
  if (!env) return null;
  try {
    return await openWaRequest<OpenWaSessionDTO>(
      env,
      `/api/sessions/${encodeURIComponent(sessionId)}`,
    );
  } catch (err) {
    if (err instanceof OpenWaError && err.status === 404) return null;
    throw err;
  }
}

export async function ensureOpenWaSession(
  sessionName: string,
  existingSessionId?: string | null,
): Promise<OpenWaSessionDTO> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");

  if (existingSessionId) {
    const found = await getOpenWaSession(existingSessionId);
    if (found) return found;
  }

  const all = await listOpenWaSessions();
  const byName = all.find((s) => s.name === sessionName);
  if (byName) return byName;

  return openWaRequest<OpenWaSessionDTO>(env, "/api/sessions", {
    method: "POST",
    body: {
      name: sessionName,
      config: {
        autoRejectCalls: true,
        maxReconnectAttempts: 10,
        reconnectBaseDelay: 5000,
        linkPreview: false,
      },
    },
  });
}

export async function startOpenWaSession(sessionId: string): Promise<OpenWaSessionDTO> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  return openWaRequest<OpenWaSessionDTO>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/start`,
    { method: "POST", timeoutMs: 25_000 },
  );
}

export async function stopOpenWaSession(sessionId: string): Promise<void> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  await openWaRequest(env, `/api/sessions/${encodeURIComponent(sessionId)}/stop`, {
    method: "POST",
  });
}

export async function logoutOpenWaSession(sessionId: string): Promise<void> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  await openWaRequest(env, `/api/sessions/${encodeURIComponent(sessionId)}/logout`, {
    method: "POST",
  });
}

export async function getOpenWaSessionQr(
  sessionId: string,
): Promise<{ qrCode: string; status: OpenWaSessionStatus } | null> {
  const env = readOpenWaRuntimeEnv();
  if (!env) return null;
  try {
    return await openWaRequest<{ qrCode: string; status: OpenWaSessionStatus }>(
      env,
      `/api/sessions/${encodeURIComponent(sessionId)}/qr`,
    );
  } catch (err) {
    if (err instanceof OpenWaError && (err.status === 404 || err.status === 400)) {
      return null;
    }
    throw err;
  }
}

export async function requestOpenWaPairingCode(
  sessionId: string,
  phoneNumberDigits: string,
): Promise<{ pairingCode: string; status: string }> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  return openWaRequest<{ pairingCode: string; status: string }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/pairing-code`,
    {
      method: "POST",
      body: { phoneNumber: phoneNumberDigits },
      timeoutMs: 25_000,
    },
  );
}

export async function checkOpenWaNumber(
  sessionId: string,
  phoneNumberDigits: string,
): Promise<{ number: string; exists: boolean; whatsappId: string | null }> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  return openWaRequest<{ number: string; exists: boolean; whatsappId: string | null }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/contacts/check/${encodeURIComponent(phoneNumberDigits)}`,
  );
}

export async function sendOpenWaText(
  sessionId: string,
  chatId: string,
  text: string,
  opts?: { quotedMessageId?: string | null },
): Promise<{ messageId: string; timestamp: number }> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  return openWaRequest<{ messageId: string; timestamp: number }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/messages/send-text`,
    {
      method: "POST",
      body: {
        chatId,
        text,
        linkPreview: false,
        ...(opts?.quotedMessageId ? { quotedMessageId: opts.quotedMessageId } : {}),
      },
      timeoutMs: 20_000,
    },
  );
}

export type OpenWaMediaInput = {
  chatId: string;
  base64?: string;
  url?: string;
  mimetype?: string;
  filename?: string;
  caption?: string;
  quotedMessageId?: string | null;
};

export async function sendOpenWaImage(
  sessionId: string,
  input: OpenWaMediaInput,
): Promise<{ messageId: string; timestamp: number }> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  if (!input.base64 && !input.url) {
    throw new OpenWaError("Media gambar wajib menyertakan base64 atau url.", 400, "OPENWA_INVALID_MEDIA");
  }
  return openWaRequest<{ messageId: string; timestamp: number }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/messages/send-image`,
    {
      method: "POST",
      body: {
        chatId: input.chatId,
        ...(input.base64 ? { base64: input.base64 } : {}),
        ...(input.url ? { url: input.url } : {}),
        ...(input.mimetype ? { mimetype: input.mimetype } : {}),
        ...(input.filename ? { filename: input.filename } : {}),
        ...(input.caption ? { caption: input.caption.slice(0, 1024) } : {}),
        ...(input.quotedMessageId ? { quotedMessageId: input.quotedMessageId } : {}),
      },
      timeoutMs: 25_000,
    },
  );
}

export type OpenWaAlbumItemInput = {
  base64?: string;
  url?: string;
  mimetype?: string;
  filename?: string;
  caption?: string;
};

export async function sendOpenWaAlbum(
  sessionId: string,
  chatId: string,
  items: OpenWaAlbumItemInput[],
): Promise<{ messageIds?: string[]; messageId?: string }> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  const cleanItems = items.filter((item) => item.base64 || item.url).slice(0, 4);
  if (cleanItems.length < 2) {
    throw new OpenWaError("Album membutuhkan minimal 2 gambar.", 400, "OPENWA_INVALID_ALBUM");
  }
  return openWaRequest<{ messageIds?: string[]; messageId?: string }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/messages/send-album`,
    {
      method: "POST",
      body: {
        chatId,
        items: cleanItems.map((it) => ({
          ...(it.base64 ? { base64: it.base64 } : {}),
          ...(it.url ? { url: it.url } : {}),
          ...(it.mimetype ? { mimetype: it.mimetype } : {}),
          ...(it.filename ? { filename: it.filename } : {}),
          ...(it.caption ? { caption: it.caption.slice(0, 1024) } : {}),
        })),
      },
      timeoutMs: 30_000,
    },
  );
}

export type OpenWaWebhookDTO = {
  id: string;
  sessionId?: string;
  url: string;
  events: string[];
  active: boolean;
  retryCount?: number;
  createdAt?: string;
};

export async function listOpenWaWebhooks(sessionId: string): Promise<OpenWaWebhookDTO[]> {
  const env = readOpenWaRuntimeEnv();
  if (!env) return [];
  const data = await openWaRequest<OpenWaWebhookDTO[] | { data?: OpenWaWebhookDTO[] }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/webhooks`,
  );
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.data)) return data.data;
  return [];
}

export async function createOpenWaWebhook(
  sessionId: string,
  input: { url: string; events: string[]; secret: string; retryCount?: number },
): Promise<OpenWaWebhookDTO> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  // OpenWA menggunakan NestJS ValidationPipe(forbidNonWhitelisted: true);
  // CreateWebhookDto hanya menerima: url, events, secret, headers, filters, retryCount (tanpa `active`).
  return openWaRequest<OpenWaWebhookDTO>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/webhooks`,
    {
      method: "POST",
      body: {
        url: input.url,
        events: input.events,
        secret: input.secret,
        retryCount: input.retryCount ?? 3,
      },
      timeoutMs: 15_000,
    },
  );
}

/**
 * Resolusi nomor telepon asli (E.164 digit) dari daftar chat OpenWA untuk JID `@lid`
 * agar pesanan tamu & pengiriman pasca-bayar memakai nomor WhatsApp nyata, bukan ID LID.
 */
export async function resolveOpenWaChatPhone(
  sessionId: string,
  chatId: string,
): Promise<string | null> {
  const env = readOpenWaRuntimeEnv();
  if (!env || !sessionId || !chatId) return null;
  try {
    const res = await openWaRequest<
      Array<{ id?: string; phone?: string | null }> | { data?: Array<{ id?: string; phone?: string | null }> }
    >(env, `/api/sessions/${encodeURIComponent(sessionId)}/chats?limit=100`, {
      timeoutMs: 8_000,
    });
    const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
    const target = chatId.trim().toLowerCase();
    const hit = list.find((c) => typeof c?.id === "string" && c.id.trim().toLowerCase() === target);
    return typeof hit?.phone === "string" && hit.phone.trim() ? hit.phone.trim() : null;
  } catch {
    return null;
  }
}

export async function deleteOpenWaWebhook(sessionId: string, webhookId: string): Promise<void> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  await openWaRequest(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/webhooks/${encodeURIComponent(webhookId)}`,
    { method: "DELETE", timeoutMs: 15_000 },
  );
}

export async function testOpenWaWebhook(
  sessionId: string,
  webhookId: string,
): Promise<{ success?: boolean; statusCode?: number; error?: string }> {
  const env = readOpenWaRuntimeEnv();
  if (!env) throw new OpenWaError("OPENWA_API_KEY belum dikonfigurasi di server.", 503, "OPENWA_UNCONFIGURED");
  return openWaRequest<{ success?: boolean; statusCode?: number; error?: string }>(
    env,
    `/api/sessions/${encodeURIComponent(sessionId)}/webhooks/${encodeURIComponent(webhookId)}/test`,
    { method: "POST", timeoutMs: 15_000 },
  );
}

/**
 * Verifikasi fail-closed signature webhook OpenWA (`X-OpenWA-Signature: sha256=<hex>`).
 * Mengembalikan `false` jika secret kosong, header hilang, format salah, atau HMAC tidak cocok.
 */
export function verifyOpenWaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  const cleanSecret = (secret ?? "").trim();
  const cleanSig = (signatureHeader ?? "").trim();
  if (!cleanSecret || !cleanSig) return false;
  if (!cleanSig.startsWith("sha256=")) return false;

  const providedHex = cleanSig.slice("sha256=".length);
  if (!/^[a-f0-9]{64}$/i.test(providedHex)) return false;

  const expectedHex = createHmac("sha256", cleanSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(providedHex.toLowerCase(), "hex");
  const b = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
