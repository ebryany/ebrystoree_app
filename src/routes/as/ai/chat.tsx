import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  Copy,
  Database,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  PanelLeft,
  PanelLeftClose,
  Pencil,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AiMarkdown } from "@/components/ai-system/ai-markdown";
import { AiConfirmDialog, AiStateBanner } from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  formatCompactTokens,
  formatMicroUsdToIdr,
  formatMicroUsdToUsd,
  getAgentMeta,
} from "@/lib/ai-nav";
import {
  deleteAiChatSession,
  getAiChatSessionDetail,
  listAiChatSessions,
  sendAiChatMessage,
  updateAiChatSessionTitle,
  type AiChatMessageItem,
  type AiChatSessionItem,
} from "@/lib/ai-system.functions";
import { consumeAiStream } from "@/lib/ai-stream-client";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { cn } from "@/lib/utils";

type ChatAgentKey = "admin_analyst" | "operator_helper" | "buyer_assistant" | "seller_copilot";

const CHAT_AGENT_KEYS: readonly ChatAgentKey[] = [
  "admin_analyst",
  "operator_helper",
  "buyer_assistant",
  "seller_copilot",
];

function parseChatAgentParam(raw: unknown): ChatAgentKey | undefined {
  if (typeof raw !== "string") return undefined;
  return (CHAT_AGENT_KEYS as readonly string[]).includes(raw) ? (raw as ChatAgentKey) : undefined;
}

export const Route = createFileRoute("/as/ai/chat")({
  validateSearch: (search: Record<string, unknown>): { agent?: ChatAgentKey } => {
    const parsed = parseChatAgentParam(search.agent);
    return parsed ? { agent: parsed } : {};
  },
  component: AiChatWorkspacePage,
});

function createClientId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function groupSessionsByRecency(sessions: AiChatSessionItem[]): Array<{
  label: string;
  items: AiChatSessionItem[];
}> {
  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * oneDayMs;

  const today: AiChatSessionItem[] = [];
  const week: AiChatSessionItem[] = [];
  const older: AiChatSessionItem[] = [];

  for (const s of sessions) {
    const ts = new Date(s.lastMessageAt || s.createdAt).getTime();
    const diff = Number.isNaN(ts) ? sevenDaysMs + 1 : now - ts;
    if (diff <= oneDayMs) today.push(s);
    else if (diff <= sevenDaysMs) week.push(s);
    else older.push(s);
  }

  return [
    { label: "Hari ini", items: today },
    { label: "7 hari terakhir", items: week },
    { label: "Sebelumnya", items: older },
  ].filter((g) => g.items.length > 0);
}

function formatMessageTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function AiChatWorkspacePage() {
  const search = Route.useSearch();
  const queryClient = useQueryClient();

  const fetchSessions = useServerFn(listAiChatSessions);
  const fetchDetail = useServerFn(getAiChatSessionDetail);
  const sendMessageFn = useServerFn(sendAiChatMessage);
  const renameSessionFn = useServerFn(updateAiChatSessionTitle);
  const deleteSessionFn = useServerFn(deleteAiChatSession);

  const [sidebarOpenDesktop, setSidebarOpenDesktop] = useState(true);
  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<ChatAgentKey>(search.agent ?? "admin_analyst");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [useRag, setUseRag] = useState(true);
  const [composerText, setComposerText] = useState("");
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<AiChatMessageItem | null>(null);
  const [streamingAssistantText, setStreamingAssistantText] = useState("");
  const [lastTurnError, setLastTurnError] = useState<{ message: string; prompt: string } | null>(null);
  const [lastTurnStats, setLastTurnStats] = useState<{
    modelUsed: string;
    tokens: number;
    durationMs: number;
    costMicrousd: number;
  } | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Rename & delete state
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingDeleteSession, setPendingDeleteSession] = useState<AiChatSessionItem | null>(null);

  const composerFormRef = useRef<HTMLFormElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const composerId = useId();
  const historySearchId = useId();

  useEffect(() => {
    if (search.agent && !activeSessionId) {
      setSelectedAgent(search.agent);
    }
  }, [search.agent, activeSessionId]);

  const sessionsQ = useQuery({
    queryKey: ["ai-chat-sessions"],
    queryFn: () => fetchSessions({}),
    staleTime: 15_000,
  });

  const detailQ = useQuery({
    queryKey: ["ai-chat-session", activeSessionId],
    queryFn: () => fetchDetail({ data: { sessionId: activeSessionId! } }),
    enabled: Boolean(activeSessionId),
    staleTime: 10_000,
  });

  const sendMut = useMutation({
    mutationFn: async (payload: {
      sessionId: string | null;
      agentKey: ChatAgentKey;
      message: string;
      useKnowledgeBase: boolean;
      modelOverride: string | null;
      idempotencyKey: string;
      clientMessageId: string;
    }) => {
      setStreamingAssistantText("");
      try {
        return await consumeAiStream<Awaited<ReturnType<typeof sendMessageFn>>>({
          payload: { mode: "chat", ...payload },
          onMeta: (meta) => {
            if (typeof meta.sessionId === "string" && meta.sessionId) {
              setActiveSessionId(meta.sessionId);
            }
          },
          onDelta: (chunk) => {
            setStreamingAssistantText((prev) => prev + chunk);
          },
        });
      } catch (err) {
        setStreamingAssistantText("");
        if (err instanceof Error && err.message && !err.message.includes("HTTP 404")) {
          return { ok: false as const, error: err.message };
        }
        return sendMessageFn({ data: payload });
      }
    },
    onSuccess: (res, vars) => {
      setOptimisticUserMsg(null);
      setStreamingAssistantText("");
      if (!res.ok) {
        if ("sessionId" in res && res.sessionId) {
          setActiveSessionId(res.sessionId);
          void queryClient.invalidateQueries({ queryKey: ["ai-chat-sessions"] });
          void queryClient.invalidateQueries({ queryKey: ["ai-chat-session", res.sessionId] });
        }
        setLastTurnError({ message: res.error, prompt: vars.message });
        setLiveStatus(res.error);
        toast.error(res.error);
        return;
      }

      setLastTurnError(null);
      setActiveSessionId(res.sessionId);
      if (res.modelUsed) {
        setLastTurnStats({
          modelUsed: res.modelUsed,
          tokens: res.promptTokens + res.completionTokens,
          durationMs: res.durationMs,
          costMicrousd: res.costMicrousd,
        });
        setLiveStatus(`Jawaban diterima dari ${res.modelUsed}.`);
      }
      void queryClient.invalidateQueries({ queryKey: ["ai-chat-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["ai-chat-session", res.sessionId] });
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: (_err, vars) => {
      setOptimisticUserMsg(null);
      setStreamingAssistantText("");
      const msg = "Koneksi ke server AI terputus. Coba kirim ulang pesan Anda.";
      setLastTurnError({ message: msg, prompt: vars.message });
      setLiveStatus(msg);
      toast.error(msg);
    },
  });

  const renameMut = useMutation({
    mutationFn: (payload: { sessionId: string; title: string }) => renameSessionFn({ data: payload }),
    onSuccess: (res, vars) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRenamingSessionId(null);
      toast.success("Judul percakapan diperbarui.");
      void queryClient.invalidateQueries({ queryKey: ["ai-chat-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["ai-chat-session", vars.sessionId] });
    },
    onError: () => toast.error("Gagal mengubah judul percakapan."),
  });

  const deleteMut = useMutation({
    mutationFn: (sessionId: string) => deleteSessionFn({ data: { sessionId } }),
    onSuccess: (res, deletedId) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (activeSessionId === deletedId) {
        setActiveSessionId(null);
        setLastTurnError(null);
        setLastTurnStats(null);
      }
      setPendingDeleteSession(null);
      toast.success("Percakapan dihapus.");
      void queryClient.invalidateQueries({ queryKey: ["ai-chat-sessions"] });
    },
    onError: () => toast.error("Gagal menghapus percakapan."),
  });

  const data = sessionsQ.data && !sessionsQ.data.forbidden ? sessionsQ.data : null;
  const sessions = data?.sessions ?? [];
  const agents = data?.agents ?? [];
  const runtime = data?.runtime ?? null;

  const currentSession =
    detailQ.data && detailQ.data.ok
      ? detailQ.data.session
      : sessions.find((s) => s.id === activeSessionId) ?? null;

  const effectiveAgentKey: ChatAgentKey =
    (currentSession ? parseChatAgentParam(currentSession.agentKey) : undefined) ?? selectedAgent;
  const activeAgentMeta = getAgentMeta(effectiveAgentKey);

  const serverMessages = detailQ.data && detailQ.data.ok ? detailQ.data.messages : [];
  const renderedMessages = useMemo(() => {
    if (!optimisticUserMsg) return serverMessages;
    return [...serverMessages, optimisticUserMsg];
  }, [serverMessages, optimisticUserMsg]);

  const filteredSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.agentKey.toLowerCase().includes(q) ||
        getAgentMeta(s.agentKey).displayName.toLowerCase().includes(q),
    );
  }, [sessions, historySearch]);

  const groupedSessions = useMemo(
    () => groupSessionsByRecency(filteredSessions),
    [filteredSessions],
  );

  // Auto-scroll ke pesan terbaru bila pengguna sedang berada di dekat bawah
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 180;
    if (nearBottom || optimisticUserMsg || streamingAssistantText) {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [renderedMessages.length, optimisticUserMsg, streamingAssistantText]);

  function handleThreadScroll() {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distance = container.scrollHeight - container.scrollTop - container.clientHeight;
    setShowScrollBottom(distance > 220);
  }

  function startNewChat(nextAgent?: ChatAgentKey) {
    setActiveSessionId(null);
    setOptimisticUserMsg(null);
    setLastTurnError(null);
    setLastTurnStats(null);
    if (nextAgent) setSelectedAgent(nextAgent);
    setSidebarOpenMobile(false);
    window.setTimeout(() => composerInputRef.current?.focus(), 60);
  }

  function selectSession(session: AiChatSessionItem) {
    setActiveSessionId(session.id);
    const parsedAgent = parseChatAgentParam(session.agentKey);
    if (parsedAgent) setSelectedAgent(parsedAgent);
    setOptimisticUserMsg(null);
    setLastTurnError(null);
    setSidebarOpenMobile(false);
  }

  function submitMessageText(rawText: string) {
    const cleaned = rawText.trim();
    if (!cleaned || sendMut.isPending) return;
    if (runtime?.killSwitch) {
      toast.error("Sistem AI sedang dinonaktifkan melalui Kill-Switch.");
      return;
    }

    const clientMessageId = createClientId("msg");
    const idempotencyKey = createClientId("run");
    setComposerText("");
    setLastTurnError(null);
    setOptimisticUserMsg({
      id: clientMessageId,
      seqNo: serverMessages.length + 1,
      role: "user",
      content: cleaned,
      citations: [],
      createdAt: new Date().toISOString(),
    });
    setLiveStatus("Mengirim pesan ke 9Router...");

    sendMut.mutate({
      sessionId: activeSessionId,
      agentKey: effectiveAgentKey,
      message: cleaned,
      useKnowledgeBase: useRag,
      modelOverride: selectedModel.trim() || null,
      idempotencyKey,
      clientMessageId,
    });
  }

  function handleComposerSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitMessageText(composerText);
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // IME-safe enter-to-submit (Modern Web Guidance: ime-safe-enter-submit)
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      composerFormRef.current?.requestSubmit();
    }
  }

  function handleRenameKeyDown(e: KeyboardEvent<HTMLInputElement>, sessionId: string) {
    if (e.key === "Escape") {
      e.preventDefault();
      setRenamingSessionId(null);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      const trimmed = renameDraft.trim();
      if (trimmed) {
        renameMut.mutate({ sessionId, title: trimmed });
      }
    }
  }

  async function handleCopyMessage(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(id);
      window.setTimeout(() => setCopiedMsgId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      /* abaikan bila clipboard diblokir */
    }
  }

  function handleRegenerateLast() {
    const lastUser = [...serverMessages].reverse().find((m) => m.role === "user");
    if (!lastUser || sendMut.isPending) return;
    submitMessageText(lastUser.content);
  }

  if (sessionsQ.isPending) {
    return (
      <div className="p-6">
        <AiStateBanner
          tone="loading"
          title="Memuat ruang AI Chat"
          detail="Mengambil daftar percakapan tersimpan, persona agen aktif, dan konfigurasi model 9Router."
        />
      </div>
    );
  }

  if (sessionsQ.error || !data || !runtime) {
    return (
      <div className="p-6">
        <AiStateBanner
          tone="error"
          title="AI Chat belum dapat dimuat"
          detail="Periksa izin akun ai.dashboard.view atau status koneksi database."
          action={
            <Button type="button" variant="outline" onClick={() => void sessionsQ.refetch()} className="min-h-11">
              Muat ulang
            </Button>
          }
        />
      </div>
    );
  }

  const availableModels = Array.from(
    new Set([runtime.defaultModel, ...runtime.fallbackModels].filter(Boolean)),
  );
  const effectiveModelDisplay = selectedModel.trim() || runtime.defaultModel;
  const dailyBudgetPct =
    runtime.dailyGlobalBudgetMicrousd > 0
      ? Math.min(100, Math.round((runtime.todayGlobalCostMicrousd / runtime.dailyGlobalBudgetMicrousd) * 100))
      : 0;

  const renderSidebarContent = () => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2.5 border-b border-border p-3">
        <Button
          type="button"
          onClick={() => startNewChat()}
          className="min-h-11 w-full justify-start gap-2 rounded-xl"
        >
          <MessageSquarePlus className="size-4 shrink-0" aria-hidden="true" />
          <span>Percakapan Baru</span>
        </Button>

        <div className="relative">
          <label htmlFor={historySearchId} className="sr-only">
            Cari riwayat percakapan
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id={historySearchId}
            type="search"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Cari percakapan..."
            className="min-h-10 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        {groupedSessions.length === 0 ? (
          <div className="px-2 py-8 text-center text-xs text-muted-foreground">
            {historySearch.trim()
              ? "Tidak ada percakapan yang cocok."
              : "Belum ada riwayat percakapan. Mulai chat pertama Anda di panel kanan."}
          </div>
        ) : (
          <div className="space-y-4">
            {groupedSessions.map((group) => (
              <div key={group.label}>
                <p className="px-2.5 text-[11px] font-semibold text-muted-foreground">
                  {group.label}
                </p>
                <ul className="mt-1 space-y-1">
                  {group.items.map((sess) => {
                    const isSelected = sess.id === activeSessionId;
                    const isRenaming = renamingSessionId === sess.id;
                    const meta = getAgentMeta(sess.agentKey);
                    return (
                      <li key={sess.id}>
                        {isRenaming ? (
                          <div className="flex items-center gap-1 rounded-lg border border-primary bg-background p-1.5">
                            <input
                              type="text"
                              autoFocus
                              maxLength={120}
                              aria-label="Judul baru percakapan"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => handleRenameKeyDown(e, sess.id)}
                              className="min-h-8 min-w-0 flex-1 bg-transparent px-1.5 text-xs text-foreground focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label="Simpan judul"
                              disabled={renameMut.isPending}
                              onClick={() => {
                                if (renameDraft.trim()) {
                                  renameMut.mutate({ sessionId: sess.id, title: renameDraft.trim() });
                                }
                              }}
                              className="flex size-8 items-center justify-center rounded-md text-primary hover:bg-muted"
                            >
                              <Check className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Batal ubah judul"
                              onClick={() => setRenamingSessionId(null)}
                              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div
                            className={cn(
                              "group flex items-center gap-1 rounded-lg transition-colors",
                              isSelected
                                ? "bg-primary/12 text-foreground"
                                : "text-foreground/85 hover:bg-muted/70",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => selectSession(sess)}
                              className="min-h-11 min-w-0 flex-1 px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                            >
                              <p className="truncate text-xs font-medium">{sess.title}</p>
                              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                {meta.displayName} · {sess.turnCount} turn
                              </p>
                            </button>
                            <div className="flex shrink-0 items-center pr-1 opacity-100 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                              <button
                                type="button"
                                aria-label={`Ubah judul ${sess.title}`}
                                onClick={() => {
                                  setRenamingSessionId(sess.id);
                                  setRenameDraft(sess.title);
                                }}
                                className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                <Pencil className="size-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Hapus ${sess.title}`}
                                onClick={() => setPendingDeleteSession(sess)}
                                className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-destructive focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Real Budget Footer */}
      <div className="border-t border-border p-3 text-xs">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Budget Hari Ini</span>
          <span className="font-mono tabular-nums text-foreground">
            {formatMicroUsdToUsd(runtime.todayGlobalCostMicrousd)} /{" "}
            {formatMicroUsdToUsd(runtime.dailyGlobalBudgetMicrousd)}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${dailyBudgetPct}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{data.activeKnowledgeDocs} dok RAG aktif</span>
          <Link to="/as/ai/agents" className="font-medium text-primary hover:underline">
            Kelola Agen
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Desktop Collapsible History Sidebar */}
      {sidebarOpenDesktop ? (
        <aside
          aria-label="Riwayat percakapan AI"
          className="hidden w-72 shrink-0 border-r border-border bg-card/60 lg:flex lg:flex-col"
        >
          {renderSidebarContent()}
        </aside>
      ) : null}

      {/* Mobile History Drawer */}
      <Sheet open={sidebarOpenMobile} onOpenChange={setSidebarOpenMobile}>
        <SheetContent side="left" className="w-80 p-0">
          <SheetHeader className="border-b border-border px-4 py-3 text-left">
            <SheetTitle className="text-sm">Riwayat AI Chat</SheetTitle>
            <SheetDescription className="text-xs">
              Percakapan tersimpan milik akun Anda
            </SheetDescription>
          </SheetHeader>
          <div className="h-[calc(100%-64px)]">{renderSidebarContent()}</div>
        </SheetContent>
      </Sheet>

      {/* Main ChatGPT / Gemini Conversation Column */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {/* Top Minimal Workspace Bar */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/40 px-3 lg:px-5">
          <div className="flex min-w-0 items-center gap-1.5">
            {/* Mobile history trigger (labeled, never bare mystery icon) */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSidebarOpenMobile(true)}
              className="min-h-10 gap-1.5 lg:hidden"
            >
              <PanelLeft className="size-4" aria-hidden="true" />
              <span className="text-xs">Riwayat</span>
            </Button>

            {/* Desktop sidebar toggle */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={sidebarOpenDesktop ? "Sembunyikan riwayat chat" : "Tampilkan riwayat chat"}
              onClick={() => setSidebarOpenDesktop((v) => !v)}
              className="hidden min-h-10 min-w-10 lg:inline-flex"
            >
              {sidebarOpenDesktop ? (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              ) : (
                <PanelLeft className="size-4" aria-hidden="true" />
              )}
            </Button>

            {/* Agent Persona Picker */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-10 max-w-[220px] gap-1.5 px-2.5 text-sm font-semibold"
                >
                  <Bot className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">{activeAgentMeta.displayName}</span>
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  {activeSessionId
                    ? "Pilih persona (memulai percakapan baru)"
                    : "Pilih persona agen AI"}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {CHAT_AGENT_KEYS.map((key) => {
                  const meta = getAgentMeta(key);
                  const policy = agents.find((a) => a.agentKey === key);
                  const disabled =
                    policy?.isActive === false ||
                    (key === "seller_copilot" && !data.hasOwnActiveStore);
                  return (
                    <DropdownMenuItem
                      key={key}
                      disabled={disabled}
                      onSelect={() => {
                        if (activeSessionId && key !== effectiveAgentKey) {
                          startNewChat(key);
                        } else {
                          setSelectedAgent(key);
                        }
                      }}
                      className="flex flex-col items-start gap-0.5 py-2"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">{meta.displayName}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {policy?.isActive === false
                            ? "Nonaktif"
                            : key === "seller_copilot" && !data.hasOwnActiveStore
                              ? "Butuh toko"
                              : `v${policy?.version ?? 1}`}
                        </span>
                      </div>
                      <span className="text-[11px] text-muted-foreground">{meta.shortRole}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Model Picker */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="hidden min-h-9 gap-1.5 font-mono text-xs sm:inline-flex"
                >
                  <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="max-w-[140px] truncate">{effectiveModelDisplay}</span>
                  <ChevronDown className="size-3 text-muted-foreground" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  Model 9Router untuk giliran berikutnya
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setSelectedModel("")} className="justify-between text-xs">
                  <span>Auto (Default Agen / 9Router)</span>
                  {selectedModel === "" ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : null}
                </DropdownMenuItem>
                {availableModels.map((modelName) => (
                  <DropdownMenuItem
                    key={modelName}
                    onSelect={() => setSelectedModel(modelName)}
                    className="justify-between font-mono text-xs"
                  >
                    <span className="truncate">{modelName}</span>
                    {selectedModel === modelName ? (
                      <Check className="size-3.5 text-primary" aria-hidden="true" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center gap-2">
            {currentSession ? (
              <span className="hidden rounded-md border border-border bg-card px-2 py-1 font-mono text-[11px] tabular-nums text-muted-foreground md:inline-block">
                {formatCompactTokens(
                  currentSession.totalPromptTokens + currentSession.totalCompletionTokens,
                )}{" "}
                tok · {formatMicroUsdToUsd(currentSession.totalCostMicrousd)}
              </span>
            ) : null}

            <button
              type="button"
              aria-pressed={useRag}
              onClick={() => setUseRag((v) => !v)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                useRag
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:bg-muted",
              )}
            >
              <Database className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{useRag ? "RAG Aktif" : "RAG Mati"}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Conversation Area */}
        <div
          ref={scrollContainerRef}
          onScroll={handleThreadScroll}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-6"
        >
          <div className="mx-auto w-full max-w-3xl">
            {/* System Readiness Warnings */}
            {runtime.killSwitch ? (
              <div className="mb-5">
                <AiStateBanner
                  tone="error"
                  title="Kill-Switch AI sedang aktif"
                  detail="Seluruh permintaan inferensi diblokir sementara. Nonaktifkan Kill-Switch di Command Center untuk melanjutkan percakapan."
                  action={
                    <Link
                      to="/as/ai"
                      className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Buka Command Center
                    </Link>
                  }
                />
              </div>
            ) : !runtime.hasApiKey ? (
              <div className="mb-5">
                <AiStateBanner
                  tone="warn"
                  title="API Key 9Router belum diatur"
                  detail="Simpan API Key 9Router terenkripsi di menu 9Router & Plafon Biaya agar AI Chat dapat mengirim permintaan."
                  action={
                    <Link
                      to="/as/ai/budget"
                      className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Atur 9Router
                    </Link>
                  }
                />
              </div>
            ) : null}

            {/* Loading existing session */}
            {activeSessionId && detailQ.isPending && renderedMessages.length === 0 ? (
              <AiStateBanner
                tone="loading"
                title="Memuat riwayat percakapan"
                detail="Mengambil pesan dan referensi sumber dari database."
              />
            ) : renderedMessages.length === 0 ? (
              /* ChatGPT / Gemini Empty Welcome Canvas */
              <div className="flex min-h-[52vh] flex-col items-center justify-center py-6 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-card text-primary shadow-xs">
                  <MessageSquare className="size-6" aria-hidden="true" />
                </div>
                <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  Apa yang bisa {activeAgentMeta.displayName} bantu hari ini?
                </h1>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                  {activeAgentMeta.summary} Menggunakan model{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                    {effectiveModelDisplay}
                  </code>
                  {useRag ? ` dengan ${data.activeKnowledgeDocs} dokumen RAG.` : " tanpa RAG."}
                </p>

                {/* Starter Prompt Grid */}
                <div className="mt-8 grid w-full gap-2.5 text-left sm:grid-cols-2">
                  {activeAgentMeta.starterPrompts.map((starter) => (
                    <button
                      key={starter.title}
                      type="button"
                      disabled={sendMut.isPending}
                      onClick={() => {
                        if (runtime.killSwitch || !runtime.hasApiKey) {
                          setComposerText(starter.prompt);
                          composerInputRef.current?.focus();
                          return;
                        }
                        submitMessageText(starter.prompt);
                      }}
                      className="flex min-h-20 flex-col justify-between rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      <span className="text-sm font-semibold text-foreground">{starter.title}</span>
                      <span className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {starter.prompt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Conversation Message Thread */
              <div className="space-y-6 pb-8">
                {renderedMessages.map((msg, idx) => {
                  const isUser = msg.role === "user";
                  const isLastAssistant =
                    !isUser && idx === renderedMessages.length - 1 && !sendMut.isPending;

                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-border/70 bg-muted px-4 py-3 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <article key={msg.id} className="flex items-start gap-3">
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary">
                        <Bot className="size-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {activeAgentMeta.displayName}
                          </span>
                          {msg.createdAt ? <span>{formatMessageTime(msg.createdAt)}</span> : null}
                        </div>

                        <AiMarkdown content={msg.content} />

                        {msg.citations.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                              <BookOpen className="size-3" aria-hidden="true" />
                              Sumber:
                            </span>
                            {msg.citations.map((c) => (
                              <a
                                key={`${msg.id}-${c.sourceType}-${c.path}`}
                                href={getPublicWebsiteHref(c.path)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-xs text-foreground transition-colors hover:bg-muted"
                              >
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  {c.sourceType}
                                </span>
                                <span className="max-w-[180px] truncate">{c.title}</span>
                              </a>
                            ))}
                          </div>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="size-3.5" aria-hidden="true" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>

                          {isLastAssistant ? (
                            <button
                              type="button"
                              onClick={handleRegenerateLast}
                              className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                            >
                              <RefreshCw className="size-3.5" aria-hidden="true" />
                              <span>Buat ulang</span>
                            </button>
                          ) : null}

                          {isLastAssistant && lastTurnStats ? (
                            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">
                              {lastTurnStats.modelUsed} · {lastTurnStats.durationMs} ms ·{" "}
                              {formatCompactTokens(lastTurnStats.tokens)} tok ·{" "}
                              {formatMicroUsdToIdr(lastTurnStats.costMicrousd)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}

                {/* Live Token Streaming / Thinking Indicator */}
                {sendMut.isPending ? (
                  streamingAssistantText ? (
                    <article className="flex items-start gap-3">
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary">
                        <Bot className="size-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {activeAgentMeta.displayName}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-primary">
                            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            Streaming…
                          </span>
                        </div>
                        <AiMarkdown content={streamingAssistantText} />
                      </div>
                    </article>
                  ) : (
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary">
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      </div>
                      <div className="rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
                        Menyusun jawaban dari <code className="font-mono text-foreground">{effectiveModelDisplay}</code>
                        {useRag ? " dengan konteks basis pengetahuan RAG..." : "..."}
                      </div>
                    </div>
                  )
                ) : null}

                {/* Contextual Turn Error */}
                {lastTurnError ? (
                  <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-xl border border-red-700/30 bg-red-50/70 p-4 text-xs text-red-950 sm:flex-row sm:items-center sm:justify-between dark:border-red-400/30 dark:bg-red-950/40 dark:text-red-100"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <p className="leading-relaxed">{lastTurnError.message}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setComposerText(lastTurnError.prompt);
                        setLastTurnError(null);
                        composerInputRef.current?.focus();
                      }}
                      className="min-h-9 shrink-0 bg-background text-foreground"
                    >
                      Edit &amp; Kirim Ulang
                    </Button>
                  </div>
                ) : null}
              </div>
            )}

            <div ref={threadEndRef} />
          </div>
        </div>

        {/* Floating Scroll-to-Bottom Button */}
        {showScrollBottom ? (
          <div className="pointer-events-none absolute right-0 bottom-36 left-0 flex justify-center">
            <button
              type="button"
              aria-label="Gulir ke pesan terbaru"
              onClick={() => threadEndRef.current?.scrollIntoView({ behavior: "smooth" })}
              className="pointer-events-auto inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <ArrowDown className="size-3.5" aria-hidden="true" />
              <span>Pesan terbaru</span>
            </button>
          </div>
        ) : null}

        {/* Floating Bottom ChatGPT / Gemini Composer */}
        <div className="shrink-0 border-t border-border/70 bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-5">
          <div className="mx-auto w-full max-w-3xl">
            <form
              ref={composerFormRef}
              method="POST"
              onSubmit={handleComposerSubmit}
              className="rounded-2xl border border-border bg-card shadow-xs transition-colors focus-within:border-primary/60"
            >
              <label htmlFor={composerId} className="sr-only">
                Tulis pesan untuk {activeAgentMeta.displayName}
              </label>
              <textarea
                ref={composerInputRef}
                id={composerId}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                maxLength={4000}
                disabled={sendMut.isPending || runtime.killSwitch}
                placeholder={`Tanya ${activeAgentMeta.displayName} apa saja tentang operasional Ebrystore...`}
                className="block h-auto min-h-[2.5lh] max-h-[10lh] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground [field-sizing:content] focus:outline-none disabled:opacity-60"
              />

              <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="truncate font-medium text-foreground">
                    {activeAgentMeta.displayName}
                  </span>
                  <span className="hidden text-muted-foreground sm:inline">
                    · {useRag ? "RAG aktif" : "RAG mati"}
                  </span>
                  {composerText.length > 2500 ? (
                    <span className="font-mono tabular-nums">
                      {composerText.length.toLocaleString("id-ID")} / 4.000
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="hidden text-[11px] text-muted-foreground sm:inline">
                    Enter kirim · Shift+Enter baris baru
                  </span>
                  <button
                    type="submit"
                    aria-label="Kirim pesan"
                    disabled={sendMut.isPending || runtime.killSwitch || !composerText.trim()}
                    className="inline-flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
                  >
                    {sendMut.isPending ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowUp className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </form>

            <div className="mt-2 flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
              <p>
                AI bersifat read-only terhadap saldo, rekber, dan RBAC. Verifikasi selalu keputusan penting.
              </p>
              <span role="status" aria-live="polite" className="sr-only">
                {liveStatus}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Native <dialog> Confirmation for Deleting a Chat Session */}
      <AiConfirmDialog
        open={Boolean(pendingDeleteSession)}
        title="Hapus percakapan ini?"
        description={
          pendingDeleteSession
            ? `Sesi "${pendingDeleteSession.title}" akan diarsipkan dan disembunyikan dari daftar riwayat AI Chat Anda.`
            : ""
        }
        confirmLabel="Hapus Percakapan"
        destructive
        busy={deleteMut.isPending}
        onConfirm={() => {
          if (pendingDeleteSession) deleteMut.mutate(pendingDeleteSession.id);
        }}
        onClose={() => setPendingDeleteSession(null)}
      />
    </div>
  );
}
