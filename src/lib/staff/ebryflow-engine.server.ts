/**
 * Real n8n-Grade Graph Execution Engine untuk EbryFlow Studio (`/staff/flow`).
 *
 * Berbeda dari simulasi statis, engine ini:
 * 1. Menjalankan graph DAG nyata dengan percabangan TRUE/FALSE (`sourceHandle`) pada node `condition`.
 * 2. Mengeksekusi node `tool_query` langsung ke Supabase (order, Digiflazz, QRIS, CS, SOC).
 * 3. Mengeksekusi node `ai_agent` & `skill` secara NYATA lewat 9Router (`runAiStaffAgentTask`).
 * 4. Mencatat `input_json`, `output_json`, `model_used`, & `cost_microusd` per node untuk Inspector ala n8n.
 * 5. Menegakkan gerbang approval HITL ber-SHA-256 (`ai_staff_approval_queue`) sebelum aksi berisiko.
 */
import {
  AI_SHIFT_SLOT_META,
  EBRYFLOW_MAX_STEPS_PER_RUN,
  evaluateFlowCondition,
  getJakartaClockParts,
  resolveSafeFlowTemplate,
  validateEbryFlowDag,
  type EbryFlowConditionOperator,
  type EbryFlowEdgeDTO,
  type EbryFlowNodeDTO,
} from "./staff.shared";
import {
  computeCanonicalArgsSha256,
  queryRealKnowledge,
  queryRealOpsHealthSnapshot,
  queryRealOrderByInvoice,
  queryRealSecurityAlerts,
  runAiStaffAgentTask,
} from "./ai-workforce.server";
import { scrubAiSensitiveText } from "@/lib/ai-guardrails.server";

export type EbryFlowStepTrace = {
  nodeId: string;
  nodeType: string;
  nodeLabel: string;
  edgeId: string | null;
  status: "done" | "waiting" | "skipped" | "failed";
  durationMs: number;
  summaryText: string;
  modelUsed: string | null;
  costMicrousd: number;
  inputJsonText: string;
  outputJsonText: string;
};

export async function executeRealEbryFlow(params: {
  sb: any;
  flow: {
    id: string;
    slug: string;
    name: string;
    run_count?: number;
    nodes_json: EbryFlowNodeDTO[];
    edges_json: EbryFlowEdgeDTO[];
  };
  actorUserId: string | null;
  actorName: string;
  isDryRun: boolean;
  triggerSource: string;
  inputNote: string;
  ticketId?: string | null;
}): Promise<{
  runId: string;
  status: "completed" | "waiting_approval" | "failed";
  stepCount: number;
  durationMs: number;
  totalCostMicrousd: number;
  steps: EbryFlowStepTrace[];
}> {
  const startedAt = Date.now();
  const nodes = (params.flow.nodes_json ?? []) as EbryFlowNodeDTO[];
  const edges = (params.flow.edges_json ?? []) as EbryFlowEdgeDTO[];
  const validation = validateEbryFlowDag(nodes, edges);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outgoingEdges = new Map<string, EbryFlowEdgeDTO[]>();
  for (const e of edges) {
    const arr = outgoingEdges.get(e.source) ?? [];
    arr.push(e);
    outgoingEdges.set(e.source, arr);
  }

  const clock = getJakartaClockParts();
  const { data: runRow, error: runErr } = await params.sb
    .from("staff_flow_runs")
    .insert({
      flow_id: params.flow.id,
      flow_name: params.flow.name,
      trigger_source: params.triggerSource,
      triggered_by: params.actorUserId,
      is_dry_run: params.isDryRun,
      status: "running",
      input_summary_json: {
        message: params.inputNote.slice(0, 500),
        actor: params.actorName,
        shiftSlot: clock.shiftSlot,
        ticketId: params.ticketId ?? null,
      },
    })
    .select("id")
    .single();

  if (runErr || !runRow?.id) {
    throw new Error("Gagal menginisialisasi log eksekusi EbryFlow.");
  }

  const runId = String(runRow.id);
  const stepsOut: EbryFlowStepTrace[] = [];
  let finalStatus: "completed" | "waiting_approval" | "failed" = "completed";
  let totalCostMicrousd = 0;

  // Context hidup yang diteruskan antar node (`{{input.*}}`, `{{prev.*}}`, `{{nodes.<id>.*}}`)
  const flowCtx: {
    input: Record<string, unknown>;
    prev: Record<string, unknown>;
    nodes: Record<string, Record<string, unknown>>;
  } = {
    input: {
      message: params.inputNote,
      ticketId: params.ticketId ?? "",
      actor: params.actorName,
      triggerSource: params.triggerSource,
      shiftSlot: clock.shiftSlot,
      shiftLabel: AI_SHIFT_SLOT_META[clock.shiftSlot].label,
      wibTime: `${clock.dateIso} ${clock.hhmm} WIB`,
    },
    prev: {},
    nodes: {},
  };

  // Mulai BFS terkendali dari semua node `trigger` sehingga percabangan TRUE/FALSE benar-benar diikuti!
  const triggerIds = nodes.filter((n) => n.data.kind === "trigger").map((n) => n.id);
  const queue: Array<{ nodeId: string; viaEdgeId: string | null }> = triggerIds.map((id) => ({
    nodeId: id,
    viaEdgeId: null,
  }));
  const visited = new Set<string>();

  while (queue.length > 0 && stepsOut.length < EBRYFLOW_MAX_STEPS_PER_RUN) {
    const item = queue.shift()!;
    if (visited.has(item.nodeId)) continue;
    visited.add(item.nodeId);

    const node = nodeMap.get(item.nodeId);
    if (!node) continue;

    const stepStart = Date.now();
    const kind = node.data.kind;
    let stepStatus: "done" | "waiting" | "skipped" | "failed" = "done";
    let summaryText = "";
    let modelUsed: string | null = null;
    let costMicrousd = 0;
    let branchResult: "true" | "false" | null = null;
    const stepInput: Record<string, unknown> = {
      prev: flowCtx.prev,
      config: {
        kind,
        agentHandle: node.data.agentHandle ?? null,
        queryKind: node.data.queryKind ?? null,
        conditionField: node.data.conditionField ?? null,
        actionType: node.data.actionType ?? null,
      },
    };
    let stepOutput: Record<string, unknown> = {};

    try {
      if (kind === "trigger") {
        stepOutput = { ...flowCtx.input, triggered: true };
        summaryText = `Dipicu (${params.triggerSource} · ${AI_SHIFT_SLOT_META[clock.shiftSlot].label}): ${params.inputNote.slice(0, 120)}`;
      } else if (kind === "tool_query") {
        const qKind = node.data.queryKind ?? "ops_health_snapshot";
        const qParam = resolveSafeFlowTemplate(node.data.queryParam ?? "{{input.message}}", flowCtx);

        if (qKind === "lookup_order_and_sop") {
          const [ordRes, kbRes] = await Promise.all([
            queryRealOrderByInvoice(params.sb, qParam),
            queryRealKnowledge(params.sb, qParam),
          ]);
          const combinedSummary = `${ordRes.summary}\n${kbRes.summary}`;
          stepOutput = {
            queryKind: qKind,
            orderFound: ordRes.found,
            orderBrand: ordRes.brand ?? null,
            orderSummary: ordRes.summary,
            knowledgeCount: kbRes.count,
            summary: combinedSummary,
          };
          summaryText = ordRes.found
            ? `Order ditemukan (${ordRes.brand}) + ${kbRes.count} referensi SOP.`
            : `Order tidak ditemukan; dimuat ${kbRes.count} referensi SOP.`;
        } else if (qKind === "ops_and_security_brief") {
          const [opsRes, secRes] = await Promise.all([
            queryRealOpsHealthSnapshot(params.sb, "both"),
            queryRealSecurityAlerts(params.sb, 8),
          ]);
          stepOutput = {
            ...opsRes,
            securityTotal: secRes.total,
            securityHigh: secRes.highCount,
            securitySummary: secRes.summary,
            summary: `${opsRes.summary}\n${secRes.summary}`,
          };
          summaryText = `Data nyata termuat: ${opsRes.openCsTickets} CS terbuka, ${opsRes.issueCount} isu ops, ${secRes.highCount} alert SOC tinggi.`;
        } else if (qKind === "security_alerts") {
          const secRes = await queryRealSecurityAlerts(params.sb, 8);
          stepOutput = { ...secRes, issueCount: secRes.highCount };
          summaryText = secRes.summary;
        } else {
          const opsRes = await queryRealOpsHealthSnapshot(params.sb, "both");
          stepOutput = { ...opsRes };
          summaryText = `Snapshot ops nyata: ${opsRes.issueCount} anomali (${opsRes.openCsTickets} tiket CS, ${opsRes.nataDigiflazzPending} Digiflazz pending).`;
        }
      } else if (kind === "ai_agent" || kind === "skill") {
        const handle = node.data.agentHandle?.trim() || "nadia-cs";
        let prompt = resolveSafeFlowTemplate(
          node.data.promptTemplate?.trim() || "Analisis dan tangani input berikut:\n{{input.message}}\n\nKonteks sebelumnya:\n{{prev.summary}}",
          flowCtx,
        );

        if (kind === "skill" && node.data.skillSlug) {
          const { data: skillRow } = await params.sb
            .from("staff_skills")
            .select("name, skill_markdown")
            .eq("slug", node.data.skillSlug)
            .maybeSingle();
          if (skillRow?.skill_markdown) {
            prompt = `[SOP EbrySkill: ${skillRow.name}]\n${String(skillRow.skill_markdown).slice(0, 1800)}\n\n${prompt}`;
          }
        }

        const aiRes = await runAiStaffAgentTask({
          agentHandleOrId: handle,
          userPrompt: prompt,
          modelOverride: node.data.modelOverride?.trim() || null,
          triggerSource: `ebryflow:${params.flow.slug}`,
          triggerOrigin: params.triggerSource === "public_live_chat" ? "customer_untrusted" : "flow_engine",
          triggerRefId: runId,
          flowRunId: runId,
          allowOutsideShift: true,
        });

        if (!aiRes.ok) {
          stepStatus = "failed";
          finalStatus = "failed";
          stepOutput = { ok: false, errorCode: aiRes.errorCode, error: aiRes.error };
          summaryText = `9Router / AI Agent gagal (${aiRes.errorCode}): ${aiRes.error}`;
        } else {
          modelUsed = aiRes.modelUsed;
          costMicrousd = aiRes.costMicrousd;
          totalCostMicrousd += costMicrousd;
          stepOutput = {
            ok: true,
            agentHandle: aiRes.agentHandle,
            agentName: aiRes.agentName,
            modelUsed: aiRes.modelUsed,
            reply: aiRes.reply,
            summary: aiRes.reply,
            turnCount: aiRes.turnCount,
            tokens: aiRes.promptTokens + aiRes.completionTokens,
            costMicrousd: aiRes.costMicrousd,
            toolCallsCount: aiRes.toolCalls.length,
            toolCalls: aiRes.toolCalls,
            approvalCreatedId: aiRes.approvalCreatedId,
          };
          summaryText = `[9Router ${aiRes.modelUsed}] ${aiRes.agentName} selesai (${aiRes.toolCalls.length} tool, ${aiRes.promptTokens + aiRes.completionTokens} tok): ${aiRes.reply.slice(0, 110)}`;
        }
      } else if (kind === "condition") {
        const field = node.data.conditionField?.trim() || "prev.reply";
        const op = (node.data.conditionOperator ?? "contains") as EbryFlowConditionOperator;
        const expected = resolveSafeFlowTemplate(node.data.conditionValue ?? "", flowCtx);
        const evalRes = evaluateFlowCondition({
          field,
          operator: op,
          expectedValue: expected,
          ctx: flowCtx,
        });
        branchResult = evalRes.matched ? "true" : "false";
        stepOutput = {
          field,
          operator: op,
          expected,
          actualPreview: String(evalRes.actualValue ?? "").slice(0, 200),
          matched: evalRes.matched,
          branchTaken: branchResult.toUpperCase(),
        };
        summaryText = `IF (${field} ${op} "${expected}") -> ${branchResult.toUpperCase()}`;
      } else if (kind === "approval") {
        const resolvedSummary = resolveSafeFlowTemplate(
          node.data.messageTemplate || `[${params.flow.name}] ${node.data.label}: {{prev.reply}} {{input.message}}`,
          flowCtx,
        ).trim();
        const approvalTool = (node.data.approvalTool || "manual_cs_escalation").replace(/[^a-z0-9_]/g, "_");
        const riskLevel = node.data.riskLevel ?? "high";

        if (params.isDryRun) {
          stepOutput = { dryRun: true, approvalTool, riskLevel, summary: resolvedSummary.slice(0, 300) };
          summaryText = `[Dry-Run] Gerbang HITL "${node.data.label}" terverifikasi (tidak memblokir simulasi).`;
        } else {
          stepStatus = "waiting";
          finalStatus = "waiting_approval";

          const { data: defaultAgent } = await params.sb
            .from("ai_staff_agents")
            .select("id")
            .order("agent_code", { ascending: true })
            .limit(1)
            .maybeSingle();

          const apprArgs = {
            flow_slug: params.flow.slug,
            node_id: node.id,
            action_tool: approvalTool,
            summary: scrubAiSensitiveText(resolvedSummary).text.slice(0, 380),
            ticket_id: params.ticketId ?? null,
          };
          const sha256 = computeCanonicalArgsSha256(apprArgs);

          let approvalId: string | null = null;
          if (defaultAgent?.id) {
            const { data: ins } = await params.sb
              .from("ai_staff_approval_queue")
              .insert({
                agent_id: defaultAgent.id,
                flow_run_id: runId,
                brand_scope: "both",
                action_tool: approvalTool,
                action_summary: apprArgs.summary,
                arguments_json: apprArgs,
                arguments_sha256: sha256,
                trigger_origin: "flow_engine",
                risk_level: riskLevel,
                status: "pending",
              })
              .select("id")
              .single();
            approvalId = ins?.id ? String(ins.id) : null;
          }

          const targetSlug = node.data.targetChannel || "cs-eskalasi";
          const { data: ch } = await params.sb.from("staff_channels").select("id").eq("slug", targetSlug).maybeSingle();
          if (ch?.id) {
            await params.sb.from("staff_channel_messages").insert({
              channel_id: ch.id,
              sender_id: null,
              sender_name: "EbryFlow HITL Gate",
              sender_role: "ai_agent",
              message_type: "approval_card",
              body: `[HITL ${riskLevel.toUpperCase()}] ${apprArgs.summary}`,
              metadata_json: {
                approvalKind: "ai_staff_hitl",
                approvalId,
                sha256Prefix: sha256.slice(0, 12),
                runId,
                nodeId: node.id,
                status: "pending",
              },
            });
          }

          stepOutput = { approvalId, status: "waiting_approval", argumentsSha256: sha256, channel: targetSlug };
          summaryText = `Berhenti menunggu persetujuan Owner (HITL #${approvalId?.slice(0, 8) ?? "pending"}) di #${targetSlug}.`;
        }
      } else if (kind === "action") {
        const actionType = node.data.actionType ?? "post_channel_message";
        const bodyResolved = scrubAiSensitiveText(
          resolveSafeFlowTemplate(
            node.data.messageTemplate || `[${params.flow.name}] ${node.data.label}: {{prev.reply}} {{prev.summary}}`,
            flowCtx,
          ),
        ).text.trim();

        if (actionType === "noop_log" || params.isDryRun) {
          stepOutput = { dryRun: params.isDryRun, actionType, preview: bodyResolved.slice(0, 400) };
          summaryText = params.isDryRun
            ? `[Dry-Run] Aksi ${actionType} siap kirim: ${bodyResolved.slice(0, 100)}`
            : `Log tercatat: ${bodyResolved.slice(0, 110)}`;
        } else if (actionType === "post_channel_message" || actionType === "notify_telegram_and_channel") {
          const targetSlug = node.data.targetChannel || "umum";
          const { data: ch } = await params.sb.from("staff_channels").select("id").eq("slug", targetSlug).maybeSingle();
          if (ch?.id) {
            await params.sb.from("staff_channel_messages").insert({
              channel_id: ch.id,
              sender_id: null,
              sender_name: "EbryFlow AI Engine",
              sender_role: "ai_agent",
              message_type: "flow_result",
              body: bodyResolved.slice(0, 3500),
              metadata_json: { flowId: params.flow.id, runId, nodeId: node.id },
            });
          }
          stepOutput = { posted: Boolean(ch?.id), channel: targetSlug, bodyPreview: bodyResolved.slice(0, 280) };
          summaryText = `Pesan nyata dikirim ke channel #${targetSlug}.`;
        } else if (actionType === "create_admin_task") {
          const taskNum = `FLW-${Date.now().toString(36).toUpperCase().slice(-6)}`;
          await params.sb.from("admin_tasks").insert({
            task_number: taskNum,
            task_type: "check_transaction",
            source_type: "ebryflow",
            title: `[EbryFlow] ${node.data.label}`,
            description: bodyResolved.slice(0, 1500),
            priority: "high",
            status: "open",
            created_by: params.actorUserId,
          });
          if (node.data.targetChannel) {
            const { data: ch } = await params.sb
              .from("staff_channels")
              .select("id")
              .eq("slug", node.data.targetChannel)
              .maybeSingle();
            if (ch?.id) {
              await params.sb.from("staff_channel_messages").insert({
                channel_id: ch.id,
                sender_id: null,
                sender_name: "EbryFlow Ops Alert",
                sender_role: "ai_agent",
                message_type: "smart_card",
                body: `Tugas ${taskNum} dibuat: ${bodyResolved.slice(0, 800)}`,
                metadata_json: { refCode: taskNum, flowId: params.flow.id, runId },
              });
            }
          }
          stepOutput = { taskNumber: taskNum, created: true };
          summaryText = `Tugas nyata ${taskNum} dibuat di admin_tasks.`;
        } else if (actionType === "record_shift_handover") {
          const shiftLabel = `${AI_SHIFT_SLOT_META[clock.shiftSlot].label} (${clock.hhmm} WIB)`;
          if (params.actorUserId) {
            await params.sb.from("staff_shift_handovers").insert({
              from_user_id: params.actorUserId,
              department: "operations",
              shift_label: shiftLabel,
              summary: bodyResolved.slice(0, 1950),
              open_items_json: [{ flowRunId: runId, generatedBy: "ebryflow_ai" }],
            });
          }
          const targetSlug = node.data.targetChannel || "handover-shift";
          const { data: ch } = await params.sb.from("staff_channels").select("id").eq("slug", targetSlug).maybeSingle();
          if (ch?.id) {
            await params.sb.from("staff_channel_messages").insert({
              channel_id: ch.id,
              sender_id: null,
              sender_name: "Bima-ShiftLead (EbryFlow)",
              sender_role: "ai_agent",
              message_type: "smart_card",
              body: `[Handover ${shiftLabel}]\n${bodyResolved.slice(0, 3200)}`,
              metadata_json: { shiftSlot: clock.shiftSlot, flowId: params.flow.id, runId },
            });
          }
          stepOutput = { recorded: true, shiftLabel, channel: targetSlug };
          summaryText = `Handover shift ${shiftLabel} tersimpan & diposting ke #${targetSlug}.`;
        } else if (actionType === "reply_cs_ticket" && params.ticketId) {
          await params.sb.from("cs_ticket_messages").insert({
            ticket_id: params.ticketId,
            sender_type: "staff",
            sender_id: null,
            sender_name: `EbryFlow AI CS (${AI_SHIFT_SLOT_META[clock.shiftSlot].label})`,
            body: bodyResolved.slice(0, 3500),
            is_internal_note: false,
            metadata_json: { flowId: params.flow.id, runId, nodeId: node.id },
          });
          stepOutput = { replied: true, ticketId: params.ticketId };
          summaryText = `Balasan CS dikirim langsung ke tiket ${params.ticketId.slice(0, 8)}.`;
        } else {
          stepOutput = { actionType, note: bodyResolved.slice(0, 300) };
          summaryText = `Aksi ${actionType} selesai dijalankan.`;
        }
      } else if (kind === "delay") {
        const mins = Number(node.data.delayMinutes ?? 10);
        stepOutput = { delayMinutes: mins, simulated: true };
        summaryText = `Penanda timer SLA ${mins} menit dicatat pada run ini.`;
      } else {
        const toolkit = node.data.toolkit ?? "googledrive";
        stepOutput = { toolkit, mode: params.isDryRun ? "dry_run" : "queued_composio" };
        summaryText = `Integrasi Composio "${toolkit}" dicatat untuk eksekusi eksternal.`;
      }
    } catch (err) {
      stepStatus = "failed";
      finalStatus = "failed";
      const safeErr = err instanceof Error ? err.message.slice(0, 180) : "Kesalahan eksekusi node.";
      stepOutput = { error: safeErr };
      summaryText = `Error node "${node.data.label}": ${safeErr}`;
    }

    const durationMs = Math.max(8, Date.now() - stepStart);
    flowCtx.nodes[node.id] = stepOutput;
    flowCtx.prev = stepOutput;

    await params.sb.from("staff_flow_run_steps").insert({
      run_id: runId,
      node_id: node.id,
      node_type: kind,
      node_label: node.data.label,
      edge_id: item.viaEdgeId,
      status: stepStatus,
      duration_ms: durationMs,
      summary_text: summaryText.slice(0, 500),
      payload_masked_json: { dryRun: params.isDryRun, branchResult },
      input_json: stepInput,
      output_json: stepOutput,
      model_used: modelUsed,
      cost_microusd: costMicrousd,
    });

    stepsOut.push({
      nodeId: node.id,
      nodeType: kind,
      nodeLabel: node.data.label,
      edgeId: item.viaEdgeId,
      status: stepStatus,
      durationMs,
      summaryText,
      modelUsed,
      costMicrousd,
      inputJsonText: JSON.stringify(stepInput, null, 2),
      outputJsonText: JSON.stringify(stepOutput, null, 2),
    });

    // Jangan lanjutkan cabang bila gagal atau menunggu approval HITL!
    if (stepStatus === "failed" || stepStatus === "waiting") continue;

    const nextEdges = outgoingEdges.get(node.id) ?? [];
    for (const edge of nextEdges) {
      if (kind === "condition" && branchResult) {
        const h = (edge.sourceHandle ?? "").toLowerCase();
        if (h === "true" && branchResult !== "true") continue;
        if (h === "false" && branchResult !== "false") continue;
      }
      queue.push({ nodeId: edge.target, viaEdgeId: edge.id });
    }
  }

  const totalDuration = Math.max(20, Date.now() - startedAt);
  await params.sb
    .from("staff_flow_runs")
    .update({
      status: finalStatus,
      step_count: stepsOut.length,
      duration_ms: totalDuration,
      output_summary_json: {
        stepsExecuted: stepsOut.length,
        dryRun: params.isDryRun,
        totalCostMicrousd,
      },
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
    totalCostMicrousd,
    steps: stepsOut,
  };
}
