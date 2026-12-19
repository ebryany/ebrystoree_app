import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ClipboardCheck,
  FileCheck2,
  MessageSquareWarning,
  PackageCheck,
  Radio,
  Rocket,
  UserCheck,
  Wallet,
} from "@/components/icons/lucide-compat";
import type { LucideIcon } from "@/components/icons/lucide-compat";

import { realtimeStatusKey, type RealtimeConnectionStatus } from "@/hooks/use-realtime-refresh";
import { cn } from "@/lib/utils";
import { ORDER_STATUS_LABEL } from "@/lib/transaction-labels";

export type LiveEvent = {
  id: string;
  at: string;
  title: string;
  description?: string | null;
  icon: LucideIcon;
  tone: "accent" | "muted" | "danger";
};

const DIGITAL_STAGES = ["awaiting_payment", "payment_under_review", "paid", "completed"] as const;
const SERVICE_STAGES = [
  "awaiting_payment",
  "payment_under_review",
  "paid",
  "waiting_assignment",
  "in_progress",
  "waiting_customer_review",
  "completed",
] as const;

/**
 * Tahap pesanan jasa seller: pembayaran digabung dengan pengerjaan dari
 * work_state kontrak, supaya pembeli melihat satu alur yang utuh.
 */
const MARKETPLACE_STAGES = [
  "awaiting_payment",
  "payment_under_review",
  "paid",
  "awaiting_requirements",
  "in_progress",
  "delivered",
  "accepted",
] as const;

const MARKETPLACE_STAGE_LABEL: Record<string, string> = {
  awaiting_requirements: "Menunggu persetujuan seller",
  in_progress: "Sedang dikerjakan",
  delivered: "Hasil dikirim, menunggu peninjauan",
  accepted: "Diterima pembeli",
  revision_requested: "Revisi sedang dikerjakan",
  complaint_open: "Komplain ditinjau admin",
  refunded: "Dana dikembalikan",
};

const MARKETPLACE_STAGE_ORDER: Record<string, number> = {
  awaiting_payment: 0,
  payment_under_review: 1,
  paid: 2,
  awaiting_requirements: 3,
  in_progress: 4,
  delivered: 5,
  revision_requested: 5,
  complaint_open: 5,
  accepted: 6,
  refunded: 6,
};

/** Tahap aktif pesanan jasa: work_state lebih menentukan daripada order.status. */
export function marketplaceStageKey(orderStatus: string, workState?: string | null): string {
  if (workState === "refunded") return "refunded";
  if (workState === "complaint_open") return "complaint_open";
  if (workState === "accepted") return "accepted";
  if (workState === "revision_requested") return "revision_requested";
  if (workState === "delivered") return "delivered";
  if (workState === "in_progress") return "in_progress";
  if (workState === "awaiting_requirements") {
    return orderStatus === "paid" ? "awaiting_requirements" : orderStatus;
  }
  return orderStatus;
}

const STAGE_ORDER: Record<string, number> = {
  draft: 0,
  awaiting_payment: 0,
  payment_under_review: 1,
  paid: 2,
  waiting_assignment: 3,
  assigned: 3,
  waiting_customer_data: 3,
  queued: 3,
  academic_review: 3,
  in_progress: 4,
  waiting_customer_review: 5,
  completed: 6,
};

/** Jarak waktu relatif dalam Bahasa Indonesia. */
function relative(from: string, now: number): string {
  const diff = Math.max(0, now - new Date(from).getTime());
  const s = Math.floor(diff / 1000);
  if (s < 45) return "baru saja";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} menit lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} hari lalu`;
  return new Date(from).toLocaleDateString("id-ID", { dateStyle: "medium" });
}

/** Jam berjalan supaya label waktu relatif tetap hidup tanpa refetch. */
function useNow(intervalMs = 20000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function buildOrderEvents(input: {
  order: any;
  histories: any[];
  payments?: any[];
  fulfillment?: any;
  serviceEvents?: any[];
  serviceWorkState?: string | null;
}): LiveEvent[] {
  const events: LiveEvent[] = [];
  const { order, histories, payments = [], fulfillment, serviceEvents = [] } = input;

  // Satu momen satu catatan: event jasa yang lebih kaya menggantikan entri
  // generik yang menceritakan hal sama (dibuat, menunggu bayar, selesai).
  const hasServiceCreated = serviceEvents.some((e: any) => e.event_type === "order_created");
  const hasServiceAccepted = serviceEvents.some((e: any) => e.event_type === "accepted");
  const hasPaidPayment = payments.some((p: any) => p.paid_at);

  if (order?.created_at && !hasServiceCreated) {
    events.push({
      id: `order-${order.id}`,
      at: order.created_at,
      title: "Pesanan dibuat",
      description: order.order_number,
      icon: Rocket,
      tone: "muted",
    });
  }

  for (const h of histories ?? []) {
    if (h.new_status === "awaiting_payment" && hasServiceCreated) continue;
    if (h.new_status === "paid" && hasPaidPayment) continue;
    if (h.new_status === "completed" && hasServiceAccepted) continue;
    events.push({
      id: `hist-${h.created_at}-${h.new_status}`,
      at: h.created_at,
      title: ORDER_STATUS_LABEL[h.new_status] ?? h.new_status,
      description: h.public_note ?? null,
      icon: h.new_status === "completed" ? PackageCheck : ClipboardCheck,
      tone: ["cancelled", "disputed", "refund_requested"].includes(h.new_status)
        ? "danger"
        : "accent",
    });
  }

  for (const p of payments) {
    if (p.paid_at) {
      events.push({
        id: `pay-${p.id}`,
        at: p.paid_at,
        title: "Pembayaran terverifikasi",
        description: p.payment_number,
        icon: Wallet,
        tone: "accent",
      });
    }
  }

  // Event pengerjaan jasa seller; sumbernya marketplace_service_events, bukan
  // fulfillment operator, supaya timeline pembeli membaca alur yang sebenarnya.
  for (const e of serviceEvents) {
    const label = MARKETPLACE_EVENT_LABEL[e.event_type] ?? e.event_type;
    const actor =
      e.actor_role === "buyer"
        ? "Pembeli"
        : e.actor_role === "seller"
          ? "Seller"
          : e.actor_role === "system"
            ? "Otomatis"
            : "Admin";
    const detail =
      typeof e.payload?.reason === "string"
        ? e.payload.reason
        : typeof e.payload?.summary === "string"
          ? e.payload.summary
          : typeof e.payload?.due_at === "string"
            ? `Tenggat ${new Date(e.payload.due_at).toLocaleDateString("id-ID", { dateStyle: "medium" })}`
            : null;
    events.push({
      id: `svc-${e.id}`,
      at: e.created_at,
      title: label,
      description: detail ? `${detail} · ${actor}` : actor,
      icon:
        e.event_type === "delivery_submitted"
          ? FileCheck2
          : e.event_type === "revision_requested" || e.event_type === "complaint_opened"
            ? MessageSquareWarning
            : e.event_type === "accepted" || e.event_type === "auto_accepted"
              ? PackageCheck
              : Radio,
      tone:
        e.event_type === "complaint_opened" ||
        e.event_type === "refund_requested" ||
        e.event_type === "refunded_to_balance"
          ? "danger"
          : "accent",
    });
  }

  for (const item of fulfillment?.progress ?? []) {
    events.push({
      id: `prog-${item.id}`,
      at: item.created_at,
      title: item.title ?? "Update pengerjaan",
      description: item.note ?? item.description ?? null,
      icon: Radio,
      tone: "accent",
    });
  }

  for (const item of fulfillment?.results ?? []) {
    events.push({
      id: `res-${item.id}`,
      at: item.created_at,
      title: "Hasil pekerjaan dikirim",
      description: item.summary ?? item.note ?? null,
      icon: FileCheck2,
      tone: "accent",
    });
  }

  for (const item of fulfillment?.revisions ?? []) {
    events.push({
      id: `rev-${item.id}`,
      at: item.created_at,
      title: "Permintaan revisi",
      description: item.reason ?? null,
      icon: MessageSquareWarning,
      tone: "danger",
    });
  }

  if (fulfillment?.assignment?.assigned_at) {
    events.push({
      id: `asg-${fulfillment.assignment.id}`,
      at: fulfillment.assignment.assigned_at,
      title: "Pendamping ditugaskan",
      description: fulfillment.operatorName ?? null,
      icon: UserCheck,
      tone: "accent",
    });
  }

  const seen = new Set<string>();
  return events
    .filter((e) => e.at && (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

const MARKETPLACE_EVENT_LABEL: Record<string, string> = {
  order_created: "Pesanan dan kesepakatan dibuat",
  requirements_approved: "Seller menyetujui requirements",
  delivery_submitted: "Seller mengirim hasil",
  revision_requested: "Pembeli meminta revisi",
  accepted: "Pembeli menerima hasil",
  complaint_opened: "Pembeli mengajukan komplain",
  complaint_resumed: "Admin melanjutkan pekerjaan",
  refund_requested: "Refund diajukan",
  refunded_to_balance: "Dana dikembalikan ke saldo",
  auto_accepted: "Hasil diterima otomatis",
  extension_requested: "Seller meminta perpanjangan",
  extension_approved: "Perpanjangan disetujui",
  extension_rejected: "Perpanjangan ditolak",
};

const FEED_PREVIEW = 4;

/** Status koneksi realtime yang ditulis useRealtimeRefresh untuk channel tertentu. */
function useRealtimeStatus(channel?: string): RealtimeConnectionStatus | null {
  const { data } = useQuery({
    queryKey: realtimeStatusKey(channel ?? "none"),
    queryFn: () => null as RealtimeConnectionStatus | null,
    enabled: false,
    staleTime: Infinity,
  });
  return channel ? (data ?? null) : null;
}

function resolveOrderStages(orderType?: string | null) {
  if (orderType === "marketplace_service") return MARKETPLACE_STAGES;
  if (orderType === "service") return SERVICE_STAGES;
  return DIGITAL_STAGES;
}

function formatShortTimestamp(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Hanya tampil ketika koneksi benar-benar terganggu. Saat normal, pembaruan
 * realtime masuk otomatis tanpa label "Live" atau dot berkedip.
 */
function ConnectionNotice({ status }: { status: RealtimeConnectionStatus | null }) {
  if (status !== "reconnecting" && status !== "error") return null;
  const isReconnecting = status === "reconnecting";
  return (
    <span
      role="status"
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
        isReconnecting
          ? "border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning"
          : "border-border bg-surface text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          isReconnecting ? "bg-warning" : "bg-muted-foreground",
        )}
        aria-hidden="true"
      />
      {isReconnecting ? "Menyambung ulang" : "Koneksi terputus"}
    </span>
  );
}

/** Timeline pesanan realtime gaya SaaS editorial: ringkasan tahap, rel progres, dan ledger aktivitas. */
export function LiveOrderTimeline({
  order,
  histories,
  payments,
  fulfillment,
  serviceEvents,
  serviceWorkState,
  realtimeChannel,
  className,
}: {
  order: any;
  histories: any[];
  payments?: any[];
  fulfillment?: any;
  /** Event pengerjaan jasa seller dari marketplace_service_events. */
  serviceEvents?: any[];
  /** work_state kontrak jasa; menentukan tahap aktif untuk marketplace_service. */
  serviceWorkState?: string | null;
  /** Nama channel useRealtimeRefresh; dipakai hanya untuk notifikasi gangguan koneksi. */
  realtimeChannel?: string;
  className?: string;
}) {
  const now = useNow();
  const connection = useRealtimeStatus(realtimeChannel);
  const [expanded, setExpanded] = useState(false);
  const events = useMemo(
    () => buildOrderEvents({ order, histories, payments, fulfillment, serviceEvents }),
    [order, histories, payments, fulfillment, serviceEvents],
  );

  const isMarketplace = order?.order_type === "marketplace_service";
  const stages = resolveOrderStages(order?.order_type);
  const stageKey = isMarketplace
    ? marketplaceStageKey(order?.status ?? "", serviceWorkState)
    : order?.status;
  const stageOrder = isMarketplace ? MARKETPLACE_STAGE_ORDER : STAGE_ORDER;
  const currentIndex = stageOrder[stageKey] ?? 0;
  const terminal = [
    "cancelled",
    "refunded",
    "refund_processing",
    "refund_requested",
    "disputed",
  ].includes(order?.status);
  const finished = !terminal && currentIndex >= (stageOrder[stages[stages.length - 1]] ?? 99);

  const labelFor = (stage: string) =>
    isMarketplace
      ? (MARKETPLACE_STAGE_LABEL[stage] ?? ORDER_STATUS_LABEL[stage] ?? stage)
      : (ORDER_STATUS_LABEL[stage] ?? stage);
  const stagePos = Math.max(
    0,
    stages.findIndex((s) => (stageOrder[s] ?? 0) >= currentIndex),
  );
  const currentLabel = terminal
    ? (MARKETPLACE_STAGE_LABEL[stageKey] ?? ORDER_STATUS_LABEL[order.status] ?? order.status)
    : labelFor(stageKey);
  const nextStage = !terminal && !finished ? stages[stagePos + 1] : undefined;
  const progressValue = finished ? stages.length : stagePos + 1;

  // Sorot event baru yang masuk lewat realtime secara halus tanpa label bising.
  const knownRef = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  useEffect(() => {
    const ids = events.map((e) => e.id);
    if (knownRef.current === null) {
      knownRef.current = new Set(ids);
      return;
    }
    const added = ids.filter((id) => !knownRef.current!.has(id));
    if (added.length) {
      added.forEach((id) => knownRef.current!.add(id));
      setFresh(added);
      const t = setTimeout(() => setFresh([]), 6000);
      return () => clearTimeout(t);
    }
  }, [events]);

  const latest = events[0];
  const visible = expanded ? events : events.slice(0, FEED_PREVIEW);
  const hidden = events.length - visible.length;

  return (
    <section
      aria-labelledby="order-timeline-title"
      className={cn(
        "min-w-0 overflow-hidden rounded-xl border border-border/85 bg-card",
        className,
      )}
    >
      {/* Ringkasan tahap aktif + indikator progres semantik */}
      <div className="px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums",
                terminal ? "text-destructive" : finished ? "text-success" : "text-primary",
              )}
            >
              {terminal ? (
                <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
              ) : finished ? (
                <Check className="size-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
              ) : (
                <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
              )}
              <span>
                {terminal
                  ? "Status pesanan"
                  : finished
                    ? "Pesanan selesai"
                    : `Tahap ${stagePos + 1} dari ${stages.length}`}
              </span>
            </span>
            <ConnectionNotice status={connection} />
          </div>

          <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {latest ? `Diperbarui ${relative(latest.at, now)}` : "Belum ada pembaruan"}
          </p>
        </div>

        <div className="mt-2 min-w-0" aria-live="polite">
          <h2
            id="order-timeline-title"
            className="text-balance font-display text-lg font-semibold tracking-[-0.02em] text-foreground sm:text-[21px]"
          >
            {currentLabel}
          </h2>
          {nextStage ? (
            <p className="mt-0.5 text-pretty text-[13px] text-muted-foreground">
              Tahap berikutnya:{" "}
              <span className="font-medium text-foreground/85">{labelFor(nextStage)}</span>
            </p>
          ) : finished ? (
            <p className="mt-0.5 text-pretty text-[13px] text-muted-foreground">
              Seluruh tahapan pesanan telah terpenuhi.
            </p>
          ) : null}
        </div>

        {!terminal ? (
          <>
            <progress
              value={progressValue}
              max={stages.length}
              data-state={finished ? "done" : "active"}
              aria-label={`Progres tahapan pesanan: ${progressValue} dari ${stages.length}`}
              className="order-timeline-progress mt-4 block h-1.5 w-full"
            />

            {/* Stepper presisi horizontal untuk tablet dan desktop */}
            <ol
              aria-label="Tahapan pesanan"
              className="mt-5 hidden md:grid"
              style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
            >
              {stages.map((stage, i) => {
                const idx = stageOrder[stage] ?? 0;
                const done = idx < currentIndex || finished;
                const active = !finished && idx === currentIndex;
                const last = i === stages.length - 1;
                return (
                  <li
                    key={stage}
                    aria-current={active ? "step" : undefined}
                    className="flex min-w-0 flex-col items-center px-1"
                  >
                    <div className="flex w-full items-center">
                      <span
                        className={cn(
                          "h-[1.5px] flex-1",
                          i === 0
                            ? "bg-transparent"
                            : idx <= currentIndex || finished
                              ? finished
                                ? "bg-success"
                                : "bg-primary"
                              : "bg-border",
                        )}
                        aria-hidden="true"
                      />
                      <span
                        className={cn(
                          "z-10 grid size-5 shrink-0 place-items-center rounded-full transition-colors",
                          done
                            ? finished
                              ? "bg-success text-success-foreground"
                              : "bg-primary text-primary-foreground"
                            : active
                              ? "border-2 border-primary bg-card"
                              : "border border-border bg-card",
                        )}
                      >
                        {done ? (
                          <Check className="size-3 stroke-[2.6]" aria-hidden="true" />
                        ) : active ? (
                          <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
                        ) : (
                          <span className="size-1.5 rounded-full bg-border" aria-hidden="true" />
                        )}
                      </span>
                      <span
                        className={cn(
                          "h-[1.5px] flex-1",
                          last
                            ? "bg-transparent"
                            : idx < currentIndex || finished
                              ? finished
                                ? "bg-success"
                                : "bg-primary"
                              : "bg-border",
                        )}
                        aria-hidden="true"
                      />
                    </div>
                    <p
                      className={cn(
                        "mt-2 text-center text-[11.5px] leading-snug",
                        active
                          ? "font-semibold text-foreground"
                          : done
                            ? "font-medium text-foreground/80"
                            : "text-muted-foreground",
                      )}
                    >
                      {labelFor(stage)}
                    </p>
                  </li>
                );
              })}
            </ol>

            {/* Daftar tahapan ringkas on-demand untuk layar mobile agar bebas tabrakan label */}
            <details className="group mt-3 md:hidden">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span>Rincian {stages.length} tahapan</span>
                <ChevronDown
                  className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <ol
                aria-label="Tahapan pesanan"
                className="mt-2 space-y-2.5 border-t border-border/70 pt-3"
              >
                {stages.map((stage, i) => {
                  const idx = stageOrder[stage] ?? 0;
                  const done = idx < currentIndex || finished;
                  const active = !finished && idx === currentIndex;
                  return (
                    <li
                      key={stage}
                      aria-current={active ? "step" : undefined}
                      className="flex items-center gap-2.5 text-[13px]"
                    >
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center rounded-full",
                          done
                            ? finished
                              ? "bg-success text-success-foreground"
                              : "bg-primary text-primary-foreground"
                            : active
                              ? "border-2 border-primary bg-card"
                              : "border border-border bg-card",
                        )}
                        aria-hidden="true"
                      >
                        {done ? (
                          <Check className="size-3 stroke-[2.6]" />
                        ) : active ? (
                          <span className="size-1.5 rounded-full bg-primary" />
                        ) : (
                          <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                            {i + 1}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 leading-snug",
                          active
                            ? "font-semibold text-foreground"
                            : done
                              ? "font-medium text-foreground/80"
                              : "text-muted-foreground",
                        )}
                      >
                        {labelFor(stage)}
                      </span>
                      {active ? (
                        <span className="shrink-0 text-[11px] font-medium text-primary">
                          Saat ini
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </details>
          </>
        ) : null}
      </div>

      {/* Ledger kronologis aktivitas pesanan */}
      <div className="border-t border-border/80 px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Riwayat aktivitas
          </h3>
          {events.length > 0 ? (
            <span className="text-xs tabular-nums text-muted-foreground">
              {events.length} catatan
            </span>
          ) : null}
        </div>

        <ol className="mt-4" id="order-activity-feed">
          {events.length === 0 ? (
            <li className="text-sm text-muted-foreground">Belum ada perubahan status.</li>
          ) : (
            visible.map((event, i) => {
              const isNew = fresh.includes(event.id);
              const isLatest = i === 0;
              return (
                <li
                  key={event.id}
                  className={cn(
                    "relative flex gap-3.5 pb-4 last:pb-0",
                    isNew &&
                      "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-300",
                  )}
                >
                  {i !== visible.length - 1 ? (
                    <span
                      className="absolute left-[7.5px] top-4 h-[calc(100%-0.5rem)] w-px bg-border/85"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className="relative z-10 mt-1 grid size-4 shrink-0 place-items-center"
                    aria-hidden="true"
                  >
                    <span
                      className={cn(
                        "rounded-full transition-colors",
                        event.tone === "danger"
                          ? "size-2.5 bg-destructive ring-4 ring-destructive/15"
                          : isLatest
                            ? "size-2.5 bg-primary ring-4 ring-primary/15"
                            : "size-2 border-[1.5px] border-border bg-card",
                      )}
                    />
                  </span>
                  <div
                    className={cn(
                      "min-w-0 flex-1 rounded-lg transition-colors duration-700",
                      isNew && "-mx-2.5 -mt-1 bg-primary/[0.055] px-2.5 py-1.5",
                    )}
                  >
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                      <p
                        className={cn(
                          "min-w-0 break-words text-[13.5px] leading-snug text-foreground",
                          isLatest ? "font-semibold" : "font-medium",
                        )}
                      >
                        {event.title}
                        {isNew ? (
                          <span className="ml-2 inline-flex rounded bg-primary/12 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-primary">
                            Baru
                          </span>
                        ) : null}
                      </p>
                      <time
                        dateTime={event.at}
                        title={new Date(event.at).toLocaleString("id-ID", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                        className="shrink-0 whitespace-nowrap text-[11.5px] tabular-nums text-muted-foreground"
                      >
                        {relative(event.at, now)} · {formatShortTimestamp(event.at)}
                      </time>
                    </div>
                    {event.description ? (
                      <p className="mt-0.5 line-clamp-3 break-words text-pretty text-[13px] leading-relaxed text-muted-foreground">
                        {event.description}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })
          )}
        </ol>

        {events.length > FEED_PREVIEW ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="order-activity-feed"
            onClick={() => setExpanded((v) => !v)}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border/80 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? "Ringkas riwayat" : `Lihat ${hidden} aktivitas lainnya`}
            <ChevronDown
              className={cn(
                "size-4 transition-transform motion-reduce:transition-none",
                expanded && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>
    </section>
  );
}
