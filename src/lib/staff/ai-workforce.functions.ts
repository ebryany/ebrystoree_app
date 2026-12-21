/**
 * Server Functions: EbryOS AI Workforce & 9Router Command Center (`/staff/ai`).
 *
 * Mengelola Karyawan AI 24/7 (Shift Pagi / Siang / Malam WIB), koneksi live 9Router,
 * pengujian agen nyata (Tool Calling), rotasi shift + handover otomatis, dan antrean
 * persetujuan Human-in-the-Loop (HITL) ber-SHA-256 binding.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { AI_SHIFT_SLOT_META, AI_STAFF_TOOL_CATALOG, getJakartaClockParts, type AiShiftSlot } from "./staff.shared";

const ALL_VALID_TOOLS = new Set<string>(AI_STAFF_TOOL_CATALOG.map((t) => t.id));

export const getAiWorkforceWorkspaceFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.portal.view");
    const [{ supabaseAdmin }, { fetchNineRouterLiveStatus, queryRealOpsHealthSnapshot }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./ai-workforce.server"),
    ]);
    const sb = supabaseAdmin as any;
    const clock = getJakartaClockParts();

    const [routerStatus, agentsRes, schedulesRes, sessionsRes, runsRes, approvalsRes, opsSnap] =
      await Promise.all([
        fetchNineRouterLiveStatus(),
        sb.from("ai_staff_agents").select("*").order("agent_code", { ascending: true }),
        sb.from("ai_staff_shift_schedules").select("*").order("shift_slot", { ascending: true }),
        sb
          .from("ai_staff_shift_sessions")
          .select("*")
          .order("clock_in_at", { ascending: false })
          .limit(24),
        sb
          .from("ai_staff_runs")
          .select(
            "id, agent_id, trigger_source, model_used, turn_count, tool_calls_json, safety_signals, prompt_tokens, completion_tokens, cost_microusd, duration_ms, status, input_preview, output_preview, error_code, created_at",
          )
          .order("created_at", { ascending: false })
          .limit(30),
        sb
          .from("ai_staff_approval_queue")
          .select("*")
          .order("status", { ascending: true })
          .order("created_at", { ascending: false })
          .limit(30),
        queryRealOpsHealthSnapshot(sb, "both"),
      ]);

    const agents = (agentsRes?.data ?? []) as Array<Record<string, any>>;
    const schedules = (schedulesRes?.data ?? []) as Array<Record<string, any>>;
    const agentById = new Map(agents.map((a) => [String(a.id), a]));

    const enrichedAgents = agents.map((a) => ({
      id: String(a.id),
      agentCode: String(a.agent_code),
      handle: String(a.handle),
      fullName: String(a.full_name),
      department: String(a.department),
      jobTitle: String(a.job_title),
      brandScope: String(a.brand_scope) as "ebrystore" | "natagamestore" | "both",
      routerModelPrimary: String(a.router_model_primary),
      routerModelFallback: String(a.router_model_fallback),
      systemPrompt: String(a.system_prompt),
      allowedTools: Array.isArray(a.allowed_tools) ? (a.allowed_tools as string[]) : [],
      autonomyLevel: Number(a.autonomy_level ?? 2),
      autoReplyLiveChat: Boolean(a.auto_reply_live_chat),
      nightLockdownEnabled: Boolean(a.night_lockdown_enabled),
      dailyTokenCap: Number(a.daily_token_cap ?? 150_000),
      dailyBudgetMicrousd: Number(a.daily_budget_microusd ?? 1_500_000),
      todayTokensUsed: Number(a.today_tokens_used ?? 0),
      todayCostMicrousd: Number(a.today_cost_microusd ?? 0),
      consecutiveFailures: Number(a.consecutive_failures ?? 0),
      isActive: Boolean(a.is_active),
      killSwitched: Boolean(a.kill_switched),
      availabilityStatus: String(a.availability_status ?? "standby"),
      currentShiftSlot: (a.current_shift_slot as AiShiftSlot | null) ?? null,
      lastHeartbeatAt: (a.last_heartbeat_at as string | null) ?? null,
      shiftSlots: schedules
        .filter((s) => String(s.agent_id) === String(a.id) && Boolean(s.is_active))
        .map((s) => String(s.shift_slot) as AiShiftSlot),
    }));

    const runs = ((runsRes?.data ?? []) as Array<Record<string, any>>).map((r) => {
      const ag = agentById.get(String(r.agent_id));
      return {
        id: String(r.id),
        agentId: String(r.agent_id),
        agentHandle: String(ag?.handle ?? "ai"),
        agentName: String(ag?.full_name ?? "AI Staff"),
        triggerSource: String(r.trigger_source ?? ""),
        modelUsed: String(r.model_used ?? ""),
        turnCount: Number(r.turn_count ?? 1),
        toolCalls: Array.isArray(r.tool_calls_json)
          ? (r.tool_calls_json as Array<Record<string, unknown>>).map((tc) => ({
              tool: String(tc.tool ?? ""),
              ok: Boolean(tc.ok),
              summary: String(tc.summary ?? ""),
              durationMs: Number(tc.durationMs ?? 0),
            }))
          : [],
        safetySignals: Array.isArray(r.safety_signals) ? (r.safety_signals as string[]) : [],
        promptTokens: Number(r.prompt_tokens ?? 0),
        completionTokens: Number(r.completion_tokens ?? 0),
        costMicrousd: Number(r.cost_microusd ?? 0),
        durationMs: Number(r.duration_ms ?? 0),
        status: String(r.status ?? "completed"),
        inputPreview: String(r.input_preview ?? ""),
        outputPreview: String(r.output_preview ?? ""),
        errorCode: (r.error_code as string | null) ?? null,
        createdAt: String(r.created_at),
      };
    });

    const approvals = ((approvalsRes?.data ?? []) as Array<Record<string, any>>).map((ap) => {
      const ag = agentById.get(String(ap.agent_id));
      return {
        id: String(ap.id),
        agentHandle: String(ag?.handle ?? "ai"),
        agentName: String(ag?.full_name ?? "AI Staff"),
        brandScope: String(ap.brand_scope ?? "both"),
        actionTool: String(ap.action_tool ?? ""),
        actionSummary: String(ap.action_summary ?? ""),
        argumentsJsonText: JSON.stringify(ap.arguments_json ?? {}, null, 2),
        argumentsSha256: String(ap.arguments_sha256 ?? ""),
        triggerOrigin: String(ap.trigger_origin ?? "internal"),
        riskLevel: String(ap.risk_level ?? "high"),
        status: String(ap.status ?? "pending"),
        expiresAt: String(ap.expires_at ?? ""),
        decisionNote: (ap.decision_note as string | null) ?? null,
        createdAt: String(ap.created_at),
      };
    });

    const sessions = ((sessionsRes?.data ?? []) as Array<Record<string, any>>).map((s) => {
      const ag = agentById.get(String(s.agent_id));
      return {
        id: String(s.id),
        agentHandle: String(ag?.handle ?? "ai"),
        agentName: String(ag?.full_name ?? "AI Staff"),
        shiftDate: String(s.shift_date),
        shiftSlot: String(s.shift_slot) as AiShiftSlot,
        status: String(s.status),
        runsCount: Number(s.runs_count ?? 0),
        tokensUsed: Number(s.tokens_used ?? 0),
        costMicrousd: Number(s.cost_microusd ?? 0),
        clockInAt: String(s.clock_in_at),
        clockOutAt: (s.clock_out_at as string | null) ?? null,
      };
    });

    return {
      canManage: access.isSuperAdmin || access.permissions.includes("staff.flows.manage") || access.permissions.includes("staff.hr.manage"),
      canApprove: access.isSuperAdmin || access.permissions.includes("staff.approvals.manage"),
      wibClock: {
        dateIso: clock.dateIso,
        hhmm: clock.hhmm,
        shiftSlot: clock.shiftSlot,
        shiftLabel: AI_SHIFT_SLOT_META[clock.shiftSlot].label,
        shiftWindow: AI_SHIFT_SLOT_META[clock.shiftSlot].windowLabel,
      },
      routerStatus,
      opsSnap,
      agents: enrichedAgents,
      sessions,
      runs,
      approvals,
      summary: {
        totalAgents: enrichedAgents.length,
        onlineAgents: enrichedAgents.filter((a) => a.availabilityStatus === "online" && a.isActive && !a.killSwitched).length,
        pendingApprovals: approvals.filter((a) => a.status === "pending").length,
        todayTotalTokens: enrichedAgents.reduce((sum, a) => sum + a.todayTokensUsed, 0),
        todayTotalCostUsd: Number(
          (enrichedAgents.reduce((sum, a) => sum + a.todayCostMicrousd, 0) / 1_000_000).toFixed(4),
        ),
      },
    };
  });

export const upsertAiStaffAgentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        agentCode: z
          .string()
          .trim()
          .regex(/^EMP-AI-[0-9A-Z]{2,12}$/),
        handle: z
          .string()
          .trim()
          .regex(/^[a-z0-9-]{2,32}$/),
        fullName: z.string().trim().min(2).max(100),
        department: z.enum([
          "operations",
          "customer_support",
          "finance",
          "marketplace_ops",
          "engineering",
          "growth",
          "executive",
        ]),
        jobTitle: z.string().trim().min(2).max(100),
        brandScope: z.enum(["ebrystore", "natagamestore", "both"]).default("both"),
        routerModelPrimary: z.string().trim().min(2).max(120),
        routerModelFallback: z.string().trim().min(2).max(120),
        systemPrompt: z.string().trim().min(20).max(12000),
        allowedTools: z.array(z.string().trim()).max(12),
        autonomyLevel: z.number().int().min(1).max(3).default(2),
        autoReplyLiveChat: z.boolean().default(false),
        nightLockdownEnabled: z.boolean().default(true),
        dailyTokenCap: z.number().int().min(1000).max(10_000_000).default(150_000),
        dailyBudgetMicrousd: z.number().int().min(10_000).max(500_000_000).default(1_500_000),
        shiftSlots: z.array(z.enum(["pagi", "siang", "malam"])).min(1).max(3),
        isActive: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.flows.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    const cleanTools = Array.from(new Set(data.allowedTools.filter((t) => ALL_VALID_TOOLS.has(t))));

    const payload = {
      agent_code: data.agentCode.toUpperCase(),
      handle: data.handle.toLowerCase(),
      full_name: data.fullName,
      department: data.department,
      job_title: data.jobTitle,
      brand_scope: data.brandScope,
      router_model_primary: data.routerModelPrimary,
      router_model_fallback: data.routerModelFallback,
      system_prompt: data.systemPrompt,
      allowed_tools: cleanTools,
      autonomy_level: data.autonomyLevel,
      auto_reply_live_chat: data.autoReplyLiveChat,
      night_lockdown_enabled: data.nightLockdownEnabled,
      daily_token_cap: data.dailyTokenCap,
      daily_budget_microusd: data.dailyBudgetMicrousd,
      is_active: data.isActive,
      updated_at: new Date().toISOString(),
    };

    let agentId = data.id;
    if (agentId) {
      const { error } = await sb.from("ai_staff_agents").update(payload).eq("id", agentId);
      if (error) return { ok: false as const, error: "Gagal memperbarui profil Karyawan AI." };
    } else {
      const { data: inserted, error } = await sb
        .from("ai_staff_agents")
        .insert({ ...payload, created_by: ctx.userId })
        .select("id")
        .single();
      if (error || !inserted?.id) {
        return { ok: false as const, error: "Kode agen atau @handle sudah digunakan." };
      }
      agentId = String(inserted.id);
    }

    // Sinkronkan jadwal Shift Pagi / Siang / Malam WIB
    const allSlots: AiShiftSlot[] = ["pagi", "siang", "malam"];
    for (const slot of allSlots) {
      const active = data.shiftSlots.includes(slot);
      const meta = AI_SHIFT_SLOT_META[slot];
      await sb.from("ai_staff_shift_schedules").upsert(
        {
          agent_id: agentId,
          shift_slot: slot,
          start_time_wib: meta.startWib,
          end_time_wib: meta.endWib,
          days_of_week: [0, 1, 2, 3, 4, 5, 6],
          is_active: active,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "agent_id,shift_slot" },
      );
    }

    const { runAiShiftRotationTick } = await import("./ai-workforce.server");
    await runAiShiftRotationTick().catch(() => null);

    await writeAudit(ctx, {
      action: "staff.ai_agent.upsert",
      entityType: "ai_staff_agents",
      entityId: agentId,
      after: {
        handle: data.handle,
        model: data.routerModelPrimary,
        shiftSlots: data.shiftSlots,
      },
    });

    return { ok: true as const, agentId };
  });

export const toggleAiStaffKillSwitchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        agentId: z.string().uuid().optional(),
        killSwitched: z.boolean(),
        resetCircuitBreaker: z.boolean().optional().default(false),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.flows.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    const patch: Record<string, unknown> = {
      kill_switched: data.killSwitched,
      availability_status: data.killSwitched ? "paused" : "standby",
      updated_at: new Date().toISOString(),
    };
    if (data.resetCircuitBreaker) {
      patch.consecutive_failures = 0;
    }

    if (data.agentId) {
      await sb.from("ai_staff_agents").update(patch).eq("id", data.agentId);
    } else {
      // Kill-Switch semua karyawan AI sekaligus!
      await sb.from("ai_staff_agents").update(patch).neq("id", "00000000-0000-0000-0000-000000000000");
    }

    await writeAudit(ctx, {
      action: "staff.ai_agent.kill_switch",
      entityType: "ai_staff_agents",
      entityId: data.agentId ?? "all",
      after: {
        killSwitched: data.killSwitched,
        resetCircuitBreaker: data.resetCircuitBreaker,
      },
    });

    return { ok: true as const };
  });

export const triggerAiShiftRotationNowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        forceGenerateBriefing: z.boolean().optional().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.shifts.manage");
    const { runAiShiftRotationTick } = await import("./ai-workforce.server");
    return runAiShiftRotationTick({ forceGenerateBriefing: data.forceGenerateBriefing });
  });

export const testRunAiStaffAgentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        agentHandle: z.string().trim().min(2).max(64),
        prompt: z.string().trim().min(2).max(2000),
        modelOverride: z.string().trim().max(120).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.flows.trigger");
    const { runAiStaffAgentTask } = await import("./ai-workforce.server");
    return runAiStaffAgentTask({
      agentHandleOrId: data.agentHandle,
      userPrompt: data.prompt,
      modelOverride: data.modelOverride || null,
      triggerSource: "staff_console_test",
      triggerOrigin: "staff_command",
      allowOutsideShift: true,
    });
  });

export const decideAiStaffApprovalFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        approvalId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        expectedSha256: z.string().trim().regex(/^[0-9a-f]{64}$/i),
        note: z.string().trim().max(400).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    const { profile } = await assertStaffAccess(ctx, "staff.approvals.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    const { data: res, error } = await sb.rpc("ai_staff_decide_approval_atomic", {
      _approval_id: data.approvalId,
      _reviewer_id: ctx.userId,
      _decision: data.decision,
      _expected_sha256: data.expectedSha256.toLowerCase(),
      _note: data.note ?? null,
    });

    if (error || !res?.ok) {
      return { ok: false as const, error: String(res?.error ?? "Gagal memproses keputusan approval HITL.") };
    }

    // Jika disetujui, catat eksekusi tindak lanjut aman ke admin_tasks & channel #cs-eskalasi
    if (data.decision === "approved") {
      const taskNum = `HITL-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      await sb.from("admin_tasks").insert({
        task_number: taskNum,
        task_type: "check_transaction",
        source_type: "ai_hitl_approved",
        title: `[HITL Disetujui] ${String(res.action_tool ?? "aksi")}`,
        description: `Disetujui oleh ${profile.full_name}. Catatan: ${data.note || "-"}\nPayload: ${JSON.stringify(res.arguments_json ?? {})}`,
        priority: "urgent",
        status: "open",
        created_by: ctx.userId,
      });

      await sb
        .from("ai_staff_approval_queue")
        .update({
          status: "executed",
          execution_result_json: { taskNumber: taskNum, approvedBy: profile.full_name },
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.approvalId);
    }

    const { data: ch } = await sb.from("staff_channels").select("id").eq("slug", "cs-eskalasi").maybeSingle();
    if (ch?.id) {
      await sb.from("staff_channel_messages").insert({
        channel_id: ch.id,
        sender_id: ctx.userId,
        sender_name: profile.full_name,
        sender_role: "approval",
        message_type: "system",
        body: `Keputusan HITL #${data.approvalId.slice(0, 8)}: ${data.decision === "approved" ? "DISETUJUI & DIEKSEKUSI" : "DITOLAK"}${data.note ? ` · ${data.note}` : ""}`,
        metadata_json: { approvalId: data.approvalId, decision: data.decision },
      });
    }

    await writeAudit(ctx, {
      action: `staff.ai_hitl.${data.decision}`,
      entityType: "ai_staff_approval_queue",
      entityId: data.approvalId,
      after: {
        actionTool: res.action_tool,
        note: data.note ?? null,
      },
    });

    return { ok: true as const, status: data.decision };
  });
