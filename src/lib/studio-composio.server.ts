/**
 * Server-only Composio Dual-Mode Client & Encrypted API Key Vault.
 *
 * Mendukung otomatis kedua jenis kunci resmi Composio:
 * 1. `ck_...` (Consumer / Connect API Key) -> Streamable HTTP MCP pada
 *    `https://connect.composio.dev/mcp` (`x-consumer-api-key`), 1-klik OAuth
 *    tanpa perlu membuat Auth Config manual.
 * 2. `ak_...` (Project API Key) -> REST API v3 pada
 *    `https://backend.composio.dev/api/v3/...` (`x-api-key`).
 *
 * Keamanan:
 * - Host tujuan dikunci mati ke dua host resmi Composio di atas (zero SSRF).
 * - API key disimpan terenkripsi AES-256-GCM pada `system_settings`
 *   (`key = "studio_composio_config"`) dengan fallback env server.
 * - Plaintext API key TIDAK PERNAH dikirim ke browser atau dicetak ke log.
 */
import { randomUUID } from "node:crypto";
import { decryptSecret, encryptSecret } from "./crypto.server";
import { safeExternalHref } from "./utils";
import {
  ALLOWED_COMPOSIO_TOOLKIT_SLUGS,
  COMPOSIO_TOOLKIT_CATALOG,
} from "./studio-composio.shared";

const COMPOSIO_API_BASE = "https://backend.composio.dev";
const COMPOSIO_CONSUMER_MCP_URL = "https://connect.composio.dev/mcp";
const COMPOSIO_TIMEOUT_MS = 25_000;
const SETTINGS_KEY = "studio_composio_config";

export type ComposioKeyMode = "consumer_mcp" | "project_v3";

export function detectComposioKeyMode(apiKey: string | null | undefined): ComposioKeyMode {
  const clean = (apiKey ?? "").trim();
  return clean.startsWith("ck_") ? "consumer_mcp" : "project_v3";
}

export type StoredComposioConfig = {
  apiKeyCiphertext?: string | null;
  entityId?: string;
  authConfigIds?: Record<string, string>;
  updatedAt?: string;
};

export type ComposioRuntimeConfig = {
  configured: boolean;
  source: "db" | "env" | "none";
  keyMode: ComposioKeyMode;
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
      keyMode: detectComposioKeyMode(key),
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
      keyMode: detectComposioKeyMode(envKey),
      apiKey: envKey,
      keyMasked: maskApiKey(envKey),
      entityId,
      authConfigIds,
    };
  }

  return {
    configured: false,
    source: "none",
    keyMode: "consumer_mcp",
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
}): Promise<
  | { ok: true; keyMasked: string | null; configured: boolean; keyMode: ComposioKeyMode }
  | { ok: false; error: string }
> {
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
  return {
    ok: true,
    keyMasked: reloaded.keyMasked,
    configured: reloaded.configured,
    keyMode: reloaded.keyMode,
  };
}

/* -------------------------------------------------------------------------- */
/* Transport 1: Consumer Key (`ck_...`) -> Streamable HTTP MCP                */
/* -------------------------------------------------------------------------- */

async function callComposioConsumerMcpTool(
  consumerApiKey: string,
  toolName: string,
  toolArgs: Record<string, unknown>,
): Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPOSIO_TIMEOUT_MS);

  try {
    const res = await fetch(COMPOSIO_CONSUMER_MCP_URL, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "x-consumer-api-key": consumerApiKey,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: randomUUID(),
        method: "tools/call",
        params: {
          name: toolName,
          arguments: toolArgs,
        },
      }),
    });

    const rawText = await res.text();
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: "Consumer API Key Composio ditolak (401). Periksa kembali key Anda." };
      }
      return { ok: false, error: `Composio Consumer MCP HTTP ${res.status}` };
    }

    let rpcObj: Record<string, unknown> | null = null;
    if (rawText.trim().startsWith("{")) {
      rpcObj = JSON.parse(rawText) as Record<string, unknown>;
    } else {
      const dataLines = rawText
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .filter((l) => l && l !== "[DONE]");
      for (let i = dataLines.length - 1; i >= 0; i -= 1) {
        try {
          rpcObj = JSON.parse(dataLines[i]!) as Record<string, unknown>;
          break;
        } catch {
          // Lanjut cek frame sebelumnya
        }
      }
    }

    if (!rpcObj) return { ok: false, error: "Respons Composio MCP tidak dapat dibaca." };
    if (rpcObj.error && typeof rpcObj.error === "object") {
      const msg = (rpcObj.error as { message?: string }).message ?? "Composio MCP error";
      return { ok: false, error: String(msg).slice(0, 180) };
    }

    const resultObj = (rpcObj.result ?? {}) as {
      isError?: boolean;
      content?: Array<{ type?: string; text?: string }>;
    };
    const firstText = resultObj.content?.find((c) => typeof c.text === "string")?.text ?? "";
    let parsedInner: Record<string, unknown> = {};
    if (firstText.trim().startsWith("{")) {
      try {
        parsedInner = JSON.parse(firstText) as Record<string, unknown>;
      } catch {
        parsedInner = { raw: firstText };
      }
    } else if (firstText) {
      parsedInner = { raw: firstText };
    }

    if (resultObj.isError || parsedInner.successful === false) {
      const extractInnerMessage = (rawErr: unknown): string | null => {
        if (!rawErr) return null;
        if (typeof rawErr === "string") {
          const trimmed = rawErr.trim();
          if (!trimmed) return null;
          if (trimmed.startsWith("{")) {
            try {
              const nested = JSON.parse(trimmed) as Record<string, unknown>;
              const nestedErr = nested.error as Record<string, unknown> | string | undefined;
              if (typeof nestedErr === "string" && nestedErr.trim()) return nestedErr.trim();
              if (nestedErr && typeof nestedErr === "object" && typeof nestedErr.message === "string") {
                const code = nestedErr.code ? `(${nestedErr.code}) ` : "";
                return `${code}${nestedErr.message}`.trim();
              }
              if (typeof nested.message === "string" && nested.message.trim()) return nested.message.trim();
            } catch {
              // fallback ke string mentah di bawah
            }
          }
          return trimmed;
        }
        if (typeof rawErr === "object") {
          const obj = rawErr as Record<string, unknown>;
          if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
          if (obj.error) return extractInnerMessage(obj.error);
        }
        return null;
      };

      const innerData = parsedInner.data as { results?: Array<Record<string, unknown>> } | undefined;
      const firstResult = Array.isArray(innerData?.results) ? innerData.results[0] : undefined;
      const firstResp = firstResult?.response as Record<string, unknown> | undefined;

      const detailedErr =
        extractInnerMessage(firstResult?.error) ||
        extractInnerMessage(firstResp?.error) ||
        extractInnerMessage((firstResp?.data as Record<string, unknown> | undefined)?.error) ||
        extractInnerMessage(parsedInner.error) ||
        (typeof parsedInner.raw === "string" && parsedInner.raw.trim() ? parsedInner.raw.trim() : null) ||
        "Eksekusi Composio MCP gagal.";

      return { ok: false, error: detailedErr.slice(0, 240) };
    }

    return { ok: true, payload: parsedInner };
  } catch (err) {
    return {
      ok: false,
      error:
        (err as Error)?.name === "AbortError"
          ? "Koneksi ke Composio MCP timeout."
          : "Composio Consumer MCP tidak dapat dijangkau.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/* -------------------------------------------------------------------------- */
/* Transport 2: Project Key (`ak_...`) -> REST API v3                         */
/* -------------------------------------------------------------------------- */

async function composioV3Fetch<T>(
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

/* -------------------------------------------------------------------------- */
/* Unified High-Level Operations (Auto-Routing ck_ vs ak_)                    */
/* -------------------------------------------------------------------------- */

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

  if (cfg.keyMode === "consumer_mcp") {
    const mcpRes = await callComposioConsumerMcpTool(cfg.apiKey, "COMPOSIO_MANAGE_CONNECTIONS", {
      toolkits: COMPOSIO_TOOLKIT_CATALOG.map((t) => ({ name: t.slug, action: "list" })),
    });
    if (!mcpRes.ok) {
      return { ok: false, configured: true, accounts: [], error: mcpRes.error };
    }

    const results = (
      (mcpRes.payload.data as { results?: Record<string, unknown> } | undefined)?.results ?? {}
    ) as Record<
      string,
      {
        toolkit?: string;
        status?: string;
        accounts?: Array<{ id?: string; status?: string; updated_at?: string; created_at?: string }>;
      }
    >;

    const accounts: ComposioConnectedAccountDTO[] = [];
    for (const [slugKey, entry] of Object.entries(results)) {
      const slug = String(entry?.toolkit ?? slugKey).toLowerCase();
      const entryAccounts = Array.isArray(entry?.accounts) ? entry.accounts : [];
      for (const acc of entryAccounts) {
        accounts.push({
          id: String(acc.id ?? `${slug}_conn`),
          toolkitSlug: slug,
          status: String(acc.status ?? entry?.status ?? "INITIATED").toUpperCase(),
          createdAt: typeof acc.created_at === "string" ? acc.created_at : null,
          updatedAt: typeof acc.updated_at === "string" ? acc.updated_at : null,
        });
      }
    }
    return { ok: true, configured: true, accounts };
  }

  const res = await composioV3Fetch<{ items?: Array<Record<string, unknown>> }>(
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
  if (cfg.keyMode === "consumer_mcp") {
    // Consumer MCP mengelola OAuth Auth Config secara otomatis tanpa setup manual.
    return { ok: true, configs: [] };
  }

  const res = await composioV3Fetch<{ items?: Array<Record<string, unknown>> }>(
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
 * Membuat hosted OAuth Connect Link asli dari Composio (otomatis memakai
 * `COMPOSIO_MANAGE_CONNECTIONS` untuk `ck_...` atau `/api/v3/connected_accounts/link` untuk `ak_...`).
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

  if (cfg.keyMode === "consumer_mcp") {
    const mcpRes = await callComposioConsumerMcpTool(cfg.apiKey, "COMPOSIO_MANAGE_CONNECTIONS", {
      toolkits: [{ name: slug, action: "add" }],
    });
    if (!mcpRes.ok) return mcpRes;

    const results = (
      (mcpRes.payload.data as { results?: Record<string, Record<string, unknown>> } | undefined)?.results ?? {}
    );
    const entry = results[slug] ?? Object.values(results)[0];
    const redirectUrl = safeExternalHref(typeof entry?.redirect_url === "string" ? entry.redirect_url : null);
    if (!redirectUrl) {
      return { ok: false, error: `Composio tidak mengembalikan tautan OAuth valid untuk '${slug}'.` };
    }
    const firstAcc = Array.isArray(entry?.accounts) ? (entry.accounts[0] as { id?: string } | undefined) : undefined;
    return {
      ok: true,
      redirectUrl,
      connectedAccountId: firstAcc?.id ?? null,
      expiresAt: null,
    };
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
      error: `Auth Config untuk toolkit '${slug}' belum ditemukan di project Composio Anda. Aktifkan '${slug}' di app.composio.dev lalu klik Sinkronkan.`,
    };
  }

  const safeCallback = input.callbackUrl ? safeExternalHref(input.callbackUrl) : null;
  const res = await composioV3Fetch<{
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

/** Eksekusi action Composio (otomatis via `COMPOSIO_MULTI_EXECUTE_TOOL` untuk `ck_` atau v3 REST untuk `ak_`). */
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

  if (cfg.keyMode === "consumer_mcp") {
    const mcpRes = await callComposioConsumerMcpTool(cfg.apiKey, "COMPOSIO_MULTI_EXECUTE_TOOL", {
      tools: [
        {
          tool_slug: toolSlug,
          arguments: input.arguments,
          ...(input.connectedAccountId ? { account: input.connectedAccountId } : {}),
        },
      ],
      sync_response_to_workbench: false,
      thought: `Execute ${toolSlug} from Ebrystore Studio Founder OS`,
    });
    if (!mcpRes.ok) return mcpRes;

    const dataObj = (mcpRes.payload.data ?? {}) as {
      results?: Array<{
        response?: { successful?: boolean; error?: string; data?: Record<string, unknown> };
        error?: string;
      }>;
    };
    const firstResult = Array.isArray(dataObj.results) ? dataObj.results[0] : undefined;
    if (firstResult?.error) {
      return { ok: false, error: String(firstResult.error).slice(0, 180) };
    }
    if (firstResult?.response?.successful === false) {
      return {
        ok: false,
        error: String(firstResult.response.error ?? `Eksekusi ${toolSlug} gagal.`).slice(0, 180),
      };
    }
    return {
      ok: true,
      data: (firstResult?.response?.data ?? firstResult?.response ?? mcpRes.payload) as Record<string, unknown>,
    };
  }

  const res = await composioV3Fetch<Record<string, unknown>>(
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
  // Bila membalas dalam thread follow-up, coba GMAIL_REPLY_TO_THREAD dulu agar tetap 1 thread rapi.
  if (input.threadId) {
    const replyRes = await executeComposioTool({
      toolSlug: "GMAIL_REPLY_TO_THREAD",
      arguments: {
        thread_id: input.threadId,
        recipient_email: input.to,
        message_body: input.body,
        is_html: false,
      },
    });
    if (replyRes.ok) {
      const blob = JSON.stringify(replyRes.data);
      const messageId = blob.match(/"(?:id|messageId|message_id)"\s*:\s*"([^"]+)"/)?.[1] ?? null;
      const threadId = blob.match(/"(?:threadId|thread_id)"\s*:\s*"([^"]+)"/)?.[1] ?? input.threadId;
      return { ok: true, messageId, threadId };
    }
  }

  const res = await executeComposioTool({
    toolSlug: "GMAIL_SEND_EMAIL",
    arguments: {
      recipient_email: input.to,
      subject: input.subject,
      body: input.body,
      is_html: false,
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
  igUserId?: string | null;
}): Promise<{ ok: true; mediaId: string | null; igUserId?: string | null } | { ok: false; error: string }> {
  // 1. Auto-resolve ig_user_id akun Instagram Business terhubung via INSTAGRAM_GET_USER_INFO
  let igUserId = input.igUserId?.trim() || "";
  if (!igUserId) {
    const infoRes = await executeComposioTool({
      toolSlug: "INSTAGRAM_GET_USER_INFO",
      arguments: { fields: "id,username" },
    });
    if (infoRes.ok) {
      const infoBlob = JSON.stringify(infoRes.data);
      igUserId =
        infoBlob.match(/"(?:ig_user_id|instagram_business_account_id|user_id|id)"\s*:\s*"(\d{5,30})"/)?.[1] ??
        "";
    }
  }

  // 2. Buat media container (Meta mewajibkan JPEG URL HTTPS publik)
  const createRes = await executeComposioTool({
    toolSlug: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
    arguments: {
      ...(igUserId ? { ig_user_id: igUserId } : {}),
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

  // 3. Tunggu sebentar agar Meta selesai mengambil JPEG dari URL sebelum dipublikasikan
  await new Promise((r) => setTimeout(r, 3500));

  const publishArgs: Record<string, unknown> = {
    creation_id: creationId,
    ...(igUserId ? { ig_user_id: igUserId } : {}),
  };

  let pubRes = await executeComposioTool({
    toolSlug: "INSTAGRAM_CREATE_POST",
    arguments: publishArgs,
  });

  // 1x retry ringan bila container Meta masih diproses
  if (!pubRes.ok && /not ready|processing|not available|2207027|9007/i.test(pubRes.error)) {
    await new Promise((r) => setTimeout(r, 4000));
    pubRes = await executeComposioTool({
      toolSlug: "INSTAGRAM_CREATE_POST",
      arguments: publishArgs,
    });
  }

  if (!pubRes.ok) return pubRes;

  const pubBlob = JSON.stringify(pubRes.data);
  const mediaId = pubBlob.match(/"id"\s*:\s*"([^"]+)"/)?.[1] ?? creationId;
  return { ok: true, mediaId, igUserId: igUserId || null };
}
