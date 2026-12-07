import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isHttpUrl } from "@/lib/utils";
import { enforceRateLimit } from "./rate-limit.server";

type Ctx = { supabase: any; userId: string };

async function rpcError(message: string) {
  const { rpcErrorMessage } = await import("./transaction.server");
  const mapped = rpcErrorMessage(message);
  if (mapped !== "Terjadi kesalahan pada server. Coba lagi.") return mapped;
  const clean = message.replace(/^.*?:\s*/, "").trim();
  return clean.length > 3 && !/relation|column|constraint|syntax|violates/i.test(clean)
    ? clean
    : "Aksi gagal diproses. Coba lagi.";
}

const REQUEST_FIELDS =
  "id, request_number, user_id, title, description, category_id, reference_url, budget_estimate, deadline_at, status, quoted_total, dp_percent, dp_amount, quote_note, quoted_at, result_note, result_url, delivered_at, completed_at, cancelled_at, cancel_reason, last_message_at, created_at";

/* ---------------- Pelanggan ---------------- */

export const createPoRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        title: z.string().trim().min(5).max(120),
        description: z.string().trim().min(20).max(4000),
        categoryId: z.string().uuid().optional(),
        referenceUrl: z
          .string()
          .trim()
          .max(500)
          .refine(isHttpUrl, "Tautan harus diawali http:// atau https://")
          .optional()
          .or(z.literal("")),
        budgetEstimate: z.number().int().min(0).max(1_000_000_000).optional(),
        deadlineAt: z.string().datetime().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "po.create");
    if (limited) return { ok: false as const, error: limited.error };
    const { data: row, error } = await supabase
      .from("custom_orders")
      .insert({
        user_id: userId,
        title: data.title,
        description: data.description,
        category_id: data.categoryId ?? null,
        reference_url: data.referenceUrl || null,
        budget_estimate: data.budgetEstimate ?? null,
        deadline_at: data.deadlineAt ?? null,
      })
      .select("id, request_number")
      .maybeSingle();
    if (error || !row)
      return { ok: false as const, error: await rpcError(error?.message ?? "Permintaan gagal dibuat.") };

    await supabase.from("po_messages").insert({
      request_id: row.id,
      sender_id: userId,
      sender_role: "customer",
      body: data.description,
    });

    return { ok: true as const, id: row.id as string, requestNumber: row.request_number as string };
  });

export const listMyPoRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as Ctx;
    const { data, error } = await supabase
      .from("custom_orders")
      .select(REQUEST_FIELDS)
      .eq("user_id", userId)
      .order("last_message_at", { ascending: false })
      .limit(50);
    if (error) return { items: [], error: "Daftar PO tidak dapat dimuat." as const };
    return { items: data ?? [], error: null };
  });

export const listAllPoRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ status: z.string().max(30).optional() }).parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "orders.view", { endpoint: "serverFn:po:listAllPoRequests" });
    } catch {
      return { items: [], error: "Akses ditolak." as const, forbidden: true as const };
    }
    const { supabase } = ctx;
    let query = supabase
      .from("custom_orders")
      .select(REQUEST_FIELDS)
      .order("last_message_at", { ascending: false })
      .limit(100);
    if (data.status && data.status !== "all") query = query.eq("status", data.status);
    const { data: rows, error } = await query;
    if (error) return { items: [], error: "Daftar PO tidak dapat dimuat." as const };

    const userIds = Array.from(new Set((rows ?? []).map((r: any) => r.user_id)));
    const nameById = new Map<string, string>();
    if (userIds.length) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", userIds);
      for (const p of profiles ?? []) nameById.set(p.id, p.full_name || p.email || "Pelanggan");
    }
    return {
      items: (rows ?? []).map((r: any) => ({
        ...r,
        customer_name: nameById.get(r.user_id) ?? "Pelanggan",
      })),
      error: null,
    };
  });

export const getPoRequest = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { supabase, userId } = ctx;
    const { data: request } = await supabase
      .from("custom_orders")
      .select(REQUEST_FIELDS)
      .eq("id", data.id)
      .maybeSingle();
    if (!request)
      return {
        request: null,
        messages: [],
        payments: [],
        isOwner: false,
        customerName: null,
        paymentInstruction: null as { method: string; number: string; holder: string } | null,
      };

    const isOwner = request.user_id === userId;
    if (!isOwner) {
      const { assertPermission } = await import("./authz.server");
      try {
        await assertPermission(ctx, "orders.view", { endpoint: "serverFn:po:getPoRequest" });
      } catch {
        return {
          request: null,
          messages: [],
          payments: [],
          isOwner: false,
          customerName: null,
          paymentInstruction: null as { method: string; number: string; holder: string } | null,
        };
      }
    }

    const [{ data: messages }, { data: payments }, { data: profile }] = await Promise.all([
      supabase
        .from("po_messages")
        .select("id, sender_id, sender_role, body, attachment_path, is_system, created_at")
        .eq("request_id", data.id)
        .order("created_at", { ascending: true })
        .limit(300),
      supabase
        .from("po_payments")
        .select(
          "id, stage, amount, status, proof_path, sender_name, note, reject_reason, verified_at, created_at",
        )
        .eq("request_id", data.id)
        .order("created_at", { ascending: true }),
      supabase.from("profiles").select("full_name, email").eq("id", request.user_id).maybeSingle(),
    ]);

    // Sajikan instruksi transfer manual secara dinamis dari system_settings (hanya bagi pemilik PO siap bayar)
    let paymentInstruction: { method: string; number: string; holder: string } | null = null;
    if (
      isOwner &&
      ["quoted", "dp_waiting", "delivered"].includes(String(request.status ?? ""))
    ) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: settingsRows } = await (supabaseAdmin as any)
          .from("system_settings")
          .select("key, value")
          .in("key", [
            "manual_payment_method",
            "manual_payment_number",
            "manual_payment_holder",
            "custom_payment_methods",
          ]);
        const map = new Map<string, unknown>();
        for (const row of (settingsRows ?? []) as Array<{ key?: string; value?: unknown }>) {
          if (row.key) map.set(row.key, row.value);
        }
        const readStr = (k: string) =>
          typeof map.get(k) === "string" ? String(map.get(k)).trim() : "";
        let number = readStr("manual_payment_number");
        let holder = readStr("manual_payment_holder");
        let method = readStr("manual_payment_method") || "Transfer Manual";

        if ((!number || !holder) && Array.isArray(map.get("custom_payment_methods"))) {
          const active = (map.get("custom_payment_methods") as Array<Record<string, unknown>>).find(
            (m) =>
              m &&
              m.is_active === true &&
              typeof m.account_number === "string" &&
              m.account_number.trim() &&
              typeof m.account_holder === "string" &&
              m.account_holder.trim(),
          );
          if (active) {
            method = typeof active.name === "string" && active.name.trim() ? active.name.trim() : method;
            number = String(active.account_number).trim();
            holder = String(active.account_holder).trim();
          }
        }
        if (number && number !== "REDACTED" && holder && holder !== "REDACTED") {
          paymentInstruction = { method, number, holder };
        }
      } catch {
        paymentInstruction = null;
      }
    }

    const resultLocked = isOwner && request.status !== "completed" && Boolean(request.result_url);
    return {
      request: resultLocked ? { ...request, result_url: null, result_locked: true } : { ...request, result_locked: false },
      messages: messages ?? [],
      payments: payments ?? [],
      isOwner,
      customerName: profile?.full_name || profile?.email || "Pelanggan",
      paymentInstruction,
    };
  });

export const sendPoMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ requestId: z.string().uuid(), body: z.string().trim().min(1).max(2000) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { supabase, userId } = ctx;
    const limited = await enforceRateLimit(userId, "po.message");
    if (limited) return { ok: false as const, error: limited.error };
    const { data: request } = await supabase
      .from("custom_orders")
      .select("id, user_id, request_number, status")
      .eq("id", data.requestId)
      .maybeSingle();
    if (!request) return { ok: false as const, error: "Permintaan tidak ditemukan." };
    if (request.status === "cancelled")
      return { ok: false as const, error: "Permintaan sudah dibatalkan." };

    const isOwner = request.user_id === userId;
    if (!isOwner) {
      const { assertPermission } = await import("./authz.server");
      try {
        await assertPermission(ctx, "orders.update", { endpoint: "serverFn:po:sendPoMessage" });
      } catch {
        return { ok: false as const, error: "Akses ditolak." };
      }
    }
    const { error } = await supabase.from("po_messages").insert({
      request_id: data.requestId,
      sender_id: userId,
      sender_role: isOwner ? "customer" : "staff",
      body: data.body,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!isOwner) {
      await supabaseAdmin.from("notifications").insert({
        recipient_id: request.user_id,
        type: "po_message",
        title: "Balasan tim untuk PO Anda",
        message: `Ada pesan baru di ${request.request_number}.`,
        related_type: "custom_order",
        related_id: request.id,
        action_url: `/dashboard/po/${request.id}`,
        metadata: { recipient_role: "buyer", target_url: `/dashboard/po/${request.id}` },
      });
    } else {
      // Kabari staf operasional ketika pembeli mengirim pesan PO baru.
      const { data: staffRoles } = await supabaseAdmin
        .from("user_roles")
        .select("user_id")
        .in("role", ["admin", "super_admin", "support", "operator"]);
      const staffIds = Array.from(
        new Set(
          (staffRoles ?? [])
            .map((r: { user_id: string }) => r.user_id)
            .filter((uid: string) => Boolean(uid) && uid !== userId),
        ),
      );
      if (staffIds.length > 0) {
        await supabaseAdmin.from("notifications").insert(
          staffIds.map((uid) => ({
            recipient_id: uid,
            type: "po_message",
            title: "Pesan pembeli di Pre-Order",
            message: `Pembeli mengirim pesan baru di ${request.request_number}.`,
            related_type: "custom_order",
            related_id: request.id,
            action_url: `/admin/po/${request.id}`,
            metadata: { recipient_role: "admin", target_url: `/admin/po/${request.id}` },
          })),
        );
      }
    }
    return { ok: true as const };
  });

export const respondPoQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        accept: z.boolean(),
        note: z.string().trim().max(300).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const limited = await enforceRateLimit(ctx.userId, "chat.action");
    if (limited) return { ok: false as const, error: limited.error };
    const { error } = await ctx.supabase.rpc("po_respond_quote", {
      _request_id: data.requestId,
      _accept: data.accept,
      _note: data.note ?? null,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };
    return { ok: true as const };
  });

export const submitPoProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        paymentId: z.string().uuid(),
        filePath: z.string().min(3).max(300),
        senderName: z.string().trim().min(2).max(100),
        note: z.string().trim().max(300).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const limited = await enforceRateLimit(ctx.userId, "payment.proof");
    if (limited) return { ok: false as const, error: limited.error };
    const { error } = await ctx.supabase.rpc("po_submit_payment_proof", {
      _payment_id: data.paymentId,
      _file_path: data.filePath,
      _sender_name: data.senderName,
      _note: data.note ?? null,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };
    return { ok: true as const };
  });

export const cancelPoRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ requestId: z.string().uuid(), reason: z.string().trim().min(5).max(300) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const limited = await enforceRateLimit(ctx.userId, "chat.action");
    if (limited) return { ok: false as const, error: limited.error };
    const { data: reqRow } = await ctx.supabase
      .from("custom_orders")
      .select("user_id")
      .eq("id", data.requestId)
      .maybeSingle();
    if (reqRow && reqRow.user_id !== ctx.userId) {
      const { assertPermission } = await import("./authz.server");
      try {
        await assertPermission(ctx, "orders.update", { endpoint: "serverFn:po:cancelPoRequest" });
      } catch {
        return { ok: false as const, error: "Akses ditolak." };
      }
    }
    const { error } = await ctx.supabase.rpc("po_cancel_request", {
      _request_id: data.requestId,
      _reason: data.reason,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };
    return { ok: true as const };
  });

/* ---------------- Tim / admin ---------------- */

export const submitPoQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        total: z.number().int().min(1000).max(1_000_000_000),
        dpPercent: z.number().int().min(10).max(100),
        note: z.string().trim().max(500).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "orders.update", { endpoint: "serverFn:po:submitPoQuote" });
    } catch {
      return { ok: false as const, error: "Akses ditolak." };
    }
    const { error } = await ctx.supabase.rpc("po_submit_quote", {
      _request_id: data.requestId,
      _total: data.total,
      _dp_percent: data.dpPercent,
      _note: data.note ?? null,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };
    void import("./wa-dispatch.server")
      .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
      .catch(() => {});
    return { ok: true as const };
  });

export const verifyPoPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        paymentId: z.string().uuid(),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().trim().max(300).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "payments.verify", { endpoint: "serverFn:po:verifyPoPayment" });
    } catch {
      return { ok: false as const, error: "Akses ditolak." };
    }
    const { error } = await ctx.supabase.rpc("po_verify_payment", {
      _payment_id: data.paymentId,
      _decision: data.decision,
      _reason: data.reason ?? null,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };
    return { ok: true as const };
  });

export const deliverPoResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        note: z.string().trim().max(1000).optional(),
        resultUrl: z
          .string()
          .trim()
          .max(500)
          .refine(isHttpUrl, "Tautan harus diawali http:// atau https://")
          .optional()
          .or(z.literal("")),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "orders.update", { endpoint: "serverFn:po:deliverPoResult" });
    } catch {
      return { ok: false as const, error: "Akses ditolak." };
    }
    const { error } = await ctx.supabase.rpc("po_deliver", {
      _request_id: data.requestId,
      _note: data.note ?? null,
      _result_url: data.resultUrl || null,
    });
    if (error) return { ok: false as const, error: await rpcError(error.message) };
    return { ok: true as const };
  });

export const getPoProofUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ paymentId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { supabase, userId } = ctx;
    const { data: payment } = await supabase
      .from("po_payments")
      .select("proof_path, user_id")
      .eq("id", data.paymentId)
      .maybeSingle();
    if (!payment?.proof_path) return { url: null as string | null };
    if (payment.user_id !== userId) {
      const { assertPermission } = await import("./authz.server");
      try {
        await assertPermission(ctx, "payments.verify", { endpoint: "serverFn:po:getPoProofUrl" });
      } catch {
        return { url: null as string | null };
      }
    }
    const { data: signed } = await supabase.storage
      .from("payment-proofs")
      .createSignedUrl(payment.proof_path, 300);
    return { url: signed?.signedUrl ?? null };
  });
