import "@xyflow/react/dist/style.css";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addEdge,
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Database,
  GitBranch,
  Loader2,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Users,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import {
  getStaffFlowRunSteps,
  listStaffFlowsWorkspace,
  reassignStaffWork,
  saveStaffFlowGraph,
  triggerStaffFlowRun,
} from "@/lib/staff/staff-comms-flow.functions";
import {
  AI_SHIFT_SLOT_META,
  STAFF_AVAILABILITY_META,
  STAFF_DEPARTMENT_LABELS,
  validateEbryFlowDag,
  type AiShiftSlot,
  type EbryFlowConditionOperator,
  type EbryFlowEdgeDTO,
  type EbryFlowNodeDTO,
  type EbryFlowNodeKind,
  type StaffAvailability,
  type StaffDepartment,
} from "@/lib/staff/staff.shared";
import { cn } from "@/lib/utils";

type FlowStepState = {
  node_id: string;
  node_type: string;
  node_label: string;
  edge_id: string | null;
  status: string;
  duration_ms: number;
  summary_text: string;
  model_used?: string | null;
  cost_microusd?: number;
  input_json_text?: string;
  output_json_text?: string;
  input_json?: Record<string, unknown>;
  output_json?: Record<string, unknown>;
};

type PalettePreset = {
  group: "Trigger" | "AI Agent (9Router)" | "Data Ebrystore" | "Logic" | "HITL & Action";
  label: string;
  subtitle: string;
  data: EbryFlowNodeDTO["data"];
};

const NODE_PALETTE: PalettePreset[] = [
  {
    group: "Trigger",
    label: "Live Chat / Tiket CS",
    subtitle: "Event pelanggan /bantuan",
    data: { kind: "trigger", label: "Live Chat / Tiket CS Masuk", subtitle: "Event web & CS Inbox", triggerEvent: "live_chat_message" },
  },
  {
    group: "Trigger",
    label: "Jadwal Shift 24/7",
    subtitle: "Pagi / Siang / Malam WIB",
    data: { kind: "trigger", label: "Jadwal Shift WIB (07/15/23)", subtitle: "Auto trigger shift", triggerEvent: "shift_schedule" },
  },
  {
    group: "AI Agent (9Router)",
    label: "AI Agent (9Router)",
    subtitle: "LLM + Tools bisnis nyata",
    data: {
      kind: "ai_agent",
      label: "Nadia-CS (9Router Agent)",
      subtitle: "Tool calling & guardrail",
      agentHandle: "nadia-cs",
      promptTemplate: "Tangani input berikut berdasarkan data nyata:\n{{input.message}}\n\nKonteks DB:\n{{prev.summary}}",
    },
  },
  {
    group: "AI Agent (9Router)",
    label: "EbrySkill + 9Router",
    subtitle: "Jalankan SOP SKILL.md",
    data: {
      kind: "skill",
      label: "Jalankan EbrySkill",
      subtitle: "SOP + 9Router nyata",
      agentHandle: "nadia-cs",
      skillSlug: "skill-cs-refund-triage",
      promptTemplate: "{{input.message}}",
    },
  },
  {
    group: "Data Ebrystore",
    label: "Cek Order & SOP DB",
    subtitle: "orders + nata_orders + SOP",
    data: {
      kind: "tool_query",
      label: "Cek Order & SOP DB",
      subtitle: "Query nyata Supabase",
      queryKind: "lookup_order_and_sop",
      queryParam: "{{input.message}}",
    },
  },
  {
    group: "Data Ebrystore",
    label: "Snapshot Ops Live",
    subtitle: "Digiflazz, QRIS, CS & Stok",
    data: {
      kind: "tool_query",
      label: "Snapshot Ops Ebrystore & Nata",
      subtitle: "Digiflazz, QRIS & CS",
      queryKind: "ops_health_snapshot",
    },
  },
  {
    group: "Data Ebrystore",
    label: "Event Keamanan SOC",
    subtitle: "Log anomali 8 jam",
    data: {
      kind: "tool_query",
      label: "Cek Alert SOC 8 Jam",
      subtitle: "security_events nyata",
      queryKind: "security_alerts",
    },
  },
  {
    group: "Logic",
    label: "IF Condition (T / F)",
    subtitle: "Percabangan True/False nyata",
    data: {
      kind: "condition",
      label: "IF Kondisi Terpenuhi?",
      subtitle: "True (atas) / False (bawah)",
      conditionField: "prev.reply",
      conditionOperator: "contains",
      conditionValue: "ESCALATE",
    },
  },
  {
    group: "HITL & Action",
    label: "Approval Owner HITL",
    subtitle: "Wajib SHA-256 & Setuju",
    data: {
      kind: "approval",
      label: "Approval Owner (HITL)",
      subtitle: "Dual-Control ber-SHA-256",
      targetChannel: "cs-eskalasi",
      approvalTool: "manual_cs_escalation",
      riskLevel: "high",
    },
  },
  {
    group: "HITL & Action",
    label: "Post Channel Tim",
    subtitle: "#umum / #cs-eskalasi",
    data: {
      kind: "action",
      label: "Kirim ke Channel Tim",
      subtitle: "Real-time staff chat",
      actionType: "post_channel_message",
      targetChannel: "umum",
      messageTemplate: "{{prev.reply}}",
    },
  },
  {
    group: "HITL & Action",
    label: "Buat Tugas Admin",
    subtitle: "Insert ke admin_tasks",
    data: {
      kind: "action",
      label: "Buat Tugas Operasional",
      subtitle: "Papan Tugas Tim",
      actionType: "create_admin_task",
      targetChannel: "cs-eskalasi",
      messageTemplate: "{{prev.reply}}",
    },
  },
  {
    group: "HITL & Action",
    label: "Catat Handover Shift",
    subtitle: "Simpan + #handover-shift",
    data: {
      kind: "action",
      label: "Simpan Handover Shift",
      subtitle: "staff_shift_handovers",
      actionType: "record_shift_handover",
      targetChannel: "handover-shift",
      messageTemplate: "{{prev.reply}}",
    },
  },
];

const NODE_KIND_STYLE: Record<
  EbryFlowNodeKind,
  { iconBg: string; border: string; label: string; icon: typeof Play }
> = {
  trigger: {
    iconBg: "bg-[#C6F432] text-[#08090A]",
    border: "border-[#3B6300]/55 dark:border-[#C6F432]/65",
    label: "TRIGGER",
    icon: Play,
  },
  ai_agent: {
    iconBg: "bg-[#0A0A0B] text-[#C6F432] dark:bg-[#C6F432] dark:text-[#08090A]",
    border: "border-[#3B6300]/50 dark:border-[#C6F432]/50",
    label: "AI AGENT · 9ROUTER",
    icon: Bot,
  },
  tool_query: {
    iconBg: "bg-emerald-600 text-white",
    border: "border-emerald-600/45",
    label: "EBRYSTORE DB",
    icon: Database,
  },
  skill: {
    iconBg: "bg-teal-600 text-white",
    border: "border-teal-600/45",
    label: "EBRYSKILL · 9ROUTER",
    icon: Bot,
  },
  condition: {
    iconBg: "bg-amber-500 text-[#08090A]",
    border: "border-amber-500/55",
    label: "IF / BRANCH",
    icon: GitBranch,
  },
  delay: {
    iconBg: "bg-zinc-700 text-white",
    border: "border-zinc-500/45",
    label: "TIMER SLA",
    icon: Clock,
  },
  approval: {
    iconBg: "bg-rose-600 text-white",
    border: "border-rose-500/55",
    label: "HITL APPROVAL",
    icon: ShieldCheck,
  },
  composio: {
    iconBg: "bg-teal-700 text-white",
    border: "border-teal-600/45",
    label: "COMPOSIO",
    icon: Plug,
  },
  action: {
    iconBg: "bg-zinc-900 text-white dark:bg-zinc-200 dark:text-zinc-950",
    border: "border-[var(--staff-border)]",
    label: "ACTION",
    icon: Activity,
  },
};

/** Node gaya n8n modern: ikon berwarna, badge status+ms, dual handle TRUE/FALSE pada IF, & sub-badge 9Router */
function EbryFlowCustomNode({ data, selected }: NodeProps) {
  const kind = (data.kind as EbryFlowNodeKind) || "action";
  const style = NODE_KIND_STYLE[kind] ?? NODE_KIND_STYLE.action;
  const Icon = style.icon;
  const liveStatus = data.liveStatus as string | undefined;
  const liveDuration = data.liveDurationMs as number | undefined;
  const liveModel = data.liveModelUsed as string | undefined;
  const isCondition = kind === "condition";
  const isAiAgent = kind === "ai_agent" || kind === "skill";

  return (
    <div
      className={cn(
        "relative min-w-[235px] max-w-[270px] rounded-2xl border-2 bg-[var(--staff-card)] p-3 shadow-sm transition-all",
        selected
          ? "border-[#0A0A0B] ring-4 ring-[#C6F432]/45 dark:border-[#C6F432]"
          : liveStatus === "done"
            ? "border-[#3B6300] ring-2 ring-[#C6F432]/40 dark:border-[#C6F432]"
            : liveStatus === "waiting"
              ? "border-amber-500 ring-2 ring-amber-500/35"
              : liveStatus === "failed"
                ? "border-rose-600 ring-2 ring-rose-500/35"
                : style.border,
      )}
    >
      {kind !== "trigger" ? (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-3 !border-2 !border-[var(--staff-card)] !bg-[#3B6300] dark:!bg-[#C6F432]"
        />
      ) : null}

      <div className="flex items-start gap-2.5">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", style.iconBg)}>
          <Icon className="size-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[var(--staff-ink-muted)]">
              {style.label}
            </span>
            {liveStatus ? (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-bold",
                  liveStatus === "done"
                    ? "bg-[#C6F432]/30 text-[#2E4D00] dark:text-[#C6F432]"
                    : liveStatus === "waiting"
                      ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                      : "bg-rose-500/20 text-rose-700 dark:text-rose-300",
                )}
              >
                <CheckCircle2 className="size-2.5" aria-hidden="true" />
                <span>{liveDuration ? `${liveDuration}ms` : liveStatus}</span>
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[12.5px] font-extrabold leading-snug text-[var(--staff-ink)]">
            {String(data.label ?? "Node")}
          </p>
          {data.subtitle ? (
            <p className="truncate text-[10.5px] text-[var(--staff-ink-muted)]">{String(data.subtitle)}</p>
          ) : null}
        </div>
      </div>

      {/* Sub-badge khas n8n AI Agent (9Router Model + Handle + Tools) */}
      {isAiAgent ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-[var(--staff-border)] pt-2 font-mono text-[9.5px]">
          <span className="rounded bg-[var(--staff-surface)] px-1.5 py-0.5 font-bold text-[#3B6300] dark:text-[#C6F432]">
            @{String(data.agentHandle || "nadia-cs")}
          </span>
          <span className="rounded bg-[var(--staff-surface)] px-1.5 py-0.5 text-[var(--staff-ink-muted)]">
            {liveModel || String(data.modelOverride || "9Router auto")}
          </span>
        </div>
      ) : null}

      {isCondition ? (
        <>
          <Handle
            id="true"
            type="source"
            position={Position.Right}
            style={{ top: "30%" }}
            className="!size-3 !border-2 !border-[var(--staff-card)] !bg-emerald-600"
          />
          <span className="pointer-events-none absolute right-2.5 top-[22%] font-mono text-[9px] font-extrabold text-emerald-600 dark:text-emerald-400">
            T
          </span>
          <Handle
            id="false"
            type="source"
            position={Position.Right}
            style={{ top: "72%" }}
            className="!size-3 !border-2 !border-[var(--staff-card)] !bg-rose-600"
          />
          <span className="pointer-events-none absolute right-2.5 top-[64%] font-mono text-[9px] font-extrabold text-rose-600 dark:text-rose-400">
            F
          </span>
        </>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          className="!size-3 !border-2 !border-[var(--staff-card)] !bg-[#3B6300] dark:!bg-[#C6F432]"
        />
      )}
    </div>
  );
}

/** Custom SVG Edge dengan animasi paket cahaya real-time ala n8n + warna cabang True/False */
function EbryAnimatedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  data,
}: EdgeProps) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const isPulsing = Boolean(data?.pulsing);
  const label = typeof data?.label === "string" ? data.label : null;
  const strokeColor =
    sourceHandleId === "true"
      ? isPulsing
        ? "#16a34a"
        : "rgba(22,163,74,0.55)"
      : sourceHandleId === "false"
        ? isPulsing
          ? "#e11d48"
          : "rgba(225,29,72,0.55)"
        : isPulsing
          ? "#3B6300"
          : "rgba(120,126,138,0.45)";

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={cn(isPulsing && "ebryflow-edge-active")}
        style={{
          stroke: strokeColor,
          strokeWidth: isPulsing ? 2.6 : 1.8,
        }}
      />
      {isPulsing ? (
        <circle r="4.5" fill="#C6F432" stroke="#3B6300" strokeWidth="1.5">
          <animateMotion dur="1.1s" repeatCount="indefinite" path={edgePath} />
        </circle>
      ) : null}
      {label ? (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "none",
            }}
            className="rounded-full border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 py-0.5 text-[9.5px] font-bold text-[var(--staff-ink)] shadow-2xs"
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const NODE_TYPES = { ebryNode: EbryFlowCustomNode };
const EDGE_TYPES = { ebryEdge: EbryAnimatedEdge };

const TEST_PAYLOAD_PRESETS = [
  {
    label: "Tanya Saldo / Top-Up",
    text: "Kak, kalau top-up MLBB pakai saldo member di NataGamestore gagal, saldo balik otomatis gak?",
  },
  {
    label: "Minta Refund (Picu IF TRUE)",
    text: "Halo min, pesanan saya belum masuk sudah 30 menit, tolong refund manual dong, saya butuh eskalasi.",
  },
  {
    label: "Cek Ops & Digiflazz",
    text: "Jalankan pemeriksaan kesehatan antrean Digiflazz, QRIS 3045/3046, dan tiket CS sekarang.",
  },
];

export function StaffFlowCanvasWorkspace() {
  const queryClient = useQueryClient();
  const fetchWorkspace = useServerFn(listStaffFlowsWorkspace);
  const saveFlowFn = useServerFn(saveStaffFlowGraph);
  const runFlowFn = useServerFn(triggerStaffFlowRun);
  const fetchRunStepsFn = useServerFn(getStaffFlowRunSteps);
  const reassignFn = useServerFn(reassignStaffWork);

  const [canvasMode, setCanvasMode] = useState<"builder" | "living_org">("builder");
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"params" | "input" | "output" | "runs">("params");
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [simNote, setSimNote] = useState(TEST_PAYLOAD_PRESETS[0].text);
  const [activeRunSteps, setActiveRunSteps] = useState<FlowStepState[]>([]);
  const [isPulsingAll, setIsPulsingAll] = useState(false);

  // Quick create workflow state
  const [newFlowModal, setNewFlowModal] = useState(false);
  const [newFlowName, setNewFlowName] = useState("");

  // Living Org reassign state
  const [fromStaffId, setFromStaffId] = useState("");
  const [toStaffId, setToStaffId] = useState("");

  const { data, isPending } = useQuery({
    queryKey: ["staff-flows-workspace"],
    queryFn: () => fetchWorkspace(),
    staleTime: 15_000,
  });

  const flows = useMemo(
    () =>
      (data?.flows ?? []) as Array<{
        id: string;
        slug: string;
        name: string;
        description: string;
        category: string;
        status: string;
        run_count: number;
        nodes_json: EbryFlowNodeDTO[];
        edges_json: EbryFlowEdgeDTO[];
      }>,
    [data?.flows],
  );

  const aiAgents = useMemo(
    () =>
      ((data as any)?.aiAgents ?? []) as Array<{
        id: string;
        agent_code: string;
        handle: string;
        full_name: string;
        department: string;
        job_title: string;
        router_model_primary: string;
        availability_status: string;
        current_shift_slot: AiShiftSlot | null;
        is_active: boolean;
        kill_switched: boolean;
      }>,
    [data],
  );

  const routerStatus = (data as any)?.routerStatus as
    | { connected: boolean; latencyMs: number; models: string[]; endpointLabel: string }
    | undefined;
  const liveModels =
    routerStatus && routerStatus.models.length > 0 ? routerStatus.models : ["gpt-4.1-mini", "gemini-2.5-flash"];

  const activeFlow = useMemo(() => {
    if (selectedFlowId) return flows.find((f) => f.id === selectedFlowId) ?? flows[0] ?? null;
    // Prioritaskan workflow n8n AI nyata sebagai default
    return flows.find((f) => f.slug.startsWith("n8n-ai-")) ?? flows[0] ?? null;
  }, [flows, selectedFlowId]);

  // Sinkronkan graph saat flow berubah
  useEffect(() => {
    if (canvasMode !== "builder" || !activeFlow) return;
    const stepByNode = new Map(activeRunSteps.map((s) => [s.node_id, s]));
    const activeEdgeIds = new Set(activeRunSteps.map((s) => s.edge_id).filter(Boolean));

    setNodes(
      (activeFlow.nodes_json ?? []).map((n) => {
        const st = stepByNode.get(n.id);
        return {
          id: n.id,
          type: "ebryNode",
          position: n.position ?? { x: 40, y: 140 },
          data: {
            ...n.data,
            liveStatus: st?.status,
            liveDurationMs: st?.duration_ms,
            liveModelUsed: st?.model_used,
          },
        };
      }),
    );
    setEdges(
      (activeFlow.edges_json ?? []).map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
        type: "ebryEdge",
        data: {
          ...(e.data ?? {}),
          pulsing: isPulsingAll || activeEdgeIds.has(e.id),
        },
      })),
    );
  }, [activeFlow, activeRunSteps, canvasMode, isPulsingAll, setEdges, setNodes]);

  // Living Org Map (Human + AI Employees 24/7!)
  useEffect(() => {
    if (canvasMode !== "living_org") return;
    const humanStaff = (data?.livingOrgStaff ?? []) as Array<{
      user_id: string;
      employee_code: string;
      full_name: string;
      department: string;
      job_title: string;
      availability_status: string;
      openTickets: number;
      openTasks: number;
    }>;

    const orgNodes: Node[] = [
      {
        id: "inbound-hub",
        type: "ebryNode",
        position: { x: 30, y: 170 },
        data: {
          kind: "trigger",
          label: "Ebrystore & NataGamestore Live",
          subtitle: "Live Chat · QRIS 3045/3046 · Digiflazz",
          liveStatus: "live",
        },
      },
    ];
    const orgEdges: Edge[] = [];

    aiAgents.forEach((ag, idx) => {
      const nid = `ai-${ag.id}`;
      const isOnline = ag.availability_status === "online" && ag.is_active && !ag.kill_switched;
      const shiftTxt = ag.current_shift_slot ? AI_SHIFT_SLOT_META[ag.current_shift_slot].label : "Standby";
      orgNodes.push({
        id: nid,
        type: "ebryNode",
        position: { x: 350, y: 20 + idx * 125 },
        data: {
          kind: "ai_agent",
          label: ag.full_name,
          subtitle: `${shiftTxt} · ${ag.router_model_primary}`,
          agentHandle: ag.handle,
          liveStatus: ag.kill_switched ? "paused" : isOnline ? "done" : undefined,
        },
      });
      orgEdges.push({
        id: `org-ai-${ag.id}`,
        source: "inbound-hub",
        target: nid,
        type: "ebryEdge",
        data: { label: isOnline ? "24/7 AI Active" : "Standby", pulsing: isOnline },
      });
    });

    humanStaff.forEach((m, idx) => {
      const nid = `human-${m.user_id}`;
      const avail = (m.availability_status as StaffAvailability) || "offline";
      orgNodes.push({
        id: nid,
        type: "ebryNode",
        position: { x: 700, y: 40 + idx * 125 },
        data: {
          kind: "approval",
          label: `${m.full_name} (Human)`,
          subtitle: `${STAFF_DEPARTMENT_LABELS[m.department as StaffDepartment] ?? m.department} · ${m.openTickets} tiket · ${m.openTasks} tugas`,
          liveStatus: avail === "online" ? "done" : undefined,
        },
      });
      orgEdges.push({
        id: `org-human-${m.user_id}`,
        source: aiAgents[0] ? `ai-${aiAgents[0].id}` : "inbound-hub",
        target: nid,
        type: "ebryEdge",
        data: {
          label: `HITL · ${STAFF_AVAILABILITY_META[avail]?.label ?? avail}`,
          pulsing: avail === "online",
        },
      });
    });

    setNodes(orgNodes);
    setEdges(orgEdges);
  }, [aiAgents, canvasMode, data?.livingOrgStaff, setEdges, setNodes]);

  // Realtime replay subscription
  useEffect(() => {
    const ch = supabase
      .channel("staff-ebryflow-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "staff_flow_run_steps" },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [queryClient]);

  const onConnect = useCallback(
    (connection: Connection) => {
      const lbl =
        connection.sourceHandle === "true"
          ? "TRUE"
          : connection.sourceHandle === "false"
            ? "FALSE"
            : undefined;
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            type: "ebryEdge",
            data: { label: lbl, pulsing: false },
          },
          eds,
        ),
      );
    },
    [setEdges],
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const selectedNodeStep = useMemo(
    () => activeRunSteps.find((s) => s.node_id === selectedNodeId) ?? null,
    [activeRunSteps, selectedNodeId],
  );

  function updateSelectedNodeData(patch: Record<string, unknown>) {
    if (!selectedNodeId) return;
    setNodes((prev) =>
      prev.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, ...patch } } : n)),
    );
  }

  function deleteSelectedNode() {
    if (!selectedNodeId) return;
    setNodes((prev) => prev.filter((n) => n.id !== selectedNodeId));
    setEdges((prev) => prev.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
    toast.success("Node dihapus dari kanvas (klik Simpan Graph untuk menyimpan permanen).");
  }

  function addNodeFromPalette(preset: PalettePreset) {
    if (canvasMode !== "builder") setCanvasMode("builder");
    const newId = `n_${Date.now().toString(36).slice(-5)}`;
    const anchor = selectedNode ?? nodes[nodes.length - 1] ?? null;
    const pos = anchor ? { x: anchor.position.x + 290, y: anchor.position.y } : { x: 60, y: 150 };
    const created: Node = {
      id: newId,
      type: "ebryNode",
      position: pos,
      data: { ...preset.data },
    };
    setNodes((prev) => [...prev, created]);
    if (anchor && preset.data.kind !== "trigger") {
      const sourceHandle = anchor.data.kind === "condition" ? "true" : undefined;
      setEdges((prev) => [
        ...prev,
        {
          id: `e_${anchor.id}_${newId}`,
          source: anchor.id,
          target: newId,
          sourceHandle,
          type: "ebryEdge",
          data: { label: sourceHandle ? "TRUE" : undefined },
        },
      ]);
    }
    setSelectedNodeId(newId);
    setInspectorTab("params");
  }

  function autoLayoutGraph() {
    const cleanNodes = toDtoNodes(nodes);
    const cleanEdges = toDtoEdges(edges);
    const res = validateEbryFlowDag(cleanNodes, cleanEdges);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const order = res.topologicalOrder;
    setNodes((prev) =>
      prev.map((n) => {
        const idx = order.indexOf(n.id);
        const col = idx >= 0 ? idx : 0;
        const rowOffset = col % 2 === 0 ? 0 : 28;
        return {
          ...n,
          position: { x: 40 + col * 290, y: 140 + rowOffset },
        };
      }),
    );
    toast.success("Tata letak node dirapikan otomatis.");
  }

  function toDtoNodes(raw: Node[]): EbryFlowNodeDTO[] {
    return raw.map((n) => {
      const { liveStatus: _ls, liveDurationMs: _ld, liveModelUsed: _lm, ...cleanData } =
        (n.data ?? {}) as Record<string, unknown>;
      return {
        id: n.id,
        type: "ebryNode",
        position: n.position,
        data: cleanData as EbryFlowNodeDTO["data"],
      };
    });
  }

  function toDtoEdges(raw: Edge[]): EbryFlowEdgeDTO[] {
    return raw.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      type: "ebryEdge",
      data: { label: typeof e.data?.label === "string" ? e.data.label : undefined },
    }));
  }

  const saveMut = useMutation({
    mutationFn: () => {
      if (!activeFlow) throw new Error("Pilih workflow terlebih dahulu.");
      const dtoNodes = toDtoNodes(nodes);
      const dtoEdges = toDtoEdges(edges);
      const check = validateEbryFlowDag(dtoNodes, dtoEdges);
      if (!check.ok) throw new Error(check.error);
      return saveFlowFn({
        data: {
          flowId: activeFlow.id,
          name: activeFlow.name,
          description: activeFlow.description ?? "",
          category: activeFlow.category as any,
          status: activeFlow.status as any,
          nodes: dtoNodes,
          edges: dtoEdges,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Workflow EbryFlow tersimpan permanen.");
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Gagal menyimpan graph."),
  });

  const createNewFlowMut = useMutation({
    mutationFn: () =>
      saveFlowFn({
        data: {
          name: newFlowName.trim(),
          description: "Workflow AI Agent n8n kustom startup Ebrystore",
          category: "communication",
          status: "active",
          nodes: [
            {
              id: "trig_1",
              type: "ebryNode",
              position: { x: 40, y: 150 },
              data: { kind: "trigger", label: "Trigger Event Baru", subtitle: "Manual / Live Chat / Shift" },
            },
            {
              id: "ai_1",
              type: "ebryNode",
              position: { x: 340, y: 150 },
              data: {
                kind: "ai_agent",
                label: "Nadia-CS (9Router)",
                subtitle: "AI Agent + Tools",
                agentHandle: "nadia-cs",
                promptTemplate: "Tangani perintah berikut: {{input.message}}",
              },
            },
          ],
          edges: [{ id: "e_1_2", source: "trig_1", target: "ai_1", type: "ebryEdge" }],
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setNewFlowModal(false);
      setNewFlowName("");
      if (res.flow?.id) setSelectedFlowId(String(res.flow.id));
      toast.success("Workflow baru berhasil dibuat.");
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
    },
  });

  const runMut = useMutation({
    mutationFn: async (isDryRun: boolean) => {
      if (!activeFlow) throw new Error("Pilih workflow terlebih dahulu.");
      // Simpan perubahan graph yang sedang diedit sebelum run nyata agar selalu sinkron!
      if (data?.canManageFlows) {
        const dtoNodes = toDtoNodes(nodes);
        const dtoEdges = toDtoEdges(edges);
        const check = validateEbryFlowDag(dtoNodes, dtoEdges);
        if (check.ok) {
          await saveFlowFn({
            data: {
              flowId: activeFlow.id,
              name: activeFlow.name,
              description: activeFlow.description ?? "",
              category: activeFlow.category as any,
              status: activeFlow.status as any,
              nodes: dtoNodes,
              edges: dtoEdges,
            },
          });
        }
      }
      setIsPulsingAll(true);
      return runFlowFn({
        data: {
          flowId: activeFlow.id,
          isDryRun,
          inputNote: simNote.trim() || "Eksekusi langsung dari EbryFlow Studio",
        },
      });
    },
    onSuccess: (res, isDryRun) => {
      setIsPulsingAll(false);
      if (!res.ok) return toast.error(res.error);
      const mappedSteps: FlowStepState[] = (res.steps ?? []).map((s: any) => ({
        node_id: s.nodeId,
        node_type: s.nodeType,
        node_label: s.nodeLabel,
        edge_id: s.edgeId,
        status: s.status,
        duration_ms: s.durationMs,
        summary_text: s.summaryText,
        model_used: s.modelUsed ?? null,
        cost_microusd: s.costMicrousd ?? 0,
        input_json_text: s.inputJsonText ?? "{}",
        output_json_text: s.outputJsonText ?? "{}",
      }));
      setActiveRunSteps(mappedSteps);
      const lastAiOrExecuted = mappedSteps[mappedSteps.length - 1];
      if (lastAiOrExecuted) {
        setSelectedNodeId(lastAiOrExecuted.node_id);
        setInspectorTab("output");
      }
      toast.success(
        `${isDryRun ? "Dry-Run" : "Eksekusi Nyata"} selesai (${res.stepCount} node, ${res.durationMs} ms) · Status: ${res.status}`,
      );
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
    },
    onError: (err) => {
      setIsPulsingAll(false);
      toast.error(err instanceof Error ? err.message : "Eksekusi workflow gagal.");
    },
  });

  async function replayHistoricalRun(runId: string) {
    const res = await fetchRunStepsFn({ data: { runId } });
    const steps = (res.steps ?? []) as FlowStepState[];
    setActiveRunSteps(steps);
    if (steps[0]) {
      setSelectedNodeId(steps[steps.length - 1].node_id);
      setInspectorTab("output");
    }
    toast.success(`Memuat ${steps.length} step eksekusi beserta Input/Output JSON.`);
  }

  const reassignMut = useMutation({
    mutationFn: () => reassignFn({ data: { fromUserId: fromStaffId, toUserId: toStaffId } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Dialihkan ${res.movedTickets} tiket CS & ${res.movedTasks} tugas.`);
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
    },
  });

  if (isPending || !data) {
    return (
      <div className="staff-card grid h-[540px] place-items-center text-xs text-[var(--staff-ink-muted)]">
        <span className="inline-flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" />
          Memuat EbryFlow Studio (n8n AI Engine)...
        </span>
      </div>
    );
  }

  const groups: PalettePreset["group"][] = [
    "Trigger",
    "AI Agent (9Router)",
    "Data Ebrystore",
    "Logic",
    "HITL & Action",
  ];

  return (
    <div className="space-y-3">
      {/* Top n8n Studio Toolbar (`role="toolbar"`) */}
      <div className="staff-card p-3.5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih workflow"
              value={activeFlow?.id ?? ""}
              onChange={(e) => {
                setSelectedFlowId(e.target.value);
                setActiveRunSteps([]);
                setSelectedNodeId(null);
              }}
              className="max-w-[320px] rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs font-bold text-[var(--staff-ink)]"
            >
              {flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.run_count}x run)
                </option>
              ))}
            </select>

            {data.canManageFlows ? (
              <button
                type="button"
                onClick={() => setNewFlowModal((v) => !v)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--staff-card)]"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Flow Baru</span>
              </button>
            ) : null}

            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                routerStatus?.connected
                  ? "border-[#3B6300]/30 bg-[#C6F432]/20 text-[#2E4D00] dark:text-[#C6F432]"
                  : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
              )}
            >
              <span className={cn("size-2 rounded-full", routerStatus?.connected ? "bg-[#3B6300] dark:bg-[#C6F432]" : "bg-amber-500")} />
              <span>{routerStatus?.connected ? `9Router Live · ${routerStatus.latencyMs}ms` : "9Router Offline"}</span>
            </span>
          </div>

          <div role="toolbar" aria-label="Toolbar EbryFlow Studio" className="flex flex-wrap items-center gap-1.5">
            <div role="group" aria-label="Mode kanvas" className="inline-flex rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-0.5">
              <button
                type="button"
                aria-pressed={canvasMode === "builder"}
                onClick={() => setCanvasMode("builder")}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors",
                  canvasMode === "builder" ? "bg-[var(--staff-card)] text-[var(--staff-ink)] shadow-2xs" : "text-[var(--staff-ink-muted)]",
                )}
              >
                n8n Flow Studio
              </button>
              <button
                type="button"
                aria-pressed={canvasMode === "living_org"}
                onClick={() => setCanvasMode("living_org")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors",
                  canvasMode === "living_org" ? "bg-[var(--staff-card)] text-[var(--staff-ink)] shadow-2xs" : "text-[var(--staff-ink-muted)]",
                )}
              >
                <Users className="size-3" aria-hidden="true" />
                <span>Living Org (Human + AI)</span>
              </button>
            </div>

            {canvasMode === "builder" ? (
              <>
                <span role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px border-l border-[var(--staff-border)]" />
                <button
                  type="button"
                  onClick={autoLayoutGraph}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-[11px] font-semibold"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Rapikan</span>
                </button>
                {data.canManageFlows ? (
                  <button
                    type="button"
                    onClick={() => saveMut.mutate()}
                    disabled={saveMut.isPending}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-1.5 text-[11px] font-bold"
                  >
                    <Save className="size-3.5" aria-hidden="true" />
                    <span>Simpan</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => runMut.mutate(true)}
                  disabled={runMut.isPending}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-card)] px-3 py-1.5 text-[11px] font-bold"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  <span>Dry-Run</span>
                </button>
                <button
                  type="button"
                  onClick={() => runMut.mutate(false)}
                  disabled={runMut.isPending}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#C6F432] px-3.5 py-1.5 text-[11px] font-extrabold text-[#08090A] hover:brightness-95 disabled:opacity-50"
                >
                  {runMut.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                  <span>Jalankan Nyata (9Router)</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Form Workflow Baru Inline */}
        {newFlowModal ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--staff-border)] pt-3">
            <input
              value={newFlowName}
              onChange={(e) => setNewFlowName(e.target.value)}
              placeholder="Nama workflow baru (mis. Auto-Triase Komplain Escrow Shift Malam)..."
              className="min-w-[260px] flex-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={createNewFlowMut.isPending || newFlowName.trim().length < 3}
              onClick={() => createNewFlowMut.mutate()}
              className="rounded-xl bg-[#C6F432] px-3.5 py-1.5 text-xs font-extrabold text-[#08090A]"
            >
              Buat Workflow
            </button>
          </div>
        ) : null}

        {/* Input Event / Test Payload Strip */}
        {canvasMode === "builder" ? (
          <div className="mt-3 flex flex-col gap-2 border-t border-[var(--staff-border)] pt-3 lg:flex-row lg:items-center">
            <span className="shrink-0 font-mono text-[10.5px] font-bold uppercase text-[var(--staff-ink-muted)]">
              {"{{input.message}}"}:
            </span>
            <input
              value={simNote}
              onChange={(e) => setSimNote(e.target.value)}
              className="flex-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-1.5 text-xs text-[var(--staff-ink)]"
              placeholder="Masukkan pesan pelanggan / nomor invoice NATA-... / instruksi ops untuk dijalankan..."
            />
            <div className="flex flex-wrap gap-1">
              {TEST_PAYLOAD_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setSimNote(p.text)}
                  className="rounded-lg border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2 py-1 text-[10.5px] font-semibold hover:border-[#3B6300]"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* 3-Pane n8n Studio Workspace */}
      {canvasMode === "builder" ? (
        <div className="grid gap-3 lg:grid-cols-12">
          {/* LEFT PANE: Node Library Palette */}
          <aside className="staff-card max-h-[610px] space-y-3 overflow-y-auto p-3 lg:col-span-2">
            <div>
              <h2 className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--staff-ink)]">
                Node Palette
              </h2>
              <p className="text-[10px] text-[var(--staff-ink-muted)]">Klik untuk tambah &amp; sambung node</p>
            </div>
            {groups.map((grp) => (
              <div key={grp} className="space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--staff-ink-muted)]">
                  {grp}
                </p>
                {NODE_PALETTE.filter((p) => p.group === grp).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => addNodeFromPalette(preset)}
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-2 text-left transition-colors hover:border-[#3B6300] dark:hover:border-[#C6F432]"
                  >
                    <p className="text-[11px] font-bold text-[var(--staff-ink)]">+ {preset.label}</p>
                    <p className="text-[9.5px] text-[var(--staff-ink-muted)]">{preset.subtitle}</p>
                  </button>
                ))}
              </div>
            ))}
          </aside>

          {/* CENTER PANE: Interactive n8n Dot-Grid Node Graph Canvas */}
          <div className="ebryflow-canvas staff-card relative h-[610px] overflow-hidden lg:col-span-6">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={(_evt, node) => {
                setSelectedNodeId(node.id);
              }}
              onPaneClick={() => setSelectedNodeId(null)}
              fitView
              deleteKeyCode={["Backspace", "Delete"]}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={18} size={1.25} />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable />
            </ReactFlow>
          </div>

          {/* RIGHT PANE: n8n Node Inspector + Real Input/Output JSON + Run Replay */}
          <aside className="staff-card flex max-h-[610px] flex-col overflow-hidden lg:col-span-4">
            <div
              role="tablist"
              aria-label="Inspector Node EbryFlow"
              className="staff-tabs-row flex items-center border-b border-[var(--staff-border)] px-2"
            >
              {(
                [
                  ["params", "Parameter"],
                  ["input", "Input JSON"],
                  ["output", "Output JSON"],
                  ["runs", `Run (${(data.runs ?? []).length})`],
                ] as const
              ).map(([tid, label]) => (
                <button
                  key={tid}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === tid}
                  onClick={() => setInspectorTab(tid)}
                  className="staff-tab-btn shrink-0 px-2.5 py-2.5 text-[11px] font-bold text-[var(--staff-ink-muted)] aria-selected:text-[var(--staff-ink)]"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
              {inspectorTab === "params" ? (
                !selectedNode ? (
                  <div className="space-y-2 py-8 text-center text-[var(--staff-ink-muted)]">
                    <p className="font-bold text-[var(--staff-ink)]">Pilih node di kanvas</p>
                    <p className="text-[11px]">
                      Klik node mana saja untuk mengedit model 9Router, prompt template, kondisi IF True/False, channel tujuan, atau melihat Input/Output JSON nyata.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--staff-border)] pb-2">
                      <div>
                        <span className="font-mono text-[10px] font-bold uppercase text-[#3B6300] dark:text-[#C6F432]">
                          {String(selectedNode.data.kind)} · #{selectedNode.id}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={deleteSelectedNode}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[10.5px] font-bold text-rose-700 dark:text-rose-300"
                      >
                        <Trash2 className="size-3" />
                        <span>Hapus</span>
                      </button>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold">Nama Node</span>
                      <input
                        value={String(selectedNode.data.label ?? "")}
                        onChange={(e) => updateSelectedNodeData({ label: e.target.value })}
                        className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold">Subjudul</span>
                      <input
                        value={String(selectedNode.data.subtitle ?? "")}
                        onChange={(e) => updateSelectedNodeData({ subtitle: e.target.value })}
                        className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                      />
                    </label>

                    {/* Konfigurasi Node AI Agent / Skill (9Router) */}
                    {selectedNode.data.kind === "ai_agent" || selectedNode.data.kind === "skill" ? (
                      <>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Karyawan AI (Handle)</span>
                          <select
                            value={String(selectedNode.data.agentHandle ?? "nadia-cs")}
                            onChange={(e) => updateSelectedNodeData({ agentHandle: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                          >
                            {aiAgents.length > 0 ? (
                              aiAgents.map((a) => (
                                <option key={a.id} value={a.handle}>
                                  {a.full_name} (@{a.handle})
                                </option>
                              ))
                            ) : (
                              <>
                                <option value="nadia-cs">Nadia-CS (@nadia-cs)</option>
                                <option value="raka-ops">Raka-Ops (@raka-ops)</option>
                                <option value="seno-sec">Seno-Sec (@seno-sec)</option>
                                <option value="bima-shiftlead">Bima-ShiftLead (@bima-shiftlead)</option>
                              </>
                            )}
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Override Model 9Router</span>
                          <select
                            value={String(selectedNode.data.modelOverride ?? "")}
                            onChange={(e) => updateSelectedNodeData({ modelOverride: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 font-mono text-xs"
                          >
                            <option value="">Ikuti model default agen</option>
                            {liveModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold">Prompt Template (Ekspresi n8n)</span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {["{{input.message}}", "{{prev.summary}}", "{{prev.reply}}"].map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() =>
                                  updateSelectedNodeData({
                                    promptTemplate: `${String(selectedNode.data.promptTemplate ?? "")} ${chip}`.trim(),
                                  })
                                }
                                className="rounded bg-[var(--staff-surface)] px-1.5 py-0.5 font-mono text-[10px] hover:bg-[#C6F432]/30"
                              >
                                +{chip}
                              </button>
                            ))}
                          </div>
                          <textarea
                            rows={5}
                            value={String(selectedNode.data.promptTemplate ?? "")}
                            onChange={(e) => updateSelectedNodeData({ promptTemplate: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-2.5 font-mono text-[11px]"
                          />
                        </div>
                      </>
                    ) : null}

                    {/* Konfigurasi Node Tool Query (Real Supabase DB) */}
                    {selectedNode.data.kind === "tool_query" ? (
                      <>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Jenis Query Database Nyata</span>
                          <select
                            value={String(selectedNode.data.queryKind ?? "ops_health_snapshot")}
                            onChange={(e) => updateSelectedNodeData({ queryKind: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                          >
                            <option value="lookup_order_and_sop">Cek Order (Ebrystore/Nata) + SOP</option>
                            <option value="ops_health_snapshot">Snapshot Ops (Digiflazz, QRIS, CS)</option>
                            <option value="ops_and_security_brief">Snapshot Ops + SOC (Handover)</option>
                            <option value="security_alerts">Event Keamanan SOC 8 Jam</option>
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Parameter Query</span>
                          <input
                            value={String(selectedNode.data.queryParam ?? "{{input.message}}")}
                            onChange={(e) => updateSelectedNodeData({ queryParam: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 font-mono text-xs"
                          />
                        </label>
                      </>
                    ) : null}

                    {/* Konfigurasi Node IF Condition */}
                    {selectedNode.data.kind === "condition" ? (
                      <>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Field JSON yang Dievaluasi</span>
                          <input
                            value={String(selectedNode.data.conditionField ?? "prev.reply")}
                            onChange={(e) => updateSelectedNodeData({ conditionField: e.target.value })}
                            placeholder="prev.reply atau prev.issueCount"
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 font-mono text-xs"
                          />
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold">Operator</span>
                            <select
                              value={String(selectedNode.data.conditionOperator ?? "contains")}
                              onChange={(e) =>
                                updateSelectedNodeData({
                                  conditionOperator: e.target.value as EbryFlowConditionOperator,
                                })
                              }
                              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2 py-1.5 text-xs"
                            >
                              <option value="contains">contains</option>
                              <option value="not_contains">not_contains</option>
                              <option value="equals">equals</option>
                              <option value="gt">&gt; (lebih besar)</option>
                              <option value="gte">&gt;=</option>
                              <option value="lt">&lt;</option>
                              <option value="truthy">truthy</option>
                              <option value="falsy">falsy</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold">Nilai Pembanding</span>
                            <input
                              value={String(selectedNode.data.conditionValue ?? "")}
                              onChange={(e) => updateSelectedNodeData({ conditionValue: e.target.value })}
                              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 font-mono text-xs"
                            />
                          </label>
                        </div>
                        <p className="rounded-lg bg-[var(--staff-surface)] p-2 text-[10.5px] text-[var(--staff-ink-muted)]">
                          Tarik kabel dari titik hijau <strong>T</strong> (atas) untuk cabang TRUE dan titik merah <strong>F</strong> (bawah) untuk cabang FALSE.
                        </p>
                      </>
                    ) : null}

                    {/* Konfigurasi Node Action / Approval */}
                    {selectedNode.data.kind === "action" || selectedNode.data.kind === "approval" ? (
                      <>
                        {selectedNode.data.kind === "action" ? (
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold">Jenis Aksi Nyata</span>
                            <select
                              value={String(selectedNode.data.actionType ?? "post_channel_message")}
                              onChange={(e) => updateSelectedNodeData({ actionType: e.target.value })}
                              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                            >
                              <option value="post_channel_message">Kirim Pesan Channel Tim</option>
                              <option value="create_admin_task">Buat Tugas di admin_tasks</option>
                              <option value="record_shift_handover">Simpan Handover Shift</option>
                              <option value="reply_cs_ticket">Balas Tiket CS</option>
                              <option value="noop_log">Catat Log Status Saja</option>
                            </select>
                          </label>
                        ) : (
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold">Tingkat Risiko HITL</span>
                            <select
                              value={String(selectedNode.data.riskLevel ?? "high")}
                              onChange={(e) => updateSelectedNodeData({ riskLevel: e.target.value })}
                              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                            >
                              <option value="medium">Medium</option>
                              <option value="high">High</option>
                              <option value="critical">Critical</option>
                            </select>
                          </label>
                        )}
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Channel Tujuan</span>
                          <select
                            value={String(selectedNode.data.targetChannel ?? "umum")}
                            onChange={(e) => updateSelectedNodeData({ targetChannel: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-xs"
                          >
                            <option value="umum">#umum</option>
                            <option value="cs-eskalasi">#cs-eskalasi</option>
                            <option value="handover-shift">#handover-shift</option>
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] font-semibold">Template Pesan / Deskripsi</span>
                          <textarea
                            rows={4}
                            value={String(selectedNode.data.messageTemplate ?? "{{prev.reply}}")}
                            onChange={(e) => updateSelectedNodeData({ messageTemplate: e.target.value })}
                            className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-2.5 font-mono text-[11px]"
                          />
                        </label>
                      </>
                    ) : null}
                  </div>
                )
              ) : null}

              {inspectorTab === "input" ? (
                selectedNodeStep ? (
                  <div className="space-y-2">
                    <p className="font-mono text-[11px] font-bold text-[var(--staff-ink)]">
                      Input Node: {selectedNodeStep.node_label}
                    </p>
                    <pre className="staff-surface overflow-auto rounded-xl p-3 font-mono text-[10.5px] leading-relaxed">
                      {selectedNodeStep.input_json_text ?? JSON.stringify(selectedNodeStep.input_json ?? {}, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <p className="py-8 text-center text-[11px] text-[var(--staff-ink-muted)]">
                    Jalankan workflow lalu klik salah satu node hijau/kuning untuk melihat Input JSON aktualnya.
                  </p>
                )
              ) : null}

              {inspectorTab === "output" ? (
                selectedNodeStep ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-mono text-[11px] font-bold text-[var(--staff-ink)]">
                        Output: {selectedNodeStep.node_label}
                      </span>
                      <span className="rounded-full bg-[#C6F432]/25 px-2 py-0.5 font-mono text-[10px] font-bold text-[#2E4D00] dark:text-[#C6F432]">
                        {selectedNodeStep.status} · {selectedNodeStep.duration_ms}ms
                      </span>
                    </div>
                    <p className="rounded-lg bg-[var(--staff-surface)] p-2 text-[11px] text-[var(--staff-ink)]">
                      {selectedNodeStep.summary_text}
                    </p>
                    <pre className="staff-surface overflow-auto rounded-xl p-3 font-mono text-[10.5px] leading-relaxed">
                      {selectedNodeStep.output_json_text ?? JSON.stringify(selectedNodeStep.output_json ?? {}, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <p className="py-8 text-center text-[11px] text-[var(--staff-ink-muted)]">
                    Belum ada Output JSON untuk node ini. Klik <strong>Jalankan Nyata (9Router)</strong> di toolbar atas.
                  </p>
                )
              ) : null}

              {inspectorTab === "runs" ? (
                <div className="space-y-2">
                  {((data.runs ?? []) as Array<any>).length === 0 ? (
                    <p className="py-8 text-center text-[11px] text-[var(--staff-ink-muted)]">Belum ada riwayat eksekusi.</p>
                  ) : (
                    ((data.runs ?? []) as Array<any>).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => void replayHistoricalRun(String(r.id))}
                        className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-2.5 text-left hover:border-[#3B6300]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-bold text-[var(--staff-ink)]">{String(r.flow_name)}</span>
                          <span className="font-mono text-[10px] font-bold uppercase text-[#3B6300] dark:text-[#C6F432]">
                            {String(r.status)}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-[var(--staff-ink-muted)]">
                          {r.step_count} step · {r.duration_ms}ms · {r.is_dry_run ? "Dry-Run" : "LIVE"} ·{" "}
                          {new Date(r.started_at).toLocaleTimeString("id-ID")}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : (
        /* LIVING ORG MAP: HUMAN + AI WORKFORCE 24/7 */
        <div className="grid gap-3 lg:grid-cols-12">
          <div className="ebryflow-canvas staff-card h-[540px] overflow-hidden lg:col-span-9">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              fitView
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={18} size={1.25} />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable />
            </ReactFlow>
          </div>
          <div className="staff-card space-y-3 p-4 lg:col-span-3">
            <h2 className="text-sm font-extrabold text-[var(--staff-ink)]">Alihkan Beban Kerja Tim</h2>
            <p className="text-[11px] text-[var(--staff-ink-muted)]">
              Pindahkan tiket CS &amp; tugas terbuka antar staf manusia saat ada shift handover atau overload.
            </p>
            <select
              value={fromStaffId}
              onChange={(e) => setFromStaffId(e.target.value)}
              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-2 text-xs"
            >
              <option value="">Dari staf...</option>
              {((data.livingOrgStaff ?? []) as Array<any>).map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {s.full_name} ({s.openTickets} tiket)
                </option>
              ))}
            </select>
            <select
              value={toStaffId}
              onChange={(e) => setToStaffId(e.target.value)}
              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-2 text-xs"
            >
              <option value="">Ke staf...</option>
              {((data.livingOrgStaff ?? []) as Array<any>).map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {s.full_name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={reassignMut.isPending || !fromStaffId || !toStaffId || fromStaffId === toStaffId}
              onClick={() => reassignMut.mutate()}
              className="w-full rounded-xl bg-[#C6F432] px-3 py-2 text-xs font-extrabold text-[#08090A] disabled:opacity-50"
            >
              Pindahkan Sekarang
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
