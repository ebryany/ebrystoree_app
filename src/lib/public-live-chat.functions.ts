/**
 * Server Functions: Public SaaS Live Chat CS (`ebrystore.com` Home & `/bantuan`).
 *
 * Terhubung langsung ke `public.cs_tickets`, `public.cs_ticket_messages`, dan
 * `#cs-eskalasi` (`staff.ebrystore.com/chat`) agar percakapan pengunjung/pembeli
 * langsung diterima & dibalas real-time oleh tim Customer Support Ebrystore.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { maskContactPii } from "@/lib/staff/staff.shared";
import { safeExternalHref } from "@/lib/utils";

export const PUBLIC_CS_TOPICS = [
  {
    id: "pembayaran",
    label: "Pembayaran & QRIS",
    subjectPrefix: "Kendala Pembayaran / QRIS",
    priority: "high" as const,
  },
  {
    id: "produk",
    label: "Produk Digital & Unduhan",
    subjectPrefix: "Akses Produk Digital / Kode",
    priority: "normal" as const,
  },
  {
    id: "jasa",
    label: "Jasa Seller & Escrow",
    subjectPrefix: "Pesanan Jasa & Escrow",
    priority: "normal" as const,
  },
  {
    id: "akun",
    label: "Akun, Saldo & Penarikan",
    subjectPrefix: "Bantuan Akun & Saldo",
    priority: "normal" as const,
  },
  {
    id: "lainnya",
    label: "Pertanyaan Umum",
    subjectPrefix: "Pertanyaan Live Chat",
    priority: "normal" as const,
  },
] as const;

export type PublicCsTopicId = (typeof PUBLIC_CS_TOPICS)[number]["id"];

export type PublicCsMessageDTO = {
  id: string;
  senderType: "customer" | "staff" | "system";
  senderName: string;
  body: string;
  createdAt: string;
};

export type PublicCsTicketDTO = {
  id: string;
  ticketNumber: string;
  subject: string;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
};

const createTicketSchema = z
  .object({
    topic: z.enum(["pembayaran", "produk", "jasa", "akun", "lainnya"]).default("lainnya"),
    name: z.string().trim().min(2, "Masukkan nama minimal 2 karakter.").max(80),
    contact: z.string().trim().max(120).optional(),
    orderRef: z.string().trim().max(60).optional(),
    message: z.string().trim().min(3, "Tulis pesan minimal 3 karakter.").max(2000),
    /** Honeypot anti-bot: harus selalu kosong untuk manusia. */
    website: z.string().max(120).optional(),
  })
  .strict();

const readThreadSchema = z
  .object({
    ticketId: z.string().uuid(),
    ticketToken: z.string().trim().max(260).optional(),
  })
  .strict();

const sendReplySchema = z
  .object({
    ticketId: z.string().uuid(),
    ticketToken: z.string().trim().max(260).optional(),
    body: z.string().trim().min(1, "Pesan tidak boleh kosong.").max(2000),
  })
  .strict();

async function getClientIpSafe(): Promise<string> {
  const { requestClientIp } = await import("@/lib/client-ip.server");
  return (await requestClientIp()) ?? "unknown";
}

export const getPublicCsWidgetStatus = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, { readPublicSettings }, { normalizeWhatsappHref }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("@/lib/website-settings.server"),
    import("./public-live-chat.server"),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const [staffRes, aiStaffRes, settingsRes] = await Promise.all([
    sb
      .from("staff_profiles")
      .select("user_id, availability_status, department")
      .eq("status", "active")
      .in("availability_status", ["online", "busy"]),
    sb
      .from("ai_staff_agents")
      .select("id")
      .eq("is_active", true)
      .eq("kill_switched", false)
      .eq("auto_reply_live_chat", true)
      .then((r: any) => r)
      .catch(() => ({ data: [] })),
    readPublicSettings().catch(() => ({ values: {} as Record<string, unknown>, updatedAt: null })),
  ]);

  const settings = (settingsRes?.values ?? {}) as Record<string, unknown>;

  const activeRows = (staffRes.data ?? []) as Array<{
    user_id: string;
    availability_status: string;
    department: string;
  }>;
  const activeAiCsCount = ((aiStaffRes?.data ?? []) as unknown[]).length;
  const onlineStaffCount = activeRows.length + activeAiCsCount;

  const rawWa =
    typeof settings.site_whatsapp === "string"
      ? settings.site_whatsapp
      : typeof settings.contact_whatsapp === "string"
        ? settings.contact_whatsapp
        : "";
  const whatsappHref = safeExternalHref(normalizeWhatsappHref(rawWa) ?? "") ?? null;
  const supportEmail =
    typeof settings.site_support_email === "string" && settings.site_support_email.trim()
      ? settings.site_support_email.trim()
      : null;
  const operatingHours =
    typeof settings.site_operating_hours === "string" && settings.site_operating_hours.trim()
      ? settings.site_operating_hours.trim()
      : null;

  return {
    onlineStaffCount,
    operatingHours,
    whatsappHref,
    supportEmail,
  };
});

export const startPublicCsChat = createServerFn({ method: "POST" })
  .validator((data: unknown) => createTicketSchema.parse(data))
  .handler(async ({ data }) => {
    const [
      { getRequest },
      { supabaseAdmin },
      { enforceRateLimit },
      {
        createPublicCsTicketToken,
        generateWebTicketNumber,
        getOptionalAuthenticatedUserId,
        sanitizePlainChatText,
      },
    ] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("@/integrations/supabase/client.server"),
      import("@/lib/rate-limit.server"),
      import("./public-live-chat.server"),
    ]);

    if (data.website && data.website.trim().length > 0) {
      return {
        ok: false as const,
        error: "Permintaan tidak dapat diproses saat ini.",
      };
    }

    const ip = await getClientIpSafe();
    const userId = await getOptionalAuthenticatedUserId(getRequest());

    const rl = await enforceRateLimit(
      userId ? `cs-start:u:${userId}` : `cs-start:ip:${ip}`,
      "inquiry.create",
    );
    if (rl) {
      return {
        ok: false as const,
        error: rl.error || "Terlalu banyak percakapan baru. Tunggu sebentar lalu coba lagi.",
      };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const topicMeta =
      PUBLIC_CS_TOPICS.find((t) => t.id === data.topic) ?? PUBLIC_CS_TOPICS[PUBLIC_CS_TOPICS.length - 1];

    let resolvedName = sanitizePlainChatText(data.name, 80);
    if (userId) {
      const { data: prof } = await sb
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();
      if (typeof prof?.full_name === "string" && prof.full_name.trim().length >= 2) {
        resolvedName = sanitizePlainChatText(prof.full_name, 80);
      }
    }

    const cleanMessage = sanitizePlainChatText(data.message, 2000);
    if (cleanMessage.length < 3) {
      return { ok: false as const, error: "Tulis pesan minimal 3 karakter." };
    }

    const cleanRef = data.orderRef ? sanitizePlainChatText(data.orderRef, 60) : "";
    const subject = cleanRef
      ? `${topicMeta.subjectPrefix} (${cleanRef})`.slice(0, 200)
      : `${topicMeta.subjectPrefix}: ${cleanMessage.slice(0, 80)}`.slice(0, 200);
    const maskedContact = data.contact?.trim() ? maskContactPii(data.contact.trim()) : null;
    const ticketNumber = generateWebTicketNumber();

    const { data: ticketRow, error: ticketErr } = await sb
      .from("cs_tickets")
      .insert({
        ticket_number: ticketNumber,
        channel: "web_chat",
        source_ref_id: cleanRef || null,
        customer_name: resolvedName,
        customer_contact_masked: maskedContact,
        customer_user_id: userId,
        subject,
        priority: topicMeta.priority,
        status: "open",
        department: "customer_support",
      })
      .select("id, ticket_number, subject, status, priority, created_at, updated_at")
      .single();

    if (ticketErr || !ticketRow) {
      return {
        ok: false as const,
        error: "Gagal membuka sesi live chat. Silakan coba beberapa saat lagi.",
      };
    }

    const customerBody = cleanRef ? `[Ref: ${cleanRef}]\n${cleanMessage}` : cleanMessage;
    const systemAck = `Tiket ${ticketNumber} diterima. Tim Customer Support Ebrystore akan membalas langsung di jendela chat ini.`;

    await sb.from("cs_ticket_messages").insert([
      {
        ticket_id: ticketRow.id,
        sender_type: "customer",
        sender_id: userId,
        sender_name: resolvedName,
        body: customerBody,
        is_internal_note: false,
        metadata_json: { source: "web_live_chat", topic: data.topic },
      },
      {
        ticket_id: ticketRow.id,
        sender_type: "system",
        sender_id: null,
        sender_name: "Ebrystore Support",
        body: systemAck,
        is_internal_note: false,
        metadata_json: { source: "web_live_chat_ack" },
      },
    ]);

    // Notifikasi non-blocking ke channel internal `#cs-eskalasi` di staff.ebrystore.com/chat
    void (async () => {
      try {
        const { data: ch } = await sb
          .from("staff_channels")
          .select("id")
          .eq("slug", "cs-eskalasi")
          .maybeSingle();
        if (ch?.id) {
          await sb.from("staff_channel_messages").insert({
            channel_id: ch.id,
            sender_id: null,
            sender_name: "Live Chat Web",
            sender_role: "system",
            message_type: "smart_card",
            body: `Tiket web baru #${ticketNumber} dari ${resolvedName} (${topicMeta.label}): "${cleanMessage.slice(0, 140)}"`,
            metadata_json: {
              refCode: ticketNumber,
              ticketId: ticketRow.id,
              topic: data.topic,
            },
          });
        }
      } catch {
        // Jangan gagalkan sesi live chat pelanggan bila broadcast channel tim gagal
      }
    })();

    // Pemicu otomatis Karyawan AI CS 24/7 (Nadia-CS via 9Router) non-blocking
    void (async () => {
      try {
        const { handleInboundLiveChatWithAiStaff } = await import("@/lib/staff/ai-workforce.server");
        await handleInboundLiveChatWithAiStaff({
          ticketId: String(ticketRow.id),
          ticketNumber: String(ticketRow.ticket_number),
          customerName: resolvedName,
          topic: topicMeta.label,
          orderRef: cleanRef || null,
          message: cleanMessage,
        });
      } catch {
        // Non-blocking fallback aman
      }
    })();

    const { data: msgRows } = await sb
      .from("cs_ticket_messages")
      .select("id, sender_type, sender_name, body, created_at")
      .eq("ticket_id", ticketRow.id)
      .eq("is_internal_note", false)
      .order("created_at", { ascending: true });

    const ticketToken = createPublicCsTicketToken(String(ticketRow.id));

    return {
      ok: true as const,
      ticketToken,
      ticket: {
        id: String(ticketRow.id),
        ticketNumber: String(ticketRow.ticket_number),
        subject: String(ticketRow.subject),
        status: String(ticketRow.status),
        priority: String(ticketRow.priority),
        createdAt: String(ticketRow.created_at),
        updatedAt: String(ticketRow.updated_at),
      } satisfies PublicCsTicketDTO,
      messages: ((msgRows ?? []) as Array<Record<string, unknown>>)
        .filter((m) => m.sender_type !== "ai_draft")
        .map(
          (m): PublicCsMessageDTO => ({
            id: String(m.id),
            senderType:
              m.sender_type === "staff"
                ? "staff"
                : m.sender_type === "system"
                  ? "system"
                  : "customer",
            senderName: String(m.sender_name ?? "Tim CS"),
            body: String(m.body ?? ""),
            createdAt: String(m.created_at ?? ""),
          }),
        ),
    };
  });

export const getPublicCsChatThread = createServerFn({ method: "POST" })
  .validator((data: unknown) => readThreadSchema.parse(data))
  .handler(async ({ data }) => {
    const [
      { getRequest },
      { supabaseAdmin },
      { getOptionalAuthenticatedUserId, verifyPublicCsTicketToken },
    ] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("@/integrations/supabase/client.server"),
      import("./public-live-chat.server"),
    ]);

    const userId = await getOptionalAuthenticatedUserId(getRequest());
    const tokenValid = verifyPublicCsTicketToken(data.ticketToken, data.ticketId);
    if (!tokenValid && !userId) {
      return { ok: false as const, error: "Sesi percakapan tidak valid atau sudah berakhir." };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const { data: ticketRow } = await sb
      .from("cs_tickets")
      .select("id, ticket_number, customer_user_id, subject, status, priority, created_at, updated_at")
      .eq("id", data.ticketId)
      .eq("channel", "web_chat")
      .maybeSingle();

    if (!ticketRow) {
      return { ok: false as const, error: "Percakapan tidak ditemukan." };
    }

    const isOwner = Boolean(userId && ticketRow.customer_user_id === userId);
    if (!tokenValid && !isOwner) {
      return { ok: false as const, error: "Anda tidak memiliki akses ke percakapan ini." };
    }

    const { data: msgRows } = await sb
      .from("cs_ticket_messages")
      .select("id, sender_type, sender_name, body, created_at")
      .eq("ticket_id", ticketRow.id)
      .eq("is_internal_note", false)
      .order("created_at", { ascending: true })
      .limit(120);

    return {
      ok: true as const,
      ticket: {
        id: String(ticketRow.id),
        ticketNumber: String(ticketRow.ticket_number),
        subject: String(ticketRow.subject),
        status: String(ticketRow.status),
        priority: String(ticketRow.priority),
        createdAt: String(ticketRow.created_at),
        updatedAt: String(ticketRow.updated_at),
      } satisfies PublicCsTicketDTO,
      messages: ((msgRows ?? []) as Array<Record<string, unknown>>)
        .filter((m) => m.sender_type !== "ai_draft")
        .map(
          (m): PublicCsMessageDTO => ({
            id: String(m.id),
            senderType:
              m.sender_type === "staff"
                ? "staff"
                : m.sender_type === "system"
                  ? "system"
                  : "customer",
            senderName: String(m.sender_name ?? "Tim CS"),
            body: String(m.body ?? ""),
            createdAt: String(m.created_at ?? ""),
          }),
        ),
    };
  });

export const sendPublicCsMessage = createServerFn({ method: "POST" })
  .validator((data: unknown) => sendReplySchema.parse(data))
  .handler(async ({ data }) => {
    const [
      { getRequest },
      { supabaseAdmin },
      { enforceRateLimit },
      { getOptionalAuthenticatedUserId, sanitizePlainChatText, verifyPublicCsTicketToken },
    ] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("@/integrations/supabase/client.server"),
      import("@/lib/rate-limit.server"),
      import("./public-live-chat.server"),
    ]);

    const ip = await getClientIpSafe();
    const userId = await getOptionalAuthenticatedUserId(getRequest());
    const tokenValid = verifyPublicCsTicketToken(data.ticketToken, data.ticketId);
    if (!tokenValid && !userId) {
      return { ok: false as const, error: "Sesi percakapan tidak valid. Mulai sesi baru." };
    }

    const rl = await enforceRateLimit(
      userId ? `cs-msg:u:${userId}` : `cs-msg:ip:${ip}`,
      "inquiry.message",
    );
    if (rl) {
      return {
        ok: false as const,
        error: rl.error || "Terlalu banyak pesan dikirim. Tunggu sebentar.",
      };
    }

    const cleanBody = sanitizePlainChatText(data.body, 2000);
    if (!cleanBody) {
      return { ok: false as const, error: "Pesan tidak boleh kosong." };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const { data: ticketRow } = await sb
      .from("cs_tickets")
      .select("id, customer_user_id, customer_name, status")
      .eq("id", data.ticketId)
      .eq("channel", "web_chat")
      .maybeSingle();

    if (!ticketRow) {
      return { ok: false as const, error: "Percakapan tidak ditemukan." };
    }

    const isOwner = Boolean(userId && ticketRow.customer_user_id === userId);
    if (!tokenValid && !isOwner) {
      return { ok: false as const, error: "Anda tidak memiliki akses ke percakapan ini." };
    }
    if (ticketRow.status === "closed") {
      return {
        ok: false as const,
        error: "Tiket ini sudah ditutup. Klik Percakapan baru untuk memulai sesi lagi.",
      };
    }

    const { data: inserted, error: insErr } = await sb
      .from("cs_ticket_messages")
      .insert({
        ticket_id: ticketRow.id,
        sender_type: "customer",
        sender_id: userId,
        sender_name: String(ticketRow.customer_name ?? "Pengunjung"),
        body: cleanBody,
        is_internal_note: false,
        metadata_json: { source: "web_live_chat" },
      })
      .select("id, sender_type, sender_name, body, created_at")
      .single();

    if (insErr || !inserted) {
      return { ok: false as const, error: "Pesan gagal dikirim. Coba lagi." };
    }

    // Re-open bila status sebelumnya waiting_customer / resolved
    if (ticketRow.status === "waiting_customer" || ticketRow.status === "resolved") {
      await sb
        .from("cs_tickets")
        .update({ status: "open", updated_at: new Date().toISOString() })
        .eq("id", ticketRow.id);
    } else {
      await sb
        .from("cs_tickets")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", ticketRow.id);
    }

    // Balas lanjutan otomatis via Karyawan AI CS 24/7 (non-blocking)
    void (async () => {
      try {
        const { handleInboundLiveChatWithAiStaff } = await import("@/lib/staff/ai-workforce.server");
        await handleInboundLiveChatWithAiStaff({
          ticketId: String(ticketRow.id),
          ticketNumber: String(ticketRow.id).slice(0, 8),
          customerName: String(ticketRow.customer_name ?? "Pengunjung"),
          topic: "Lanjutan Live Chat",
          message: cleanBody,
        });
      } catch {
        // Non-blocking fallback aman
      }
    })();

    return {
      ok: true as const,
      message: {
        id: String(inserted.id),
        senderType: "customer" as const,
        senderName: String(inserted.sender_name ?? "Anda"),
        body: String(inserted.body ?? ""),
        createdAt: String(inserted.created_at ?? ""),
      } satisfies PublicCsMessageDTO,
    };
  });
