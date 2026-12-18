/**
 * Server-only Composio v3 REST API Client & Encrypted API Key Vault.
 *
 * Keamanan:
 * - Host tujuan dikunci mati ke `https://backend.composio.dev` (zero SSRF).
 * - API key Composio disimpan terenkripsi AES-256-GCM pada `system_settings`
 *   (`key = "studio_composio_config"`) dengan fallback ke env server
 *   (`COMPOSIO_API_KEY` / `COMPOSIO_CONSUMER_API_KEY`).
 * - Plaintext API key TIDAK PERNAH dikirim ke browser atau dicetak ke log.
 */
import { decryptSecret, encryptSecret } from "./crypto.server";
import { safeExternalHref } from "./utils";
import { ALLOWED_COMPOSIO_TOOLKIT_SLUGS } from "./studio-composio.shared";

const COMPOSIO_API_BASE = "https://backend.composio.dev";
const COMPOSIO_TIMEOUT_MS = 25_000;
const SETTINGS_KEY = "studio_composio_config";

export type StoredComposioConfig = {
  apiKeyCiphertext?: string | null;
  entityId?: string;
  authConfigIds?: Record<string, string>;
  updatedAt?: string;
};

export type ComposioRuntimeConfig = {
  configured: boolean;
  source: "db" | "env" | "none";
  apiKey: string | null;
  keyMasked: string | null;
  entityId: string;
  authConfigIds: Record<string, string>;
};

export type ComposioConnectedAccountDTO = {
  id: string;
  toolkitSlug: string;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ComposioAuthConfigDTO = {
  id: string;
  toolkitSlug: string;
  name: string;
  authScheme: string;
};

function maskApiKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 8) return "****";
  return `${clean.slice(0, 4)}****${clean.slice(-4)}`;
}

export async function loadComposioStudioConfig(): Promise<ComposioRuntimeConfig> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  let stored: StoredComposioConfig = {};
  try {
    const { data } = await sb
      .from("system_settings")
      .select("value")
      .eq("key", SETTINGS_KEY)
      .maybeSingle();
    if (data?.value && typeof data.value === "object") {
      stored = data.value as StoredComposioConfig;
    }
  } catch {
    // Abaikan dan fallback ke env server.
  }

  const entityId =
    typeof stored.entityId === "string" && /^[a-zA-Z0-9._-]{3,80}$/.test(stored.entityId.trim())
      ? stored.entityId.trim()
      : "ebrystore_founder";

  const authConfigIds: Record<string, string> = {};
  if (stored.authConfigIds && typeof stored.authConfigIds === "object") {
    for (const [slug, id] of Object.entries(stored.authConfigIds)) {
      const s = slug.trim().toLowerCase();
      if (ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has(s) && typeof id === "string" && id.trim().length >= 4) {
        authConfigIds[s] = id.trim().slice(0, 120);
      }
    }
  }

  const decryptedDbKey = stored.apiKeyCiphertext ? decryptSecret(stored.apiKeyCiphertext) : null;
  if (decryptedDbKey && decryptedDbKey.trim().length >= 8) {
    const key = decryptedDbKey.trim();
    return {
      configured: true,
      source: "db",
      apiKey: key,
      keyMasked: maskApiKey(key),
      entityId,
      authConfigIds,
    };
  }

  const envKey = (
    process.env["COMPOSIO_API_KEY"] ||
    process.env["COMPOSIO_CONSUMER_API_KEY"] ||
    ""
  ).trim();
  if (envKey.length >= 8) {
    return {
      configured: true,
      source: "env",
      apiKey: envKey,
      keyMasked: maskApiKey(envKey),
      entityId,
      authConfigIds,
    };
  }

  return {
    configured: false,
    source: "none",
    apiKey: null,
    keyMasked: null,
    entityId,
    authConfigIds,
  };
}

export async function saveComposioStudioConfig(input: {
  apiKey?: string | null;
  clearApiKey?: boolean;
  entityId?: string;
  authConfigIds?: Record<string, string>;
}): Promise<{ ok: true; keyMasked: string | null; configured: boolean } | { ok: false; error: string }> {
  const current = await loadComposioStudioConfig();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  let existingCiphertext: string | null = null;
  try {
    const { data } = await sb
      .from("system_settings")
      .select("value")
      .eq("key", SETTINGS_KEY)
      .maybeSingle();
    existingCiphertext = (data?.value as StoredComposioConfig | null)?.apiKeyCiphertext ?? null;
  } catch {
    existingCiphertext = null;
  }

  let nextCiphertext = existingCiphertext;
  if (input.clearApiKey) {
    nextCiphertext = null;
  } else if (typeof input.apiKey === "string" && input.apiKey.trim().length > 0) {
    const encrypted = encryptSecret(input.apiKey.trim());
    if (!encrypted) {
      return { ok: false, error: "Kunci enkripsi server belum siap untuk menyimpan API key." };
    }
    nextCiphertext = encrypted;
  }

  const nextEntityId =
    input.entityId && /^[a-zA-Z0-9._-]{3,80}$/.test(input.entityId.trim())
      ? input.entityId.trim()
      : current.entityId;

  const nextAuthConfigs: Record<string, string> = { ...current.authConfigIds };
  if (input.authConfigIds) {
    for (const [slug, val] of Object.entries(input.authConfigIds)) {
      const s = slug.trim().toLowerCase();
      if (!ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has(s)) continue;
      if (val.trim()) nextAuthConfigs[s] = val.trim().slice(0, 120);
      else delete nextAuthConfigs[s];
    }
  }

  const payload: StoredComposioConfig = {
    apiKeyCiphertext: nextCiphertext,
    entityId: nextEntityId,
    authConfigIds: nextAuthConfigs,
    updatedAt: new Date().toISOString(),
  };

  const { error } = await sb
    .from("system_settings")
    .upsert({ key: SETTINGS_KEY, value: payload }, { onConflict: "key" });

  if (error) {
    return { ok: false, error: "Gagal menyimpan konfigurasi Composio ke database." };
  }

  const reloaded = await loadComposioStudioConfig();
  return { ok: true, keyMasked: reloaded.keyMasked, configured: reloaded.configured };
}

async function composioFetch<T>(
  apiKey: string,
  path: string,
  options?: { method?: "GET" | "POST" | "DELETE"; body?: unknown },
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const safePath = path.startsWith("/") ? path : `/${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPOSIO_TIMEOUT_MS);

  try {
    const res = await fetch(`${COMPOSIO_API_BASE}${safePath}`, {
      method: options?.method ?? "GET",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "x-api-key": apiKey,
        Accept: "application/json",
        ...(options?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });

    const rawText = await res.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const msg =
        (parsed as { error?: { message?: string }; message?: string } | null)?.error?.message ??
        (parsed as { message?: string } | null)?.message ??
        `Composio API HTTP ${res.status}`;
      return { ok: false, status: res.status, error: String(msg).slice(0, 180) };
    }

    return { ok: true, data: parsed as T };
  } catch (err) {
    const isAbort = (err as Error)?.name === "AbortError";
    return {
      ok: false,
      status: 504,
      error: isAbort ? "Koneksi ke Composio timeout." : "Composio API tidak dapat dijangkau.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function listComposioConnectedAccounts(): Promise<{
  ok: boolean;
  configured: boolean;
  accounts: ComposioConnectedAccountDTO[];
  error?: string;
}> {
  const cfg = await loadComposioStudioConfig();
  if (!cfg.configured || !cfg.apiKey) {
    return { ok: true, configured: false, accounts: [] };
  }

  const res = await composioFetch<{ items?: Array<Record<string, unknown>> }>(
    cfg.apiKey,
    `/api/v3/connected_accounts?user_ids=${encodeURIComponent(cfg.entityId)}&limit=50`,
  );
  if (!res.ok) {
    return { ok: false, configured: true, accounts: [], error: res.error };
  }

  const items = Array.isArray(res.data?.items) ? res.data.items : [];
  const accounts: ComposioConnectedAccountDTO[] = items.map((item) => {
    const toolkit = item.toolkit as { slug?: string } | undefined;
    return {
      id: String(item.id ?? ""),
      toolkitSlug: String(toolkit?.slug ?? item.toolkit_slug ?? item.appName ?? "").toLowerCase(),
      status: String(item.status ?? "UNKNOWN").toUpperCase(),
      createdAt: typeof item.created_at === "string" ? item.created_at : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at : null,
    };
  });

  return { ok: true, configured: true, accounts };
}

export async function listComposioAuthConfigs(): Promise<{
  ok: boolean;
  configs: ComposioAuthConfigDTO[];
  error?: string;
}> {
  const cfg = await loadComposioStudioConfig();
  if (!cfg.configured || !cfg.apiKey) {
    return { ok: false, configs: [], error: "COMPOSIO_API_KEY belum dikonfigurasi." };
  }

  const res = await composioFetch<{ items?: Array<Record<string, unknown>> }>(
    cfg.apiKey,
    "/api/v3/auth_configs?limit=100",
  );
  if (!res.ok) {
    return { ok: false, configs: [], error: res.error };
  }

  const items = Array.isArray(res.data?.items) ? res.data.items : [];
  const configs: ComposioAuthConfigDTO[] = items.map((item) => {
    const toolkit = item.toolkit as { slug?: string } | undefined;
    return {
      id: String(item.id ?? ""),
      toolkitSlug: String(toolkit?.slug ?? item.toolkit_slug ?? "").toLowerCase(),
      name: String(item.name ?? toolkit?.slug ?? "Auth Config"),
      authScheme: String(item.auth_scheme ?? "OAUTH2"),
    };
  });

  return { ok: true, configs };
}

/**
 * Membuat hosted OAuth Connect Link asli dari Composio v3 (`/api/v3/connected_accounts/link`)
 * agar Founder bisa login Gmail, LinkedIn, Instagram, Google Drive, Sheets, Calendar, atau Notion dalam 1 klik.
 */
export async function createComposioConnectLink(input: {
  toolkitSlug: string;
  authConfigId?: string | null;
  callbackUrl?: string | null;
}): Promise<
  | { ok: true; redirectUrl: string; connectedAccountId: string | null; expiresAt: string | null }
  | { ok: false; error: string }
> {
  const slug = input.toolkitSlug.trim().toLowerCase();
  if (!ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has(slug)) {
    return { ok: false, error: "Toolkit Composio tidak ada di allowlist Studio." };
  }

  const cfg = await loadComposioStudioConfig();
  if (!cfg.configured || !cfg.apiKey) {
    return { ok: false, error: "Simpan Composio API Key terlebih dahulu di tab Koneksi Composio." };
  }

  let authConfigId = input.authConfigId?.trim() || cfg.authConfigIds[slug] || "";
  if (!authConfigId) {
    const configsRes = await listComposioAuthConfigs();
    if (configsRes.ok) {
      const matched = configsRes.configs.find((c) => c.toolkitSlug === slug);
      if (matched) authConfigId = matched.id;
    }
  }

  if (!authConfigId) {
    return {
      ok: false,
      error: `Auth Config untuk toolkit '${slug}' belum ditemukan di project Composio Anda. Aktifkan '${slug}' di dashboard.composio.dev (Auth Configs) lalu klik Sinkronkan.`,
    };
  }

  const safeCallback = input.callbackUrl ? safeExternalHref(input.callbackUrl) : null;
  const res = await composioFetch<{
    redirect_url?: string;
    connected_account_id?: string;
    expires_at?: string;
  }>(cfg.apiKey, "/api/v3/connected_accounts/link", {
    method: "POST",
    body: {
      auth_config_id: authConfigId,
      user_id: cfg.entityId,
      ...(safeCallback ? { callback_url: safeCallback } : {}),
    },
  });

  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  const redirectUrl = safeExternalHref(res.data?.redirect_url ?? null);
  if (!redirectUrl) {
    return { ok: false, error: "Composio tidak mengembalikan redirect_url HTTPS yang valid." };
  }

  return {
    ok: true,
    redirectUrl,
    connectedAccountId: res.data?.connected_account_id ?? null,
    expiresAt: res.data?.expires_at ?? null,
  };
}

/** Eksekusi action Composio v3 (`/api/v3/tools/execute/{tool_slug}`). */
export async function executeComposioTool(input: {
  toolSlug: string;
  arguments: Record<string, unknown>;
  connectedAccountId?: string | null;
}): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  const toolSlug = input.toolSlug.trim().toUpperCase();
  if (!/^[A-Z0-9_]{3,80}$/.test(toolSlug)) {
    return { ok: false, error: "Nama tool Composio tidak valid." };
  }

  const cfg = await loadComposioStudioConfig();
  if (!cfg.configured || !cfg.apiKey) {
    return { ok: false, error: "Composio API Key belum dikonfigurasi." };
  }

  const res = await composioFetch<Record<string, unknown>>(
    cfg.apiKey,
    `/api/v3/tools/execute/${encodeURIComponent(toolSlug)}`,
    {
      method: "POST",
      body: {
        user_id: cfg.entityId,
        ...(input.connectedAccountId ? { connected_account_id: input.connectedAccountId } : {}),
        arguments: input.arguments,
      },
    },
  );

  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  const payload = res.data ?? {};
  if (payload.successful === false) {
    const errText = typeof payload.error === "string" ? payload.error : "Eksekusi tool Composio gagal.";
    return { ok: false, error: errText.slice(0, 180) };
  }

  return { ok: true, data: payload };
}

export async function sendEmailViaComposioGmail(input: {
  to: string;
  subject: string;
  body: string;
  threadId?: string | null;
}): Promise<{ ok: true; messageId: string | null; threadId: string | null } | { ok: false; error: string }> {
  const res = await executeComposioTool({
    toolSlug: "GMAIL_SEND_EMAIL",
    arguments: {
      recipient_email: input.to,
      subject: input.subject,
      body: input.body,
      is_html: false,
      ...(input.threadId ? { thread_id: input.threadId } : {}),
    },
  });
  if (!res.ok) return res;

  const blob = JSON.stringify(res.data);
  const messageId = blob.match(/"(?:id|messageId|message_id)"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  const threadId = blob.match(/"(?:threadId|thread_id)"\s*:\s*"([^"]+)"/)?.[1] ?? input.threadId ?? null;
  return { ok: true, messageId, threadId };
}

export async function createDraftViaComposioGmail(input: {
  to: string;
  subject: string;
  body: string;
  threadId?: string | null;
}): Promise<{ ok: true; draftId: string | null } | { ok: false; error: string }> {
  const res = await executeComposioTool({
    toolSlug: "GMAIL_CREATE_EMAIL_DRAFT",
    arguments: {
      recipient_email: input.to,
      subject: input.subject,
      body: input.body,
      is_html: false,
      ...(input.threadId ? { thread_id: input.threadId } : {}),
    },
  });
  if (!res.ok) return res;

  const blob = JSON.stringify(res.data);
  const draftId = blob.match(/"(?:id|draftId|draft_id)"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  return { ok: true, draftId };
}

export async function fetchGmailMessagesViaComposio(input: {
  query: string;
  maxResults?: number;
}): Promise<
  | {
      ok: true;
      messages: Array<{ id: string; threadId: string | null; sender: string; snippet: string }>;
    }
  | { ok: false; error: string }
> {
  const res = await executeComposioTool({
    toolSlug: "GMAIL_FETCH_EMAILS",
    arguments: {
      query: input.query,
      max_results: Math.min(20, Math.max(1, input.maxResults ?? 10)),
      include_spam_trash: false,
    },
  });
  if (!res.ok) return res;

  const inner = (res.data.data ?? res.data) as Record<string, unknown>;
  const rawList = (
    Array.isArray(inner.messages)
      ? inner.messages
      : Array.isArray(inner.emails)
        ? inner.emails
        : Array.isArray(res.data.messages)
          ? res.data.messages
          : []
  ) as Array<Record<string, unknown>>;

  const messages = rawList.map((m) => ({
    id: String(m.messageId ?? m.id ?? ""),
    threadId: typeof m.threadId === "string" ? m.threadId : typeof m.thread_id === "string" ? m.thread_id : null,
    sender: String(m.sender ?? m.from ?? ""),
    snippet: String(m.preview ?? m.snippet ?? m.messageText ?? "").slice(0, 320),
  }));

  return { ok: true, messages };
}

export async function readGoogleSheetViaComposio(input: {
  spreadsheetId: string;
  range: string;
}): Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }> {
  const res = await executeComposioTool({
    toolSlug: "GOOGLESHEETS_BATCH_GET",
    arguments: {
      spreadsheet_id: input.spreadsheetId.trim(),
      ranges: [input.range.trim()],
    },
  });
  if (!res.ok) return res;

  const inner = (res.data.data ?? res.data) as Record<string, unknown>;
  const valueRanges = (
    Array.isArray(inner.valueRanges)
      ? inner.valueRanges
      : Array.isArray((inner.response_data as Record<string, unknown> | undefined)?.valueRanges)
        ? ((inner.response_data as Record<string, unknown>).valueRanges as unknown[])
        : []
  ) as Array<{ values?: unknown[][] }>;

  const rawValues = valueRanges[0]?.values ?? [];
  const rows = rawValues.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : []));
  return { ok: true, rows };
}

export async function publishLinkedInViaComposio(commentary: string) {
  return executeComposioTool({
    toolSlug: "LINKEDIN_CREATE_LINKED_IN_POST",
    arguments: {
      commentary: commentary.slice(0, 2900),
      visibility: "PUBLIC",
    },
  });
}

export async function publishTwitterViaComposio(text: string) {
  return executeComposioTool({
    toolSlug: "TWITTER_CREATION_OF_A_POST",
    arguments: {
      text: text.slice(0, 280),
    },
  });
}

export async function archiveCopyToGoogleDriveViaComposio(input: {
  fileName: string;
  content: string;
}) {
  return executeComposioTool({
    toolSlug: "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT",
    arguments: {
      file_name: input.fileName.slice(0, 120),
      text_content: input.content.slice(0, 15_000),
      mime_type: "text/plain",
    },
  });
}

export async function publishInstagramViaComposio(input: {
  imageUrl: string;
  caption: string;
  isStory: boolean;
}): Promise<{ ok: true; mediaId: string | null } | { ok: false; error: string }> {
  const createRes = await executeComposioTool({
    toolSlug: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
    arguments: {
      image_url: input.imageUrl,
      ...(input.isStory ? { media_type: "STORIES" } : { caption: input.caption.slice(0, 2100) }),
    },
  });
  if (!createRes.ok) return createRes;

  const blob = JSON.stringify(createRes.data);
  const creationId = blob.match(/"(?:id|creation_id)"\s*:\s*"([^"]+)"/)?.[1];
  if (!creationId) {
    return {
      ok: false,
      error: "Instagram tidak mengembalikan creation_id. Pastikan akun Instagram Business aktif di Composio.",
    };
  }

  const pubRes = await executeComposioTool({
    toolSlug: "INSTAGRAM_CREATE_POST",
    arguments: { creation_id: creationId },
  });
  if (!pubRes.ok) return pubRes;

  const pubBlob = JSON.stringify(pubRes.data);
  const mediaId = pubBlob.match(/"id"\s*:\s*"([^"]+)"/)?.[1] ?? creationId;
  return { ok: true, mediaId };
}
