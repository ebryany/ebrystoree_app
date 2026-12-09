/**
 * Server functions payout seller untuk finance/admin.
 * Semua aksi melewati assertPermission + RPC SECURITY DEFINER yang memeriksa
 * permission dan anti self-approval di dalam database. Server fn tidak pernah
 * memutasi data finansial langsung.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Access } from "./authz.server";
import { enforceRateLimit } from "./rate-limit.server";

const authz = () => import("./authz.server");

type Ctx = { supabase: any; userId: string };

async function guard<T>(
  context: Ctx,
  permission: string,
  run: (access: Access) => Promise<T>,
): Promise<T | { forbidden: true; permission: string }> {
  const helpers = await authz();
  let access: Access;
  try {
    access = await helpers.assertPermission(context, permission);
  } catch {
    return { forbidden: true as const, permission };
  }
  return run(access);
}

function rpcError(message: string) {
  const clean = message.replace(/^.*?:\s*/, "").trim();
  const map: Record<string, string> = {
    UNAUTHENTICATED: "Sesi berakhir. Masuk kembali.",
    FORBIDDEN: "Anda tidak punya izin untuk aksi ini.",
    NOT_FOUND: "Data tidak ditemukan.",
    INVALID_STATE: "Status saat ini tidak mengizinkan aksi ini.",
    INVALID_DECISION: "Keputusan tidak valid.",
    REASON_REQUIRED: "Alasan minimal 5 karakter.",
    REFERENCE_REQUIRED: "Referensi transfer wajib diisi (minimal 3 karakter).",
    SELF_APPROVAL_FORBIDDEN: "Pemilik toko tidak boleh memproses payout toko sendiri.",
    DUAL_CONTROL_REQUIRED:
      "Aksi ini harus diselesaikan oleh staf berbeda (dual-control) atau Super Admin.",
  };
  if (map[clean]) return map[clean];
  console.error("[admin-payout] rpc error:", message);
  return "Aksi gagal diproses. Coba lagi.";
}

const PAYOUT_STATUSES = [
  "requested",
  "approved",
  "transferred",
  "completed",
  "rejected",
  "cancelled",
  "needs_reconciliation",
] as const;

function maskAccount(number: string) {
  return "****" + String(number).replace(/[ -]/g, "").slice(-4);
}

function escapeIlike(raw: string) {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`).replace(/[(),]/g, " ");
}

/** Antrean payout (guard payouts.view). Status default = yang butuh aksi. */
export const listPayouts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        status: z.enum(["all", ...PAYOUT_STATUSES]).default("all"),
        search: z.string().trim().max(80).default(""),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.view", async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;
      let q = sb
        .from("withdrawals")
        .select(
          "id, store_id, withdrawal_number, gross_amount, fee_bps, fee_flat_amount, fee_amount, net_amount, status, bank_name, bank_account_number, bank_account_holder, created_at, completed_at, stores(name, slug)",
        )
        .order("created_at", { ascending: false })
        .limit(100);

      if (data.status !== "all") q = q.eq("status", data.status);
      if (data.search) {
        const clean = escapeIlike(data.search.trim());
        const { data: matchingStores } = await sb
          .from("stores")
          .select("id")
          .ilike("name", `%${clean}%`)
          .limit(50);
        const storeIds = (matchingStores ?? []).map((s: any) => s.id).filter(Boolean);
        const clauses = [
          `withdrawal_number.ilike.%${clean}%`,
          `bank_account_holder.ilike.%${clean}%`,
        ];
        if (storeIds.length > 0) clauses.push(`store_id.in.(${storeIds.join(",")})`);
        q = q.or(clauses.join(","));
      }

      const { data: rows, error } = await q;
      if (error) return { items: [], error: "Antrean payout tidak dapat dimuat." };
      return {
        items: (rows ?? []).map((w: any) => ({
          id: w.id,
          store_id: w.store_id,
          withdrawal_number: w.withdrawal_number,
          store_name: w.stores?.name ?? "-",
          gross_amount: Number(w.gross_amount),
          fee_bps: Number(w.fee_bps ?? 0),
          fee_flat_amount: Number(w.fee_flat_amount ?? 0),
          fee_amount: Number(w.fee_amount),
          net_amount: Number(w.net_amount),
          status: w.status,
          bank_name: w.bank_name,
          bank_account_masked: maskAccount(w.bank_account_number),
          bank_account_holder: w.bank_account_holder,
          created_at: w.created_at,
          completed_at: w.completed_at,
        })),
        error: null,
      };
    }),
  );

/** Detail payout + timeline event + rekening tujuan penuh (khusus payouts.process). */
export const getPayoutDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.view", async (access) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;
      const canViewFullBank =
        access.isSuperAdmin || access.permissions.includes("payouts.process");
      const { data: w, error } = await sb
        .from("withdrawals")
        .select("*, stores(name, slug, owner_id)")
        .eq("id", data.id)
        .maybeSingle();
      if (error)
        return {
          detail: null,
          error: "Detail payout tidak dapat dimuat. Silakan coba lagi.",
        };
      if (!w) return { detail: null, error: "Payout tidak ditemukan." };

      // stores.owner_id dan kolom aktor menunjuk auth.users, bukan profiles.id,
      // sehingga PostgREST tidak dapat melakukan nested join langsung.
      const profileIds = Array.from(
        new Set(
          [
            w.stores?.owner_id,
            w.requested_by,
            w.decided_by,
            w.transferred_by,
            w.completed_by,
          ].filter(Boolean),
        ),
      );
      const { data: profiles, error: profilesError } = profileIds.length
        ? await sb.from("profiles").select("id, full_name").in("id", profileIds)
        : { data: [], error: null };
      if (profilesError)
        return {
          detail: null,
          error: "Identitas seller tidak dapat dimuat. Silakan coba lagi.",
        };
      const profileMap = new Map(
        (profiles ?? []).map((profile: any) => [profile.id, profile]),
      );

      const { data: events } = await sb
        .from("withdrawal_events")
        .select("id, event_type, note, created_at")
        .eq("withdrawal_id", data.id)
        .order("created_at", { ascending: true });

      const maskedAccount = maskAccount(w.bank_account_number);
      return {
        detail: {
          ...w,
          gross_amount: Number(w.gross_amount),
          fee_bps: Number(w.fee_bps ?? 0),
          fee_flat_amount: Number(w.fee_flat_amount ?? 0),
          fee_amount: Number(w.fee_amount),
          net_amount: Number(w.net_amount),
          bank_account_number: canViewFullBank ? w.bank_account_number : maskedAccount,
          bank_account_masked: maskedAccount,
          bank_account_redacted: !canViewFullBank,
          bank_reference: canViewFullBank ? w.bank_reference : w.bank_reference ? "Tercatat" : null,
          store_owner_id: w.stores?.owner_id ?? null,
          requested_by_profile: profileMap.get(w.requested_by) ?? null,
          decided_by_profile: w.decided_by ? (profileMap.get(w.decided_by) ?? null) : null,
          transferred_by_profile: w.transferred_by ? (profileMap.get(w.transferred_by) ?? null) : null,
          completed_by_profile: w.completed_by ? (profileMap.get(w.completed_by) ?? null) : null,
          viewer_is_super_admin: access.isSuperAdmin,
          events: events ?? [],
        },
        error: null,
      };
    }),
  );

const decisionPayload = z
  .object({
    withdrawal_id: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(500).optional().default(""),
  })
  .strict();

/** Setujui / tolak pengajuan (permission payouts.approve di server + database). */
export const decidePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => decisionPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.approve", async () => {
      const limited = await enforceRateLimit(context.userId, "admin.payout.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("review_withdrawal", {
        _withdrawal_id: data.withdrawal_id,
        _decision: data.decision,
        _reason: data.decision === "reject" ? data.reason : data.reason || null,
      });
      if (error) return { ok: false as const, error: rpcError(error.message) };
      return { ok: true as const, error: null };
    }),
  );

const transferPayload = z
  .object({
    withdrawal_id: z.string().uuid(),
    bank_reference: z.string().trim().min(3).max(100),
    note: z.string().trim().max(500).optional().default(""),
  })
  .strict();

/** Catat transfer manual keluar (uang sudah keluar dari rekening platform). */
export const recordPayoutTransfer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => transferPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.process", async () => {
      const limited = await enforceRateLimit(context.userId, "admin.payout.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("record_withdrawal_transfer", {
        _withdrawal_id: data.withdrawal_id,
        _bank_reference: data.bank_reference,
        _note: data.note || null,
      });
      if (error) return { ok: false as const, error: rpcError(error.message) };
      return { ok: true as const, error: null };
    }),
  );

const completionPayload = z
  .object({
    withdrawal_id: z.string().uuid(),
    note: z.string().trim().max(500).optional().default(""),
  })
  .strict();

/** Konfirmasi transfer terverifikasi selesai (fee resmi jadi pendapatan platform). */
export const completePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => completionPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.process", async () => {
      const limited = await enforceRateLimit(context.userId, "admin.payout.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("complete_withdrawal", {
        _withdrawal_id: data.withdrawal_id,
        _note: data.note || null,
      });
      if (error) return { ok: false as const, error: rpcError(error.message) };
      return { ok: true as const, error: null };
    }),
  );

const reconciliationPayload = z
  .object({ withdrawal_id: z.string().uuid(), note: z.string().trim().min(5).max(500) })
  .strict();

/** Status transfer tak pasti → butuh rekonsiliasi (tanpa auto-retry/reverse). */
export const markPayoutReconciliation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => reconciliationPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.process", async () => {
      const limited = await enforceRateLimit(context.userId, "admin.payout.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("mark_withdrawal_reconciliation", {
        _withdrawal_id: data.withdrawal_id,
        _note: data.note,
      });
      if (error) return { ok: false as const, error: rpcError(error.message) };
      return { ok: true as const, error: null };
    }),
  );

const resolvePayload = z
  .object({
    withdrawal_id: z.string().uuid(),
    outcome: z.enum(["completed", "cancelled"]),
    note: z.string().trim().min(5).max(500),
  })
  .strict();

/** Keputusan akhir rekonsiliasi oleh pihak berwenang (payouts.approve). */
export const resolvePayoutReconciliation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => resolvePayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.approve", async () => {
      const limited = await enforceRateLimit(context.userId, "admin.payout.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("resolve_withdrawal_reconciliation", {
        _withdrawal_id: data.withdrawal_id,
        _outcome: data.outcome,
        _note: data.note,
      });
      if (error) return { ok: false as const, error: rpcError(error.message) };
      return { ok: true as const, status: data.outcome, error: null };
    }),
  );

const cancelApprovedPayload = z
  .object({
    withdrawal_id: z.string().uuid(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

/** Batalkan payout yang sudah disetujui sebelum transfer dilakukan (saldo bruto dikembalikan). */
export const cancelApprovedPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => cancelApprovedPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "payouts.approve", async () => {
      const limited = await enforceRateLimit(context.userId, "admin.payout.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("admin_cancel_approved_withdrawal", {
        _withdrawal_id: data.withdrawal_id,
        _reason: data.reason,
      });
      if (error) return { ok: false as const, error: rpcError(error.message) };
      return { ok: true as const, error: null };
    }),
  );
