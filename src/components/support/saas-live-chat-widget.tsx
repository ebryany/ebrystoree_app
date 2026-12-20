import "@/styles/support-saas.css";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Headphones,
  Loader2,
  MessagesSquare,
  Plus,
  RefreshCw,
  Send,
  X,
} from "@/components/icons/lucide-compat";

import { useSession } from "@/hooks/use-session";
import {
  getPublicCsChatThread,
  getPublicCsWidgetStatus,
  PUBLIC_CS_TOPICS,
  sendPublicCsMessage,
  startPublicCsChat,
  type PublicCsMessageDTO,
  type PublicCsTicketDTO,
  type PublicCsTopicId,
} from "@/lib/public-live-chat.functions";
import { cn, safeExternalHref } from "@/lib/utils";

const STORAGE_KEY = "ebry:public-cs-ticket:v1";
const OPEN_EVENT_NAME = "ebry:open-live-chat";

type StoredTicketSession = {
  ticketId: string;
  ticketToken: string;
  ticketNumber: string;
};

export function triggerPublicLiveChatOpen(options?: {
  topic?: PublicCsTopicId;
  prefillMessage?: string;
}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(OPEN_EVENT_NAME, {
      detail: options ?? {},
    }),
  );
}

function readStoredTicket(): StoredTicketSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTicketSession>;
    if (
      typeof parsed.ticketId === "string" &&
      typeof parsed.ticketToken === "string" &&
      typeof parsed.ticketNumber === "string"
    ) {
      return {
        ticketId: parsed.ticketId,
        ticketToken: parsed.ticketToken,
        ticketNumber: parsed.ticketNumber,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredTicket(session: StoredTicketSession | null) {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Abaikan jika sessionStorage dibatasi
  }
}

function formatChatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

let cachedSupportsDisplayTransition: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (cachedSupportsDisplayTransition !== undefined) return cachedSupportsDisplayTransition;
  if (
    typeof window === "undefined" ||
    !window.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  cachedSupportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return cachedSupportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
}

/**
 * Widget Live Chat Customer Service bergaya SaaS untuk Beranda & Pusat Bantuan.
 *
 * - Terhubung nyata ke `public.cs_tickets` / `public.cs_ticket_messages` serta
 *   antrean Unified CS Inbox di `staff.ebrystore.com/chat`.
 * - Menggunakan non-modal `<dialog popover="manual">` (Modern Web Guidance `dialog`
 *   Rule 2 + `animate-to-from-top-layer`) agar pengguna tetap bisa menjelajahi
 *   halaman sembari berkonsultasi dengan tim CS.
 */
export function SaasLiveChatWidget({
  contextLabel = "Beranda",
}: {
  contextLabel?: string;
}) {
  const { user } = useSession();
  const titleId = useId();
  const nameId = useId();
  const contactId = useId();
  const refId = useId();
  const msgId = useId();
  const replyId = useId();

  const panelRef = useRef<HTMLDialogElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchStatusFn = useServerFn(getPublicCsWidgetStatus);
  const startChatFn = useServerFn(startPublicCsChat);
  const readThreadFn = useServerFn(getPublicCsChatThread);
  const sendMsgFn = useServerFn(sendPublicCsMessage);

  const [isOpen, setIsOpen] = useState(false);
  const [supportsPopover, setSupportsPopover] = useState(true);
  const [stored, setStored] = useState<StoredTicketSession | null>(null);
  const [ticket, setTicket] = useState<PublicCsTicketDTO | null>(null);
  const [messages, setMessages] = useState<PublicCsMessageDTO[]>([]);
  const [liveStatusNotice, setLiveStatusNotice] = useState("");

  // Pre-chat form state
  const [topic, setTopic] = useState<PublicCsTopicId>("pembayaran");
  const [visitorName, setVisitorName] = useState("");
  const [visitorContact, setVisitorContact] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [firstMessage, setFirstMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [formError, setFormError] = useState("");

  // Active thread composer state
  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState("");

  const statusQ = useQuery({
    queryKey: ["public-cs-widget-status"],
    queryFn: () => fetchStatusFn(),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (typeof HTMLElement !== "undefined") {
      setSupportsPopover(Object.hasOwn(HTMLElement.prototype, "popover"));
    }
    setStored(readStoredTicket());
  }, []);

  // Pre-fill nama & email dari sesi login bila tersedia
  useEffect(() => {
    if (!user) return;
    const metaName =
      typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
    if (metaName && !visitorName) setVisitorName(metaName);
    if (user.email && !visitorContact) setVisitorContact(user.email);
  }, [user, visitorContact, visitorName]);

  const openPanel = useCallback(() => {
    setIsOpen(true);
    const el = panelRef.current;
    if (el) {
      el.removeAttribute("data-closing");
      if (supportsPopover && typeof el.showPopover === "function") {
        try {
          if (!el.matches(":popover-open")) el.showPopover();
        } catch {
          // fallback attribute tetap membuka panel
        }
      }
    }
  }, [supportsPopover]);

  const closePanel = useCallback(async () => {
    const el = panelRef.current;
    if (el && supportsPopover && typeof el.hidePopover === "function") {
      try {
        if (el.matches(":popover-open")) {
          if (!supportsTopLayerExit()) {
            el.setAttribute("data-closing", "");
            const animations = el.getAnimations({ subtree: true });
            if (animations.length > 0) {
              await Promise.race([
                Promise.allSettled(animations.map((a) => a.finished)),
                new Promise((r) => window.setTimeout(r, 400)),
              ]);
            }
            el.removeAttribute("data-closing");
          }
          el.hidePopover();
        }
      } catch {
        // abaikan jika sudah tertutup
      }
    }
    setIsOpen(false);
    launcherRef.current?.focus();
  }, [supportsPopover]);

  // Dengarkan event programmatic open dari tombol di /bantuan
  useEffect(() => {
    function onOpenRequest(ev: Event) {
      const detail = (ev as CustomEvent<{ topic?: PublicCsTopicId; prefillMessage?: string }>)
        .detail;
      if (detail?.topic) setTopic(detail.topic);
      if (detail?.prefillMessage) setFirstMessage(detail.prefillMessage);
      openPanel();
    }
    window.addEventListener(OPEN_EVENT_NAME, onOpenRequest);
    return () => window.removeEventListener(OPEN_EVENT_NAME, onOpenRequest);
  }, [openPanel]);

  const loadThread = useCallback(
    async (sess: StoredTicketSession) => {
      const res = await readThreadFn({
        data: { ticketId: sess.ticketId, ticketToken: sess.ticketToken },
      });
      if (!res.ok) {
        saveStoredTicket(null);
        setStored(null);
        setTicket(null);
        setMessages([]);
        return;
      }
      setTicket(res.ticket);
      setMessages((prev) => {
        if (res.messages.length > prev.length && prev.length > 0) {
          const newest = res.messages[res.messages.length - 1];
          if (newest?.senderType === "staff") {
            setLiveStatusNotice(`Balasan baru dari ${newest.senderName}.`);
          }
        }
        return res.messages;
      });
    },
    [readThreadFn],
  );

  // Sinkronkan pesan hanya saat widget terbuka & memiliki tiket aktif
  useEffect(() => {
    if (!isOpen || !stored) return;
    void loadThread(stored);
    const timer = window.setInterval(() => {
      void loadThread(stored);
    }, 6_000);
    return () => window.clearInterval(timer);
  }, [isOpen, loadThread, stored]);

  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [isOpen, messages.length]);

  const startMut = useMutation({
    mutationFn: () =>
      startChatFn({
        data: {
          topic,
          name: visitorName.trim(),
          contact: visitorContact.trim() || undefined,
          orderRef: orderRef.trim() || undefined,
          message: firstMessage.trim(),
          website: honeypot || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setFormError("");
      const nextSession: StoredTicketSession = {
        ticketId: res.ticket.id,
        ticketToken: res.ticketToken,
        ticketNumber: res.ticket.ticketNumber,
      };
      saveStoredTicket(nextSession);
      setStored(nextSession);
      setTicket(res.ticket);
      setMessages(res.messages);
      setFirstMessage("");
      setLiveStatusNotice(`Sesi live chat dimulai dengan nomor ${res.ticket.ticketNumber}.`);
    },
    onError: () => {
      setFormError("Gagal terhubung ke layanan Customer Support. Coba lagi.");
    },
  });

  const replyMut = useMutation({
    mutationFn: () => {
      if (!stored) throw new Error("NO_SESSION");
      return sendMsgFn({
        data: {
          ticketId: stored.ticketId,
          ticketToken: stored.ticketToken,
          body: replyText.trim(),
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        setReplyError(res.error);
        return;
      }
      setReplyError("");
      setReplyText("");
      setMessages((prev) => [...prev, res.message]);
    },
    onError: () => {
      setReplyError("Pesan gagal terkirim. Periksa koneksi Anda lalu coba lagi.");
    },
  });

  function handleStartSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    if (visitorName.trim().length < 2) {
      setFormError("Masukkan nama minimal 2 karakter agar tim CS dapat menyapa Anda.");
      return;
    }
    if (firstMessage.trim().length < 3) {
      setFormError("Tulis detail pertanyaan atau kendala Anda terlebih dahulu.");
      return;
    }
    startMut.mutate();
  }

  function handleReplySubmit(e: FormEvent) {
    e.preventDefault();
    setReplyError("");
    if (!replyText.trim()) return;
    replyMut.mutate();
  }

  function handlePanelKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      void closePanel();
    }
  }

  function startFreshTicket() {
    saveStoredTicket(null);
    setStored(null);
    setTicket(null);
    setMessages([]);
    setReplyError("");
    setFormError("");
  }

  const onlineStaffCount = statusQ.data?.onlineStaffCount ?? 0;
  const operatingHours = statusQ.data?.operatingHours ?? null;
  const whatsappHref = safeExternalHref(statusQ.data?.whatsappHref ?? "") ?? null;

  return (
    <>
      {/* Live region sopan untuk balasan CS masuk */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveStatusNotice}
      </div>

      {/* Non-Modal Floating SaaS Live Chat Panel */}
      <dialog
        ref={panelRef}
        popover="manual"
        aria-labelledby={titleId}
        data-fallback-open={!supportsPopover && isOpen ? "true" : undefined}
        onKeyDown={handlePanelKeyDown}
        className="ebry-livechat-panel"
      >
        <div className="flex max-h-[min(80dvh,620px)] flex-col overflow-hidden rounded-2xl border border-[#E2E4DF] bg-[#FFFFFF] text-[#0A0A0B] shadow-[0_18px_48px_rgba(10,10,11,0.14)] dark:border-[#24272D] dark:bg-[#0E0F11] dark:text-[#EDEDEF] dark:shadow-[0_22px_54px_rgba(0,0,0,0.52)]">
          {/* Header Precision SaaS Adaptif Terang (tanpa blok hitam paksa di Light Mode) */}
          <div className="flex items-start justify-between gap-3 border-b border-[#E6E6E3] bg-[#F7F8F5] px-4 py-3.5 dark:border-[#1F2125] dark:bg-[#141518]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#C6F432] text-[#08090A]">
                <Headphones className="size-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="truncate font-display text-sm font-bold tracking-[-0.02em]"
                >
                  Live Chat CS Ebrystore
                </h2>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#5B5E66] dark:text-[#9BA1AB]">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "inline-block size-2 shrink-0 rounded-full",
                      onlineStaffCount > 0 ? "bg-[#3B6300] dark:bg-[#C6F432]" : "bg-[#8A8F98]",
                    )}
                  />
                  <span className="truncate">
                    {onlineStaffCount > 0
                      ? `${onlineStaffCount} staf CS aktif siap membantu`
                      : operatingHours || "Tinggalkan pesan, tim CS membalas di jam kerja"}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {stored ? (
                <button
                  type="button"
                  onClick={startFreshTicket}
                  aria-label="Mulai percakapan baru"
                  title="Percakapan baru"
                  className="grid size-9 place-items-center rounded-xl text-[#5B5E66] transition-colors hover:bg-[#EAECE7] hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] dark:text-[#9BA1AB] dark:hover:bg-[#1F2125] dark:hover:text-[#EDEDEF] dark:focus-visible:ring-[#C6F432]"
                >
                  <Plus className="size-4" aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void closePanel()}
                aria-label="Tutup jendela Live Chat CS"
                className="grid size-9 place-items-center rounded-xl text-[#5B5E66] transition-colors hover:bg-[#EAECE7] hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] dark:text-[#9BA1AB] dark:hover:bg-[#1F2125] dark:hover:text-[#EDEDEF] dark:focus-visible:ring-[#C6F432]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Body: Percakapan Aktif atau Form Mulai Cepat */}
          {stored && ticket ? (
            <>
              {/* Strip Info Tiket */}
              <div className="flex items-center justify-between gap-2 border-b border-[#ECECE9] bg-[#FBFBFA] px-4 py-2 text-[11px] dark:border-[#1B1D21] dark:bg-[#111214]">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="rounded-md bg-[#F0F9D6] px-2 py-0.5 font-mono font-semibold text-[#2E4D00] dark:bg-[#1D2412] dark:text-[#C6F432]">
                    {ticket.ticketNumber}
                  </span>
                  <span className="truncate text-[#5B5E66] dark:text-[#9BA1AB]">
                    {ticket.status === "resolved" || ticket.status === "closed"
                      ? "Selesai"
                      : "Terhubung ke tim CS"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadThread(stored)}
                  aria-label="Muat ulang balasan terbaru"
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#3B6300] hover:bg-[#F0F9D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] dark:text-[#C6F432] dark:hover:bg-[#1D2412]"
                >
                  <RefreshCw className="size-3" aria-hidden="true" />
                  <span>Segarkan</span>
                </button>
              </div>

              {/* Daftar Pesan */}
              <div className="min-h-[220px] flex-1 space-y-2.5 overflow-y-auto overscroll-contain bg-[#FBFBFA] px-4 py-3.5 dark:bg-[#0B0C0E]">
                {messages.map((m) => {
                  if (m.senderType === "system") {
                    return (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[#E6E6E3] bg-[#FFFFFF] px-3 py-2 text-[11.5px] leading-relaxed text-[#5B5E66] dark:border-[#1F2125] dark:bg-[#141518] dark:text-[#9BA1AB]"
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-[#2E4D00] dark:text-[#C6F432]">
                          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>{m.senderName}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p>
                      </div>
                    );
                  }

                  const isCustomer = m.senderType === "customer";
                  return (
                    <div
                      key={m.id}
                      className={cn("flex flex-col", isCustomer ? "items-end" : "items-start")}
                    >
                      <span className="mb-1 px-1 text-[10.5px] text-[#5B5E66] dark:text-[#9BA1AB]">
                        {isCustomer ? "Anda" : m.senderName} · {formatChatClock(m.createdAt)}
                      </span>
                      <div
                        className={cn(
                          "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words",
                          isCustomer
                            ? "rounded-br-md border border-[#3B6300]/25 bg-[#F0F9D6] text-[#0A0A0B] dark:border-[#C6F432]/30 dark:bg-[#1D2412] dark:text-[#EDEDEF]"
                            : "rounded-bl-md border border-[#E6E6E3] bg-[#FFFFFF] text-[#0A0A0B] dark:border-[#24272D] dark:bg-[#141518] dark:text-[#EDEDEF]",
                        )}
                      >
                        {m.body}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Balasan */}
              <form
                onSubmit={handleReplySubmit}
                className="border-t border-[#E6E6E3] bg-[#FFFFFF] p-3 dark:border-[#1F2125] dark:bg-[#0E0F11]"
              >
                {replyError ? (
                  <p role="alert" className="mb-2 text-xs font-medium text-destructive">
                    {replyError}
                  </p>
                ) : null}
                <div className="flex items-end gap-2">
                  <label htmlFor={replyId} className="sr-only">
                    Tulis pesan ke Customer Service
                  </label>
                  <textarea
                    id={replyId}
                    rows={1}
                    maxLength={2000}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        if (replyText.trim() && !replyMut.isPending) replyMut.mutate();
                      }
                    }}
                    placeholder="Tulis balasan ke tim CS..."
                    className="min-h-11 max-h-28 flex-1 resize-none rounded-xl border border-[#D9DBD6] bg-[#FBFBFA] px-3 py-2.5 text-sm text-[#0A0A0B] outline-none focus-visible:border-[#3B6300] focus-visible:ring-2 focus-visible:ring-[#3B6300]/25 dark:border-[#272A30] dark:bg-[#141518] dark:text-[#EDEDEF] dark:focus-visible:border-[#C6F432]"
                  />
                  <button
                    type="submit"
                    disabled={replyMut.isPending || !replyText.trim()}
                    aria-label="Kirim pesan"
                    className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#C6F432] text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] disabled:opacity-45"
                  >
                    {replyMut.isPending ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <form
              onSubmit={handleStartSubmit}
              className="flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-3.5"
            >
              <p className="text-xs leading-relaxed text-[#5B5E66] dark:text-[#9BA1AB]">
                Pilih topik lalu kirim pesan langsung ke tim Customer Support Ebrystore. Pesan Anda
                masuk real-time ke meja CS kami tanpa wajib membuat akun.
              </p>

              {/* Pilihan Topik Cepat */}
              <fieldset>
                <legend className="text-[11.5px] font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">
                  Topik bantuan
                </legend>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {PUBLIC_CS_TOPICS.map((item) => {
                    const selected = topic === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setTopic(item.id)}
                        className={cn(
                          "inline-flex min-h-9 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] dark:focus-visible:ring-[#C6F432]",
                          selected
                            ? "border-[#3B6300] bg-[#F0F9D6] font-semibold text-[#2E4D00] dark:border-[#C6F432] dark:bg-[#1D2412] dark:text-[#C6F432]"
                            : "border-[#E2E4DF] bg-[#FBFBFA] text-[#5B5E66] hover:border-[#0A0A0B]/30 hover:text-[#0A0A0B] dark:border-[#24272D] dark:bg-[#141518] dark:text-[#9BA1AB] dark:hover:text-[#EDEDEF]",
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Honeypot tersembunyi untuk bot */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor={`${msgId}-hp`}>Website</label>
                <input
                  id={`${msgId}-hp`}
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={nameId}
                    className="block text-[11.5px] font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]"
                  >
                    Nama Anda
                  </label>
                  <input
                    id={nameId}
                    type="text"
                    required
                    autoComplete="name"
                    maxLength={80}
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="mt-1 min-h-10 w-full rounded-xl border border-[#D9DBD6] bg-[#FBFBFA] px-3 text-sm text-[#0A0A0B] outline-none focus-visible:border-[#3B6300] focus-visible:ring-2 focus-visible:ring-[#3B6300]/25 dark:border-[#272A30] dark:bg-[#141518] dark:text-[#EDEDEF] dark:focus-visible:border-[#C6F432]"
                  />
                </div>
                <div>
                  <label
                    htmlFor={contactId}
                    className="block text-[11.5px] font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]"
                  >
                    Email / WA (opsional)
                  </label>
                  <input
                    id={contactId}
                    type="text"
                    autoComplete="email"
                    maxLength={120}
                    value={visitorContact}
                    onChange={(e) => setVisitorContact(e.target.value)}
                    placeholder="Untuk tindak lanjut"
                    className="mt-1 min-h-10 w-full rounded-xl border border-[#D9DBD6] bg-[#FBFBFA] px-3 text-sm text-[#0A0A0B] outline-none focus-visible:border-[#3B6300] focus-visible:ring-2 focus-visible:ring-[#3B6300]/25 dark:border-[#272A30] dark:bg-[#141518] dark:text-[#EDEDEF] dark:focus-visible:border-[#C6F432]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={refId}
                  className="block text-[11.5px] font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]"
                >
                  Nomor pesanan (opsional)
                </label>
                <input
                  id={refId}
                  type="text"
                  maxLength={60}
                  value={orderRef}
                  onChange={(e) => setOrderRef(e.target.value)}
                  placeholder="Misal: EBS-2026... (bila terkait order)"
                  className="mt-1 min-h-10 w-full rounded-xl border border-[#D9DBD6] bg-[#FBFBFA] px-3 font-mono text-xs text-[#0A0A0B] outline-none focus-visible:border-[#3B6300] focus-visible:ring-2 focus-visible:ring-[#3B6300]/25 dark:border-[#272A30] dark:bg-[#141518] dark:text-[#EDEDEF] dark:focus-visible:border-[#C6F432]"
                />
              </div>

              <div>
                <label
                  htmlFor={msgId}
                  className="block text-[11.5px] font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]"
                >
                  Ceritakan kendala atau pertanyaan Anda
                </label>
                <textarea
                  id={msgId}
                  rows={2}
                  required
                  maxLength={2000}
                  value={firstMessage}
                  onChange={(e) => setFirstMessage(e.target.value)}
                  placeholder={`Tulis detail yang ingin dibantu dari halaman ${contextLabel}...`}
                  className="mt-1 w-full resize-none rounded-xl border border-[#D9DBD6] bg-[#FBFBFA] px-3 py-2 text-sm text-[#0A0A0B] outline-none focus-visible:border-[#3B6300] focus-visible:ring-2 focus-visible:ring-[#3B6300]/25 dark:border-[#272A30] dark:bg-[#141518] dark:text-[#EDEDEF] dark:focus-visible:border-[#C6F432]"
                />
              </div>

              {formError ? (
                <p
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive"
                >
                  {formError}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={startMut.isPending}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#C6F432] px-4 text-sm font-bold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] disabled:opacity-50"
              >
                {startMut.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
                <span>{startMut.isPending ? "Menghubungkan ke CS..." : "Mulai Live Chat CS"}</span>
              </button>

              {/* Jalur alternatif jujur & fungsional */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECECE9] pt-3 text-[11.5px] text-[#5B5E66] dark:border-[#1F2125] dark:text-[#9BA1AB]">
                <Link
                  to="/bantuan"
                  onClick={() => void closePanel()}
                  className="inline-flex min-h-9 items-center gap-1 font-medium text-[#0A0A0B] underline-offset-4 hover:text-[#3B6300] hover:underline dark:text-[#EDEDEF] dark:hover:text-[#C6F432]"
                >
                  <span>Pusat bantuan</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
                {whatsappHref ? (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 font-medium text-[#3B6300] underline-offset-4 hover:underline dark:text-[#C6F432]"
                  >
                    <span>Chat via WhatsApp</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                ) : (
                  <Link
                    to="/toko/$slug"
                    params={{ slug: "ebrystore-official" }}
                    onClick={() => void closePanel()}
                    className="inline-flex min-h-9 items-center gap-1 font-medium text-[#3B6300] underline-offset-4 hover:underline dark:text-[#C6F432]"
                  >
                    <span>Chat Ebrystore Official</span>
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </form>
          )}
        </div>
      </dialog>

      {/* Floating SaaS Launcher Button (Bottom-Right) */}
      <div className="ebry-livechat-launcher">
        <button
          ref={launcherRef}
          type="button"
          aria-expanded={isOpen}
          aria-label={isOpen ? "Tutup Live Chat Customer Service" : "Buka Live Chat Customer Service"}
          onClick={() => {
            if (isOpen) {
              void closePanel();
            } else {
              openPanel();
            }
          }}
          className={cn(
            "group inline-flex min-h-12 items-center gap-2.5 rounded-full border px-3.5 py-2 text-sm font-semibold shadow-[0_8px_28px_rgba(10,10,11,0.14)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] focus-visible:ring-offset-2 dark:shadow-[0_12px_34px_rgba(0,0,0,0.48)] dark:focus-visible:ring-[#C6F432]",
            isOpen
              ? "border-[#D6D8D2] bg-[#FFFFFF] text-[#0A0A0B] hover:bg-[#F4F5F2] dark:border-[#2A2D34] dark:bg-[#141518] dark:text-[#EDEDEF]"
              : "border-[#0A0A0B]/12 bg-[#FFFFFF] text-[#0A0A0B] hover:border-[#3B6300]/45 hover:bg-[#FBFBFA] dark:border-[#2A2D34] dark:bg-[#141518] dark:text-[#EDEDEF] dark:hover:border-[#C6F432]/50",
          )}
        >
          <span className="relative grid size-8 shrink-0 place-items-center rounded-full bg-[#C6F432] text-[#08090A]">
            {isOpen ? (
              <X className="size-4" aria-hidden="true" />
            ) : (
              <MessagesSquare className="size-4" aria-hidden="true" />
            )}
            {!isOpen && onlineStaffCount > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-[#FFFFFF] bg-[#3B6300] dark:border-[#141518] dark:bg-[#C6F432]"
              />
            ) : null}
          </span>
          <span className="hidden pr-1 tracking-[-0.015em] sm:inline">
            {isOpen ? "Tutup Chat" : "Live Chat CS"}
          </span>
        </button>
      </div>
    </>
  );
}
