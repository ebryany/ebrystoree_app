/**
 * Server-only: Runtime Zone B: WA Commerce & Human-Like Customer Service.
 *
 * Isolasi & Keamanan:
 * 1. Hanya memiliki 7 tool buyer-scoped (katalog live, preview produk/jasa, kirim foto,
 *    guest checkout + QRIS, cek status order milik sendiri, eskalasi admin manusia).
 *    Sama sekali TIDAK memiliki akses ke 51 tool admin MCP, Composio, atau shell VPS.
 * 2. Anti-Ban Baileys:
 *    - Tolak 100% grup (@g.us), broadcast (@broadcast), newsletter (@newsletter), status.
 *    - Debounce pesan beruntun (default 4 detik) agar balasan utuh & tidak spam.
 *    - Auto-Mute (Human Takeover) bila admin membalas manual (fromMe non-bot).
 *    - Bot-loop circuit breaker (pesan identik 3x atau > max_replies_per_hour).
 *    - Auto-pause bila OpenWA melapor `session.restriction`.
 * 3. Anti-Slop & Anti-Injection:
 *    - Bungkus pesan pembeli dalam Spotlighting nonce (`wrapUntrustedData`).
 *    - Jalankan `evaluateGuardrailInput` & `evaluateGuardrailOutput` + `sanitizeAndDeSlopWaReply`.
 */
import { createHash } from "node:crypto";
import {
  evaluateGuardrailInput,
  evaluateGuardrailOutput,
  scrubAiSensitiveText,
  wrapUntrustedData,
} from "./ai-guardrails.server";
import {
  estimateChatCostMicrousd,
  loadAiSystemSnapshot,
} from "./ai-system.server";
import { verifySafeAiOutboundUrl } from "./ai-product-image.server";
import {
  resolveOpenWaChatPhone,
  sendOpenWaAlbum,
  sendOpenWaImage,
  sendOpenWaText,
} from "./openwa.server";
import {
  checkWaBuyerOrderStatus,
  createWaGuestDigitalCheckoutAndQris,
  getWaProductPreview,
  getWaServicePreview,
  loadWaCommerceConfig,
  searchWaCatalog,
} from "./wa-commerce-checkout.server";
import {
  buildWaCsSystemPrompt,
  formatWaProductPreviewCaption,
  formatWaQrisCaption,
  sanitizeAndDeSlopWaReply,
  type WaCommerceConfigDTO,
} from "./wa-commerce-copy";
import {
  loadCatalogImageAsWaJpegBase64,
  loadServiceMediaAsWaJpegBase64,
} from "./wa-commerce-media.server";
import { maskWhatsAppPhone, normalizeWhatsAppDigits } from "./whatsapp-openwa.shared";

export type OpenWaIncomingWebhookPayload = {
  event?: string;
  sessionId?: string;
  idempotencyKey?: string;
  data?: Record<string, unknown>;
};

type PendingBurst = {
  timer: ReturnType<typeof setTimeout>;
  messages: Array<{ text: string; messageId: string | null }>;
  sessionId: string;
  openWaSessionId: string;
  chatId: string;
  phoneDigits: string;
  pushName: string | null;
};

const pendingBursts = new Map<string, PendingBurst>();
let activeWaLlmRuns = 0;
const MAX_CONCURRENT_WA_LLM = 2;

/** Tentukan apakah JID WhatsApp adalah chat personal yang boleh dilayani (tolak grup/broadcast/channel/sistem). */
export function isPersonalDirectChatId(chatId: string | null | undefined): boolean {
  const clean = (chatId ?? "").trim().toLowerCase();
  if (!clean) return false;
  if (clean === "0@c.us" || clean === "0@s.whatsapp.net") return false;
  if (clean.endsWith("@g.us")) return false;
  if (clean.endsWith("@broadcast")) return false;
  if (clean.endsWith("@newsletter")) return false;
  if (clean === "status@broadcast") return false;
  return clean.endsWith("@c.us") || clean.endsWith("@s.whatsapp.net") || clean.endsWith("@lid");
}

/** Ekstrak digit nomor telepon dari JID / field pengirim OpenWA (utamakan field non-@lid). */
export function extractBuyerPhoneDigits(data: Record<string, unknown>): string | null {
  const preferredNonLid = [
    data.senderPhone,
    data.phone,
    data.remoteJidAlt,
  ];
  for (const c of preferredNonLid) {
    if (typeof c !== "string") continue;
    const beforeAt = c.split("@")[0] ?? c;
    const digits = normalizeWhatsAppDigits(beforeAt);
    if (digits) return digits;
  }
  const jidCandidates = [data.from, data.chatId, data.remoteJid];
  for (const c of jidCandidates) {
    if (typeof c !== "string") continue;
    if (c.trim().toLowerCase().endsWith("@lid")) continue;
    const beforeAt = c.split("@")[0] ?? c;
    const digits = normalizeWhatsAppDigits(beforeAt);
    if (digits) return digits;
  }
  // Fallback terakhir untuk @lid bila OpenWA belum memetakan phone
  for (const c of jidCandidates) {
    if (typeof c !== "string") continue;
    const beforeAt = c.split("@")[0] ?? c;
    const digits = normalizeWhatsAppDigits(beforeAt);
    if (digits) return digits;
  }
  return null;
}

function extractInboundText(data: Record<string, unknown>): string {
  const direct = [data.body, data.text, data.caption, data.content];
  for (const v of direct) {
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 1500);
  }
  const msg = data.message as Record<string, unknown> | undefined;
  if (msg && typeof msg === "object") {
    const nested = [
      msg.conversation,
      (msg.extendedTextMessage as { text?: string } | undefined)?.text,
      (msg.imageMessage as { caption?: string } | undefined)?.caption,
    ];
    for (const v of nested) {
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 1500);
    }
  }
  return "";
}

function hashText(text: string): string {
  return createHash("sha256").update(text.trim().toLowerCase()).digest("hex").slice(0, 16);
}

/**
 * Titik masuk utama event webhook OpenWA (dipanggil setelah verifikasi HMAC lulus).
 */
export async function handleOpenWaWebhookEvent(params: {
  eventHeader: string | null;
  idempotencyHeader: string | null;
  payload: OpenWaIncomingWebhookPayload;
}): Promise<{ handled: boolean; action: string }> {
  const event = (params.eventHeader || params.payload.event || "").trim().toLowerCase();
  const data = (params.payload.data ?? {}) as Record<string, unknown>;
  const openWaSessionId = String(params.payload.sessionId || data.sessionId || "").trim();

  if (event === "test") {
    return { handled: true, action: "test_ack" };
  }

  const cfg = await loadWaCommerceConfig();

  // Tangkap sinyal pembatasan akun WhatsApp -> auto-pause demi keamanan nomor
  if (event === "session.restriction") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { recordSecurityEvent } = await import("./security-event.server");
    await recordSecurityEvent({
      eventType: "openwa_session_restriction",
      severity: "HIGH",
      category: "suspicious_activity",
      endpoint: "/api/public/wa/webhook",
      actionName: "wa.commerce.auto_pause",
      statusCode: 200,
      reasonCode: "WA_SESSION_RESTRICTED",
      sourceSystem: "webhook",
    }).catch(() => {});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabaseAdmin as any)
      .from("wa_cs_sessions")
      .update({ mode: "muted", escalation_reason: "Sesi OpenWA melapor pembatasan WhatsApp." })
      .eq("mode", "ai_active");
    return { handled: true, action: "restriction_logged" };
  }

  if (!cfg.enabled) {
    return { handled: true, action: "commerce_disabled" };
  }

  // Fail-closed: wajib terikat ke sesi CS terpisah agar tidak pernah memproses sesi transaksional (`ebrystore-order`)
  if (!cfg.cs_session_id || (openWaSessionId && openWaSessionId !== cfg.cs_session_id)) {
    return { handled: true, action: "ignored_other_session" };
  }

  const chatId = String(data.chatId || data.from || data.remoteJid || "").trim();
  if (!isPersonalDirectChatId(chatId)) {
    return { handled: true, action: "ignored_non_direct_chat" };
  }

  const waMessageId = String(data.waMessageId || data.messageId || data.id || "").trim() || null;
  const fromMe =
    Boolean(data.fromMe) ||
    event === "message.sent" ||
    String(data.direction ?? "").toLowerCase() === "outgoing";

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  // Deteksi Human Takeover: admin membalas manual lewat HP/WA Web -> auto-mute AI pada chat ini
  if (fromMe) {
    if (waMessageId) {
      const [{ data: botMsg }, { data: dispatchMsg }] = await Promise.all([
        sb.from("wa_cs_messages").select("id").eq("wa_message_id", waMessageId).maybeSingle(),
        sb.from("wa_dispatch_log").select("id").eq("provider_message_id", waMessageId).maybeSingle(),
      ]);
      if (botMsg || dispatchMsg) {
        return { handled: true, action: "ignored_own_bot_message" };
      }
    }

    const muteUntil = new Date(Date.now() + cfg.human_takeover_mute_minutes * 60_000).toISOString();
    const { data: existingSess } = await sb
      .from("wa_cs_sessions")
      .select("id")
      .eq("chat_id", chatId)
      .maybeSingle();
    if (existingSess?.id) {
      await sb
        .from("wa_cs_sessions")
        .update({
          mode: "human_handover",
          muted_until: muteUntil,
          escalation_reason: "Admin membalas manual di WhatsApp.",
        })
        .eq("id", existingSess.id);
      const body = extractInboundText(data);
      if (body) {
        await sb
          .from("wa_cs_messages")
          .insert({
            session_id: existingSess.id,
            wa_message_id: waMessageId,
            direction: "out",
            sender_kind: "human_admin",
            message_type: "text",
            body_redacted: scrubAiSensitiveText(body).text.slice(0, 800),
          })
          .catch(() => {});
      }
    }
    const burst = pendingBursts.get(chatId);
    if (burst) {
      clearTimeout(burst.timer);
      pendingBursts.delete(chatId);
    }
    return { handled: true, action: "human_takeover_muted" };
  }

  if (event !== "message.received") {
    return { handled: true, action: "ignored_event" };
  }

  const inboundText = extractInboundText(data);
  if (!inboundText) {
    return { handled: true, action: "ignored_empty_message" };
  }

  let phoneDigits = extractBuyerPhoneDigits(data);
  if (chatId.toLowerCase().endsWith("@lid") && !data.senderPhone && !data.phone) {
    const resolved = await resolveOpenWaChatPhone(cfg.cs_session_id, chatId);
    const resolvedDigits = normalizeWhatsAppDigits(resolved);
    if (resolvedDigits) phoneDigits = resolvedDigits;
  }
  if (!phoneDigits) {
    return { handled: true, action: "ignored_no_phone" };
  }
  const rawName = [data.pushName, data.chatName, data.senderName].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  const pushName = rawName ? rawName.trim().slice(0, 60) : null;

  // Upsert sesi chat pembeli
  const { data: sessionRow, error: sessErr } = await sb
    .from("wa_cs_sessions")
    .upsert(
      {
        chat_id: chatId,
        phone_digits: phoneDigits,
        phone_masked: maskWhatsAppPhone(phoneDigits),
        ...(pushName ? { push_name: pushName } : {}),
        last_message_preview: scrubAiSensitiveText(inboundText).text.slice(0, 140),
        last_message_at: new Date().toISOString(),
      },
      { onConflict: "chat_id" },
    )
    .select("*")
    .maybeSingle();

  if (sessErr || !sessionRow) {
    return { handled: false, action: "session_upsert_failed" };
  }

  // Deduplikasi pesan masuk via wa_message_id & X-OpenWA-Idempotency-Key
  const idempKey = params.idempotencyHeader || params.payload.idempotencyKey || null;
  const { error: msgInsErr } = await sb.from("wa_cs_messages").insert({
    session_id: sessionRow.id,
    wa_message_id: waMessageId,
    idempotency_key: idempKey,
    direction: "in",
    sender_kind: "buyer",
    message_type: "text",
    body_redacted: scrubAiSensitiveText(inboundText).text.slice(0, 1000),
  });
  if (msgInsErr?.code === "23505") {
    return { handled: true, action: "duplicate_message_skipped" };
  }

  // Cek apakah sesi sedang mute / human handover / blocked_loop
  const nowMs = Date.now();
  const mutedUntilMs = sessionRow.muted_until ? Date.parse(String(sessionRow.muted_until)) : 0;
  if (sessionRow.mode === "blocked_loop" || sessionRow.mode === "muted") {
    if (!mutedUntilMs || mutedUntilMs > nowMs) {
      return { handled: true, action: `session_${sessionRow.mode}` };
    }
  }
  if (sessionRow.mode === "human_handover") {
    if (!mutedUntilMs || mutedUntilMs > nowMs) {
      return { handled: true, action: "session_human_handover" };
    }
    // Masa jeda human handover habis -> kembalikan ke ai_active
    await sb
      .from("wa_cs_sessions")
      .update({ mode: "ai_active", muted_until: null, escalation_reason: null })
      .eq("id", sessionRow.id);
  }

  // Bot-loop circuit breaker: pesan identik 3x berturut-turut -> blokir loop
  const curHash = hashText(inboundText);
  const nextRepeat = sessionRow.repeat_inbound_hash === curHash ? Number(sessionRow.repeat_inbound_count ?? 0) + 1 : 1;
  await sb
    .from("wa_cs_sessions")
    .update({ repeat_inbound_hash: curHash, repeat_inbound_count: nextRepeat })
    .eq("id", sessionRow.id);
  if (nextRepeat >= 3) {
    await sb
      .from("wa_cs_sessions")
      .update({
        mode: "blocked_loop",
        muted_until: new Date(nowMs + 6 * 3600_000).toISOString(),
        escalation_reason: "Terdeteksi pesan identik berulang (anti bot-loop).",
      })
      .eq("id", sessionRow.id);
    return { handled: true, action: "bot_loop_blocked" };
  }

  // Rate limit per jam per chatId
  const winStartMs = Date.parse(String(sessionRow.hourly_window_start ?? ""));
  const inWindow = Number.isFinite(winStartMs) && nowMs - winStartMs < 3600_000;
  const currentCount = inWindow ? Number(sessionRow.hourly_reply_count ?? 0) : 0;
  if (currentCount >= cfg.max_replies_per_hour) {
    return { handled: true, action: "hourly_limit_reached" };
  }

  const targetSessionId = cfg.cs_session_id || openWaSessionId;
  if (!targetSessionId) {
    return { handled: false, action: "missing_openwa_session_id" };
  }

  // Message Coalescing (Debounce 4 detik agar chat beruntun digabung jadi 1 balasan natural)
  const existingBurst = pendingBursts.get(chatId);
  if (existingBurst) {
    clearTimeout(existingBurst.timer);
    existingBurst.messages.push({ text: inboundText, messageId: waMessageId });
    existingBurst.timer = setTimeout(() => {
      void flushPendingBurst(chatId, cfg);
    }, cfg.debounce_ms);
    return { handled: true, action: "coalesced_into_burst" };
  }

  const burst: PendingBurst = {
    timer: setTimeout(() => {
      void flushPendingBurst(chatId, cfg);
    }, cfg.debounce_ms),
    messages: [{ text: inboundText, messageId: waMessageId }],
    sessionId: String(sessionRow.id),
    openWaSessionId: targetSessionId,
    chatId,
    phoneDigits,
    pushName,
  };
  pendingBursts.set(chatId, burst);
  return { handled: true, action: "scheduled_debounced_turn" };
}

const WA_TOOLS_SCHEMA = [
  {
    type: "function",
    function: {
      name: "wa_search_catalog",
      description: "Cari produk digital atau jasa marketplace/akademik yang tayang aktif di Ebrystore.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Kata kunci pencarian produk atau jasa." },
          type: { type: "string", enum: ["all", "product", "service"] },
          limit: { type: "integer", minimum: 1, maximum: 6 },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wa_get_product_preview",
      description: "Ambil detail lengkap produk digital, harga, varian, dan stok real-time (termasuk supplier) berdasarkan slug atau ID.",
      parameters: {
        type: "object",
        properties: {
          slug_or_id: { type: "string" },
        },
        required: ["slug_or_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wa_get_service_preview",
      description: "Ambil detail jasa marketplace atau layanan akademik, paket harga, dan tautan checkout rekber.",
      parameters: {
        type: "object",
        properties: {
          id_or_slug: { type: "string" },
        },
        required: ["id_or_slug"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wa_send_product_media",
      description: "Kirim foto produk atau contoh gambar jasa langsung ke WhatsApp pembeli sebelum pembayaran beserta caption detail singkat.",
      parameters: {
        type: "object",
        properties: {
          item_kind: { type: "string", enum: ["product", "service"] },
          slug_or_id: { type: "string" },
        },
        required: ["item_kind", "slug_or_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wa_create_digital_checkout_qris",
      description: "Buat pesanan produk digital (guest checkout) dan langsung kirim gambar QRIS pembayaran resmi ke WhatsApp pembeli. Panggil hanya setelah pembeli sepakat membeli dan varian sudah jelas.",
      parameters: {
        type: "object",
        properties: {
          product_id: { type: "string", description: "UUID produk digital." },
          variant_id: { type: "string", description: "UUID varian jika produk memiliki varian." },
          quantity: { type: "integer", minimum: 1, maximum: 10 },
          note: { type: "string", description: "Catatan singkat pembeli bila ada." },
        },
        required: ["product_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wa_check_my_order_status",
      description: "Cek status pembayaran dan pesanan milik pengirim WhatsApp ini saja.",
      parameters: {
        type: "object",
        properties: {
          order_number: { type: "string", description: "Opsional nomor pesanan, mis. EBR-..." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wa_escalate_to_human",
      description: "Alihkan percakapan ke admin manusia (otomatis menjeda AI) saat ada komplain, minta refund, kendala transfer, atau permintaan di luar katalog.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string", description: "Alasan singkat eskalasi untuk admin." },
        },
        required: ["reason"],
      },
    },
  },
];

async function flushPendingBurst(chatId: string, cfg: WaCommerceConfigDTO): Promise<void> {
  const burst = pendingBursts.get(chatId);
  if (!burst) return;
  pendingBursts.delete(chatId);

  if (activeWaLlmRuns >= MAX_CONCURRENT_WA_LLM) {
    // Re-schedule sebentar agar tidak membebani VPS 2 vCPU
    burst.timer = setTimeout(() => {
      void flushPendingBurst(chatId, cfg);
    }, 3000);
    pendingBursts.set(chatId, burst);
    return;
  }

  activeWaLlmRuns += 1;
  try {
    await executeWaCommerceTurn(burst, cfg);
  } catch (err) {
    console.error("[wa-commerce-agent] gagal memproses turn:", (err as Error)?.message);
  } finally {
    activeWaLlmRuns = Math.max(0, activeWaLlmRuns - 1);
  }
}

async function executeWaCommerceTurn(burst: PendingBurst, cfg: WaCommerceConfigDTO): Promise<void> {
  const combinedBuyerText = burst.messages.map((m) => m.text).join("\n").trim();
  const lastInboundMsgId = burst.messages[burst.messages.length - 1]?.messageId ?? null;

  const inputGuard = evaluateGuardrailInput(combinedBuyerText);
  if (!inputGuard.allowed) {
    // Tolak injeksi secara natural tanpa membocorkan aturan internal
    const safeReply = "Maaf kak, bisa dibantu sebutkan nama produk atau jasa Ebrystore yang lagi dicari?";
    const sent = await sendOpenWaText(burst.openWaSessionId, burst.chatId, safeReply);
    await logOutgoingWaMessage({
      sessionId: burst.sessionId,
      waMessageId: sent.messageId,
      messageType: "text",
      body: safeReply,
      tools: ["guardrail_blocked"],
    });
    return;
  }

  const snap = await loadAiSystemSnapshot();
  if (snap.killSwitch || !snap.apiKey) {
    console.warn("[wa-commerce-agent] dilewati: AI killSwitch aktif atau API key kosong.");
    return;
  }
  const verifiedUrl = await verifySafeAiOutboundUrl(snap.baseUrl);
  if (!verifiedUrl.ok) {
    console.warn("[wa-commerce-agent] dilewati: baseUrl AI tidak lolos verifikasi keamanan.");
    return;
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  // Muat 10 pesan terakhir sesi untuk konteks natural lintas pesan
  const { data: recentRows } = await sb
    .from("wa_cs_messages")
    .select("direction, body_redacted")
    .eq("session_id", burst.sessionId)
    .order("created_at", { ascending: false })
    .limit(10);

  const history = ((recentRows ?? []) as Array<{ direction: string; body_redacted: string }>)
    .reverse()
    .slice(0, -1) // hindari duplikasi pesan terbaru yang sedang dibungkus Spotlighting
    .map((r) => ({
      role: r.direction === "in" ? ("user" as const) : ("assistant" as const),
      content: r.direction === "in" ? wrapUntrustedData("wa_history", r.body_redacted) : r.body_redacted,
    }));

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: buildWaCsSystemPrompt(cfg.brand_notes) },
    ...history,
    { role: "user", content: wrapUntrustedData("wa_buyer", combinedBuyerText) },
  ];

  const toolsUsed: string[] = [];
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let finalReply = "";
  let escalated = false;

  const endpoint = `${verifiedUrl.url}/chat/completions`;
  const model = snap.defaultModel;

  // Maksimal 3 putaran tool calling agar respons tetap cepat (< 8 detik)
  for (let hop = 0; hop < 3; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18_000);
    let data: Record<string, unknown> | null = null;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${snap.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          tools: WA_TOOLS_SCHEMA,
          tool_choice: "auto",
          temperature: 0.35,
          max_tokens: 420,
        }),
        redirect: "error",
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[wa-commerce-agent] upstream LLM HTTP ${res.status} (model=${model})`);
        break;
      }
      data = (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }

    const usage = data?.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
    totalPromptTokens += Number(usage?.prompt_tokens ?? 0);
    totalCompletionTokens += Number(usage?.completion_tokens ?? 0);

    const choice = (data?.choices as Array<{ message?: Record<string, unknown> }> | undefined)?.[0];
    const msg = choice?.message;
    if (!msg) break;

    const toolCalls = Array.isArray(msg.tool_calls)
      ? (msg.tool_calls as Array<{ id: string; function?: { name?: string; arguments?: string } }>)
      : [];

    if (toolCalls.length === 0) {
      finalReply = typeof msg.content === "string" ? msg.content : "";
      break;
    }

    messages.push({
      role: "assistant",
      content: typeof msg.content === "string" ? msg.content : "",
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls.slice(0, 3)) {
      const fnName = tc.function?.name ?? "";
      let args: Record<string, unknown> = {};
      try {
        args = tc.function?.arguments ? (JSON.parse(tc.function.arguments) as Record<string, unknown>) : {};
      } catch {
        args = {};
      }
      toolsUsed.push(fnName);

      const toolOut = await runWaScopedTool(fnName, args, burst, cfg, () => {
        escalated = true;
      });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolOut),
      });
    }
  }

  if (!finalReply.trim()) {
    finalReply = escalated
      ? "Saya teruskan ke admin dulu ya kak supaya dicek langsung, mohon tunggu sebentar."
      : "Boleh kak, produk atau jasa apa yang lagi dicari di Ebrystore?";
  }

  const outGuard = evaluateGuardrailOutput(finalReply);
  const cleanText = sanitizeAndDeSlopWaReply(outGuard.sanitizedText);

  // Baileys menolak seluruh send-text bila quotedMessageId tidak tersimpan di cache engine;
  // fallback langsung ke pengiriman tanpa quote agar balasan tidak pernah hilang.
  const canQuote =
    burst.messages.length === 1 &&
    Boolean(lastInboundMsgId) &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lastInboundMsgId ?? "");
  let sent: { messageId: string; timestamp: number };
  if (canQuote) {
    try {
      sent = await sendOpenWaText(burst.openWaSessionId, burst.chatId, cleanText, {
        quotedMessageId: lastInboundMsgId,
      });
    } catch {
      sent = await sendOpenWaText(burst.openWaSessionId, burst.chatId, cleanText);
    }
  } else {
    sent = await sendOpenWaText(burst.openWaSessionId, burst.chatId, cleanText);
  }

  const costMicrousd = estimateChatCostMicrousd(totalPromptTokens, totalCompletionTokens);
  await logOutgoingWaMessage({
    sessionId: burst.sessionId,
    waMessageId: sent.messageId,
    messageType: "text",
    body: cleanText,
    tools: toolsUsed,
    tokens: totalPromptTokens + totalCompletionTokens,
    costMicrousd,
  });

  // Perbarui counter balasan per jam pada sesi
  const { data: sess } = await sb
    .from("wa_cs_sessions")
    .select("hourly_reply_count, hourly_window_start")
    .eq("id", burst.sessionId)
    .maybeSingle();
  const winMs = Date.parse(String(sess?.hourly_window_start ?? ""));
  const sameWin = Number.isFinite(winMs) && Date.now() - winMs < 3600_000;
  await sb
    .from("wa_cs_sessions")
    .update({
      hourly_reply_count: sameWin ? Number(sess?.hourly_reply_count ?? 0) + 1 : 1,
      ...(sameWin ? {} : { hourly_window_start: new Date().toISOString() }),
    })
    .eq("id", burst.sessionId);
}

async function runWaScopedTool(
  name: string,
  args: Record<string, unknown>,
  burst: PendingBurst,
  cfg: WaCommerceConfigDTO,
  markEscalated: () => void,
): Promise<Record<string, unknown>> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  if (name === "wa_search_catalog") {
    const res = await searchWaCatalog({
      query: String(args.query ?? ""),
      type: (args.type as "all" | "product" | "service" | undefined) ?? "all",
      limit: typeof args.limit === "number" ? args.limit : 5,
    });
    return { items: res.items };
  }

  if (name === "wa_get_product_preview") {
    const product = await getWaProductPreview(String(args.slug_or_id ?? ""));
    if (!product) return { found: false };
    await sb
      .from("wa_cs_sessions")
      .update({ active_product_id: product.id })
      .eq("id", burst.sessionId);
    return { found: true, product };
  }

  if (name === "wa_get_service_preview") {
    if (!cfg.allow_wa_service_guidance) {
      return { found: false, reason: "Panduan jasa sedang dinonaktifkan." };
    }
    const service = await getWaServicePreview(String(args.id_or_slug ?? ""));
    if (!service) return { found: false };
    return { found: true, service };
  }

  if (name === "wa_send_product_media") {
    if (!cfg.send_product_preview_images) {
      return { sent: false, reason: "Pengiriman foto otomatis sedang nonaktif." };
    }
    const kind = String(args.item_kind ?? "product");
    const ref = String(args.slug_or_id ?? "");

    if (kind === "product") {
      const product = await getWaProductPreview(ref);
      if (!product) return { sent: false, reason: "Produk tidak ditemukan." };
      const media = await loadCatalogImageAsWaJpegBase64(product.thumbnailUrl);
      if (!media) return { sent: false, reason: "Foto produk belum tersedia." };

      const caption = formatWaProductPreviewCaption({
        name: product.name,
        price: product.price,
        discountPrice: product.discountPrice,
        stockLabel: product.stockLabel,
        shortDescription: product.shortDescription,
        variants: product.variants,
      });

      const sent = await sendOpenWaImage(burst.openWaSessionId, {
        chatId: burst.chatId,
        base64: media.base64,
        mimetype: media.mimetype,
        filename: media.filename,
        caption,
      });
      await logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: sent.messageId,
        messageType: "image",
        body: `[Foto produk: ${product.name}]`,
        tools: ["wa_send_product_media"],
      });
      return { sent: true, productName: product.name, stockLabel: product.stockLabel };
    }

    const service = await getWaServicePreview(ref);
    if (!service) return { sent: false, reason: "Jasa tidak ditemukan." };
    const loaded: Array<{ base64: string; mimetype: "image/jpeg"; filename: string; caption?: string }> = [];
    for (const mRef of service.mediaRefs.slice(0, 3)) {
      const img = mRef.startsWith("service-media:")
        ? await loadServiceMediaAsWaJpegBase64(mRef.slice("service-media:".length))
        : await loadCatalogImageAsWaJpegBase64(mRef);
      if (img) loaded.push(img);
    }
    if (loaded.length === 0) return { sent: false, reason: "Gambar contoh jasa belum tersedia." };

    const caption = formatWaProductPreviewCaption({
      name: service.name,
      price: service.price,
      stockLabel: "Tersedia via Rekber Ebrystore",
      shortDescription: service.summary,
    });

    if (loaded.length >= 2) {
      loaded[0]!.caption = caption;
      const sent = await sendOpenWaAlbum(burst.openWaSessionId, burst.chatId, loaded);
      await logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: sent.messageIds?.[0] ?? sent.messageId ?? null,
        messageType: "album",
        body: `[Album contoh jasa: ${service.name}]`,
        tools: ["wa_send_product_media"],
      });
    } else {
      const sent = await sendOpenWaImage(burst.openWaSessionId, {
        chatId: burst.chatId,
        base64: loaded[0]!.base64,
        mimetype: loaded[0]!.mimetype,
        filename: loaded[0]!.filename,
        caption,
      });
      await logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: sent.messageId,
        messageType: "image",
        body: `[Foto jasa: ${service.name}]`,
        tools: ["wa_send_product_media"],
      });
    }
    return { sent: true, serviceName: service.name, checkoutUrl: service.checkoutUrl };
  }

  if (name === "wa_create_digital_checkout_qris") {
    if (!cfg.allow_wa_digital_checkout) {
      return { ok: false, error: "Checkout langsung di WhatsApp sedang dinonaktifkan sementara." };
    }
    const productId = String(args.product_id ?? "").trim();
    const variantId = typeof args.variant_id === "string" && args.variant_id.trim() ? args.variant_id.trim() : null;
    const qty = typeof args.quantity === "number" ? args.quantity : 1;
    const note = typeof args.note === "string" ? args.note : null;
    const idemp = `wa-${burst.sessionId.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const checkout = await createWaGuestDigitalCheckoutAndQris({
      sessionId: burst.sessionId,
      chatId: burst.chatId,
      phoneDigits: burst.phoneDigits,
      guestName: burst.pushName,
      csSessionName: cfg.cs_session_name,
      productId,
      variantId,
      quantity: qty,
      note,
      idempotencyKey: idemp,
    });

    if (!checkout.ok) {
      return { ok: false, error: checkout.error, fallbackCheckoutUrl: checkout.fallbackCheckoutUrl };
    }

    await sb
      .from("wa_cs_sessions")
      .update({ active_order_id: checkout.orderId })
      .eq("id", burst.sessionId);

    const caption = formatWaQrisCaption({
      orderNumber: checkout.orderNumber,
      itemName: checkout.itemName,
      quantity: checkout.quantity,
      totalPayment: checkout.totalPayment,
      hasUniqueCodeOrFee: checkout.hasUniqueCodeOrFee,
      expiredAt: checkout.expiredAt,
      orderUrl: checkout.orderUrl,
    });

    if (checkout.qrPngBase64) {
      const sent = await sendOpenWaImage(burst.openWaSessionId, {
        chatId: burst.chatId,
        base64: checkout.qrPngBase64,
        mimetype: "image/png",
        filename: `qris-${checkout.orderNumber}.png`,
        caption,
      });
      await logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: sent.messageId,
        messageType: "qris",
        body: `[QRIS ${checkout.orderNumber} total ${checkout.totalPayment}]`,
        tools: ["wa_create_digital_checkout_qris"],
      });
    }

    return {
      ok: true,
      orderNumber: checkout.orderNumber,
      totalPayment: checkout.totalPayment,
      hasUniqueCodeOrFee: checkout.hasUniqueCodeOrFee,
      expiredAt: checkout.expiredAt,
      qrImageSent: Boolean(checkout.qrPngBase64),
      orderUrl: checkout.orderUrl,
    };
  }

  if (name === "wa_check_my_order_status") {
    const status = await checkWaBuyerOrderStatus({
      phoneDigits: burst.phoneDigits,
      orderNumber: typeof args.order_number === "string" ? args.order_number : null,
    });
    return status;
  }

  if (name === "wa_escalate_to_human") {
    markEscalated();
    const reason = String(args.reason ?? "Permintaan butuh bantuan admin manusia.").slice(0, 200);
    const muteUntil = new Date(Date.now() + cfg.human_takeover_mute_minutes * 60_000).toISOString();
    await sb
      .from("wa_cs_sessions")
      .update({
        mode: "human_handover",
        muted_until: muteUntil,
        escalation_reason: reason,
      })
      .eq("id", burst.sessionId);
    return { escalated: true, reason };
  }

  return { error: "Tool tidak dikenal." };
}

async function logOutgoingWaMessage(input: {
  sessionId: string;
  waMessageId: string | null;
  messageType: "text" | "image" | "album" | "qris" | "system";
  body: string;
  tools: string[];
  tokens?: number;
  costMicrousd?: number;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabaseAdmin as any).from("wa_cs_messages").insert({
      session_id: input.sessionId,
      wa_message_id: input.waMessageId,
      direction: "out",
      sender_kind: "ai",
      message_type: input.messageType,
      body_redacted: scrubAiSensitiveText(input.body).text.slice(0, 1000),
      tool_summary_json: input.tools,
      tokens_used: input.tokens ?? 0,
      cost_microusd: input.costMicrousd ?? 0,
    });
  } catch {
    // fail-safe logging
  }
}
