import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  GitBranch,
  Hash,
  Headphones,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import {
  createCsTicket,
  listCsTicketMessages,
  listStaffChatWorkspace,
  replyCsTicket,
  sendStaffChannelMessage,
} from "@/lib/staff/staff-comms-flow.functions";
import { reviewLeaveRequest, reviewReimbursement } from "@/lib/staff/staff-erp.functions";
import { cn } from "@/lib/utils";

export function StaffChatCsView() {
  const queryClient = useQueryClient();
  const fetchChatFn = useServerFn(listStaffChatWorkspace);
  const sendChannelMsgFn = useServerFn(sendStaffChannelMessage);
  const fetchTicketMsgsFn = useServerFn(listCsTicketMessages);
  const createTicketFn = useServerFn(createCsTicket);
  const replyTicketFn = useServerFn(replyCsTicket);
  const reviewLeaveFn = useServerFn(reviewLeaveRequest);
  const reviewReimbFn = useServerFn(reviewReimbursement);

  const [paneTab, setPaneTab] = useState<"team" | "cs">("team");
  const [channelSlug, setChannelSlug] = useState("umum");
  const [msgBody, setMsgBody] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketReply, setTicketReply] = useState("");
  const [internalWhisper, setInternalWhisper] = useState(false);

  // Quick create ticket form
  const [newTicketOpen, setNewTicketOpen] = useState(false);
  const [custName, setCustName] = useState("");
  const [custContact, setCustContact] = useState("");
  const [ticketSubj, setTicketSubj] = useState("");
  const [ticketFirstMsg, setTicketFirstMsg] = useState("");
  const [ticketChannel, setTicketChannel] = useState<"web_chat" | "whatsapp_handover" | "po_custom" | "complaint">("whatsapp_handover");

  const { data, isPending } = useQuery({
    queryKey: ["staff-chat-workspace", channelSlug],
    queryFn: () => fetchChatFn({ data: { channelSlug } }),
    staleTime: 10_000,
  });

  const ticketMsgsQ = useQuery({
    queryKey: ["staff-cs-ticket-msgs", selectedTicketId],
    queryFn: () => fetchTicketMsgsFn({ data: { ticketId: selectedTicketId! } }),
    enabled: Boolean(selectedTicketId),
    staleTime: 5_000,
  });

  // Supabase Realtime Live Subscription untuk Chat Tim & Unified CS Inbox!
  useEffect(() => {
    const channel = supabase
      .channel("staff-chat-cs-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "staff_channel_messages" },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["staff-chat-workspace", channelSlug] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cs_tickets" },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["staff-chat-workspace", channelSlug] });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "cs_ticket_messages" },
        () => {
          if (selectedTicketId) {
            void queryClient.invalidateQueries({ queryKey: ["staff-cs-ticket-msgs", selectedTicketId] });
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [channelSlug, queryClient, selectedTicketId]);

  const sendMsgMut = useMutation({
    mutationFn: () => {
      if (!data?.activeChannel?.id) throw new Error("Channel tidak ditemukan.");
      return sendChannelMsgFn({ data: { channelId: data.activeChannel.id, body: msgBody.trim() } });
    },
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setMsgBody("");
      if (res.triggeredRunId) {
        toast.success("Perintah /flow berhasil dijalankan di EbryFlow Engine.");
      } else if ("aiMentionHandle" in res && res.aiMentionHandle) {
        toast.success(`@${res.aiMentionHandle} membalas via 9Router.`);
      }
      void queryClient.invalidateQueries({ queryKey: ["staff-chat-workspace", channelSlug] });
    },
  });

  const createTicketMut = useMutation({
    mutationFn: () =>
      createTicketFn({
        data: {
          channel: ticketChannel,
          customerName: custName.trim(),
          customerContact: custContact.trim() || undefined,
          subject: ticketSubj.trim(),
          priority: ticketChannel === "complaint" ? "urgent" : "high",
          initialMessage: ticketFirstMsg.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Tiket ${res.ticket.ticket_number} dibuat & diarahkan ke CS Online.`);
      setNewTicketOpen(false);
      setCustName("");
      setCustContact("");
      setTicketSubj("");
      setTicketFirstMsg("");
      setSelectedTicketId(res.ticket.id);
      void queryClient.invalidateQueries({ queryKey: ["staff-chat-workspace", channelSlug] });
    },
  });

  const replyTicketMut = useMutation({
    mutationFn: (nextStatus?: "resolved" | "escalated") =>
      replyTicketFn({
        data: {
          ticketId: selectedTicketId!,
          body: ticketReply.trim(),
          isInternalNote: internalWhisper,
          nextStatus,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setTicketReply("");
      void queryClient.invalidateQueries({ queryKey: ["staff-cs-ticket-msgs", selectedTicketId] });
      void queryClient.invalidateQueries({ queryKey: ["staff-chat-workspace", channelSlug] });
    },
  });

  async function handleChatApprovalAction(
    kind: string,
    targetId: string,
    decision: "approved" | "rejected",
  ) {
    if (kind === "leave") {
      const res = await reviewLeaveFn({ data: { requestId: targetId, decision } });
      if (!res.ok) return toast.error(res.error);
      toast.success(`Pengajuan cuti/lembur ${decision === "approved" ? "disetujui" : "ditolak"} dari chat.`);
    } else if (kind === "reimbursement") {
      const res = await reviewReimbFn({ data: { reimbursementId: targetId, decision } });
      if (!res.ok) return toast.error(res.error);
      toast.success(`Klaim reimbursement ${decision === "approved" ? "disetujui" : "ditolak"} dari chat.`);
    }
    void queryClient.invalidateQueries({ queryKey: ["staff-chat-workspace", channelSlug] });
  }

  if (isPending || !data) {
    return <div className="h-[520px] animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  const channels = data.channels as Array<{ id: string; slug: string; name: string; description: string }>;
  const messages = data.messages as Array<{
    id: string;
    sender_name: string;
    sender_role: string;
    message_type: string;
    body: string;
    metadata_json?: Record<string, unknown>;
    created_at: string;
  }>;
  const tickets = data.tickets as Array<{
    id: string;
    ticket_number: string;
    channel: string;
    customer_name: string;
    customer_contact_masked: string | null;
    subject: string;
    priority: string;
    status: string;
    sla_due_at: string;
  }>;
  const canned = data.cannedReplies as Array<{ id: string; shortcut: string; title: string; body: string }>;
  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) ?? tickets[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
            Real-Time Communication Hub
          </p>
          <h1 className="font-display text-xl font-bold tracking-[-0.025em]">
            Chat Internal Tim &amp; Unified CS Inbox
          </h1>
        </div>
        <div className="inline-flex rounded-full border border-[var(--staff-border)] bg-[var(--staff-surface)] p-1">
          <button
            type="button"
            onClick={() => setPaneTab("team")}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold",
              paneTab === "team" ? "bg-[#C6F432] text-[#08090A]" : "text-[var(--staff-ink-muted)]",
            )}
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            <span>Chat Tim Real-Time</span>
          </button>
          <button
            type="button"
            onClick={() => setPaneTab("cs")}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold",
              paneTab === "cs" ? "bg-[#C6F432] text-[#08090A]" : "text-[var(--staff-ink-muted)]",
            )}
          >
            <Headphones className="size-3.5" aria-hidden="true" />
            <span>Unified CS Inbox ({tickets.length})</span>
          </button>
        </div>
      </div>

      {paneTab === "team" ? (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Channels List */}
          <div className="staff-card space-y-1.5 p-3.5 lg:col-span-3">
            <p className="px-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--staff-ink-muted)]">
              Channel Divisi
            </p>
            {channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setChannelSlug(ch.slug)}
                className={cn(
                  "flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left transition-colors",
                  channelSlug === ch.slug
                    ? "bg-[#C6F432]/25 font-semibold text-[#0A0A0B] dark:text-[#C6F432]"
                    : "text-[var(--staff-ink-muted)] hover:bg-[var(--staff-surface)]",
                )}
              >
                <Hash className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{ch.name.replace(/^#/, "")}</p>
                  <p className="line-clamp-1 text-[10.5px] opacity-75">{ch.description}</p>
                </div>
              </button>
            ))}

            <div className="mt-4 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-[11px] text-[var(--staff-ink-muted)]">
              <p className="flex items-center gap-1 font-semibold text-[var(--staff-ink)]">
                <GitBranch className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                <span>Chat-to-Flow Command</span>
              </p>
              <p className="mt-1">
                Ketik <code className="font-mono">/flow shift-handover-briefing</code> untuk memicu EbryFlow langsung dari chat!
              </p>
            </div>
          </div>

          {/* Live Message Stream */}
          <div className="staff-card flex h-[540px] flex-col overflow-hidden lg:col-span-9">
            <div className="flex items-center justify-between border-b border-[var(--staff-border)] px-4 py-3">
              <div>
                <h2 className="font-display text-sm font-bold">{data.activeChannel?.name ?? "#umum"}</h2>
                <p className="text-[11px] text-[var(--staff-ink-muted)]">
                  {data.activeChannel?.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMsgBody("/flow shift-handover-briefing Ringkasan shift aktif")}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[var(--staff-border)] px-3 text-[11px] font-semibold hover:bg-[var(--staff-surface)]"
              >
                <GitBranch className="size-3 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                <span>Sisipkan /flow</span>
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {messages.length === 0 ? (
                <p className="py-12 text-center text-xs text-[var(--staff-ink-muted)]">
                  Belum ada percakapan di channel ini. Mulai koordinasi tim sekarang.
                </p>
              ) : (
                messages.map((m) => {
                  const meta = m.metadata_json ?? {};
                  const isApproval = m.message_type === "approval_card" && meta.status === "pending";
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "rounded-2xl border p-3 text-xs",
                        m.message_type === "flow_result"
                          ? "border-[#3B6300]/35 bg-[#C6F432]/15"
                          : m.message_type === "approval_card"
                            ? "border-amber-500/35 bg-amber-500/[0.06]"
                            : "border-[var(--staff-border)] bg-[var(--staff-surface)]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          {m.sender_name}{" "}
                          <span className="font-normal text-[var(--staff-ink-muted)]">
                            · {m.sender_role}
                          </span>
                        </span>
                        <span className="font-mono text-[10px] text-[var(--staff-ink-muted)]">
                          {new Date(m.created_at).toLocaleTimeString("id-ID", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed">{m.body}</p>
                      {isApproval && data.canApprove && typeof meta.targetId === "string" ? (
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleChatApprovalAction(
                                String(meta.approvalKind ?? ""),
                                String(meta.targetId),
                                "approved",
                              )
                            }
                            className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[#C6F432] px-3 text-[11px] font-bold text-[#08090A]"
                          >
                            <Check className="size-3.5" aria-hidden="true" />
                            <span>Setuju</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleChatApprovalAction(
                                String(meta.approvalKind ?? ""),
                                String(meta.targetId),
                                "rejected",
                              )
                            }
                            className="inline-flex min-h-8 items-center gap-1 rounded-full border border-destructive/40 px-3 text-[11px] font-semibold text-destructive hover:bg-destructive/10"
                          >
                            <X className="size-3.5" aria-hidden="true" />
                            <span>Tolak</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (msgBody.trim()) sendMsgMut.mutate();
              }}
              className="flex items-center gap-2 border-t border-[var(--staff-border)] bg-[var(--staff-card)] p-3"
            >
              <input
                type="text"
                value={msgBody}
                onChange={(e) => setMsgBody(e.target.value)}
                placeholder="Tulis pesan tim, sebut @nadia-cs / @raka-ops / #ORD-123, atau /flow <slug>..."
                className="min-h-10 flex-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3.5 text-xs outline-none focus:border-[#3B6300] dark:focus:border-[#C6F432]"
              />
              <button
                type="submit"
                disabled={!msgBody.trim() || sendMsgMut.isPending}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] disabled:opacity-45"
              >
                <Send className="size-3.5" aria-hidden="true" />
                <span>Kirim</span>
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Unified CS Inbox (Web Chat + Handover WA CS + PO Custom + Canned Replies) */
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="staff-card space-y-3 p-3.5 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold">Antrean Tiket CS</p>
              <button
                type="button"
                onClick={() => setNewTicketOpen((v) => !v)}
                className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[#C6F432] px-3 text-[11px] font-semibold text-[#08090A]"
              >
                <Plus className="size-3" aria-hidden="true" />
                <span>Tiket Baru</span>
              </button>
            </div>

            {newTicketOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createTicketMut.mutate();
                }}
                className="space-y-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3"
              >
                <select
                  value={ticketChannel}
                  onChange={(e) => setTicketChannel(e.target.value as typeof ticketChannel)}
                  className="min-h-8 w-full rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 text-xs"
                >
                  <option value="whatsapp_handover">Handover WhatsApp CS</option>
                  <option value="web_chat">Chat Produk Web</option>
                  <option value="po_custom">PO Custom</option>
                  <option value="complaint">Komplain Escrow</option>
                </select>
                <input
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Nama pelanggan"
                  className="min-h-8 w-full rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <input
                  value={custContact}
                  onChange={(e) => setCustContact(e.target.value)}
                  placeholder="No. WA / email (otomatis ter-masking UU PDP)"
                  className="min-h-8 w-full rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <input
                  required
                  value={ticketSubj}
                  onChange={(e) => setTicketSubj(e.target.value)}
                  placeholder="Subjek kendala"
                  className="min-h-8 w-full rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <textarea
                  required
                  rows={2}
                  value={ticketFirstMsg}
                  onChange={(e) => setTicketFirstMsg(e.target.value)}
                  placeholder="Ringkasan pesan pertama pelanggan..."
                  className="w-full rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] p-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={createTicketMut.isPending}
                  className="min-h-8 w-full rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
                >
                  Buat &amp; Auto-Assign CS
                </button>
              </form>
            ) : null}

            {/* Live WA Handover queue tanpa butuh settings.manage */}
            {(data.waHandovers as Array<{ id: string; pushName: string; contactMasked: string }>).length > 0 ? (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.06] p-2.5">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-amber-800 dark:text-amber-300">
                  Antrean Handover WhatsApp AI ({data.waHandovers.length})
                </p>
                <div className="mt-1.5 space-y-1">
                  {(data.waHandovers as Array<{ id: string; pushName: string; contactMasked: string }>).map(
                    (w) => (
                      <div key={w.id} className="flex items-center justify-between text-[11px]">
                        <span className="truncate font-medium">
                          {w.pushName} ({w.contactMasked})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewTicketOpen(true);
                            setTicketChannel("whatsapp_handover");
                            setCustName(w.pushName);
                            setTicketSubj(`Handover WA: ${w.pushName}`);
                          }}
                          className="font-semibold text-[#3B6300] hover:underline dark:text-[#C6F432]"
                        >
                          Ambil
                        </button>
                      </div>
                    ),
                  )}
                </div>
              </div>
            ) : null}

            <div className="max-h-[420px] space-y-1.5 overflow-y-auto">
              {tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTicketId(t.id)}
                  className={cn(
                    "w-full rounded-xl border p-2.5 text-left transition-colors",
                    selectedTicket?.id === t.id
                      ? "border-[#3B6300] bg-[#C6F432]/20 dark:border-[#C6F432]"
                      : "border-[var(--staff-border)] bg-[var(--staff-surface)] hover:bg-[var(--staff-card)]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="font-mono font-bold">{t.ticket_number}</span>
                    <span className="rounded-full bg-foreground/10 px-2 py-0.5 font-semibold">
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs font-bold">{t.subject}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--staff-ink-muted)]">
                    {t.customer_name} · {t.customer_contact_masked ?? "Masked"}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="staff-card flex h-[540px] flex-col overflow-hidden lg:col-span-8">
            {selectedTicket ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--staff-border)] px-4 py-3">
                  <div>
                    <p className="font-display text-sm font-bold">
                      {selectedTicket.ticket_number} · {selectedTicket.subject}
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] text-[var(--staff-ink-muted)]">
                      <ShieldCheck className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                      <span>
                        {selectedTicket.customer_name} ({selectedTicket.customer_contact_masked ?? "Terproteksi UU PDP"})
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => replyTicketMut.mutate("escalated")}
                      disabled={!ticketReply.trim()}
                      className="min-h-8 rounded-full border border-amber-500/40 px-3 text-[11px] font-semibold text-amber-700 dark:text-amber-300 disabled:opacity-45"
                    >
                      Eskalasi
                    </button>
                    <button
                      type="button"
                      onClick={() => replyTicketMut.mutate("resolved")}
                      disabled={!ticketReply.trim()}
                      className="min-h-8 rounded-full bg-[#C6F432] px-3 text-[11px] font-semibold text-[#08090A] disabled:opacity-45"
                    >
                      Balas &amp; Selesai
                    </button>
                  </div>
                </div>

                {/* Canned Replies Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2">
                  {canned.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setTicketReply(c.body)}
                      className="shrink-0 rounded-full border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 py-1 font-mono text-[10.5px] font-semibold hover:border-[#3B6300]"
                    >
                      {c.shortcut}
                    </button>
                  ))}
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                  {((ticketMsgsQ.data?.messages ?? []) as Array<{
                    id: string;
                    sender_type: string;
                    sender_name: string;
                    body: string;
                    is_internal_note: boolean;
                    created_at: string;
                  }>).map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        "max-w-[85%] rounded-2xl border p-3 text-xs",
                        m.is_internal_note
                          ? "ml-auto border-amber-500/40 bg-amber-500/10"
                          : m.sender_type === "staff"
                            ? "ml-auto border-[#3B6300]/35 bg-[#C6F432]/20"
                            : "border-[var(--staff-border)] bg-[var(--staff-surface)]",
                      )}
                    >
                      <p className="text-[10.5px] font-bold">
                        {m.sender_name} {m.is_internal_note ? "(Catatan Internal Whisper)" : ""}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed">{m.body}</p>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (ticketReply.trim()) replyTicketMut.mutate(undefined);
                  }}
                  className="space-y-2 border-t border-[var(--staff-border)] p-3"
                >
                  <label className="inline-flex items-center gap-2 text-[11px] text-[var(--staff-ink-muted)]">
                    <input
                      type="checkbox"
                      checked={internalWhisper}
                      onChange={(e) => setInternalWhisper(e.target.checked)}
                    />
                    <span>Kirim sebagai Catatan Internal (tidak terlihat pelanggan)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={ticketReply}
                      onChange={(e) => setTicketReply(e.target.value)}
                      placeholder="Tulis balasan ke pelanggan atau pilih template /shortcut di atas..."
                      className="min-h-10 flex-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs outline-none focus:border-[#3B6300]"
                    />
                    <button
                      type="submit"
                      disabled={!ticketReply.trim() || replyTicketMut.isPending}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] disabled:opacity-45"
                    >
                      <Send className="size-3.5" aria-hidden="true" />
                      <span>Kirim</span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <div className="grid flex-1 place-items-center p-8 text-center text-xs text-[var(--staff-ink-muted)]">
                Pilih tiket di panel kiri atau klik &quot;Tiket Baru&quot; untuk mulai menangani pelanggan.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
