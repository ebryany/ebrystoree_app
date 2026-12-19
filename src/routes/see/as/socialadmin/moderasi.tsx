import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Film,
  Flag,
  Loader2,
  ShieldAlert,
  Trash2,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  formatAdminDateTime,
  SocialConfirmDialog,
  SocialMigrationBanner,
  SocialPageHeader,
} from "@/components/social-admin/social-admin-primitives";
import { SocialVerificationBadge } from "@/components/threads/social-verification-badge";
import {
  getSocialReportDetailAdmin,
  listSocialReportsAdmin,
  resolveSocialReportAdmin,
} from "@/lib/social-admin.functions";
import {
  SOCIAL_REPORT_REASON_LABELS,
  SOCIAL_SANCTION_LABELS,
  type SocialSanctionType,
  type ThreadReportReason,
} from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/see/as/socialadmin/moderasi")({
  component: SocialAdminModerationPage,
});

function SocialAdminModerationPage() {
  const queryClient = useQueryClient();
  const listReportsFn = useServerFn(listSocialReportsAdmin);
  const getDetailFn = useServerFn(getSocialReportDetailAdmin);
  const resolveFn = useServerFn(resolveSocialReportAdmin);

  const [statusFilter, setStatusFilter] = useState<
    "open" | "reviewing" | "resolved_removed" | "resolved_dismissed" | "all"
  >("open");
  const [reasonFilter, setReasonFilter] = useState<"all" | ThreadReportReason>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealSensitive, setRevealSensitive] = useState(false);

  const [pendingAction, setPendingAction] = useState<
    null | "mark_reviewing" | "dismiss" | "remove_post" | "remove_and_sanction"
  >(null);
  const [sanctionType, setSanctionType] = useState<SocialSanctionType>("mute_post");
  const [sanctionDurationHours, setSanctionDurationHours] = useState<string>("24");
  const [mutating, setMutating] = useState(false);

  const listQuery = useQuery({
    queryKey: ["social-admin-reports", statusFilter, reasonFilter],
    queryFn: () =>
      listReportsFn({ data: { status: statusFilter, reason: reasonFilter, limit: 50 } }),
    staleTime: 15_000,
  });

  const listData =
    listQuery.data &&
    !("forbidden" in listQuery.data && listQuery.data.forbidden) &&
    "items" in listQuery.data
      ? listQuery.data
      : null;

  const items = listData?.items ?? [];
  const activeReportId = selectedId ?? items[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ["social-admin-report-detail", activeReportId],
    queryFn: () => getDetailFn({ data: { reportId: activeReportId! } }),
    enabled: Boolean(activeReportId),
    staleTime: 10_000,
  });

  const detail =
    detailQuery.data &&
    !("forbidden" in detailQuery.data && detailQuery.data.forbidden) &&
    "detail" in detailQuery.data
      ? detailQuery.data.detail
      : null;

  const isSensitiveReport =
    detail?.report.reason === "inappropriate" || detail?.report.reason === "harassment";

  async function executeDecision(note: string) {
    if (!activeReportId || !pendingAction) return;
    setMutating(true);
    try {
      const hoursNum =
        sanctionDurationHours === "permanent"
          ? null
          : Math.max(1, Number(sanctionDurationHours) || 24);
      const res = await resolveFn({
        data: {
          reportId: activeReportId,
          action: pendingAction,
          note,
          sanctionType: pendingAction === "remove_and_sanction" ? sanctionType : undefined,
          sanctionDurationHours: pendingAction === "remove_and_sanction" ? hoursNum : undefined,
        },
      });
      if ("forbidden" in res && res.forbidden) {
        toast.error("Akses ditolak.");
        return;
      }
      if ("ok" in res && !res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("message" in res ? res.message : "Keputusan moderasi disimpan.");
      setPendingAction(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["social-admin-reports"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-report-detail"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-overview"] }),
      ]);
    } catch {
      toast.error("Gagal memproses keputusan moderasi.");
    } finally {
      setMutating(false);
    }
  }

  return (
    <div className="space-y-5">
      <SocialPageHeader
        title="Antrean Moderasi Laporan"
        description="Triage laporan penipuan, pelecehan, dan spam secara cepat dengan pratinjau utas/Klip penuh serta jejak audit wajib."
      />

      <SocialMigrationBanner pending={listData?.migrationPending} />

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: "open", label: "Terbuka" },
            { key: "reviewing", label: "Ditinjau" },
            { key: "resolved_removed", label: "Diturunkan" },
            { key: "resolved_dismissed", label: "Diabaikan" },
            { key: "all", label: "Semua" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setStatusFilter(tab.key);
              setSelectedId(null);
              setRevealSensitive(false);
            }}
            className={cn(
              "min-h-9 rounded-full border px-3.5 text-xs font-semibold transition-colors",
              statusFilter === tab.key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            {tab.label}
          </button>
        ))}

        <select
          aria-label="Filter alasan laporan"
          value={reasonFilter}
          onChange={(e) => {
            setReasonFilter(e.target.value as "all" | ThreadReportReason);
            setSelectedId(null);
          }}
          className="ml-auto h-9 rounded-xl border border-input bg-card px-3 text-xs font-medium text-foreground"
        >
          <option value="all">Semua alasan</option>
          {(Object.keys(SOCIAL_REPORT_REASON_LABELS) as ThreadReportReason[]).map((k) => (
            <option key={k} value={k}>
              {SOCIAL_REPORT_REASON_LABELS[k]}
            </option>
          ))}
        </select>
      </div>

      {/* Split-screen Operational Console */}
      {listQuery.isPending ? (
        <AdminLoading label="Memuat antrean laporan..." />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden="true" />
          <p className="mt-2 font-display text-sm font-bold text-foreground">
            Tidak ada tiket laporan pada filter ini
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Antrean moderasi bersih. Ganti filter status untuk melihat riwayat keputusan sebelumnya.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[330px_minmax(0,1fr)_310px]">
          {/* Panel Kiri: Daftar Tiket */}
          <div className="max-h-[72vh] overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border">
            {items.map((item) => {
              const selected = item.id === activeReportId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setRevealSensitive(false);
                  }}
                  className={cn(
                    "w-full p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected ? "bg-primary/8" : "hover:bg-muted/60",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold",
                        item.priority >= 3
                          ? "bg-destructive/15 text-destructive"
                          : item.priority === 2
                            ? "bg-warning/15 text-warning-foreground dark:text-warning"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Flag className="size-3" aria-hidden="true" />
                      {SOCIAL_REPORT_REASON_LABELS[item.reason]}
                    </span>
                    <span className="tabular-nums text-[10.5px] text-muted-foreground">
                      {formatAdminDateTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs font-medium text-foreground">
                    {item.post?.body || "(Kiriman media / Klip tanpa teks)"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>@{item.post?.author?.handle ?? "unknown"}</span>
                    {item.post?.postKind === "reel" ? (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-info">
                        <Film className="size-3" aria-hidden="true" /> Klip
                      </span>
                    ) : null}
                    {item.reportCountForPost > 1 ? (
                      <span className="font-semibold text-destructive">
                        {item.reportCountForPost} laporan
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Panel Tengah: Kanvas Bukti Multi-Modal */}
          <div className="rounded-xl border border-border bg-card p-5">
            {detailQuery.isPending ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Memuat bukti kiriman...</span>
              </div>
            ) : !detail ? (
              <p className="py-12 text-center text-xs text-muted-foreground">
                Pilih tiket laporan di sebelah kiri untuk meninjau konten.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-foreground">
                        {detail.post?.author?.displayName ?? "Penulis tidak ditemukan"}
                      </span>
                      <SocialVerificationBadge
                        tier={detail.post?.author?.verificationTier}
                        size="xs"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      @{detail.post?.author?.handle ?? "-"} ·{" "}
                      {formatAdminDateTime(detail.post?.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    {detail.post?.deletedAt ? (
                      <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 font-semibold text-destructive">
                        Sudah Diturunkan
                      </span>
                    ) : (
                      <span className="rounded-full bg-success/15 px-2.5 py-0.5 font-semibold text-success">
                        Tayang Aktif
                      </span>
                    )}
                  </div>
                </div>

                {/* Konteks utas induk bila balasan */}
                {detail.parentPost ? (
                  <div className="rounded-xl border border-border/80 bg-surface/60 p-3 text-xs">
                    <p className="font-semibold text-muted-foreground">
                      Membalas @{detail.parentPost.author?.handle ?? "pengguna"}:
                    </p>
                    <p className="mt-1 whitespace-pre-line text-foreground/85">
                      {detail.parentPost.body}
                    </p>
                  </div>
                ) : null}

                {/* Isi kiriman */}
                <div className="space-y-3">
                  <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground">
                    {detail.post?.body || "(Tidak ada teks kiriman)"}
                  </p>

                  {/* Media / Video Klip dengan Blur Veil untuk konten sensitif */}
                  {detail.post?.media.length || detail.post?.adminSignedVideoUrl ? (
                    <div className="relative overflow-hidden rounded-xl border border-border bg-muted/40 p-3">
                      {isSensitiveReport && !revealSensitive ? (
                        <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                          <EyeOff className="size-6 text-muted-foreground" aria-hidden="true" />
                          <p className="text-xs font-semibold text-foreground">
                            Media disembunyikan (laporan{" "}
                            {SOCIAL_REPORT_REASON_LABELS[detail.report.reason]})
                          </p>
                          <button
                            type="button"
                            onClick={() => setRevealSensitive(true)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:bg-muted"
                          >
                            <Eye className="size-3.5" aria-hidden="true" />
                            <span>Tampilkan media</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {detail.post?.adminSignedVideoUrl ? (
                            <video
                              src={detail.post.adminSignedVideoUrl}
                              controls
                              playsInline
                              className="max-h-80 w-full rounded-lg bg-black"
                            />
                          ) : null}
                          {detail.post?.media.length ? (
                            <div className="grid grid-cols-2 gap-2">
                              {detail.post.media
                                .filter((m: { url: string; alt?: string }) =>
                                  isRenderableImageUrl(m.url),
                                )
                                .map((m: { url: string; alt?: string }, idx: number) => (
                                  <img
                                    key={`${m.url}-${idx}`}
                                    src={m.url}
                                    alt={m.alt || "Media kiriman"}
                                    className="max-h-56 w-full rounded-lg object-cover"
                                  />
                                ))}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* Inspeksi Freebie URL asli & Auto-DM */}
                  {detail.freebie ? (
                    <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground dark:text-warning">
                      <p className="font-semibold">Tautan Freebie Terdeteksi (Terisolasi):</p>
                      <p className="mt-0.5 font-medium">{detail.freebie.title}</p>
                      {safeExternalHref(detail.freebie.url) ? (
                        <a
                          href={safeExternalHref(detail.freebie.url)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 break-all font-mono text-[11px] text-warning-foreground underline dark:text-warning"
                        >
                          <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                          <span>{detail.freebie.url}</span>
                        </a>
                      ) : (
                        <span className="mt-1 block break-all font-mono text-[11px]">
                          {detail.freebie.url}
                        </span>
                      )}
                    </div>
                  ) : null}

                  {detail.post?.autoDmKeyword ? (
                    <div className="rounded-xl border border-border bg-surface/60 p-3 text-xs">
                      <p className="font-semibold text-foreground">
                        Auto-DM Aktif: kata kunci{" "}
                        <code className="rounded bg-muted px-1.5 py-0.5">
                          {detail.post.autoDmKeyword}
                        </code>
                      </p>
                      <p className="mt-1 text-muted-foreground">{detail.post.autoDmMessage}</p>
                    </div>
                  ) : null}
                </div>

                {/* Daftar Pelapor */}
                <div className="border-t border-border pt-3">
                  <p className="text-xs font-bold text-foreground">
                    Daftar Pelapor ({detail.allReports.length})
                  </p>
                  <ul className="mt-2 space-y-2">
                    {detail.allReports.map((r) => (
                      <li
                        key={r.id}
                        className="rounded-lg border border-border/80 bg-surface/50 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            @{r.reporter.handle}
                          </span>
                          <span className="text-[11px] font-medium text-destructive">
                            {SOCIAL_REPORT_REASON_LABELS[r.reason]}
                          </span>
                        </div>
                        {r.details ? (
                          <p className="mt-1 text-muted-foreground">{r.details}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Panel Kanan: Risiko Penulis & Keputusan Super Admin */}
          <div className="space-y-4">
            <section className="rounded-xl border border-border bg-card p-4 text-xs">
              <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-foreground">
                <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
                <span>Profil Risiko Penulis</span>
              </h2>
              {detail ? (
                <dl className="mt-3 space-y-2">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Total laporan masuk</dt>
                    <dd className="font-bold tabular-nums text-foreground">
                      {detail.authorRisk.priorReportsOnAuthor}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Toko marketplace</dt>
                    <dd className="font-semibold text-foreground">
                      {detail.post?.author?.store?.name ?? "Tidak ada"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Sanksi sosial aktif</dt>
                    <dd className="font-bold tabular-nums text-destructive">
                      {detail.authorRisk.activeSanctions.length}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-muted-foreground">Pilih laporan terlebih dahulu.</p>
              )}
            </section>

            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="font-display text-sm font-bold text-foreground">
                Keputusan Super Admin
              </h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Menurunkan kiriman otomatis menyembunyikannya dari feed &amp; memblokir streaming
                video Klip secara instan.
              </p>

              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  disabled={!detail}
                  onClick={() => setPendingAction("remove_post")}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-destructive px-3.5 text-xs font-semibold text-destructive-foreground hover:opacity-95 disabled:opacity-50"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  <span>Turunkan Konten (Takedown)</span>
                </button>

                <button
                  type="button"
                  disabled={!detail}
                  onClick={() => setPendingAction("remove_and_sanction")}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 text-xs font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50"
                >
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  <span>Turunkan + Beri Sanksi Sosial</span>
                </button>

                <button
                  type="button"
                  disabled={!detail}
                  onClick={() => setPendingAction("mark_reviewing")}
                  className="flex min-h-10 w-full items-center justify-center rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  Tandai Sedang Ditinjau
                </button>

                <button
                  type="button"
                  disabled={!detail}
                  onClick={() => setPendingAction("dismiss")}
                  className="flex min-h-10 w-full items-center justify-center rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  Abaikan Laporan (Tidak Melanggar)
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi Native <dialog> */}
      <SocialConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(v) => {
          if (!v) setPendingAction(null);
        }}
        title={
          pendingAction === "remove_post"
            ? "Turunkan kiriman ini dari Teras & Klip?"
            : pendingAction === "remove_and_sanction"
              ? "Turunkan kiriman dan jatuhkan sanksi sosial?"
              : pendingAction === "mark_reviewing"
                ? "Tandai laporan sedang ditinjau?"
                : "Abaikan seluruh laporan terbuka pada kiriman ini?"
        }
        description={
          pendingAction === "remove_post" || pendingAction === "remove_and_sanction"
            ? "Konten akan disembunyikan secara instan, akses streaming video Klip ditutup (404), dan penulis menerima notifikasi moderasi."
            : "Status seluruh laporan terbuka pada kiriman ini akan diperbarui dan dicatat dalam Audit Log."
        }
        confirmLabel={
          pendingAction === "remove_post"
            ? "Ya, Turunkan Konten"
            : pendingAction === "remove_and_sanction"
              ? "Turunkan & Terapkan Sanksi"
              : pendingAction === "mark_reviewing"
                ? "Simpan Status"
                : "Abaikan Laporan"
        }
        destructive={pendingAction === "remove_post" || pendingAction === "remove_and_sanction"}
        minReasonLength={8}
        pending={mutating}
        extraFields={
          pendingAction === "remove_and_sanction" ? (
            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-border bg-surface/60 p-3 sm:grid-cols-2">
              <div>
                <label htmlFor="mod-sanction-type" className="block text-[11px] font-semibold">
                  Jenis Sanksi
                </label>
                <select
                  id="mod-sanction-type"
                  value={sanctionType}
                  onChange={(e) => setSanctionType(e.target.value as SocialSanctionType)}
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
                >
                  {(Object.keys(SOCIAL_SANCTION_LABELS) as SocialSanctionType[]).map((k) => (
                    <option key={k} value={k}>
                      {SOCIAL_SANCTION_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mod-sanction-dur" className="block text-[11px] font-semibold">
                  Durasi
                </label>
                <select
                  id="mod-sanction-dur"
                  value={sanctionDurationHours}
                  onChange={(e) => setSanctionDurationHours(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
                >
                  <option value="24">24 jam</option>
                  <option value="72">3 hari</option>
                  <option value="168">7 hari</option>
                  <option value="720">30 hari</option>
                  <option value="permanent">Permanen</option>
                </select>
              </div>
            </div>
          ) : null
        }
        onConfirm={executeDecision}
      />
    </div>
  );
}
