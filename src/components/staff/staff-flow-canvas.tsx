import "@xyflow/react/dist/style.css";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addEdge,
  Background,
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
  GitBranch,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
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
  STAFF_AVAILABILITY_META,
  STAFF_DEPARTMENT_LABELS,
  validateEbryFlowDag,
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
};

const NODE_KIND_STYLE: Record<
  EbryFlowNodeKind,
  { badge: string; border: string; icon: typeof Play }
> = {
  trigger: {
    badge: "bg-[#C6F432] text-[#08090A]",
    border: "border-[#3B6300]/50 dark:border-[#C6F432]/60",
    icon: Play,
  },
  skill: {
    badge: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
    border: "border-indigo-500/40",
    icon: Bot,
  },
  condition: {
    badge: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    border: "border-amber-500/40",
    icon: GitBranch,
  },
  delay: {
    badge: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
    border: "border-sky-500/40",
    icon: Clock,
  },
  approval: {
    badge: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    border: "border-rose-500/40",
    icon: ShieldCheck,
  },
  composio: {
    badge: "bg-teal-500/15 text-teal-800 dark:text-teal-300",
    border: "border-teal-500/40",
    icon: Plug,
  },
  action: {
    badge: "bg-foreground/10 text-foreground",
    border: "border-[var(--staff-border)]",
    icon: Activity,
  },
};

function EbryFlowCustomNode({ data }: NodeProps) {
  const kind = (data.kind as EbryFlowNodeKind) || "action";
  const style = NODE_KIND_STYLE[kind] ?? NODE_KIND_STYLE.action;
  const Icon = style.icon;
  const liveStatus = data.liveStatus as string | undefined;

  return (
    <div
      className={cn(
        "min-w-[215px] max-w-[250px] rounded-2xl border-2 bg-[var(--staff-card)] px-3.5 py-2.5 shadow-sm transition-all",
        liveStatus === "done"
          ? "border-[#3B6300] ring-2 ring-[#C6F432]/45 dark:border-[#C6F432]"
          : liveStatus === "waiting"
            ? "border-amber-500 ring-2 ring-amber-500/30"
            : liveStatus === "failed"
              ? "border-destructive ring-2 ring-destructive/30"
              : style.border,
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[#3B6300] dark:!bg-[#C6F432]" />
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em]",
            style.badge,
          )}
        >
          <Icon className="size-3" aria-hidden="true" />
          <span>{kind}</span>
        </span>
        {liveStatus ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#3B6300] dark:text-[#C6F432]">
            <CheckCircle2 className="size-3" aria-hidden="true" />
            <span>{liveStatus}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 text-[12.5px] font-bold leading-snug text-[var(--staff-ink)]">
        {String(data.label ?? "Node")}
      </p>
      {data.subtitle ? (
        <p className="mt-0.5 text-[10.5px] text-[var(--staff-ink-muted)]">
          {String(data.subtitle)}
        </p>
      ) : null}
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[#3B6300] dark:!bg-[#C6F432]" />
    </div>
  );
}

/** Custom SVG Edge dengan animasi partikel cahaya real-time ala n8n (`<animateMotion>`) */
function EbryAnimatedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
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

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={cn(isPulsing && "ebryflow-edge-active")}
        style={{
          stroke: isPulsing ? "#3B6300" : "rgba(120,126,138,0.45)",
          strokeWidth: isPulsing ? 2.5 : 1.75,
        }}
      />
      {isPulsing ? (
        <circle r="4.5" fill="#C6F432" stroke="#3B6300" strokeWidth="1.5">
          <animateMotion dur="1.15s" repeatCount="indefinite" path={edgePath} />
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
            className="rounded-full border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 py-0.5 text-[10px] font-semibold text-[var(--staff-ink-muted)] shadow-2xs"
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

export function StaffFlowCanvasWorkspace() {
  const queryClient = useQueryClient();
  const fetchWorkspace = useServerFn(listStaffFlowsWorkspace);
  const saveFlowFn = useServerFn(saveStaffFlowGraph);
  const runFlowFn = useServerFn(triggerStaffFlowRun);
  const fetchRunStepsFn = useServerFn(getStaffFlowRunSteps);
  const reassignFn = useServerFn(reassignStaffWork);

  const [canvasMode, setCanvasMode] = useState<"builder" | "living_org">("builder");
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [simNote, setSimNote] = useState("Simulasi tiket CS: Kak pembayaran QRIS belum masuk Rp250.000");
  const [activeRunSteps, setActiveRunSteps] = useState<FlowStepState[]>([]);
  const [isPulsingAll, setIsPulsingAll] = useState(false);

  // Living Org Live Re-assign state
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

  const activeFlow = useMemo(
    () => flows.find((f) => f.id === selectedFlowId) ?? flows[0] ?? null,
    [flows, selectedFlowId],
  );

  // Sinkronkan graph ketika activeFlow atau live steps berubah
  useEffect(() => {
    if (canvasMode !== "builder" || !activeFlow) return;
    const statusByNode = new Map(activeRunSteps.map((s) => [s.node_id, s.status]));
    const activeEdgeIds = new Set(activeRunSteps.map((s) => s.edge_id).filter(Boolean));

    setNodes(
      (activeFlow.nodes_json ?? []).map((n) => ({
        id: n.id,
        type: "ebryNode",
        position: n.position ?? { x: 40, y: 120 },
        data: { ...n.data, liveStatus: statusByNode.get(n.id) },
      })),
    );
    setEdges(
      (activeFlow.edges_json ?? []).map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: "ebryEdge",
        data: {
          ...(e.data ?? {}),
          pulsing: isPulsingAll || activeEdgeIds.has(e.id),
        },
      })),
    );
  }, [activeFlow, activeRunSteps, canvasMode, isPulsingAll, setEdges, setNodes]);

  // Living Org Map nodes (Bagan Organisasi Hidup Real-Time!)
  useEffect(() => {
    if (canvasMode !== "living_org") return;
    const staff = (data?.livingOrgStaff ?? []) as Array<{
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
        position: { x: 40, y: 140 },
        data: {
          kind: "trigger",
          label: "Inbound Ebrystore Live",
          subtitle: "WA OpenWA · Web Chat · Order Jasa",
          liveStatus: "live",
        },
      },
      ...staff.map((m, i) => ({
        id: `emp-${m.user_id}`,
        type: "ebryNode",
        position: { x: 370 + (i % 2) * 300, y: 30 + Math.floor(i / 2) * 145 },
        data: {
          kind: m.availability_status === "online" ? "action" : "delay",
          label: `${m.full_name} (${m.employee_code})`,
          subtitle: `${STAFF_DEPARTMENT_LABELS[m.department as StaffDepartment] ?? m.department} · ${m.openTickets} tiket · ${m.openTasks} tugas`,
          liveStatus:
            STAFF_AVAILABILITY_META[m.availability_status as StaffAvailability]?.label ??
            m.availability_status,
        },
      })),
    ];

    const orgEdges: Edge[] = staff.map((m) => ({
      id: `org-e-${m.user_id}`,
      source: "inbound-hub",
      target: `emp-${m.user_id}`,
      type: "ebryEdge",
      data: {
        label: m.availability_status === "online" ? "Aktif" : "Standby",
        pulsing: m.availability_status === "online",
      },
    }));

    setNodes(orgNodes);
    setEdges(orgEdges);
  }, [canvasMode, data?.livingOrgStaff, setEdges, setNodes]);

  // Supabase Realtime subscription untuk animasi eksekusi EbryFlow live across browsers!
  useEffect(() => {
    const channel = supabase
      .channel("staff-flow-live-updates")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "staff_flow_run_steps" },
        (payload) => {
          const step = payload.new as FlowStepState;
          setActiveRunSteps((prev) => [...prev.slice(-24), step]);
          setIsPulsingAll(true);
          window.setTimeout(() => setIsPulsingAll(false), 3200);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (canvasMode === "living_org") {
        // Drag kabel langsung dari Karyawan A ke Karyawan B -> Live Re-Assign!
        const src = connection.source?.replace(/^emp-/, "");
        const dst = connection.target?.replace(/^emp-/, "");
        if (src && dst && src !== "inbound-hub" && dst !== "inbound-hub" && src !== dst) {
          void reassignFn({ data: { fromUserId: src, toUserId: dst, kind: "both" } }).then((res) => {
            if (res.ok) {
              toast.success(
                `Estafet berhasil: ${res.movedTickets} tiket & ${res.movedTasks} tugas dipindahkan live.`,
              );
              void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
            } else {
              toast.error(res.error);
            }
          });
        }
        return;
      }

      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            id: `e-${connection.source}-${connection.target}-${Date.now().toString(36)}`,
            type: "ebryEdge",
            data: { pulsing: true },
          },
          eds,
        ),
      );
    },
    [canvasMode, queryClient, reassignFn, setEdges],
  );

  function addNewNode(kind: EbryFlowNodeKind) {
    const id = `n${Date.now().toString(36).slice(-4)}`;
    const labels: Record<EbryFlowNodeKind, { label: string; subtitle: string }> = {
      trigger: { label: "Trigger Baru", subtitle: "Event operasional" },
      skill: { label: "EbrySkill AI Node", subtitle: "Skill: skill-cs-refund-triage" },
      condition: { label: "Kondisi IF / Switch", subtitle: "Cek nominal / status shift" },
      delay: { label: "Timer SLA 10 Menit", subtitle: "Tunggu & evaluasi ulang" },
      approval: { label: "Gerbang Approval", subtitle: "Dual-Control Supervisor" },
      composio: { label: "Composio HR Action", subtitle: "Drive / Calendar / Gmail" },
      action: { label: "Kirim ke Channel Tim", subtitle: "Notifikasi real-time #umum" },
    };
    const meta = labels[kind];
    setNodes((prev) => [
      ...prev,
      {
        id,
        type: "ebryNode",
        position: { x: 180 + prev.length * 45, y: 120 + (prev.length % 3) * 70 },
        data: {
          kind,
          label: meta.label,
          subtitle: meta.subtitle,
          targetChannel: "umum",
          actionType: "post_channel_message",
        },
      },
    ]);
  }

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!activeFlow) return { ok: false as const, error: "Pilih flow terlebih dahulu." };
      const dtoNodes: EbryFlowNodeDTO[] = nodes.map((n) => ({
        id: n.id,
        type: "ebryNode",
        position: n.position,
        data: {
          kind: (n.data.kind as EbryFlowNodeKind) || "action",
          label: String(n.data.label ?? "Node"),
          subtitle: n.data.subtitle ? String(n.data.subtitle) : undefined,
          actionType: n.data.actionType ? String(n.data.actionType) : undefined,
          targetChannel: n.data.targetChannel ? String(n.data.targetChannel) : undefined,
          skillSlug: n.data.skillSlug ? String(n.data.skillSlug) : undefined,
          toolkit: n.data.toolkit ? String(n.data.toolkit) : undefined,
          delayMinutes: typeof n.data.delayMinutes === "number" ? n.data.delayMinutes : undefined,
        },
      }));
      const dtoEdges: EbryFlowEdgeDTO[] = edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: "ebryEdge",
        data: e.data?.label ? { label: String(e.data.label) } : undefined,
      }));
      const check = validateEbryFlowDag(dtoNodes, dtoEdges);
      if (!check.ok) return check;
      return saveFlowFn({
        data: {
          flowId: activeFlow.id,
          name: activeFlow.name,
          description: activeFlow.description,
          category: activeFlow.category as "communication",
          status: activeFlow.status as "active",
          nodes: dtoNodes,
          edges: dtoEdges,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Struktur DAG EbryFlow tervalidasi & tersimpan.");
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
    },
  });

  const runMut = useMutation({
    mutationFn: (isDryRun: boolean) => {
      if (!activeFlow) throw new Error("Pilih flow.");
      setIsPulsingAll(true);
      return runFlowFn({
        data: { flowId: activeFlow.id, isDryRun, inputNote: simNote.trim() || "Test run" },
      });
    },
    onSuccess: (res, isDryRun) => {
      if (!res.ok) {
        setIsPulsingAll(false);
        return toast.error(res.error);
      }
      setActiveRunSteps(
        res.steps.map((s) => ({
          node_id: s.nodeId,
          node_type: s.nodeType,
          node_label: s.nodeLabel,
          edge_id: s.edgeId,
          status: s.status,
          duration_ms: s.durationMs,
          summary_text: s.summaryText,
        })),
      );
      toast.success(
        `${isDryRun ? "Dry-Run" : "Eksekusi Live"} selesai (${res.stepCount} node, ${res.durationMs} ms).`,
      );
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
      window.setTimeout(() => setIsPulsingAll(false), 3500);
    },
    onError: () => setIsPulsingAll(false),
  });

  async function inspectRunReplay(runId: string) {
    const res = await fetchRunStepsFn({ data: { runId } });
    setActiveRunSteps((res.steps ?? []) as FlowStepState[]);
    setIsPulsingAll(true);
    window.setTimeout(() => setIsPulsingAll(false), 2600);
  }

  const reassignMut = useMutation({
    mutationFn: () => reassignFn({ data: { fromUserId: fromStaffId, toUserId: toStaffId, kind: "both" } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Estafet live: ${res.movedTickets} tiket & ${res.movedTasks} tugas dipindahkan.`);
      void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
    },
  });

  if (isPending) {
    return <div className="h-[520px] animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  return (
    <div className="space-y-4">
      {/* Header Mode Switcher */}
      <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
            EbryFlow Interactive Studio (ala n8n)
          </p>
          <h1 className="font-display text-xl font-bold tracking-[-0.025em]">
            Alur Komunikasi Real-Time &amp; Living Org Map
          </h1>
        </div>

        <div className="inline-flex rounded-full border border-[var(--staff-border)] bg-[var(--staff-surface)] p-1">
          <button
            type="button"
            onClick={() => setCanvasMode("builder")}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors",
              canvasMode === "builder"
                ? "bg-[#C6F432] text-[#08090A]"
                : "text-[var(--staff-ink-muted)] hover:text-[var(--staff-ink)]",
            )}
          >
            <GitBranch className="size-3.5" aria-hidden="true" />
            <span>EbryFlow Builder</span>
          </button>
          <button
            type="button"
            onClick={() => setCanvasMode("living_org")}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors",
              canvasMode === "living_org"
                ? "bg-[#C6F432] text-[#08090A]"
                : "text-[var(--staff-ink-muted)] hover:text-[var(--staff-ink)]",
            )}
          >
            <Users className="size-3.5" aria-hidden="true" />
            <span>Living Org Map</span>
          </button>
        </div>
      </div>

      {canvasMode === "builder" ? (
        <div className="grid gap-4 xl:grid-cols-12">
          {/* Template & Flow Selector */}
          <div className="staff-card space-y-2 p-3.5 xl:col-span-3">
            <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--staff-ink-muted)]">
              Template &amp; Flow Aktif ({flows.length})
            </p>
            <div className="space-y-1.5">
              {flows.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setSelectedFlowId(f.id);
                    setActiveRunSteps([]);
                  }}
                  className={cn(
                    "w-full rounded-xl border p-2.5 text-left transition-colors",
                    activeFlow?.id === f.id
                      ? "border-[#3B6300] bg-[#C6F432]/20 dark:border-[#C6F432]"
                      : "border-[var(--staff-border)] bg-[var(--staff-surface)] hover:bg-[var(--staff-card)]",
                  )}
                >
                  <p className="text-xs font-bold leading-snug">{f.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--staff-ink-muted)]">
                    {f.description}
                  </p>
                  <p className="mt-1.5 font-mono text-[10px] text-[var(--staff-ink-muted)]">
                    /{f.slug} · {f.run_count}x jalan
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Interactive @xyflow/react Canvas */}
          <div className="space-y-3 xl:col-span-9">
            <div className="staff-card flex flex-wrap items-center justify-between gap-2.5 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {data?.canManageFlows ? (
                  <>
                    {(["skill", "condition", "delay", "approval", "composio", "action"] as EbryFlowNodeKind[]).map(
                      (k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => addNewNode(k)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-[11px] font-semibold capitalize hover:border-[#3B6300]"
                        >
                          <Plus className="size-3" aria-hidden="true" />
                          <span>{k}</span>
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      disabled={saveMut.isPending}
                      onClick={() => saveMut.mutate()}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#3B6300]/40 bg-[var(--staff-card)] px-3 text-xs font-semibold text-[#3B6300] hover:bg-[#C6F432]/20 dark:text-[#C6F432]"
                    >
                      <Save className="size-3.5" aria-hidden="true" />
                      <span>Simpan DAG</span>
                    </button>
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={runMut.isPending || !activeFlow}
                  onClick={() => runMut.mutate(true)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--staff-border)] bg-[var(--staff-card)] px-3.5 text-xs font-semibold hover:bg-[var(--staff-surface)]"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Uji Coba (Dry-Run)</span>
                </button>
                <button
                  type="button"
                  disabled={runMut.isPending || !activeFlow}
                  onClick={() => runMut.mutate(false)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622]"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  <span>Jalankan Live</span>
                </button>
              </div>
            </div>

            <div className="staff-card flex items-center gap-2 px-3 py-2">
              <span className="text-[11px] font-semibold text-[var(--staff-ink-muted)]">
                Payload Uji:
              </span>
              <input
                type="text"
                value={simNote}
                onChange={(e) => setSimNote(e.target.value)}
                className="min-h-8 flex-1 bg-transparent text-xs outline-none"
                placeholder="Masukkan konteks skenario simulasi..."
              />
            </div>

            <div className="ebryflow-canvas staff-card h-[430px] overflow-hidden">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                edgeTypes={EDGE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                fitView
              >
                <Background gap={18} size={1} />
                <Controls />
                <MiniMap pannable zoomable />
              </ReactFlow>
            </div>

            {/* Live Execution Replay & Step Inspector */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="staff-card p-4">
                <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-[var(--staff-ink-muted)]">
                  Inspektor Langkah Eksekusi ({activeRunSteps.length})
                </h2>
                <div className="mt-2.5 space-y-2">
                  {activeRunSteps.length === 0 ? (
                    <p className="text-xs text-[var(--staff-ink-muted)]">
                      Klik &quot;Uji Coba (Dry-Run)&quot; atau &quot;Jalankan Live&quot; untuk melihat partikel animasi &amp; rincian tiap node.
                    </p>
                  ) : (
                    activeRunSteps.map((s, idx) => (
                      <div
                        key={`${s.node_id}-${idx}`}
                        className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>
                            {idx + 1}. {s.node_label}
                          </span>
                          <span className="font-mono text-[10.5px] text-[#3B6300] dark:text-[#C6F432]">
                            {s.status} · {s.duration_ms}ms
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--staff-ink-muted)]">
                          {s.summary_text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="staff-card p-4">
                <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-[var(--staff-ink-muted)]">
                  Riwayat Eksekusi (Klik untuk Replay Visual)
                </h2>
                <div className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto">
                  {((data?.runs ?? []) as Array<{
                    id: string;
                    flow_name: string;
                    status: string;
                    is_dry_run: boolean;
                    step_count: number;
                    duration_ms: number;
                    started_at: string;
                  }>).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void inspectRunReplay(r.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-left text-xs hover:border-[#3B6300]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{r.flow_name}</p>
                        <p className="text-[10.5px] text-[var(--staff-ink-muted)] tabular-nums">
                          {r.step_count} node · {r.duration_ms}ms · {r.is_dry_run ? "Dry-Run" : "Live"}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#C6F432]/25 px-2 py-0.5 text-[10px] font-bold text-[#2E4D00] dark:text-[#C6F432]">
                        Replay
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Living Org Map Mode */
        <div className="space-y-3">
          <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="text-xs text-[var(--staff-ink-muted)]">
              <strong className="text-[var(--staff-ink)]">Living Org &amp; Live Handover:</strong>{" "}
              Tarik garis dari titik kanan node Karyawan A ke titik kiri Karyawan B di kanvas, atau gunakan kontrol estafet cepat di kanan untuk memindahkan tiket &amp; tugas aktif secara instan.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Dari karyawan"
                value={fromStaffId}
                onChange={(e) => setFromStaffId(e.target.value)}
                className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
              >
                <option value="">Dari karyawan...</option>
                {((data?.livingOrgStaff ?? []) as Array<{ user_id: string; full_name: string }>).map(
                  (m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.full_name}
                    </option>
                  ),
                )}
              </select>
              <select
                aria-label="Ke karyawan"
                value={toStaffId}
                onChange={(e) => setToStaffId(e.target.value)}
                className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
              >
                <option value="">Ke karyawan...</option>
                {((data?.livingOrgStaff ?? []) as Array<{ user_id: string; full_name: string }>).map(
                  (m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.full_name}
                    </option>
                  ),
                )}
              </select>
              <button
                type="button"
                disabled={!fromStaffId || !toStaffId || reassignMut.isPending}
                onClick={() => reassignMut.mutate()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] disabled:opacity-45"
              >
                <span>Estafet Live</span>
              </button>
            </div>
          </div>

          <div className="ebryflow-canvas staff-card h-[480px] overflow-hidden">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              fitView
            >
              <Background gap={18} size={1} />
              <Controls />
              <MiniMap pannable zoomable />
            </ReactFlow>
          </div>
        </div>
      )}
    </div>
  );
}
