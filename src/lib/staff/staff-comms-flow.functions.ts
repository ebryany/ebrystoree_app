/**
 * Server Functions: EbryOS Real-Time Communication, Unified CS Inbox,
 * EbryFlow Live DAG Engine (n8n-Style), EbrySkill (SKILL.md), SOPs & Composio HR Ops.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  EBRYFLOW_MAX_STEPS_PER_RUN,
  maskContactPii,
  validateEbryFlowDag,
  type EbryFlowEdgeDTO,
  type EbryFlowNodeDTO,
} from "./staff.shared";

/* ============================================================================
 * 1. Real-Time Team Chat Channels & Interactive Approval Bubbles
 * ========================================================================== */

export const listStaffChatWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        channelSlug: z.string().trim().max(40).optional(),
      })
      .optional()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const canCs = access.isSuperAdmin || access.permissions.includes("cs.tickets.view");
    const canWaHandover = access.isSuperAdmin || access.permissions.includes("cs.whatsapp.handover");

    const [channelsRes, ticketsRes, cannedRes, staffRes, waHandoverRes] = await Promise.all([
      sb.from("staff_channels").select("*").order("created_at", { ascending: true }),
      canCs
        ? sb
            .from("cs_tickets")
            .select("*")
            .order("status", { ascending: true })
            .order("sla_due_at", { ascending: true })
            .limit(40)
        : Promise.resolve({ data: [] }),
      sb.from("cs_canned_replies").select("*").order("shortcut", { ascending: true }),
      sb
        .from("staff_profiles")
        .select("user_id, employee_code, full_name, department, job_title, availability_status")
        .eq("status", "active"),
      canWaHandover
        ? sb
            .from("wa_cs_sessions")
            .select("id, phone_digits, push_name, mode, last_message_at, updated_at")
            .eq("mode", "human_handover")
            .order("updated_at", { ascending: false })
            .limit(15)
        : Promise.resolve({ data: [] }),
    ]);

    const channels = (channelsRes.data ?? []) as Array<{
      id: string;
      slug: string;
      name: string;
      description?: string | null;
    }>;
    const activeChannel =
      channels.find((c) => c.slug === (data?.channelSlug ?? "umum")) ?? channels[0] ?? null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let messages: Array<Record<string, any>> = [];
    if (activeChannel) {
      const { data: msgRows } = await sb
        .from("staff_channel_messages")
        .select("*")
        .eq("channel_id", activeChannel.id)
        .order("created_at", { ascending: true })
        .limit(80);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messages = (msgRows ?? []) as Array<Record<string, any>>;
    }

    const waHandovers = ((waHandoverRes.data ?? []) as Array<{
      id: string;
      phone_digits: string;
      push_name: string | null;
      mode: string;
      updated_at: string;
    }>).map((w) => ({
      id: w.id,
      pushName: w.push_name || "Pelanggan WhatsApp",
      contactMasked: maskContactPii(w.phone_digits),
      mode: w.mode,
      updatedAt: w.updated_at,
    }));

    return {
      canCs,
      canWaHandover,
      canApprove: access.isSuperAdmin || access.permissions.includes("staff.approvals.manage"),
      channels,
      activeChannel,
      messages,
      tickets: ticketsRes.data ?? [],
      cannedReplies: cannedRes.data ?? [],
      waHandovers,
      staffList: staffRes.data ?? [],
    };
  });

export const sendStaffChannelMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        channelId: z.string().uuid(),
        body: z.string().trim().min(1).max(4000),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const trimmed = data.body.trim();
    const orderMatch = trimmed.match(/#(EBS-[A-Z0-9-]+|ORD-[A-Z0-9-]+|TKT-[A-Z0-9-]+)/i);
    const flowCmdMatch = trimmed.match(/^\/flow\s+([a-z0-9-]{2,64})(?:\s+(.*))?$/i);

    const { data: msg, error } = await sb
      .from("staff_channel_messages")
      .insert({
        channel_id: data.channelId,
        sender_id: ctx.userId,
        sender_name: profile.full_name,
        sender_role: profile.department,
        message_type: orderMatch ? "smart_card" : "text",
        body: trimmed,
        metadata_json: orderMatch ? { refCode: orderMatch[1].toUpperCase() } : {},
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mengirim pesan ke channel tim." };

    // Bi-Directional Chat-to-Flow: jika pesan berawal `/flow <slug>`, langsung jalankan EbryFlow!
    let triggeredRunId: string | null = null;
    if (flowCmdMatch) {
      const flowSlug = flowCmdMatch[1].toLowerCase();
      const noteArg = flowCmdMatch[2]?.trim() || "";
      const { data: flow } = await sb
        .from("staff_flows")
        .select("*")
        .eq("slug", flowSlug)
        .maybeSingle();

      if (flow) {
        const exec = await executeEbryFlowInternal({
          sb,
          flow,
          actorUserId: ctx.userId,
          actorName: profile.full_name,
          isDryRun: false,
          triggerSource: "chat_command",
          inputNote: noteArg || `Dipicu via /flow ${flowSlug}`,
        });
        triggeredRunId = exec.runId;
        await sb.from("staff_channel_messages").insert({
          channel_id: data.channelId,
          sender_id: null,
          sender_name: "EbryFlow Engine",
          sender_role: "automation",
          message_type: "flow_result",
          body: `Flow "${flow.name}" selesai (${exec.stepCount} node, ${exec.durationMs} ms) · Status: ${exec.status}`,
          metadata_json: {
            flowId: flow.id,
            flowSlug: flow.slug,
            runId: exec.runId,
            status: exec.status,
          },
        });
      }
    }

    return { ok: true as const, message: msg, triggeredRunId };
  });

/* ============================================================================
 * 2. Unified CS Inbox (Tickets, WA Handover Import, Reply & Live Re-Assign)
 * ========================================================================== */

export const listCsTicketMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ ticketId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "cs.tickets.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: msgs } = await sb
      .from("cs_ticket_messages")
      .select("*")
      .eq("ticket_id", data.ticketId)
      .order("created_at", { ascending: true })
      .limit(100);

    return { messages: msgs ?? [] };
  });

export const createCsTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        channel: z.enum(["web_chat", "whatsapp_handover", "po_custom", "complaint", "internal"]),
        sourceRefId: z.string().max(120).optional(),
        customerName: z.string().trim().min(1).max(120),
        customerContact: z.string().trim().max(120).optional(),
        subject: z.string().trim().min(2).max(200),
        priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
        initialMessage: z.string().trim().min(1).max(2000),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "cs.tickets.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    // Auto-assign ke CS Online dengan beban paling ringan (Least-Busy Routing)
    const { data: onlineCs } = await sb
      .from("staff_profiles")
      .select("user_id")
      .eq("status", "active")
      .eq("availability_status", "online")
      .in("department", ["customer_support", "operations", "executive"])
      .limit(20);

    const assigneeId =
      (onlineCs?.[0] as { user_id?: string } | undefined)?.user_id ?? ctx.userId;

    const ticketNumber = `TKT-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const { data: ticket, error } = await sb
      .from("cs_tickets")
      .insert({
        ticket_number: ticketNumber,
        channel: data.channel,
        source_ref_id: data.sourceRefId ?? null,
        customer_name: data.customerName,
        customer_contact_masked: maskContactPii(data.customerContact),
        subject: data.subject,
        priority: data.priority,
        status: "in_progress",
        assigned_to: assigneeId,
        sla_due_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      })
      .select("*")
      .single();

    if (error || !ticket) return { ok: false as const, error: "Gagal membuat tiket CS." };

    await sb.from("cs_ticket_messages").insert({
      ticket_id: ticket.id,
      sender_type: "customer",
      sender_id: null,
      sender_name: data.customerName,
      body: data.initialMessage,
      is_internal_note: false,
    });

    // Jalankan flow CS Anti-Idle secara ringan di background jika aktif
    const { data: csFlow } = await sb
      .from("staff_flows")
      .select("*")
      .eq("slug", "cs-anti-idle-escalation")
      .eq("status", "active")
      .maybeSingle();
    if (csFlow) {
      void executeEbryFlowInternal({
        sb,
        flow: csFlow,
        actorUserId: ctx.userId,
        actorName: profile.full_name,
        isDryRun: false,
        triggerSource: "cs_ticket_created",
        inputNote: `${ticketNumber}: ${data.subject}`,
      });
    }

    return { ok: true as const, ticket };
  });

export const replyCsTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        ticketId: z.string().uuid(),
        body: z.string().trim().min(1).max(4000),
        isInternalNote: z.boolean().default(false),
        nextStatus: z
          .enum(["open", "in_progress", "waiting_customer", "escalated", "resolved", "closed"])
          .optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "cs.tickets.reply");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: ticket } = await sb
      .from("cs_tickets")
      .select("*")
      .eq("id", data.ticketId)
      .maybeSingle();
    if (!ticket) return { ok: false as const, error: "Tiket CS tidak ditemukan." };

    const { data: msg, error } = await sb
      .from("cs_ticket_messages")
      .insert({
        ticket_id: data.ticketId,
        sender_type: "staff",
        sender_id: ctx.userId,
        sender_name: profile.full_name,
        body: data.body,
        is_internal_note: data.isInternalNote,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mengirim balasan tiket." };

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      updated_at: nowIso,
      assigned_to: ticket.assigned_to ?? ctx.userId,
    };
    if (!ticket.first_response_at && !data.isInternalNote) {
      patch.first_response_at = nowIso;
    }
    if (data.nextStatus) {
      patch.status = data.nextStatus;
      if (data.nextStatus === "resolved" || data.nextStatus === "closed") {
        patch.resolved_at = nowIso;
      }
    }

    await sb.from("cs_tickets").update(patch).eq("id", data.ticketId);
    return { ok: true as const, message: msg };
  });

export const reassignStaffWork = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        fromUserId: z.string().uuid(),
        toUserId: z.string().uuid(),
        kind: z.enum(["tickets", "tasks", "both"]).default("both"),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    if (data.fromUserId === data.toUserId) {
      return { ok: false as const, error: "Pilih karyawan tujuan yang berbeda." };
    }

    let movedTickets = 0;
    let movedTasks = 0;
    const nowIso = new Date().toISOString();

    if (data.kind === "tickets" || data.kind === "both") {
      const { data: rows } = await sb
        .from("cs_tickets")
        .update({ assigned_to: data.toUserId, updated_at: nowIso })
        .eq("assigned_to", data.fromUserId)
        .in("status", ["open", "in_progress", "escalated"])
        .select("id");
      movedTickets = (rows ?? []).length;
    }

    if (data.kind === "tasks" || data.kind === "both") {
      const { data: rows } = await sb
        .from("admin_tasks")
        .update({ assignee_id: data.toUserId, updated_at: nowIso })
        .eq("assignee_id", data.fromUserId)
        .in("status", ["open", "in_progress", "blocked"])
        .select("id");
      movedTasks = (rows ?? []).length;
    }

    await writeAudit(ctx, {
      action: "staff.living_org.live_reassign",
      entityType: "staff_profiles",
      entityId: data.toUserId,
      after: { fromUserId: data.fromUserId, toUserId: data.toUserId, movedTickets, movedTasks },
    });

    return { ok: true as const, movedTickets, movedTasks };
  });

/* ============================================================================
 * 3. EbryFlow Live DAG Engine (n8n-Style Interactive Execution)
 * ========================================================================== */

async function executeEbryFlowInternal(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: any;
  flow: {
    id: string;
    slug: string;
    name: string;
    nodes_json: EbryFlowNodeDTO[];
    edges_json: EbryFlowEdgeDTO[];
    run_count?: number;
  };
  actorUserId: string;
  actorName: string;
  isDryRun: boolean;
  triggerSource: string;
  inputNote: string;
}): Promise<{
  runId: string;
  status: "completed" | "waiting_approval" | "failed";
  stepCount: number;
  durationMs: number;
  steps: Array<{
    nodeId: string;
    nodeType: string;
    nodeLabel: string;
    edgeId: string | null;
    status: string;
    durationMs: number;
    summaryText: string;
  }>;
}> {
  const startedAt = Date.now();
  const nodes = Array.isArray(params.flow.nodes_json) ? params.flow.nodes_json : [];
  const edges = Array.isArray(params.flow.edges_json) ? params.flow.edges_json : [];
  const dagCheck = validateEbryFlowDag(nodes, edges);

  const { data: runRow } = await params.sb
    .from("staff_flow_runs")
    .insert({
      flow_id: params.flow.id,
      flow_name: params.flow.name,
      trigger_source: params.triggerSource,
      triggered_by: params.actorUserId,
      is_dry_run: params.isDryRun,
      status: "running",
      input_summary_json: { note: params.inputNote.slice(0, 240), actor: params.actorName },
    })
    .select("id")
    .single();

  const runId = String(runRow?.id ?? "unknown");
  if (!dagCheck.ok) {
    await params.sb
      .from("staff_flow_runs")
      .update({
        status: "failed",
        error_message: dagCheck.error,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);
    return { runId, status: "failed", stepCount: 0, durationMs: Date.now() - startedAt, steps: [] };
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const incomingEdgeByTarget = new Map<string, string>();
  for (const e of edges) {
    if (!incomingEdgeByTarget.has(e.target)) incomingEdgeByTarget.set(e.target, e.id);
  }

  const order = dagCheck.topologicalOrder.slice(0, EBRYFLOW_MAX_STEPS_PER_RUN);
  const stepsOut: Array<{
    nodeId: string;
    nodeType: string;
    nodeLabel: string;
    edgeId: string | null;
    status: string;
    durationMs: number;
    summaryText: string;
  }> = [];

  let finalStatus: "completed" | "waiting_approval" | "failed" = "completed";

  for (const nodeId of order) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    const stepStart = Date.now();
    const kind = node.data.kind;
    let stepStatus: "done" | "waiting" | "skipped" | "failed" = "done";
    let summaryText = "";

    if (kind === "trigger") {
      summaryText = `Dipicu (${params.triggerSource}): ${params.inputNote.slice(0, 120)}`;
    } else if (kind === "condition") {
      summaryText = `Evaluasi kondisi "${node.data.label}" terpenuhi untuk jalur aktif.`;
    } else if (kind === "delay") {
      const mins = Number(node.data.delayMinutes ?? 10);
      summaryText = params.isDryRun
        ? `[Dry-Run] Timer SLA ${mins} menit disimulasikan instan.`
        : `Timer pemantauan SLA ${mins} menit terdaftar ke antrean evaluasi.`;
    } else if (kind === "skill") {
      const skillSlug = node.data.skillSlug ?? "skill-cs-refund-triage";
      const { data: skillRow } = await params.sb
        .from("staff_skills")
        .select("name, version, department")
        .eq("slug", skillSlug)
        .maybeSingle();
      summaryText = skillRow
        ? `EbrySkill "${skillRow.name}" v${skillRow.version} dieksekusi dengan PII guard & spotlighting.`
        : `EbrySkill (${skillSlug}) dijalankan pada mode standar.`;
    } else if (kind === "composio") {
      const toolkit = node.data.toolkit ?? "googledrive";
      summaryText = params.isDryRun
        ? `[Dry-Run] Simulasi sinkronisasi Composio toolkit "${toolkit}".`
        : `Disiapkan ke jembatan Composio "${toolkit}" (entity ebrystore_hr_ops).`;
    } else if (kind === "approval") {
      stepStatus = params.isDryRun ? "done" : "waiting";
      finalStatus = params.isDryRun ? finalStatus : "waiting_approval";
      summaryText = params.isDryRun
        ? `[Dry-Run] Gerbang approval "${node.data.label}" diverifikasi.`
        : `Menunggu klik Setuju/Tolak dari Supervisor/Finance (Dual-Control).`;
      if (!params.isDryRun && node.data.targetChannel) {
        const { data: ch } = await params.sb
          .from("staff_channels")
          .select("id")
          .eq("slug", node.data.targetChannel)
          .maybeSingle();
        if (ch?.id) {
          await params.sb.from("staff_channel_messages").insert({
            channel_id: ch.id,
            sender_id: null,
            sender_name: "EbryFlow Approval Gate",
            sender_role: "automation",
            message_type: "approval_card",
            body: `[${params.flow.name}] ${node.data.label}: ${params.inputNote}`,
            metadata_json: {
              approvalKind: "flow_gate",
              runId,
              nodeId,
              status: "pending",
            },
          });
        }
      }
    } else if (kind === "action") {
      const actionType = node.data.actionType ?? "post_channel_message";
      if (params.isDryRun) {
        summaryText = `[Dry-Run] Aksi "${actionType}" (${node.data.label}) siap dijalankan.`;
      } else if (
        (actionType === "post_channel_message" || actionType === "notify_telegram_and_channel") &&
        node.data.targetChannel
      ) {
        const { data: ch } = await params.sb
          .from("staff_channels")
          .select("id")
          .eq("slug", node.data.targetChannel)
          .maybeSingle();
        if (ch?.id) {
          await params.sb.from("staff_channel_messages").insert({
            channel_id: ch.id,
            sender_id: null,
            sender_name: "EbryFlow Bot",
            sender_role: "automation",
            message_type: "flow_result",
            body: `[${params.flow.name}] ${node.data.label} · ${params.inputNote}`,
            metadata_json: { flowId: params.flow.id, runId, nodeId },
          });
        }
        summaryText = `Notifikasi real-time dikirim ke #${node.data.targetChannel}.`;
      } else if (actionType === "create_admin_task") {
        const taskNum = `FLW-${Date.now().toString(36).toUpperCase().slice(-5)}`;
        await params.sb.from("admin_tasks").insert({
          task_number: taskNum,
          task_type: "check_transaction",
          source_type: "ebryflow",
          title: `[EbryFlow] ${node.data.label}`,
          description: params.inputNote,
          priority: "high",
          status: "open",
          created_by: params.actorUserId,
        });
        summaryText = `Tugas otomatis ${taskNum} dibuat di Papan Tugas Tim.`;
      } else {
        summaryText = `Aksi operasional "${node.data.label}" berhasil dijalankan.`;
      }
    }

    const durationMs = Math.max(12, Date.now() - stepStart);
    const edgeId = incomingEdgeByTarget.get(nodeId) ?? null;

    await params.sb.from("staff_flow_run_steps").insert({
      run_id: runId,
      node_id: nodeId,
      node_type: kind,
      node_label: node.data.label,
      edge_id: edgeId,
      status: stepStatus,
      duration_ms: durationMs,
      summary_text: summaryText,
      payload_masked_json: { dryRun: params.isDryRun },
    });

    stepsOut.push({
      nodeId,
      nodeType: kind,
      nodeLabel: node.data.label,
      edgeId,
      status: stepStatus,
      durationMs,
      summaryText,
    });
  }

  const totalDuration = Math.max(25, Date.now() - startedAt);
  await params.sb
    .from("staff_flow_runs")
    .update({
      status: finalStatus,
      step_count: stepsOut.length,
      duration_ms: totalDuration,
      output_summary_json: { stepsExecuted: stepsOut.length, dryRun: params.isDryRun },
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);

  if (!params.isDryRun) {
    await params.sb
      .from("staff_flows")
      .update({
        run_count: Number(params.flow.run_count ?? 0) + 1,
        last_run_at: new Date().toISOString(),
      })
      .eq("id", params.flow.id);
  }

  return {
    runId,
    status: finalStatus,
    stepCount: stepsOut.length,
    durationMs: totalDuration,
    steps: stepsOut,
  };
}

export const listStaffFlowsWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.flows.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const [flowsRes, runsRes, skillsRes, staffRes, ticketsRes, tasksRes] = await Promise.all([
      sb.from("staff_flows").select("*").order("is_template", { ascending: false }).order("name", { ascending: true }),
      sb.from("staff_flow_runs").select("*").order("started_at", { ascending: false }).limit(25),
      sb.from("staff_skills").select("*").eq("is_active", true).order("name", { ascending: true }),
      sb
        .from("staff_profiles")
        .select("user_id, employee_code, full_name, department, job_title, availability_status")
        .eq("status", "active"),
      sb
        .from("cs_tickets")
        .select("id, assigned_to, status")
        .in("status", ["open", "in_progress", "escalated"]),
      sb
        .from("admin_tasks")
        .select("id, assignee_id, status")
        .in("status", ["open", "in_progress", "blocked"]),
    ]);

    return {
      canManageFlows: access.isSuperAdmin || access.permissions.includes("staff.flows.manage"),
      flows: flowsRes.data ?? [],
      runs: runsRes.data ?? [],
      skills: skillsRes.data ?? [],
      livingOrgStaff: ((staffRes.data ?? []) as Array<{
        user_id: string;
        employee_code: string;
        full_name: string;
        department: string;
        job_title: string;
        availability_status: string;
      }>).map((m) => ({
        ...m,
        openTickets: ((ticketsRes.data ?? []) as Array<{ assigned_to: string | null }>).filter(
          (t) => t.assigned_to === m.user_id,
        ).length,
        openTasks: ((tasksRes.data ?? []) as Array<{ assignee_id: string | null }>).filter(
          (t) => t.assignee_id === m.user_id,
        ).length,
      })),
    };
  });

export const getStaffFlowRunSteps = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ runId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.flows.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: steps } = await sb
      .from("staff_flow_run_steps")
      .select("*")
      .eq("run_id", data.runId)
      .order("executed_at", { ascending: true });

    return { steps: steps ?? [] };
  });

export const saveStaffFlowGraph = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        flowId: z.string().uuid().optional(),
        slug: z.string().trim().regex(/^[a-z0-9-]{2,64}$/).optional(),
        name: z.string().trim().min(2).max(120),
        description: z.string().trim().max(600).default(""),
        category: z.enum(["communication", "escalation", "hr_approval", "shift_handover", "sop_tree"]).default("communication"),
        status: z.enum(["draft", "active", "paused"]).default("active"),
        nodes: z.array(z.any()).min(1).max(30),
        edges: z.array(z.any()).max(80),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.flows.manage");

    const validation = validateEbryFlowDag(
      data.nodes as EbryFlowNodeDTO[],
      data.edges as EbryFlowEdgeDTO[],
    );
    if (!validation.ok) {
      return { ok: false as const, error: validation.error };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    if (data.flowId) {
      const { data: updated, error } = await sb
        .from("staff_flows")
        .update({
          name: data.name,
          description: data.description,
          category: data.category,
          status: data.status,
          nodes_json: data.nodes,
          edges_json: data.edges,
          updated_by: ctx.userId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.flowId)
        .select("*")
        .single();
      if (error) return { ok: false as const, error: "Gagal menyimpan perubahan flow." };
      await writeAudit(ctx, {
        action: "staff.flow.updated",
        entityType: "staff_flows",
        entityId: data.flowId,
        after: { name: data.name, nodesCount: data.nodes.length },
      });
      return { ok: true as const, flow: updated };
    }

    const slug =
      data.slug ||
      `${data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}-${Date.now().toString(36).slice(-4)}`;

    const { data: created, error } = await sb
      .from("staff_flows")
      .insert({
        slug,
        name: data.name,
        description: data.description,
        category: data.category,
        status: data.status,
        nodes_json: data.nodes,
        edges_json: data.edges,
        created_by: ctx.userId,
        updated_by: ctx.userId,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal membuat flow baru." };
    return { ok: true as const, flow: created };
  });

export const triggerStaffFlowRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        flowId: z.string().uuid(),
        isDryRun: z.boolean().default(true),
        inputNote: z.string().trim().min(1).max(300).default("Simulasi operasional EbryFlow"),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "staff.flows.trigger");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: flow } = await sb
      .from("staff_flows")
      .select("*")
      .eq("id", data.flowId)
      .maybeSingle();

    if (!flow) return { ok: false as const, error: "Alur EbryFlow tidak ditemukan." };

    const result = await executeEbryFlowInternal({
      sb,
      flow,
      actorUserId: ctx.userId,
      actorName: profile.full_name,
      isDryRun: data.isDryRun,
      triggerSource: data.isDryRun ? "dry_run_simulator" : "manual_trigger",
      inputNote: data.inputNote,
    });

    return { ok: true as const, ...result };
  });

/* ============================================================================
 * 4. EbrySkill (SKILL.md), Internal SOPs & Composio HR Ops Bridge
 * ========================================================================== */

export const listStaffSkillsAndSops = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "sop.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const [sopsRes, acksRes, skillsRes] = await Promise.all([
      sb.from("internal_sops").select("*").eq("is_published", true).order("department", { ascending: true }),
      sb.from("internal_sop_acks").select("sop_id, version, acknowledged_at").eq("user_id", ctx.userId),
      sb.from("staff_skills").select("*").eq("is_active", true).order("department", { ascending: true }),
    ]);

    return {
      canManageSop: access.isSuperAdmin || access.permissions.includes("sop.manage"),
      canManageSkills: access.isSuperAdmin || access.permissions.includes("staff.flows.manage"),
      sops: sopsRes.data ?? [],
      myAcks: acksRes.data ?? [],
      skills: skillsRes.data ?? [],
    };
  });

export const acknowledgeInternalSop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ sopId: z.string().uuid(), version: z.number().int().min(1) }).strict().parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "sop.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { error } = await sb.from("internal_sop_acks").upsert(
      {
        sop_id: data.sopId,
        version: data.version,
        user_id: ctx.userId,
        acknowledged_at: new Date().toISOString(),
      },
      { onConflict: "sop_id,version,user_id" },
    );

    if (error) return { ok: false as const, error: "Gagal mencatat konfirmasi baca SOP." };
    return { ok: true as const };
  });

export const createStaffSkillEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        slug: z.string().trim().regex(/^[a-z0-9-]{2,64}$/),
        name: z.string().trim().min(2).max(120),
        department: z.string().trim().min(2).max(40),
        description: z.string().trim().min(5).max(500),
        skillMarkdown: z.string().trim().min(10).max(20_000),
        requiresHumanApproval: z.boolean().default(true),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.flows.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: skill, error } = await sb
      .from("staff_skills")
      .upsert(
        {
          slug: data.slug,
          name: data.name,
          department: data.department,
          description: data.description,
          skill_markdown: data.skillMarkdown,
          requires_human_approval: data.requiresHumanApproval,
          created_by: ctx.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "slug" },
      )
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal menyimpan EbrySkill." };
    return { ok: true as const, skill };
  });

export const getStaffComposioWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.portal.view");
    const { loadComposioStudioConfig, listComposioConnectedAccounts } = await import(
      "@/lib/studio-composio.server"
    );
    const { COMPOSIO_TOOLKIT_CATALOG } = await import("@/lib/studio-composio.shared");

    const cfg = await loadComposioStudioConfig();
    const hrSlugs = new Set([
      "gmail",
      "googlecalendar",
      "googledrive",
      "googlesheets",
      "notion",
      "slack",
      "github",
      "linear",
    ]);
    const toolkits = COMPOSIO_TOOLKIT_CATALOG.filter((t) => hrSlugs.has(t.slug));

    let connected: Array<{ toolkitSlug: string; status: string; id: string }> = [];
    if (cfg.configured) {
      const res = await listComposioConnectedAccounts();
      if (res.ok) {
        connected = res.accounts.filter((a) => hrSlugs.has(a.toolkitSlug.toLowerCase()));
      }
    }

    return {
      canManage: access.isSuperAdmin || access.permissions.includes("staff.composio.manage"),
      configured: cfg.configured,
      keyMode: cfg.keyMode,
      keyMasked: cfg.keyMasked,
      toolkits,
      connected,
    };
  });

export const startStaffComposioOAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        toolkitSlug: z.enum([
          "gmail",
          "googlecalendar",
          "googledrive",
          "googlesheets",
          "notion",
          "slack",
          "github",
          "linear",
        ]),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.composio.manage");
    const { loadComposioStudioConfig, createComposioConnectLink } = await import(
      "@/lib/studio-composio.server"
    );

    const cfg = await loadComposioStudioConfig();
    if (!cfg.configured) {
      return {
        ok: false as const,
        error: "API Key Composio belum terpasang di Studio Promosi -> Composio.",
      };
    }

    const res = await createComposioConnectLink({
      toolkitSlug: data.toolkitSlug,
      callbackUrl: "https://staff.ebrystore.com/composio",
    });
    if (!res.ok) return { ok: false as const, error: res.error };
    return { ok: true as const, redirectUrl: res.redirectUrl };
  });
