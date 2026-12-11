/**
 * Core Runtime Sistem AI Lintas Platform Ebrystore (Server-only).
 *
 * Mengelola:
 * - Konfigurasi terpadu `ai_private.provider_config` (dengan fallback kompatibel ke `ai_image_*`).
 * - Semaphore konkurensi in-flight untuk melindungi kapasitas VPS produksi (2 vCPU / 3.6 GiB RAM).
 * - Pemanggilan 9Router OpenAI-compatible (`/chat/completions`) dengan anti-SSRF DNS-verified,
 *   timeout ketat, model fallback, DLP scrubbing, dan pencatatan biaya micro-USD.
 * - Sinkronisasi korpus RAG (`ai_knowledge_documents` & `ai_knowledge_chunks`) dari artikel, kategori,
 *   produk digital, dan jasa marketplace publik (strictly safe columns, nol eksposur supplier/kode lisensi).
 * - Helper Path A Chat Anti-Scam (`is_system: true` yang langsung dirender native di Teras Sosial v1.4.2).
 */
import { createHash } from "node:crypto";
import {
  AI_IMAGE_DEFAULT_BASE_URL,
  clearAiImageConfigCache,
  loadAiImageConfig,
  maskAiImageKey,
  normalizeAiImageBaseUrl,
  verifySafeAiOutboundUrl,
} from "./ai-product-image.server";
import {
  detectObfuscatedOffPlatformScam,
  evaluateGuardrailInput,
  evaluateGuardrailOutput,
  sanitizeUntrustedText,
  type AiGuardrailRule,
} from "./ai-guardrails.server";
import { clearServerCache, getOrLoad } from "./server-cache.server";

export type AiAgentKey =
  | "guest_catalog"
  | "buyer_assistant"
  | "seller_copilot"
  | "operator_helper"
  | "admin_analyst";

export type MobilePathAFlags = {
  ftsSearchUpgrade: boolean;
  smartFeedRanking: boolean;
  chatAntiScamSystemPill: boolean;
  dynamicModerationSync: boolean;
  aiEnrichedCatalog: boolean;
};

export type MobileAiFlags = {
  enabled: boolean;
  omniSearchAi: boolean;
  chatSmartReply: boolean;
  sellerCopilot: boolean;
  sellerCoverGen: boolean;
  threadPolisher: boolean;
  productQa: boolean;
  orderTroubleshooter: boolean;
  voiceTranscription: boolean;
};

export type MobileReleaseConfig = {
  latestVersion: string;
  minVersion: string;
  apkDownloadUrl: string;
};

export type AiRuntimeSnapshot = {
  source: "ai_private" | "fallback";
  killSwitch: boolean;
  webEnabled: boolean;
  mobileEnabled: boolean;
  guestEnabled: boolean;
  sellerCopilotEnabled: boolean;
  adminAnalystEnabled: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  apiKey: string;
  defaultModel: string;
  fallbackModels: string[];
  embeddingModel: string | null;
  dailyGlobalBudgetMicrousd: number;
  monthlyGlobalBudgetMicrousd: number;
  defaultUserDailyTokens: number;
  defaultStoreDailyTokens: number;
  guestIpDailyTokens: number;
  todayGlobalCostMicrousd: number;
  monthGlobalCostMicrousd: number;
  todayGlobalTokens: number;
  mobilePathAFlags: MobilePathAFlags;
  mobileAiFlags: MobileAiFlags;
  mobileReleaseConfig: MobileReleaseConfig;
  updatedAt: string | null;
};

export const DEFAULT_MOBILE_PATH_A_FLAGS: MobilePathAFlags = {
  ftsSearchUpgrade: true,
  smartFeedRanking: true,
  chatAntiScamSystemPill: true,
  dynamicModerationSync: true,
  aiEnrichedCatalog: true,
};

export const DEFAULT_MOBILE_AI_FLAGS: MobileAiFlags = {
  enabled: false,
  omniSearchAi: false,
  chatSmartReply: false,
  sellerCopilot: false,
  sellerCoverGen: false,
  threadPolisher: false,
  productQa: false,
  orderTroubleshooter: false,
  voiceTranscription: false,
};

export const DEFAULT_MOBILE_RELEASE_CONFIG: MobileReleaseConfig = {
  latestVersion: "1.4.2",
  minVersion: "1.0.0",
  apkDownloadUrl: "https://app.ebrystore.my.id/downloads/TerasSosial-v1.4.2-arm64.apk",
};

const AI_SYS_CACHE_NS = "ai-sys-cfg";
const AI_SYS_CACHE_TTL_MS = 10_000;
const CHAT_TIMEOUT_MS = 30_000;
const TOTAL_CHAT_DEADLINE_MS = 45_000;
const MAX_WEB_INFLIGHT_AI = 12;

let activeWebInflight = 0;

export function getActiveWebAiInflight(): number {
  return activeWebInflight;
}

export function clearAiSystemConfigCache(): void {
  clearServerCache(AI_SYS_CACHE_NS);
  clearAiImageConfigCache();
}

function parseBoolObj<T extends Record<string, boolean>>(raw: unknown, defaults: T): T {
  const out = { ...defaults };
  if (raw && typeof raw === "object") {
    for (const key of Object.keys(defaults) as Array<keyof T>) {
      const v = (raw as Record<string, unknown>)[key as string];
      if (typeof v === "boolean") out[key] = v as T[keyof T];
    }
  }
  return out;
}

function parseReleaseConfig(raw: unknown): MobileReleaseConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_MOBILE_RELEASE_CONFIG };
  const obj = raw as Record<string, unknown>;
  const latestVersion =
    typeof obj.latestVersion === "string" && /^\d+\.\d+\.\d+$/.test(obj.latestVersion.trim())
      ? obj.latestVersion.trim()
      : DEFAULT_MOBILE_RELEASE_CONFIG.latestVersion;
  const minVersion =
    typeof obj.minVersion === "string" && /^\d+\.\d+\.\d+$/.test(obj.minVersion.trim())
      ? obj.minVersion.trim()
      : DEFAULT_MOBILE_RELEASE_CONFIG.minVersion;
  const apkDownloadUrl =
    typeof obj.apkDownloadUrl === "string" &&
    /^https:\/\/app\.ebrystore\.my\.id\/downloads\/[A-Za-z0-9._-]+\.apk$/.test(obj.apkDownloadUrl.trim())
      ? obj.apkDownloadUrl.trim()
      : DEFAULT_MOBILE_RELEASE_CONFIG.apkDownloadUrl;
  return { latestVersion, minVersion, apkDownloadUrl };
}

/** Muat snapshot konfigurasi runtime AI terpusat dari `ai_private.provider_config`. */
export async function loadAiSystemSnapshot(): Promise<AiRuntimeSnapshot> {
  const loader = async (): Promise<AiRuntimeSnapshot> => {
    const legacyCfg = await loadAiImageConfig().catch(() => null);
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { decryptSecret } = await import("./crypto.server");
      const { data, error } = await (supabaseAdmin as any).rpc("ai_get_runtime_snapshot");
      if (!error && data && typeof data === "object") {
        const d = data as Record<string, unknown>;
        const encKey = typeof d.api_key_enc === "string" ? d.api_key_enc : "";
        const decrypted = encKey ? (decryptSecret(encKey) ?? "").trim() : "";
        const effectiveApiKey =
          decrypted || process.env["AI_SYSTEM_API_KEY"]?.trim() || legacyCfg?.apiKey || "";
        const baseUrl =
          normalizeAiImageBaseUrl(typeof d.base_url === "string" ? d.base_url : undefined) ??
          legacyCfg?.baseUrl ??
          AI_IMAGE_DEFAULT_BASE_URL;
        const fallbackModels = Array.isArray(d.fallback_models)
          ? (d.fallback_models as unknown[])
              .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
              .slice(0, 5)
          : [];

        return {
          source: "ai_private",
          killSwitch: Boolean(d.kill_switch),
          webEnabled: d.web_enabled !== false,
          mobileEnabled: d.mobile_enabled !== false,
          guestEnabled: Boolean(d.guest_enabled),
          sellerCopilotEnabled: d.seller_copilot_enabled !== false,
          adminAnalystEnabled: d.admin_analyst_enabled !== false,
          baseUrl,
          hasApiKey: Boolean(effectiveApiKey),
          maskedApiKey: maskAiImageKey(effectiveApiKey),
          apiKey: effectiveApiKey,
          defaultModel:
            typeof d.default_model === "string" && d.default_model.trim()
              ? d.default_model.trim()
              : "gpt-4.1-mini",
          fallbackModels,
          embeddingModel:
            typeof d.embedding_model === "string" && d.embedding_model.trim()
              ? d.embedding_model.trim()
              : null,
          dailyGlobalBudgetMicrousd: Number(d.daily_global_budget_microusd ?? 5_000_000),
          monthlyGlobalBudgetMicrousd: Number(d.monthly_global_budget_microusd ?? 100_000_000),
          defaultUserDailyTokens: Number(d.default_user_daily_tokens ?? 30_000),
          defaultStoreDailyTokens: Number(d.default_store_daily_tokens ?? 100_000),
          guestIpDailyTokens: Number(d.guest_ip_daily_tokens ?? 6_000),
          todayGlobalCostMicrousd: Number(d.today_global_cost_microusd ?? 0),
          monthGlobalCostMicrousd: Number(d.month_global_cost_microusd ?? 0),
          todayGlobalTokens: Number(d.today_global_tokens ?? 0),
          mobilePathAFlags: parseBoolObj(d.mobile_path_a_flags, DEFAULT_MOBILE_PATH_A_FLAGS),
          mobileAiFlags: parseBoolObj(d.mobile_ai_flags, DEFAULT_MOBILE_AI_FLAGS),
          mobileReleaseConfig: parseReleaseConfig(d.mobile_release_config),
          updatedAt: typeof d.updated_at === "string" ? d.updated_at : null,
        };
      }
    } catch {
      // Fallback aman bila migrasi 20261209120000 belum diterapkan pada lingkungan dev lokal
    }

    const fallbackKey = process.env["AI_SYSTEM_API_KEY"]?.trim() || legacyCfg?.apiKey || "";
    return {
      source: "fallback",
      killSwitch: false,
      webEnabled: true,
      mobileEnabled: true,
      guestEnabled: false,
      sellerCopilotEnabled: true,
      adminAnalystEnabled: true,
      baseUrl: legacyCfg?.baseUrl ?? AI_IMAGE_DEFAULT_BASE_URL,
      hasApiKey: Boolean(fallbackKey),
      maskedApiKey: maskAiImageKey(fallbackKey),
      apiKey: fallbackKey,
      defaultModel: "gpt-4.1-mini",
      fallbackModels: ["gemini-2.5-flash"],
      embeddingModel: null,
      dailyGlobalBudgetMicrousd: 5_000_000,
      monthlyGlobalBudgetMicrousd: 100_000_000,
      defaultUserDailyTokens: 30_000,
      defaultStoreDailyTokens: 100_000,
      guestIpDailyTokens: 6_000,
      todayGlobalCostMicrousd: 0,
      monthGlobalCostMicrousd: 0,
      todayGlobalTokens: 0,
      mobilePathAFlags: { ...DEFAULT_MOBILE_PATH_A_FLAGS },
      mobileAiFlags: { ...DEFAULT_MOBILE_AI_FLAGS },
      mobileReleaseConfig: { ...DEFAULT_MOBILE_RELEASE_CONFIG },
      updatedAt: null,
    };
  };

  if (process.env.VITEST) return loader();
  return getOrLoad(AI_SYS_CACHE_NS, "snapshot", AI_SYS_CACHE_TTL_MS, loader);
}

/** Estimasi konservatif biaya micro-USD (1 USD = 1.000.000 microusd) untuk model mini/flash. */
export function estimateChatCostMicrousd(promptTokens: number, completionTokens: number): number {
  const safePrompt = Math.max(0, Math.round(promptTokens));
  const safeCompletion = Math.max(0, Math.round(completionTokens));
  // ~$0.40 / 1M input + ~$1.60 / 1M output -> sangat aman sebagai plafon akuntansi
  return Math.ceil((safePrompt * 0.4 + safeCompletion * 1.6));
}

export type AiChatCompletionResult =
  | {
      ok: true;
      content: string;
      modelUsed: string;
      promptTokens: number;
      completionTokens: number;
      costMicrousd: number;
      durationMs: number;
      safetySignals: string[];
    }
  | {
      ok: false;
      errorCode: string;
      error: string;
      safetySignals: string[];
    };

/**
 * Panggil 9Router `/chat/completions` terpadu dengan:
 * - Kill-switch & concurrency semaphore (melindungi VPS 2 vCPU / 3.6 GiB RAM)
 * - Anti-SSRF DNS-verified (`verifySafeAiOutboundUrl`)
 * - Pre-LLM & Post-LLM guardrails + DLP scrubber
 * - Model fallback otomatis + batas deadline total 45 detik.
 */
export type AiChatCompletionParams = {
  systemPrompt: string;
  userPrompt: string;
  historyMessages?: Array<{ role: "user" | "assistant"; content: string }>;
  modelOverride?: string | null;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  temperature?: number;
  guardrailRules?: AiGuardrailRule[];
};

export async function callAiRouterChatCompletion(
  params: AiChatCompletionParams,
): Promise<AiChatCompletionResult> {
  const snap = await loadAiSystemSnapshot();
  if (snap.killSwitch) {
    return {
      ok: false,
      errorCode: "AI_KILL_SWITCH_ACTIVE",
      error: "Sistem AI sedang dinonaktifkan sementara oleh pengelola.",
      safetySignals: [],
    };
  }
  if (!snap.apiKey) {
    return {
      ok: false,
      errorCode: "AI_NOT_CONFIGURED",
      error: "API Key 9Router belum dikonfigurasi di portal AI.",
      safetySignals: [],
    };
  }

  const inputEval = evaluateGuardrailInput(params.userPrompt, params.guardrailRules);
  if (!inputEval.allowed) {
    return {
      ok: false,
      errorCode: "AI_INPUT_BLOCKED",
      error: inputEval.blockedReason ?? "Permintaan ditolak oleh kebijakan keamanan AI.",
      safetySignals: inputEval.signals,
    };
  }

  const verifiedBase = await verifySafeAiOutboundUrl(snap.baseUrl);
  if (!verifiedBase.ok) {
    return {
      ok: false,
      errorCode: "AI_UPSTREAM_SSRF_BLOCKED",
      error: verifiedBase.error,
      safetySignals: inputEval.signals,
    };
  }

  if (activeWebInflight >= MAX_WEB_INFLIGHT_AI) {
    return {
      ok: false,
      errorCode: "AI_VPS_CAPACITY_BUSY",
      error: "Antrian inferensi AI sedang penuh. Coba lagi beberapa detik lagi.",
      safetySignals: inputEval.signals,
    };
  }

  const candidateModels = Array.from(
    new Set(
      [params.modelOverride?.trim(), snap.defaultModel, ...snap.fallbackModels].filter(
        (m): m is string => Boolean(m && m.length > 0),
      ),
    ),
  ).slice(0, 4);

  const maxTokens = Math.min(4096, Math.max(64, Math.round(params.maxOutputTokens ?? 600)));
  const maxHistoryCharBudget = Math.max(
    1200,
    Math.min(48_000, Math.round((params.maxInputTokens ?? 4000) * 3.2) - inputEval.sanitizedText.length - params.systemPrompt.length),
  );
  const trimmedHistory: Array<{ role: "user" | "assistant"; content: string }> = [];
  if (Array.isArray(params.historyMessages) && params.historyMessages.length > 0) {
    let usedChars = 0;
    for (let i = params.historyMessages.length - 1; i >= 0; i -= 1) {
      const m = params.historyMessages[i];
      if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
      const cleanContent = sanitizeUntrustedText(m.content, 4000);
      if (!cleanContent) continue;
      if (usedChars + cleanContent.length > maxHistoryCharBudget) break;
      trimmedHistory.unshift({ role: m.role, content: cleanContent });
      usedChars += cleanContent.length;
    }
  }

  const apiMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: params.systemPrompt },
    ...trimmedHistory,
    { role: "user", content: inputEval.sanitizedText },
  ];

  const startedAt = Date.now();
  const deadlineAt = startedAt + TOTAL_CHAT_DEADLINE_MS;
  let lastError = "Semua model AI gagal merespons.";

  activeWebInflight += 1;
  try {
    for (const model of candidateModels) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs < 3_000) {
        lastError = "Batas waktu total inferensi AI tercapai.";
        break;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(CHAT_TIMEOUT_MS, remainingMs));
      try {
        const res = await fetch(`${verifiedBase.url}/chat/completions`, {
          method: "POST",
          redirect: "error",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${snap.apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: params.temperature ?? 0.25,
            max_tokens: maxTokens,
            messages: apiMessages,
          }),
        });

        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            errorCode: "AI_UPSTREAM_UNAUTHORIZED",
            error: "API Key 9Router ditolak oleh upstream.",
            safetySignals: inputEval.signals,
          };
        }
        if (!res.ok) {
          lastError = `Model ${model} gagal (HTTP ${res.status}).`;
          continue;
        }

        const json = (await res.json().catch(() => null)) as Record<string, any> | null;
        const rawText = String(json?.choices?.[0]?.message?.content ?? "").trim();
        if (!rawText) {
          lastError = `Model ${model} mengembalikan respons kosong.`;
          continue;
        }

        const outEval = evaluateGuardrailOutput(rawText, params.guardrailRules);
        const allSignals = Array.from(new Set([...inputEval.signals, ...outEval.signals]));
        const promptTokens = Number(json?.usage?.prompt_tokens ?? Math.ceil(inputEval.sanitizedText.length / 4));
        const completionTokens = Number(json?.usage?.completion_tokens ?? Math.ceil(rawText.length / 4));
        const costMicrousd = estimateChatCostMicrousd(promptTokens, completionTokens);

        if (!outEval.allowed) {
          return {
            ok: false,
            errorCode: "AI_OUTPUT_BLOCKED",
            error: outEval.blockedReason ?? "Respons AI diblokir oleh kebijakan keamanan.",
            safetySignals: allSignals,
          };
        }

        return {
          ok: true,
          content: outEval.sanitizedText,
          modelUsed: model,
          promptTokens,
          completionTokens,
          costMicrousd,
          durationMs: Date.now() - startedAt,
          safetySignals: allSignals,
        };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        lastError = isAbort ? `Model ${model} timeout.` : `Gagal menghubungi model ${model}.`;
      } finally {
        clearTimeout(timer);
      }
    }
  } finally {
    activeWebInflight = Math.max(0, activeWebInflight - 1);
  }

  return {
    ok: false,
    errorCode: "AI_UPSTREAM_UNAVAILABLE",
    error: lastError,
    safetySignals: inputEval.signals,
  };
}

/**
 * Varian streaming token-per-token (SSE) dari `callAiRouterChatCompletion`.
 * Menjaga seluruh invariant keamanan yang sama (kill-switch, SSRF allowlist,
 * input/output guardrail, batas konkurensi, dan batas deadline total 45 detik).
 */
export async function streamAiRouterChatCompletion(
  params: AiChatCompletionParams,
  onDelta: (chunk: string) => void,
  externalSignal?: AbortSignal,
): Promise<AiChatCompletionResult> {
  const snap = await loadAiSystemSnapshot();
  if (snap.killSwitch) {
    return {
      ok: false,
      errorCode: "AI_KILL_SWITCH_ACTIVE",
      error: "Sistem AI sedang dinonaktifkan sementara melalui Kill-Switch.",
      safetySignals: [],
    };
  }
  if (!snap.hasApiKey || !snap.apiKey) {
    return {
      ok: false,
      errorCode: "AI_API_KEY_MISSING",
      error: "API Key 9Router belum dikonfigurasi pada Pengaturan AI System.",
      safetySignals: [],
    };
  }

  const verifiedBase = await verifySafeAiOutboundUrl(snap.baseUrl);
  if (!verifiedBase.ok) {
    return {
      ok: false,
      errorCode: "AI_UPSTREAM_SSRF_BLOCKED",
      error: verifiedBase.error,
      safetySignals: [],
    };
  }

  const inputEval = evaluateGuardrailInput(params.userPrompt, params.guardrailRules);
  if (!inputEval.allowed) {
    return {
      ok: false,
      errorCode: "AI_INPUT_BLOCKED",
      error: inputEval.blockedReason ?? "Masukan ditolak oleh kebijakan keamanan AI.",
      safetySignals: inputEval.signals,
    };
  }

  if (activeWebInflight >= MAX_WEB_INFLIGHT_AI) {
    return {
      ok: false,
      errorCode: "AI_VPS_CAPACITY_BUSY",
      error: "Antrean inferensi AI sedang penuh. Coba lagi beberapa detik lagi.",
      safetySignals: inputEval.signals,
    };
  }

  const candidateModels = Array.from(
    new Set(
      [params.modelOverride?.trim(), snap.defaultModel, ...snap.fallbackModels].filter(
        (m): m is string => Boolean(m && m.length > 0),
      ),
    ),
  ).slice(0, 4);

  const maxTokens = Math.min(4096, Math.max(64, Math.round(params.maxOutputTokens ?? 600)));
  const maxHistoryCharBudget = Math.max(
    1200,
    Math.min(
      48_000,
      Math.round((params.maxInputTokens ?? 4000) * 3.2) -
        inputEval.sanitizedText.length -
        params.systemPrompt.length,
    ),
  );
  const trimmedHistory: Array<{ role: "user" | "assistant"; content: string }> = [];
  if (Array.isArray(params.historyMessages) && params.historyMessages.length > 0) {
    let usedChars = 0;
    for (let i = params.historyMessages.length - 1; i >= 0; i -= 1) {
      const m = params.historyMessages[i];
      if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
      const cleanContent = sanitizeUntrustedText(m.content, 4000);
      if (!cleanContent) continue;
      if (usedChars + cleanContent.length > maxHistoryCharBudget) break;
      trimmedHistory.unshift({ role: m.role, content: cleanContent });
      usedChars += cleanContent.length;
    }
  }

  const apiMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: params.systemPrompt },
    ...trimmedHistory,
    { role: "user", content: inputEval.sanitizedText },
  ];

  const startedAt = Date.now();
  const deadlineAt = startedAt + TOTAL_CHAT_DEADLINE_MS;
  let lastError = "Semua model AI gagal merespons.";

  activeWebInflight += 1;
  try {
    for (const model of candidateModels) {
      if (externalSignal?.aborted) {
        return {
          ok: false,
          errorCode: "AI_STREAM_ABORTED",
          error: "Streaming dibatalkan oleh pengguna.",
          safetySignals: inputEval.signals,
        };
      }
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs < 3_000) {
        lastError = "Batas waktu total inferensi AI tercapai.";
        break;
      }

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), Math.min(CHAT_TIMEOUT_MS, remainingMs));

      try {
        const res = await fetch(`${verifiedBase.url}/chat/completions`, {
          method: "POST",
          redirect: "error",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream, application/json",
            Authorization: `Bearer ${snap.apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: params.temperature ?? 0.25,
            max_tokens: maxTokens,
            stream: true,
            messages: apiMessages,
          }),
        });

        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            errorCode: "AI_UPSTREAM_UNAUTHORIZED",
            error: "API Key 9Router ditolak oleh upstream.",
            safetySignals: inputEval.signals,
          };
        }
        if (!res.ok) {
          lastError = `Model ${model} gagal (HTTP ${res.status}).`;
          continue;
        }

        const ct = (res.headers.get("content-type") ?? "").toLowerCase();
        let rawText = "";
        let promptTokens: number | null = null;
        let completionTokens: number | null = null;

        if (ct.includes("text/event-stream") && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buffer = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith("data:")) continue;
              const payload = trimmed.slice(5).trim();
              if (payload === "[DONE]") continue;
              try {
                const parsed = JSON.parse(payload) as Record<string, any>;
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta.length > 0) {
                  rawText += delta;
                  onDelta(delta);
                }
                if (parsed?.usage) {
                  if (typeof parsed.usage.prompt_tokens === "number") {
                    promptTokens = parsed.usage.prompt_tokens;
                  }
                  if (typeof parsed.usage.completion_tokens === "number") {
                    completionTokens = parsed.usage.completion_tokens;
                  }
                }
              } catch {
                // Abaikan fragmen SSE non-JSON
              }
            }
          }
          const trailing = decoder.decode();
          if (trailing) {
            for (const line of (buffer + trailing).split(/\r?\n/)) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const payload = trimmed.slice(5).trim();
              if (payload === "[DONE]") continue;
              try {
                const parsed = JSON.parse(payload) as Record<string, any>;
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta.length > 0) {
                  rawText += delta;
                  onDelta(delta);
                }
              } catch {
                /* abaikan */
              }
            }
          }
        } else {
          // Fallback bila upstream mengabaikan `stream: true` dan mengembalikan JSON biasa
          const json = (await res.json().catch(() => null)) as Record<string, any> | null;
          rawText = String(json?.choices?.[0]?.message?.content ?? "");
          if (rawText) onDelta(rawText);
          if (typeof json?.usage?.prompt_tokens === "number") {
            promptTokens = json.usage.prompt_tokens;
          }
          if (typeof json?.usage?.completion_tokens === "number") {
            completionTokens = json.usage.completion_tokens;
          }
        }

        const cleanRaw = rawText.trim();
        if (!cleanRaw) {
          lastError = `Model ${model} mengembalikan respons kosong.`;
          continue;
        }

        const outEval = evaluateGuardrailOutput(cleanRaw, params.guardrailRules);
        const allSignals = Array.from(new Set([...inputEval.signals, ...outEval.signals]));
        const finalPromptTokens = promptTokens ?? Math.ceil(inputEval.sanitizedText.length / 4);
        const finalCompletionTokens = completionTokens ?? Math.ceil(cleanRaw.length / 4);
        const costMicrousd = estimateChatCostMicrousd(finalPromptTokens, finalCompletionTokens);

        if (!outEval.allowed) {
          return {
            ok: false,
            errorCode: "AI_OUTPUT_BLOCKED",
            error: outEval.blockedReason ?? "Respons AI diblokir oleh kebijakan keamanan.",
            safetySignals: allSignals,
          };
        }

        return {
          ok: true,
          content: outEval.sanitizedText,
          modelUsed: model,
          promptTokens: finalPromptTokens,
          completionTokens: finalCompletionTokens,
          costMicrousd,
          durationMs: Date.now() - startedAt,
          safetySignals: allSignals,
        };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        lastError = isAbort ? `Model ${model} timeout.` : `Gagal menghubungi model ${model}.`;
      } finally {
        clearTimeout(timer);
        externalSignal?.removeEventListener("abort", onExternalAbort);
      }
    }
  } finally {
    activeWebInflight = Math.max(0, activeWebInflight - 1);
  }

  return {
    ok: false,
    errorCode: "AI_UPSTREAM_UNAVAILABLE",
    error: lastError,
    safetySignals: inputEval.signals,
  };
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function splitIntoChunks(text: string, maxChunkChars = 1200): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < clean.length && chunks.length < 8) {
    chunks.push(clean.slice(cursor, cursor + maxChunkChars).trim());
    cursor += maxChunkChars;
  }
  return chunks.filter(Boolean);
}

/**
 * Sinkronisasi korpus RAG publik aman (`articles`, `digital_products` publik, `marketplace_services` publik)
 * ke `public.ai_knowledge_documents` & `public.ai_knowledge_chunks`.
 * Tidak pernah menyentuh `product_stock_codes`, `lhie_private`, `moderation_note`, atau data privat.
 */
export async function syncPublicKnowledgeCorpus(): Promise<{
  ok: true;
  syncedDocs: number;
  syncedChunks: number;
} | { ok: false; error: string }> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [articlesRes, productsRes, servicesRes] = await Promise.all([
      (supabaseAdmin as any)
        .from("articles")
        .select("id, title, slug, excerpt, content")
        .eq("status", "published")
        .order("updated_at", { ascending: false })
        .limit(80),
      (supabaseAdmin as any)
        .from("digital_products")
        .select("id, name, slug, short_description, description, usage_notes, store_id")
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(120),
      (supabaseAdmin as any)
        .from("marketplace_services")
        .select("id, name, description, agreement, store_id")
        .eq("status", "approved")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(80),
    ]);

    const docs: Array<{
      source_type: "article" | "digital_product" | "marketplace_service";
      source_id: string;
      visibility_scope: "public";
      taint_level: "trusted_curated" | "untrusted_ugc_sanitized";
      title: string;
      canonical_path: string;
      body: string;
    }> = [];

    for (const a of (articlesRes.data ?? []) as any[]) {
      const body = sanitizeUntrustedText(`${a.excerpt ?? ""}\n${a.content ?? ""}`, 6000);
      if (!body) continue;
      docs.push({
        source_type: "article",
        source_id: String(a.id),
        visibility_scope: "public",
        taint_level: "trusted_curated",
        title: sanitizeUntrustedText(a.title, 220) || "Artikel Ebrystore",
        canonical_path: `/artikel/${String(a.slug ?? "").replace(/[^a-z0-9-]/gi, "")}`,
        body,
      });
    }

    for (const p of (productsRes.data ?? []) as any[]) {
      // Hapus referensi supplier white-label bila ada
      const rawBody = `${p.short_description ?? ""}\n${p.description ?? ""}\n${p.usage_notes ?? ""}`
        .replace(/\blhie(?:\s*store)?\b/gi, "");
      const body = sanitizeUntrustedText(rawBody, 4000);
      if (!body) continue;
      docs.push({
        source_type: "digital_product",
        source_id: String(p.id),
        visibility_scope: "public",
        taint_level: p.store_id ? "untrusted_ugc_sanitized" : "trusted_curated",
        title: sanitizeUntrustedText(p.name, 220) || "Produk Digital",
        canonical_path: `/produk/${String(p.slug ?? "").replace(/[^a-z0-9-]/gi, "")}`,
        body,
      });
    }

    for (const s of (servicesRes.data ?? []) as any[]) {
      const ag = s.agreement && typeof s.agreement === "object" ? s.agreement : {};
      const rawBody = [
        s.description ?? "",
        ag.scope ? `Ruang lingkup: ${ag.scope}` : "",
        ag.deliverable ? `Hasil akhir: ${ag.deliverable}` : "",
        ag.requirements ? `Kebutuhan pembeli: ${ag.requirements}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const body = sanitizeUntrustedText(rawBody, 4000);
      if (!body) continue;
      docs.push({
        source_type: "marketplace_service",
        source_id: String(s.id),
        visibility_scope: "public",
        taint_level: "untrusted_ugc_sanitized",
        title: sanitizeUntrustedText(s.name, 220) || "Jasa Marketplace",
        canonical_path: `/jasa/${String(s.id)}`,
        body,
      });
    }

    let syncedDocs = 0;
    let syncedChunks = 0;

    for (const doc of docs) {
      const contentHash = sha256Hex(`${doc.title}\n${doc.body}`);
      const { data: upserted, error: docErr } = await (supabaseAdmin as any)
        .from("ai_knowledge_documents")
        .upsert(
          {
            source_type: doc.source_type,
            source_id: doc.source_id,
            visibility_scope: doc.visibility_scope,
            owner_store_id: null,
            taint_level: doc.taint_level,
            title: doc.title,
            canonical_path: doc.canonical_path,
            content_sha256: contentHash,
            is_active: true,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "source_type,source_id,visibility_scope" },
        )
        .select("id")
        .maybeSingle();

      if (docErr || !upserted?.id) continue;
      syncedDocs += 1;

      const chunks = splitIntoChunks(doc.body, 1200);
      await (supabaseAdmin as any)
        .from("ai_knowledge_chunks")
        .delete()
        .eq("document_id", upserted.id);

      const chunkRows = chunks.map((chunkText, idx) => ({
        document_id: upserted.id,
        visibility_scope: doc.visibility_scope,
        owner_store_id: null,
        taint_level: doc.taint_level,
        chunk_index: idx,
        title: doc.title,
        chunk_text: chunkText,
        is_active: true,
      }));
      if (chunkRows.length > 0) {
        const { error: chunkErr } = await (supabaseAdmin as any)
          .from("ai_knowledge_chunks")
          .insert(chunkRows);
        if (!chunkErr) syncedChunks += chunkRows.length;
      }
    }

    return { ok: true, syncedDocs, syncedChunks };
  } catch (err) {
    console.error("[ai-system] knowledge sync error:", err instanceof Error ? err.message : err);
    return {
      ok: false,
      error: "Sinkronisasi basis pengetahuan gagal. Pastikan migrasi AI sudah aktif di database.",
    };
  }
}

/**
 * Path A Anti-Scam Chat System Pill:
 * Menyisipkan peringatan `is_system: true` ke `product_inquiry_messages` yang langsung dirender
 * secara native oleh Teras Sosial Android v1.4.2 (`ChatComponents.tsx`) dan Web Chat tanpa update APK.
 */
export async function maybeEmitChatAntiScamSystemPill(params: {
  inquiryId: string;
  senderId: string;
  messageBody: string;
}): Promise<{ emitted: boolean }> {
  const snap = await loadAiSystemSnapshot();
  if (snap.killSwitch || !snap.mobilePathAFlags.chatAntiScamSystemPill) {
    return { emitted: false };
  }
  if (!detectObfuscatedOffPlatformScam(params.messageBody)) {
    return { emitted: false };
  }

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sinceIso = new Date(Date.now() - 10 * 60_000).toISOString();
    const { data: recentSys } = await (supabaseAdmin as any)
      .from("product_inquiry_messages")
      .select("id")
      .eq("inquiry_id", params.inquiryId)
      .eq("is_system", true)
      .gte("created_at", sinceIso)
      .limit(1);

    if (Array.isArray(recentSys) && recentSys.length > 0) {
      return { emitted: false };
    }

    await (supabaseAdmin as any).from("product_inquiry_messages").insert({
      inquiry_id: params.inquiryId,
      sender_id: params.senderId,
      sender_role: "admin",
      body: "Peringatan Keamanan Ebrystore: Tetap bertransaksi melalui pembayaran dan rekber resmi di aplikasi agar dana Anda terlindungi. Hindari transfer langsung ke rekening atau nomor pribadi di luar platform.",
      is_system: true,
    });

    const { recordSecurityEvent } = await import("./security-event.server");
    await recordSecurityEvent({
      eventType: "ai_chat_offplatform_scam_warning",
      severity: "MEDIUM",
      category: "suspicious_activity",
      actorUserId: params.senderId,
      endpoint: "ai:chat_anti_scam",
      targetResourceType: "product_inquiry",
      targetResourceId: params.inquiryId,
      reasonCode: "OFF_PLATFORM_PATTERN_DETECTED",
      sourceSystem: "server_fn",
    });

    return { emitted: true };
  } catch {
    return { emitted: false };
  }
}
