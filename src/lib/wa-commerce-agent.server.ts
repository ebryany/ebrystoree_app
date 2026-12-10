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
  searchWaHelpArticles,
} from "./wa-commerce-checkout.server";
import {
  buildWaCsSystemPrompt,
  formatIdrPlain,
  formatWaProductPreviewCaption,
  formatWaQrisCaption,
  sanitizeAndDeSlopWaReply,
  type WaBotMode,
  type WaCommerceConfigDTO,
} from "./wa-commerce-copy";
import {
  handleWaMenuTurn,
  isExplicitMenuWakeCommand,
  isQuickMenuCommand,
  parseWaMenuState,
  type WaMenuState,
} from "./wa-commerce-menu.server";
import {
  loadCatalogImageAsWaJpegBase64,
  loadServiceMediaAsWaJpegBase64,
} from "./wa-commerce-media.server";
import {
  renderWaOrderReceiptImage,
  resolveWaReceiptPaymentMethodLabel,
} from "./wa-order-receipt-image.server";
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
        try {
          await sb.from("wa_cs_messages").insert({
            session_id: existingSess.id,
            wa_message_id: waMessageId,
            direction: "out",
            sender_kind: "human_admin",
            message_type: "text",
            body_redacted: scrubAiSensitiveText(body).text.slice(0, 800),
          });
        } catch {
          // fail-safe log human takeover
        }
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
    const wantsMenuWake = isExplicitMenuWakeCommand(inboundText);
    if (!wantsMenuWake && (!mutedUntilMs || mutedUntilMs > nowMs)) {
      return { handled: true, action: "session_human_handover" };
    }
    // Masa jeda habis atau pembeli mengetik MENU/0 -> aktifkan kembali bot menu/AI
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

  // Message Coalescing: respons cepat 700ms untuk perintah menu/mode menu_only,
  // atau debounce normal (default 4 detik) untuk chat percakapan AI beruntun.
  const effectiveDebounceMs =
    cfg.bot_mode === "menu_only" || isQuickMenuCommand(inboundText)
      ? Math.min(cfg.debounce_ms, 700)
      : cfg.debounce_ms;

  const existingBurst = pendingBursts.get(chatId);
  if (existingBurst) {
    clearTimeout(existingBurst.timer);
    existingBurst.messages.push({ text: inboundText, messageId: waMessageId });
    existingBurst.timer = setTimeout(() => {
      void flushPendingBurst(chatId, cfg);
    }, effectiveDebounceMs);
    return { handled: true, action: "coalesced_into_burst" };
  }

  const burst: PendingBurst = {
    timer: setTimeout(() => {
      void flushPendingBurst(chatId, cfg);
    }, effectiveDebounceMs),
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
  {
    type: "function",
    function: {
      name: "wa_search_help_articles",
      description:
        "Cari artikel bantuan, panduan rekber, cara belanja, garansi, atau FAQ resmi Ebrystore untuk menjawab pertanyaan umum pembeli secara akurat.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Kata kunci pertanyaan, mis. rekber, garansi, cara order." },
          limit: { type: "integer", minimum: 1, maximum: 4 },
        },
        required: ["query"],
      },
    },
  },
];

const MAX_TOOL_HOPS = 5;
const PHOTO_DEDUP_WINDOW_MS = 15 * 60_000;
const EXPLICIT_PHOTO_REQUEST_RE = /\b(foto|gambar|preview|pratinjau|liat|lihat|contoh|kirim\s+ulang)\b/i;

type TurnRuntimeState = {
  escalated: boolean;
  lastProductName: string | null;
  lastProductStockLabel: string | null;
  lastMediaSentName: string | null;
  lastQrisOrderNumber: string | null;
  lastQrisTotal: number | null;
};

function buildNineRouterModelChain(
  preferredModel: string | null | undefined,
  defaultModel: string,
  fallbackModels: string[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of [preferredModel, defaultModel, ...fallbackModels]) {
    const clean = (m ?? "").trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

async function callNineRouterChatWithFallback(params: {
  endpoint: string;
  apiKey: string;
  models: string[];
  messages: Array<Record<string, unknown>>;
  tools?: typeof WA_TOOLS_SCHEMA;
  toolChoice?: "auto" | "none";
  maxTokens?: number;
}): Promise<{ data: Record<string, unknown>; modelUsed: string } | null> {
  for (const model of params.models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24_000);
    try {
      const payload: Record<string, unknown> = {
        model,
        messages: params.messages,
        temperature: 0.35,
        max_tokens: params.maxTokens ?? 750,
      };
      if (params.tools && params.toolChoice !== "none") {
        payload.tools = params.tools;
        payload.tool_choice = params.toolChoice ?? "auto";
      } else if (params.toolChoice === "none" && params.tools) {
        payload.tools = params.tools;
        payload.tool_choice = "none";
      }

      const res = await fetch(params.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[wa-commerce-agent] upstream 9Router HTTP ${res.status} (model=${model})`);
        continue;
      }
      const data = (await res.json()) as Record<string, unknown>;
      return { data, modelUsed: model };
    } catch (err) {
      console.warn(
        `[wa-commerce-agent] 9Router gagal/timeout (model=${model}):`,
        (err as Error)?.name || "error",
      );
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function buildActiveSessionContext(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: any,
  sessionId: string,
): Promise<string> {
  const lines: string[] = [];
  const { data: sess } = await sb
    .from("wa_cs_sessions")
    .select("active_product_id, active_order_id")
    .eq("id", sessionId)
    .maybeSingle();

  if (sess?.active_product_id) {
    const prod = await getWaProductPreview(String(sess.active_product_id)).catch(() => null);
    if (prod) {
      const eff =
        typeof prod.discountPrice === "number" && prod.discountPrice > 0 && prod.discountPrice < prod.price
          ? prod.discountPrice
          : prod.price;
      const sinceIso = new Date(Date.now() - PHOTO_DEDUP_WINDOW_MS).toISOString();
      const { data: recentPic } = await sb
        .from("wa_cs_messages")
        .select("id")
        .eq("session_id", sessionId)
        .eq("direction", "out")
        .in("message_type", ["image", "album"])
        .ilike("body_redacted", `%${prod.name.slice(0, 40)}%`)
        .gte("created_at", sinceIso)
        .limit(1);
      const photoSent = Array.isArray(recentPic) && recentPic.length > 0;
      const variantText =
        prod.variants.length > 0
          ? prod.variants
              .slice(0, 6)
              .map((v) => `${v.name} (variant_id=${v.id}, harga=${formatIdrPlain(v.discountPrice ?? v.price)})`)
              .join("; ")
          : "tanpa varian";
      lines.push(
        `- Produk aktif yang baru dibahas: "${prod.name}" | product_id=${prod.id} | harga=${formatIdrPlain(eff)} | stok=${prod.stockLabel} (ready=${prod.isReady ? "ya" : "tidak"}) | varian=[${variantText}] | foto_sudah_dikirim_15m=${photoSent ? "YA (jangan kirim foto ulang kecuali pembeli minta)" : "belum"}`,
      );
    }
  }

  if (sess?.active_order_id) {
    const { data: ord } = await sb
      .from("orders")
      .select("order_number, status, total, expired_at")
      .eq("id", sess.active_order_id)
      .maybeSingle();
    if (ord) {
      lines.push(
        `- Pesanan terakhir sesi ini: ${ord.order_number} | status=${ord.status} | total=${formatIdrPlain(Number(ord.total ?? 0))}`,
      );
    }
  }

  return lines.join("\n");
}

function buildContextAwareFallbackReply(state: TurnRuntimeState): string {
  if (state.escalated) {
    return "Saya teruskan ke admin dulu ya kak supaya dicek langsung, mohon tunggu sebentar.";
  }
  if (state.lastQrisOrderNumber) {
    const nominal = state.lastQrisTotal ? ` senilai ${formatIdrPlain(state.lastQrisTotal)}` : "";
    return `QRIS untuk pesanan ${state.lastQrisOrderNumber}${nominal} sudah saya kirim di atas ya kak. Silakan dibayar sesuai nominal tepat, nanti akses otomatis masuk ke WA ini begitu lunas.`;
  }
  if (state.lastMediaSentName) {
    const stok = state.lastProductStockLabel ? ` (${state.lastProductStockLabel})` : "";
    return `Ini foto dan detail ${state.lastMediaSentName}${stok} ya kak. Kalau sudah cocok mau langsung lanjut checkout QRIS atau mau tanya dulu?`;
  }
  if (state.lastProductName) {
    const stok = state.lastProductStockLabel ? ` (${state.lastProductStockLabel})` : "";
    return `Untuk ${state.lastProductName}${stok}, kak mau saya kirimkan QRIS checkout atau mau lihat pilihan produk lain?`;
  }
  return "Boleh kak, produk atau jasa apa yang lagi dicari di Ebrystore?";
}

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

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  // 1. Jalankan mesin Bot Menu Interaktif terlebih dahulu (0 token AI, instan & multi-worker safe).
  // Pada mode `menu_only`, seluruh alur navigasi/pencarian/foto/QRIS/batal selesai di sini.
  const { data: sessMenuRow } = await sb
    .from("wa_cs_sessions")
    .select("menu_state_json, hourly_reply_count, hourly_window_start")
    .eq("id", burst.sessionId)
    .maybeSingle();

  const currentMenuState = parseWaMenuState(sessMenuRow?.menu_state_json);
  const menuOutcome = await handleWaMenuTurn({
    sessionId: burst.sessionId,
    openWaSessionId: burst.openWaSessionId,
    chatId: burst.chatId,
    phoneDigits: burst.phoneDigits,
    pushName: burst.pushName,
    inboundText: combinedBuyerText,
    cfg,
    currentState: currentMenuState,
    dryRun: false,
  });

  if (menuOutcome.handled) {
    const winMs = Date.parse(String(sessMenuRow?.hourly_window_start ?? ""));
    const sameWin = Number.isFinite(winMs) && Date.now() - winMs < 3600_000;
    await Promise.all([
      sb
        .from("wa_cs_sessions")
        .update({
          menu_state_json: menuOutcome.nextState,
          ...(menuOutcome.nextState.activeProductId
            ? { active_product_id: menuOutcome.nextState.activeProductId }
            : {}),
          hourly_reply_count: sameWin ? Number(sessMenuRow?.hourly_reply_count ?? 0) + 1 : 1,
          ...(sameWin ? {} : { hourly_window_start: new Date().toISOString() }),
        })
        .eq("id", burst.sessionId),
      logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: menuOutcome.waMessageId,
        messageType: menuOutcome.messageType,
        body: menuOutcome.replyText,
        tools: [menuOutcome.actionTag],
        tokens: 0,
        costMicrousd: 0,
      }),
    ]);
    return;
  }

  // 2. Fallback ke 9Router AI (khusus mode `hybrid` pertanyaan bebas atau `ai_only`)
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

  const activeContextSummary = await buildActiveSessionContext(sb, burst.sessionId);

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: buildWaCsSystemPrompt(cfg.brand_notes, activeContextSummary) },
    ...history,
    { role: "user", content: wrapUntrustedData("wa_buyer", combinedBuyerText) },
  ];

  const toolsUsed: string[] = [];
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let finalReply = "";
  const turnState: TurnRuntimeState = {
    escalated: false,
    lastProductName: null,
    lastProductStockLabel: null,
    lastMediaSentName: null,
    lastQrisOrderNumber: null,
    lastQrisTotal: null,
  };

  const endpoint = `${verifiedUrl.url}/chat/completions`;
  const modelChain = buildNineRouterModelChain(cfg.ai_model, snap.defaultModel, snap.fallbackModels);
  let lastModelUsed = modelChain[0] ?? snap.defaultModel;

  // Maksimal 5 putaran tool calling agar pencarian + preview + media + checkout selesai tuntas
  for (let hop = 0; hop < MAX_TOOL_HOPS; hop += 1) {
    const resp = await callNineRouterChatWithFallback({
      endpoint,
      apiKey: snap.apiKey,
      models: modelChain,
      messages,
      tools: WA_TOOLS_SCHEMA,
      toolChoice: "auto",
      maxTokens: 750,
    });
    if (!resp) break;
    lastModelUsed = resp.modelUsed;
    const data = resp.data;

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

      const toolOut = await runWaScopedTool(
        fnName,
        args,
        burst,
        cfg,
        combinedBuyerText,
        turnState,
        false,
      );

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolOut),
      });
    }
  }

  // Putaran sintesis wajib (tool_choice: "none") bila semua hop habis dipakai memanggil tool
  // sehingga 9Router PASTI menyusun balasan manusiawi sesuai hasil tool & kebutuhan pembeli.
  if (!finalReply.trim() && toolsUsed.length > 0) {
    const synth = await callNineRouterChatWithFallback({
      endpoint,
      apiKey: snap.apiKey,
      models: modelChain,
      messages: [
        ...messages,
        {
          role: "system",
          content:
            "Sekarang tulis balasan teks singkat yang natural untuk pembeli berdasarkan semua hasil tool di atas (1 sampai 3 kalimat, tanpa memanggil tool lagi).",
        },
      ],
      tools: WA_TOOLS_SCHEMA,
      toolChoice: "none",
      maxTokens: 500,
    });
    if (synth) {
      lastModelUsed = synth.modelUsed;
      const usage = synth.data?.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
      totalPromptTokens += Number(usage?.prompt_tokens ?? 0);
      totalCompletionTokens += Number(usage?.completion_tokens ?? 0);
      const choice = (synth.data?.choices as Array<{ message?: Record<string, unknown> }> | undefined)?.[0];
      if (typeof choice?.message?.content === "string") {
        finalReply = choice.message.content;
      }
    }
  }

  if (!finalReply.trim()) {
    finalReply = buildContextAwareFallbackReply(turnState);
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
    tools: [...toolsUsed, `model:${lastModelUsed}`],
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
  buyerText: string,
  turnState: TurnRuntimeState,
  dryRun: boolean,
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

  if (name === "wa_search_help_articles") {
    const res = await searchWaHelpArticles(
      String(args.query ?? ""),
      typeof args.limit === "number" ? args.limit : 3,
    );
    return { items: res.items };
  }

  if (name === "wa_get_product_preview") {
    const product = await getWaProductPreview(String(args.slug_or_id ?? ""));
    if (!product) return { found: false };
    turnState.lastProductName = product.name;
    turnState.lastProductStockLabel = product.stockLabel;
    if (!dryRun) {
      await sb
        .from("wa_cs_sessions")
        .update({ active_product_id: product.id })
        .eq("id", burst.sessionId);
    }
    return { found: true, product };
  }

  if (name === "wa_get_service_preview") {
    if (!cfg.allow_wa_service_guidance) {
      return { found: false, reason: "Panduan jasa sedang dinonaktifkan." };
    }
    const service = await getWaServicePreview(String(args.id_or_slug ?? ""));
    if (!service) return { found: false };
    turnState.lastProductName = service.name;
    turnState.lastProductStockLabel = "Tersedia via Rekber";
    return { found: true, service };
  }

  if (name === "wa_send_product_media") {
    if (!cfg.send_product_preview_images) {
      return { sent: false, reason: "Pengiriman foto otomatis sedang nonaktif." };
    }
    const kind = String(args.item_kind ?? "product");
    const ref = String(args.slug_or_id ?? "");
    const wantsPhotoAgain = EXPLICIT_PHOTO_REQUEST_RE.test(buyerText);

    if (kind === "product") {
      const product = await getWaProductPreview(ref);
      if (!product) return { sent: false, reason: "Produk tidak ditemukan." };
      turnState.lastProductName = product.name;
      turnState.lastProductStockLabel = product.stockLabel;

      if (dryRun) {
        turnState.lastMediaSentName = product.name;
        return { sent: true, dryRun: true, productName: product.name, stockLabel: product.stockLabel };
      }

      if (!wantsPhotoAgain) {
        const sinceIso = new Date(Date.now() - PHOTO_DEDUP_WINDOW_MS).toISOString();
        const { data: recentPic } = await sb
          .from("wa_cs_messages")
          .select("id")
          .eq("session_id", burst.sessionId)
          .eq("direction", "out")
          .eq("message_type", "image")
          .ilike("body_redacted", `%${product.name.slice(0, 40)}%`)
          .gte("created_at", sinceIso)
          .limit(1);
        if (Array.isArray(recentPic) && recentPic.length > 0) {
          return {
            sent: false,
            alreadySentRecently: true,
            productId: product.id,
            productName: product.name,
            stockLabel: product.stockLabel,
            note: "Foto produk ini baru saja dikirim ke pembeli. Jangan kirim ulang; langsung jawab pertanyaan atau bantu checkout QRIS.",
          };
        }
      }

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
      turnState.lastMediaSentName = product.name;
      await logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: sent.messageId,
        messageType: "image",
        body: `[Foto produk: ${product.name}]`,
        tools: ["wa_send_product_media"],
      });
      return { sent: true, productId: product.id, productName: product.name, stockLabel: product.stockLabel };
    }

    const service = await getWaServicePreview(ref);
    if (!service) return { sent: false, reason: "Jasa tidak ditemukan." };
    turnState.lastProductName = service.name;
    turnState.lastProductStockLabel = "Tersedia via Rekber Ebrystore";
    if (dryRun) {
      turnState.lastMediaSentName = service.name;
      return { sent: true, dryRun: true, serviceName: service.name, checkoutUrl: service.checkoutUrl };
    }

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
      turnState.lastMediaSentName = service.name;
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
      turnState.lastMediaSentName = service.name;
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

    if (dryRun) {
      const preview = await getWaProductPreview(productId);
      turnState.lastQrisOrderNumber = "SIMULASI-EBR";
      turnState.lastQrisTotal = preview ? (preview.discountPrice ?? preview.price) * qty : 0;
      return {
        ok: true,
        dryRun: true,
        orderNumber: "SIMULASI-EBR",
        itemName: preview?.name ?? productId,
        totalPayment: turnState.lastQrisTotal,
        qrImageSent: true,
        note: "Mode simulasi dashboard: pesanan asli & QRIS tidak dibuat.",
      };
    }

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

    turnState.lastQrisOrderNumber = checkout.orderNumber;
    turnState.lastQrisTotal = checkout.totalPayment;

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
      let mediaBase64 = checkout.qrPngBase64;
      let mediaMime: "image/png" | "image/jpeg" = "image/png";
      let mediaFilename = `qris-${checkout.orderNumber}.png`;
      try {
        const ticketImg = await renderWaOrderReceiptImage({
          variant: "awaiting_payment",
          orderNumber: checkout.orderNumber,
          buyerName: burst.pushName || "Pembeli WhatsApp",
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
        console.warn("[wa-commerce-agent] gagal komposisi struk+QRIS, pakai QRIS murni:", (err as Error)?.message);
      }
      const sent = await sendOpenWaImage(burst.openWaSessionId, {
        chatId: burst.chatId,
        base64: mediaBase64,
        mimetype: mediaMime,
        filename: mediaFilename,
        caption,
      });
      await logOutgoingWaMessage({
        sessionId: burst.sessionId,
        waMessageId: sent.messageId,
        messageType: "qris",
        body: `[Struk+QRIS ${checkout.orderNumber} total ${checkout.totalPayment}]`,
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
    if (dryRun) {
      return { found: false, dryRun: true, message: "Mode simulasi: tidak ada pesanan asli." };
    }
    const status = await checkWaBuyerOrderStatus({
      phoneDigits: burst.phoneDigits,
      orderNumber: typeof args.order_number === "string" ? args.order_number : null,
    });
    return status;
  }

  if (name === "wa_escalate_to_human") {
    turnState.escalated = true;
    const reason = String(args.reason ?? "Permintaan butuh bantuan admin manusia.").slice(0, 200);
    if (!dryRun) {
      const muteUntil = new Date(Date.now() + cfg.human_takeover_mute_minutes * 60_000).toISOString();
      await sb
        .from("wa_cs_sessions")
        .update({
          mode: "human_handover",
          muted_until: muteUntil,
          escalation_reason: reason,
        })
        .eq("id", burst.sessionId);
    }
    return { escalated: true, reason };
  }

  return { error: "Tool tidak dikenal." };
}

/**
 * Simulator uji balasan 9Router untuk admin di `/admin/settings/whatsapp`.
 * Memakai pipeline tool-calling 9Router yang sama persis dengan WA Commerce live,
 * tanpa mengirim pesan WhatsApp atau memakai kuota harian OpenWA.
 */
export async function simulateWaCommerceReply(input: {
  message: string;
  modelOverride?: string | null;
  botModeOverride?: WaBotMode;
  menuState?: WaMenuState;
}): Promise<
  | {
      ok: true;
      reply: string;
      modelUsed: string;
      toolsUsed: string[];
      durationMs: number;
      nextMenuState?: WaMenuState;
    }
  | { ok: false; error: string }
> {
  const startedAt = Date.now();
  const buyerText = input.message.trim().slice(0, 800);
  if (!buyerText) return { ok: false, error: "Pesan uji tidak boleh kosong." };

  const inputGuard = evaluateGuardrailInput(buyerText);
  if (!inputGuard.allowed) {
    return {
      ok: true,
      reply: "Maaf kak, bisa dibantu sebutkan nama produk atau jasa Ebrystore yang lagi dicari?",
      modelUsed: "guardrail",
      toolsUsed: ["guardrail_blocked"],
      durationMs: Date.now() - startedAt,
    };
  }

  const baseCfg = await loadWaCommerceConfig();
  const cfg: WaCommerceConfigDTO = {
    ...baseCfg,
    ...(input.botModeOverride ? { bot_mode: input.botModeOverride } : {}),
  };

  // Uji alur Bot Menu Interaktif terlebih dahulu (0 token AI, instan)
  const menuOutcome = await handleWaMenuTurn({
    sessionId: "00000000-0000-0000-0000-000000000000",
    openWaSessionId: cfg.cs_session_id ?? "dry-run",
    chatId: "628000000000@c.us",
    phoneDigits: "628000000000",
    pushName: "Simulasi Admin",
    inboundText: buyerText,
    cfg,
    currentState: parseWaMenuState(input.menuState),
    dryRun: true,
  });
  if (menuOutcome.handled) {
    return {
      ok: true,
      reply: menuOutcome.replyText,
      modelUsed: "menu-bot (0 token)",
      toolsUsed: [menuOutcome.actionTag],
      durationMs: Date.now() - startedAt,
      nextMenuState: menuOutcome.nextState,
    };
  }

  const snap = await loadAiSystemSnapshot();
  if (snap.killSwitch) {
    return { ok: false, error: "AI System sedang dalam mode kill-switch." };
  }
  if (!snap.apiKey) {
    return { ok: false, error: "API Key 9Router belum dikonfigurasi di AI System." };
  }
  const verifiedUrl = await verifySafeAiOutboundUrl(snap.baseUrl);
  if (!verifiedUrl.ok) {
    return { ok: false, error: verifiedUrl.error };
  }

  const endpoint = `${verifiedUrl.url}/chat/completions`;
  const modelChain = buildNineRouterModelChain(
    input.modelOverride !== undefined ? input.modelOverride : cfg.ai_model,
    snap.defaultModel,
    snap.fallbackModels,
  );
  if (modelChain.length === 0) {
    return { ok: false, error: "Belum ada model 9Router yang dikonfigurasi." };
  }

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: buildWaCsSystemPrompt(cfg.brand_notes) },
    { role: "user", content: wrapUntrustedData("wa_buyer", buyerText) },
  ];

  const dummyBurst: PendingBurst = {
    timer: setTimeout(() => {}, 0),
    messages: [{ text: buyerText, messageId: null }],
    sessionId: "00000000-0000-0000-0000-000000000000",
    openWaSessionId: cfg.cs_session_id ?? "dry-run",
    chatId: "628000000000@c.us",
    phoneDigits: "628000000000",
    pushName: "Simulasi Admin",
  };
  clearTimeout(dummyBurst.timer);

  const toolsUsed: string[] = [];
  const turnState: TurnRuntimeState = {
    escalated: false,
    lastProductName: null,
    lastProductStockLabel: null,
    lastMediaSentName: null,
    lastQrisOrderNumber: null,
    lastQrisTotal: null,
  };
  let finalReply = "";
  let modelUsed = modelChain[0]!;

  for (let hop = 0; hop < MAX_TOOL_HOPS; hop += 1) {
    const resp = await callNineRouterChatWithFallback({
      endpoint,
      apiKey: snap.apiKey,
      models: modelChain,
      messages,
      tools: WA_TOOLS_SCHEMA,
      toolChoice: "auto",
      maxTokens: 750,
    });
    if (!resp) {
      return { ok: false, error: `9Router tidak merespons (model dicoba: ${modelChain.join(", ")}).` };
    }
    modelUsed = resp.modelUsed;
    const choice = (resp.data?.choices as Array<{ message?: Record<string, unknown> }> | undefined)?.[0];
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
      const toolOut = await runWaScopedTool(fnName, args, dummyBurst, cfg, buyerText, turnState, true);
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolOut),
      });
    }
  }

  if (!finalReply.trim() && toolsUsed.length > 0) {
    const synth = await callNineRouterChatWithFallback({
      endpoint,
      apiKey: snap.apiKey,
      models: modelChain,
      messages: [
        ...messages,
        {
          role: "system",
          content:
            "Sekarang tulis balasan teks singkat yang natural untuk pembeli berdasarkan semua hasil tool di atas (1 sampai 3 kalimat, tanpa memanggil tool lagi).",
        },
      ],
      tools: WA_TOOLS_SCHEMA,
      toolChoice: "none",
      maxTokens: 500,
    });
    if (synth) {
      modelUsed = synth.modelUsed;
      const choice = (synth.data?.choices as Array<{ message?: Record<string, unknown> }> | undefined)?.[0];
      if (typeof choice?.message?.content === "string") finalReply = choice.message.content;
    }
  }

  const outGuard = evaluateGuardrailOutput(finalReply.trim() || buildContextAwareFallbackReply(turnState));
  return {
    ok: true,
    reply: sanitizeAndDeSlopWaReply(outGuard.sanitizedText),
    modelUsed,
    toolsUsed,
    durationMs: Date.now() - startedAt,
  };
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
