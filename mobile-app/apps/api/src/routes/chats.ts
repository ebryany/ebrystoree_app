import crypto from "node:crypto";
import { Hono } from "hono";
import {
  CHAT_AUDIO_MAX_BYTES,
  OFFLINE_PRESENCE,
  detectOffPlatformRisk,
  editChatMessageSchema,
  prepareChatUploadSchema,
  reactChatMessageSchema,
  sendChatMessageSchema,
  signChatAttachmentsSchema,
  startChatSchema,
  toStorePresence,
  updateChatStatusSchema,
  uuidSchema,
  type ChatAttachmentDTO,
  type ChatMessageDTO,
  type ChatThreadSummaryDTO,
  type StorePresenceDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import { emitMobileSecurityEvent } from "../lib/soc-telemetry.js";
import {
  detectObfuscatedOffPlatformScamMobile,
  loadMobileAiRuntimeConfig,
} from "../lib/ai-runtime.js";

const MESSAGE_PAGE_SIZE = 50;
const CHAT_BUCKET = "chat-attachments";

const CHAT_AUDIO_MIME_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
};

const CHAT_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "text/plain": "txt",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  ...CHAT_AUDIO_MIME_EXT,
};

const CHAT_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$/i;
const CHAT_INLINE_RE = /\.(?:jpg|jpeg|png|webp|gif|avif|mp3|wav|ogg|webm|m4a|mp4)$/i;

function normalizeChatMime(raw: string): string {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

function isValidChatPath(inquiryId: string, rawPath: string): boolean {
  if (!rawPath || rawPath.includes("..") || rawPath.includes("\\")) return false;
  const prefix = `${inquiryId}/`;
  if (!rawPath.startsWith(prefix)) return false;
  return CHAT_FILE_RE.test(rawPath.slice(prefix.length));
}

function hasValidAttachmentPaths(inquiryId: string, att?: ChatAttachmentDTO | null): boolean {
  if (!att) return true;
  if (
    att.kind === "location" ||
    att.kind === "product" ||
    att.kind === "service" ||
    att.kind === "service_offer"
  ) {
    return true;
  }
  if (att.kind === "gallery") return att.items.every((it) => isValidChatPath(inquiryId, it.path));
  return isValidChatPath(inquiryId, att.path);
}

export function chatRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const role = c.req.query("role") === "seller" ? "seller" : "customer";
    const status = c.req.query("status") ?? "all";

    let storeId: string | null = null;
    if (role === "seller") {
      const storeRes = await sb.rpc("my_store_id");
      storeId = (storeRes.data as string | null) ?? null;
      if (!storeId) return ok(c, [] as ChatThreadSummaryDTO[]);
    }

    let query = sb
      .from("product_inquiries")
      .select(
        "id, subject, status, user_id, store_id, product_id, service_id, last_message_body, last_message_role, last_message_at, customer_read_at, merchant_read_at, stores(name, logo_url)",
      )
      .order("last_message_at", { ascending: false })
      .limit(50);

    if (role === "seller") query = query.eq("store_id", storeId);
    else query = query.eq("user_id", userId);

    if (status === "open" || status === "answered" || status === "closed") {
      query = query.eq("status", status);
    }

    const [listRes, unreadRes] = await Promise.all([query, sb.rpc("unread_inquiry_counts")]);
    if (listRes.error) return fail(c, "CHATS_LOAD_FAILED", listRes.error.message, 500);

    const unreadMap = new Map<string, number>(
      ((unreadRes.data ?? []) as Array<{ inquiry_id: string; unread: number }>).map((r) => [
        String(r.inquiry_id),
        Number(r.unread ?? 0),
      ]),
    );

    const rows = (listRes.data ?? []) as any[];
    const customerNameMap = new Map<string, string>();
    const storePresenceMap = new Map<string, StorePresenceDTO>();

    if (role === "seller" && rows.length > 0) {
      const uids = Array.from(new Set(rows.map((r) => String(r.user_id)).filter(Boolean)));
      if (uids.length > 0) {
        const reader = c.get("supabaseFactory").admin() ?? sb;
        const { data: profs } = await reader.from("profiles").select("id, full_name").in("id", uids);
        for (const p of (profs ?? []) as Array<{ id: string; full_name?: string | null }>) {
          if (p.full_name) customerNameMap.set(String(p.id), String(p.full_name));
        }
      }
    } else if (role === "customer" && rows.length > 0) {
      const storeIds = Array.from(
        new Set(rows.map((r) => (r.store_id ? String(r.store_id) : "")).filter(Boolean)),
      );
      if (storeIds.length > 0) {
        try {
          const { data: presRows } = await sb
            .from("store_presence")
            .select("store_id, last_seen_at, online")
            .in("store_id", storeIds);
          const now = Date.now();
          for (const pr of (presRows ?? []) as Array<{
            store_id: string;
            last_seen_at?: string | null;
            online?: boolean | null;
          }>) {
            storePresenceMap.set(String(pr.store_id), toStorePresence(pr, now));
          }
        } catch {
          // Fail-closed: bila store_presence gagal dibaca, semua dianggap offline.
        }
      }
    }

    const items: ChatThreadSummaryDTO[] = rows.map((row) => {
      const lastMine =
        role === "customer"
          ? row.last_message_role === "customer"
          : row.last_message_role === "seller" || row.last_message_role === "staff";
      const partnerReadAt = role === "customer" ? row.merchant_read_at : row.customer_read_at;
      const lastRead =
        lastMine &&
        Boolean(partnerReadAt) &&
        new Date(row.last_message_at).getTime() <= new Date(partnerReadAt).getTime();
      const storeIdStr = row.store_id ? String(row.store_id) : null;
      const presence =
        role === "customer" && storeIdStr
          ? (storePresenceMap.get(storeIdStr) ?? OFFLINE_PRESENCE)
          : OFFLINE_PRESENCE;

      return {
        id: String(row.id),
        subject: String(row.subject ?? "Percakapan"),
        status: (row.status as "open" | "answered" | "closed") ?? "open",
        storeId: storeIdStr,
        partnerName:
          role === "customer"
            ? String(row.stores?.name ?? row.subject ?? "Toko")
            : String(customerNameMap.get(String(row.user_id)) ?? "Pelanggan"),
        partnerAvatarUrl:
          role === "customer" ? resolvePublicMediaUrl(row.stores?.logo_url) : null,
        partnerOnline: presence.online,
        partnerLastSeenAt: presence.lastSeenAt,
        lastMessageBody: (row.last_message_body as string | null) ?? null,
        lastMessageRole: (row.last_message_role as string | null) ?? null,
        lastMessageAt: String(row.last_message_at),
        lastMessageMine: lastMine,
        lastMessageRead: lastRead,
        unreadCount: unreadMap.get(String(row.id)) ?? 0,
        productId: (row.product_id as string | null) ?? null,
        serviceId: (row.service_id as string | null) ?? null,
      };
    });

    return ok(c, items);
  });

  app.post("/start", rateLimit("chat.start", 12, 60_000), async (c) => {
    const body = await parseJsonBody(c, startChatSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const writer = admin ?? sb;
    const userId = c.get("userId");

    if (admin) {
      const { data: targetStore } = await admin
        .from("stores")
        .select("id, owner_id, status, is_platform")
        .eq("id", body.data.storeId)
        .maybeSingle();
      if (!targetStore || targetStore.status !== "active") {
        return fail(c, "STORE_NOT_FOUND", "Toko tidak ditemukan atau sedang tidak aktif.", 404);
      }
      if (String(targetStore.owner_id ?? "") === userId) {
        return fail(c, "SELF_CHAT_FORBIDDEN", "Anda tidak dapat memulai chat ke toko sendiri.", 400);
      }
    }

    // Gunakan ulang thread terbuka yang sudah ada dengan toko yang sama agar tidak duplikat.
    const { data: existingRows } = await sb
      .from("product_inquiries")
      .select("id, product_id, service_id")
      .eq("user_id", userId)
      .eq("store_id", body.data.storeId)
      .neq("status", "closed")
      .order("last_message_at", { ascending: false })
      .limit(10);

    const candidates = (existingRows ?? []) as Array<{
      id: string;
      product_id: string | null;
      service_id: string | null;
    }>;
    const reused =
      (body.data.serviceId && candidates.find((r) => r.service_id === body.data.serviceId)) ||
      (body.data.productId && candidates.find((r) => r.product_id === body.data.productId)) ||
      candidates[0];

    let inquiryId = reused?.id ? String(reused.id) : "";
    if (!inquiryId) {
      const { data: inquiry, error: inqErr } = await writer
        .from("product_inquiries")
        .insert({
          user_id: userId,
          store_id: body.data.storeId,
          product_id: body.data.productId ?? null,
          service_id: body.data.serviceId ?? null,
          subject: body.data.subject,
        })
        .select("id")
        .single();

      if (inqErr || !inquiry) {
        return fail(c, "CHAT_START_FAILED", inqErr, 400, "Gagal memulai percakapan.");
      }
      inquiryId = String(inquiry.id);
    }

    const { error: msgErr } = await writer.from("product_inquiry_messages").insert({
      inquiry_id: inquiryId,
      sender_id: userId,
      sender_role: "customer",
      is_system: false,
      body: body.data.initialMessage,
    });

    if (msgErr) return fail(c, "CHAT_SEND_FAILED", msgErr, 400, "Pesan gagal dikirim.");
    return ok(c, { inquiryId }, undefined, reused ? 200 : 201);
  });

  /**
   * Pencarian tempat/alamat via Nominatim OpenStreetMap (khusus pengguna terautentikasi)
   * untuk mendukung fitur Share Lokasi bergaya WhatsApp di ruang chat mobile.
   */
  app.get("/location/search", rateLimit("chat.location", 25, 60_000), async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2 || q.length > 120) {
      return fail(c, "INVALID_QUERY", "Kata kunci lokasi harus 2 hingga 120 karakter.", 400);
    }

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=id&limit=5&accept-language=id&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "EbrystoreMobile/1.0 (https://app.ebrystore.my.id)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return ok(c, { results: [] });

      const raw = (await res.json()) as Array<{
        lat?: string;
        lon?: string;
        name?: string;
        display_name?: string;
      }>;
      const results = (Array.isArray(raw) ? raw : [])
        .map((item) => {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
          const display = String(item.display_name ?? "").trim();
          const firstSeg = display.split(",")[0]?.trim() ?? "";
          const label = (String(item.name ?? "").trim() || firstSeg || "Lokasi").slice(0, 120);
          const address = (display || `${lat.toFixed(5)}, ${lng.toFixed(5)}`).slice(0, 260);
          return {
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            label,
            address,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .slice(0, 5);

      return ok(c, { results });
    } catch {
      return ok(c, { results: [] });
    }
  });

  /**
   * Reverse geocoding koordinat (lat, lng) ke nama tempat & alamat ringkas Indonesia.
   */
  app.get("/location/reverse", rateLimit("chat.location", 25, 60_000), async (c) => {
    const lat = Number(c.req.query("lat"));
    const lng = Number(c.req.query("lng"));
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return fail(c, "INVALID_COORDS", "Koordinat lokasi tidak valid.", 400);
    }

    const fallbackAddress = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=id&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "EbrystoreMobile/1.0 (https://app.ebrystore.my.id)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return ok(c, { label: "Lokasi terpilih", address: fallbackAddress });
      }
      const data = (await res.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = data?.address ?? {};
      const labelCandidate =
        String(data?.name ?? "").trim() ||
        addr.amenity ||
        addr.building ||
        addr.road ||
        addr.neighbourhood ||
        addr.suburb ||
        addr.village ||
        addr.city ||
        addr.town ||
        "Lokasi terpilih";
      const display = String(data?.display_name ?? "").trim();
      return ok(c, {
        label: String(labelCandidate).trim().slice(0, 120),
        address: (display || fallbackAddress).slice(0, 260),
      });
    } catch {
      return ok(c, { label: "Lokasi terpilih", address: fallbackAddress });
    }
  });

  /** Siapkan signed upload URL untuk foto, dokumen, atau Voice Note ke bucket `chat-attachments`. */
  app.post("/:id/attachments/prepare", rateLimit("chat.upload", 25, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, prepareChatUploadSchema);
    if (!body.ok) return body.response;

    const normalizedMime = normalizeChatMime(body.data.mimeType);
    const ext = CHAT_MIME_EXT[normalizedMime];
    if (!ext) {
      return fail(c, "UNSUPPORTED_MIME", "Jenis berkas ini tidak didukung.", 400);
    }
    if (CHAT_AUDIO_MIME_EXT[normalizedMime] && body.data.sizeBytes > CHAT_AUDIO_MAX_BYTES) {
      return fail(c, "AUDIO_TOO_LARGE", "Ukuran pesan suara maksimal 5 MB.", 400);
    }

    const sb = c.get("sb");
    const { data: thread } = await sb
      .from("product_inquiries")
      .select("id, status")
      .eq("id", id)
      .maybeSingle();

    if (!thread) return fail(c, "NOT_FOUND", "Percakapan tidak ditemukan.", 404);
    if (thread.status === "closed") {
      return fail(c, "CHAT_CLOSED", "Percakapan sudah ditutup.", 400);
    }

    const path = `${id}/${crypto.randomUUID()}.${ext}`;
    const signer = c.get("supabaseFactory").admin() ?? sb;
    const { data: signed, error } = await signer.storage
      .from(CHAT_BUCKET)
      .createSignedUploadUrl(path);

    if (error || !signed) {
      return fail(c, "UPLOAD_PREPARE_FAILED", "Gagal menyiapkan unggahan lampiran.", 500);
    }

    return ok(c, {
      bucket: CHAT_BUCKET,
      path,
      token: String(signed.token),
      signedUrl: (signed as any).signedUrl ? String((signed as any).signedUrl) : null,
      mimeType: normalizedMime,
    });
  });

  /**
   * SEC-007: Signed URL baca (1 jam) khusus lampiran aktif (`deleted_at IS NULL`)
   * milik thread yang benar-benar boleh diakses pengguna.
   */
  app.post("/:id/attachments/sign", rateLimit("chat.sign", 40, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, signChatAttachmentsSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data: thread } = await sb
      .from("product_inquiries")
      .select("id")
      .eq("id", id)
      .maybeSingle();

    const validPaths = Array.from(new Set(body.data.paths.filter((p) => isValidChatPath(id, p))));
    if (!thread || validPaths.length === 0) return ok(c, { urls: {} as Record<string, string> });

    const reader = c.get("supabaseFactory").admin() ?? sb;
    const { data: liveMsgs } = await reader
      .from("product_inquiry_messages")
      .select("attachment")
      .eq("inquiry_id", id)
      .is("deleted_at", null)
      .not("attachment", "is", null)
      .limit(500);

    const allowedLivePaths = new Set<string>();
    for (const row of (liveMsgs ?? []) as Array<{ attachment?: Record<string, any> | null }>) {
      const att = row.attachment;
      if (!att || typeof att !== "object") continue;
      if (typeof att.path === "string") allowedLivePaths.add(att.path);
      if (Array.isArray(att.items)) {
        for (const item of att.items) {
          if (item && typeof item.path === "string") allowedLivePaths.add(item.path);
        }
      }
    }

    const authorizedPaths = validPaths.filter((p) => allowedLivePaths.has(p));
    if (authorizedPaths.length === 0) return ok(c, { urls: {} as Record<string, string> });

    const inlinePaths = authorizedPaths.filter((p) => CHAT_INLINE_RE.test(p));
    const downloadPaths = authorizedPaths.filter((p) => !CHAT_INLINE_RE.test(p));
    const urls: Record<string, string> = {};

    const [inlineRes, downloadRes] = await Promise.all([
      inlinePaths.length > 0
        ? reader.storage.from(CHAT_BUCKET).createSignedUrls(inlinePaths, 3600)
        : Promise.resolve({ data: null }),
      downloadPaths.length > 0
        ? reader.storage.from(CHAT_BUCKET).createSignedUrls(downloadPaths, 3600, { download: true })
        : Promise.resolve({ data: null }),
    ]);
    for (const s of (inlineRes?.data ?? []) as Array<{ path: string; signedUrl: string }>) {
      if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }
    for (const s of (downloadRes?.data ?? []) as Array<{ path: string; signedUrl: string }>) {
      if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }

    return ok(c, { urls });
  });

  app.get("/:id/messages", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const before = c.req.query("before");
    const sb = c.get("sb");

    const { data: inquiry, error: inqErr } = await sb
      .from("product_inquiries")
      .select(
        "id, subject, status, user_id, store_id, product_id, service_id, customer_read_at, merchant_read_at, stores(name, logo_url, slug)",
      )
      .eq("id", id)
      .maybeSingle();

    if (inqErr || !inquiry) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const reader = c.get("supabaseFactory").admin() ?? sb;
    let msgQuery = reader
      .from("product_inquiry_messages")
      .select(
        "id, inquiry_id, sender_id, sender_role, body, attachment, reply_to_id, reactions, is_system, edited_at, deleted_at, created_at",
      )
      .eq("inquiry_id", id)
      .order("created_at", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE + 1);

    if (before) msgQuery = msgQuery.lt("created_at", before);

    const [storePresence, customerName, msgResult] = await Promise.all([
      inquiry.store_id
        ? (async (): Promise<StorePresenceDTO> => {
            try {
              const { data: presRow } = await sb
                .from("store_presence")
                .select("last_seen_at, online")
                .eq("store_id", inquiry.store_id)
                .maybeSingle();
              return toStorePresence(presRow);
            } catch {
              return OFFLINE_PRESENCE;
            }
          })()
        : Promise.resolve(OFFLINE_PRESENCE),
      inquiry.user_id
        ? (async (): Promise<string> => {
            const { data: prof } = await reader
              .from("profiles")
              .select("full_name")
              .eq("id", inquiry.user_id)
              .maybeSingle();
            return prof?.full_name ? String(prof.full_name) : "Pelanggan";
          })()
        : Promise.resolve("Pelanggan"),
      msgQuery,
    ]);

    const { data: rawMessages, error: msgErr } = msgResult;
    if (msgErr) return fail(c, "MESSAGES_LOAD_FAILED", msgErr.message, 500);

    const rows = (rawMessages ?? []) as any[];
    const hasMore = rows.length > MESSAGE_PAGE_SIZE;
    const page = (hasMore ? rows.slice(0, MESSAGE_PAGE_SIZE) : rows).reverse();

    const messages: ChatMessageDTO[] = page.map((m) => ({
      id: String(m.id),
      inquiryId: String(m.inquiry_id),
      senderId: String(m.sender_id),
      senderRole: m.sender_role as "customer" | "seller" | "staff",
      body: String(m.body ?? ""),
      attachment: (m.attachment as ChatAttachmentDTO | null) ?? null,
      replyToId: (m.reply_to_id as string | null) ?? null,
      reactions: (m.reactions ?? {}) as Record<string, string[]>,
      isSystem: Boolean(m.is_system),
      editedAt: (m.edited_at as string | null) ?? null,
      deletedAt: (m.deleted_at as string | null) ?? null,
      createdAt: String(m.created_at),
    }));

    return ok(
      c,
      { inquiry: { ...inquiry, storePresence, profiles: { full_name: customerName } }, messages },
      { hasMore },
    );
  });

  app.post("/:id/messages", rateLimit("chat.send", 40, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, sendChatMessageSchema);
    if (!body.ok) return body.response;

    if (!hasValidAttachmentPaths(id, body.data.attachment)) {
      return fail(c, "INVALID_ATTACHMENT", "Path lampiran tidak valid untuk percakapan ini.", 400);
    }

    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data: inquiry, error: inqErr } = await sb
      .from("product_inquiries")
      .select("id, user_id, store_id, status")
      .eq("id", id)
      .maybeSingle();

    if (inqErr || !inquiry) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    if (inquiry.status === "closed") {
      return fail(c, "CHAT_CLOSED", "Percakapan ini sudah ditutup.", 400);
    }

    const isCustomer = inquiry.user_id === userId;
    let senderRole: "customer" | "seller" = "customer";
    if (!isCustomer) {
      const storeRes = await sb.rpc("my_store_id");
      if (!storeRes.data || storeRes.data !== inquiry.store_id) {
        emitMobileSecurityEvent({
          admin: c.get("supabaseFactory").admin(),
          c,
          eventType: "ownership_violation_attempt",
          severity: "HIGH",
          category: "security_violation",
          reasonCode: "CHAT_THREAD_FORBIDDEN",
          actionName: "chat.send_message",
          actorUserId: userId,
          targetResourceType: "product_inquiry",
          targetResourceId: id,
          statusCode: 403,
        });
        return fail(c, "FORBIDDEN", "FORBIDDEN", 403);
      }
      senderRole = "seller";
    }

    const hasOffPlatformRisk =
      Boolean(body.data.body) &&
      (detectOffPlatformRisk(body.data.body) || detectObfuscatedOffPlatformScamMobile(body.data.body));

    if (hasOffPlatformRisk) {
      emitMobileSecurityEvent({
        admin: c.get("supabaseFactory").admin(),
        c,
        eventType: "mobile_chat_offplatform_signal",
        severity: "MEDIUM",
        category: "suspicious_activity",
        reasonCode: "OFF_PLATFORM_PAYMENT_SOLICITATION",
        actionName: "chat.send_message",
        actorUserId: userId,
        targetResourceType: "product_inquiry",
        targetResourceId: id,
        statusCode: 201,
        metadata: { senderRole },
      });
    }

    const writer = c.get("supabaseFactory").admin() ?? sb;
    if (body.data.replyToId) {
      const { data: replyTarget } = await writer
        .from("product_inquiry_messages")
        .select("id")
        .eq("id", body.data.replyToId)
        .eq("inquiry_id", id)
        .maybeSingle();
      if (!replyTarget) {
        return fail(c, "INVALID_REPLY_TARGET", "Pesan yang dibalas tidak ditemukan di percakapan ini.", 400);
      }
    }

    const { data: inserted, error } = await writer
      .from("product_inquiry_messages")
      .insert({
        inquiry_id: id,
        sender_id: userId,
        sender_role: senderRole,
        is_system: false,
        body: body.data.body,
        attachment: body.data.attachment ?? null,
        reply_to_id: body.data.replyToId ?? null,
      })
      .select(
        "id, inquiry_id, sender_id, sender_role, body, attachment, reply_to_id, reactions, is_system, edited_at, deleted_at, created_at",
      )
      .single();

    if (error || !inserted) {
      return fail(c, "CHAT_SEND_FAILED", error, 400, "Pesan gagal dikirim.");
    }

    // Path A Anti-Scam System Pill (dirender native oleh ChatComponents.tsx v1.4.2 via Realtime)
    const adminClient = c.get("supabaseFactory").admin();
    if (hasOffPlatformRisk && adminClient) {
      void (async () => {
        try {
          const aiRuntime = await loadMobileAiRuntimeConfig(adminClient);
          if (aiRuntime.killSwitch || !aiRuntime.pathAFlags.chatAntiScamSystemPill) return;
          const sinceIso = new Date(Date.now() - 10 * 60_000).toISOString();
          const { data: recentSys } = await adminClient
            .from("product_inquiry_messages")
            .select("id")
            .eq("inquiry_id", id)
            .eq("is_system", true)
            .gte("created_at", sinceIso)
            .limit(1);
          if (Array.isArray(recentSys) && recentSys.length > 0) return;
          await adminClient.from("product_inquiry_messages").insert({
            inquiry_id: id,
            sender_id: userId,
            sender_role: "admin",
            is_system: true,
            body: "Peringatan Keamanan Ebrystore: Tetap bertransaksi melalui pembayaran dan rekber resmi di aplikasi agar dana Anda terlindungi. Hindari transfer langsung ke rekening atau nomor pribadi di luar platform.",
          });
        } catch {
          /* fail-safe: jangan mengganggu balasan pesan utama */
        }
      })();
    }

    return ok(
      c,
      {
        id: String(inserted.id),
        inquiryId: String(inserted.inquiry_id),
        senderId: String(inserted.sender_id),
        senderRole: inserted.sender_role,
        body: String(inserted.body ?? ""),
        attachment: (inserted.attachment as ChatAttachmentDTO | null) ?? null,
        replyToId: inserted.reply_to_id ?? null,
        reactions: inserted.reactions ?? {},
        isSystem: Boolean(inserted.is_system),
        editedAt: inserted.edited_at ?? null,
        deletedAt: inserted.deleted_at ?? null,
        createdAt: String(inserted.created_at),
      },
      undefined,
      201,
    );
  });

  app.patch("/:id/messages/:msgId", rateLimit("chat.action", 30, 60_000), async (c) => {
    const msgId = c.req.param("msgId");
    if (!uuidSchema.safeParse(msgId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, editChatMessageSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { error } = await sb.rpc("edit_inquiry_message", {
      _message_id: msgId,
      _body: body.data.body,
    });
    if (error) return fail(c, "CHAT_EDIT_FAILED", error.message, 400);
    return ok(c, { edited: true });
  });

  app.delete("/:id/messages/:msgId", rateLimit("chat.action", 30, 60_000), async (c) => {
    const msgId = c.req.param("msgId");
    if (!uuidSchema.safeParse(msgId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);

    const sb = c.get("sb");
    const { error } = await sb.rpc("soft_delete_inquiry_message", { _message_id: msgId });
    if (error) return fail(c, "CHAT_DELETE_FAILED", error.message, 400);
    return ok(c, { deleted: true });
  });

  app.post("/:id/messages/:msgId/react", rateLimit("chat.action", 40, 60_000), async (c) => {
    const msgId = c.req.param("msgId");
    if (!uuidSchema.safeParse(msgId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, reactChatMessageSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data, error } = await sb.rpc("toggle_inquiry_message_reaction", {
      _message_id: msgId,
      _emoji: body.data.emoji,
    });
    if (error) return fail(c, "CHAT_REACT_FAILED", error.message, 400);
    return ok(c, { reactions: data ?? {} });
  });

  app.post("/:id/read", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { error } = await sb.rpc("mark_inquiry_read", { _inquiry_id: id });
    if (error) return fail(c, "CHAT_READ_FAILED", error.message, 400);
    return ok(c, { read: true });
  });

  app.post("/:id/unread", rateLimit("chat.action", 30, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const { error } = await sb.rpc("mark_inquiry_unread", { _inquiry_id: id });
    if (error) return fail(c, "CHAT_UNREAD_FAILED", error.message, 400);
    return ok(c, { unread: true });
  });

  app.patch("/:id/status", rateLimit("chat.action", 20, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, updateChatStatusSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const writer = c.get("supabaseFactory").admin() ?? sb;
    const storeRes = await sb.rpc("my_store_id");
    if (!storeRes.data) return fail(c, "FORBIDDEN", "FORBIDDEN", 403);

    const { error } = await writer
      .from("product_inquiries")
      .update({ status: body.data.status })
      .eq("id", id)
      .eq("store_id", storeRes.data);

    if (error) return fail(c, "CHAT_STATUS_FAILED", error, 400, "Status chat gagal diperbarui.");
    return ok(c, { status: body.data.status });
  });

  return app;
}
