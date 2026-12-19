import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  Check,
  ExternalLink,
  Lock,
  Search,
  ShieldAlert,
  UserCheck,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  formatAdminDateTime,
  SocialConfirmDialog,
  SocialMigrationBanner,
  SocialPageHeader,
  SocialTableRegion,
} from "@/components/social-admin/social-admin-primitives";
import {
  SocialCustomBadgeChips,
  SocialVerificationBadge,
} from "@/components/threads/social-verification-badge";
import {
  listSocialVerificationsAdmin,
  reviewSocialVerificationAdmin,
  setSocialUserVerificationAdmin,
} from "@/lib/social-admin.functions";
import {
  SOCIAL_CUSTOM_BADGE_META,
  SOCIAL_VERIFICATION_META,
  type SocialCustomBadge,
  type SocialVerificationTier,
} from "@/lib/social-threads.shared";
import { cn, safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/see/as/socialadmin/verifikasi")({
  component: SocialAdminVerificationPage,
});

const CATEGORY_LABELS: Record<string, string> = {
  creator: "Kreator",
  seller_brand: "Toko / Brand",
  educator: "Edukator / Mentor",
  public_figure: "Tokoh Publik",
};

function SocialAdminVerificationPage() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listSocialVerificationsAdmin);
  const reviewFn = useServerFn(reviewSocialVerificationAdmin);
  const setVerifFn = useServerFn(setSocialUserVerificationAdmin);

  const tableCaptionId = useId();

  const [viewMode, setViewMode] = useState<"queue" | "verified">("queue");
  const [statusFilter, setStatusFilter] = useState<
    "pending" | "info_requested" | "approved" | "rejected" | "all"
  >("pending");
  const [search, setSearch] = useState("");
  const [mutating, setMutating] = useState(false);

  // State review pengajuan
  const [reviewTarget, setReviewTarget] = useState<{
    id: string;
    handle: string;
    decision: "approve" | "request_info" | "reject";
    requestedTier: "verified_blue" | "official_brand";
  } | null>(null);
  const [grantTier, setGrantTier] =
    useState<Exclude<SocialVerificationTier, "none">>("verified_blue");
  const [grantLabel, setGrantLabel] = useState("");
  const [grantLockHandle, setGrantLockHandle] = useState(true);
  const [rejectCooldownDays, setRejectCooldownDays] = useState("30");

  // State ubah / cabut verifikasi akun langsung
  const [editUserTarget, setEditUserTarget] = useState<{
    userId: string;
    handle: string;
    currentTier: SocialVerificationTier;
    currentLabel: string;
    currentLock: boolean;
    currentBadges: SocialCustomBadge[];
  } | null>(null);
  const [editTier, setEditTier] = useState<SocialVerificationTier>("verified_blue");
  const [editLabel, setEditLabel] = useState("");
  const [editExpiresDays, setEditExpiresDays] = useState<string>("");
  const [editLockHandle, setEditLockHandle] = useState(false);
  const [editBadges, setEditBadges] = useState<SocialCustomBadge[]>([]);

  const query = useQuery({
    queryKey: ["social-admin-verifications", statusFilter, search],
    queryFn: () => listFn({ data: { status: statusFilter, search } }),
    staleTime: 15_000,
  });

  const data =
    query.data && !("forbidden" in query.data && query.data.forbidden) && "requests" in query.data
      ? query.data
      : null;

  async function handleConfirmReview(note: string) {
    if (!reviewTarget) return;
    setMutating(true);
    try {
      const res = await reviewFn({
        data: {
          requestId: reviewTarget.id,
          decision: reviewTarget.decision,
          grantTier: reviewTarget.decision === "approve" ? grantTier : undefined,
          verificationLabel: grantLabel.trim() || null,
          lockHandle: grantLockHandle,
          cooldownDays:
            reviewTarget.decision === "reject" ? Math.max(0, Number(rejectCooldownDays) || 30) : 0,
          note,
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
      toast.success("message" in res ? res.message : "Keputusan verifikasi disimpan.");
      setReviewTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["social-admin-verifications"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-overview"] }),
      ]);
    } catch {
      toast.error("Gagal memproses pengajuan verifikasi.");
    } finally {
      setMutating(false);
    }
  }

  async function handleConfirmEditUser(reason: string) {
    if (!editUserTarget) return;
    setMutating(true);
    try {
      const days = editExpiresDays.trim() ? Math.max(1, Number(editExpiresDays)) : null;
      const res = await setVerifFn({
        data: {
          userId: editUserTarget.userId,
          verificationTier: editTier,
          verificationLabel: editLabel.trim() || null,
          expiresInDays: days,
          lockHandle: editLockHandle,
          clearReviewFlag: true,
          customBadges: editBadges,
          reason,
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
      toast.success("message" in res ? res.message : "Status verifikasi diperbarui.");
      setEditUserTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["social-admin-verifications"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-overview"] }),
      ]);
    } catch {
      toast.error("Gagal memperbarui lencana akun.");
    } finally {
      setMutating(false);
    }
  }

  function toggleBadge(b: SocialCustomBadge) {
    setEditBadges((prev) => (prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]));
  }

  return (
    <div className="space-y-5">
      <SocialPageHeader
        title="Verifikasi Centang Biru & Lencana Resmi"
        description="Tinjau pengajuan verifikasi kreator, kelola Centang Biru / Centang Emas / Resmi Ebrystore, dan awasi perubahan nama anti-peniruan."
      />

      <SocialMigrationBanner pending={data?.migrationPending} />

      {/* Switcher Antrean Pengajuan vs Direktori Terverifikasi */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("queue")}
            className={cn(
              "min-h-10 rounded-xl border px-4 text-xs font-semibold transition-colors",
              viewMode === "queue"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            Antrean Pengajuan ({data?.requests.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setViewMode("verified")}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 text-xs font-semibold transition-colors",
              viewMode === "verified"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            <span>Akun Terverifikasi ({data?.verifiedAccounts.length ?? 0})</span>
            {(data?.flaggedCount ?? 0) > 0 ? (
              <span className="rounded-full bg-warning px-1.5 py-0.5 text-[10px] font-bold text-warning-foreground">
                {data?.flaggedCount} tinjau ulang
              </span>
            ) : null}
          </button>
        </div>

        {viewMode === "queue" ? (
          <select
            aria-label="Filter status pengajuan"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="h-10 rounded-xl border border-input bg-card px-3 text-xs font-medium"
          >
            <option value="pending">Menunggu &amp; Info Tambahan</option>
            <option value="approved">Disetujui</option>
            <option value="rejected">Ditolak</option>
            <option value="all">Semua status</option>
          </select>
        ) : (
          <div className="relative w-full max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari @handle atau nama..."
              className="h-10 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-xs"
            />
          </div>
        )}
      </div>

      {query.isPending ? (
        <AdminLoading label="Memuat data verifikasi..." />
      ) : viewMode === "queue" ? (
        !data?.requests.length ? (
          <div className="rounded-xl border border-border bg-card p-10 text-center text-xs text-muted-foreground">
            <UserCheck className="mx-auto size-8 text-primary" aria-hidden="true" />
            <p className="mt-2 font-display text-sm font-bold text-foreground">
              Antrean pengajuan Centang Biru kosong
            </p>
            <p className="mt-1">
              Anda juga dapat memberikan Centang Biru langsung kepada kreator mana pun dari halaman{" "}
              <strong>Kreator &amp; Sanksi</strong>.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {data.requests.map((req) => (
              <article key={req.id} className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-foreground">
                        {req.user?.displayName ?? "Pengguna"}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        @{req.user?.handle ?? "-"}
                      </span>
                      <SocialVerificationBadge tier={req.requestedTier} size="xs" showLabel />
                      <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {CATEGORY_LABELS[req.category] ?? req.category}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-foreground/90">{req.note}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                      <span>
                        Kiriman aktif: <strong>{req.postsCount}</strong>
                      </span>
                      <span>
                        Pengikut: <strong>{req.user?.followersCount ?? 0}</strong>
                      </span>
                      <span>
                        Toko: <strong>{req.user?.store?.name ?? "Belum ada"}</strong>
                      </span>
                      <span>Diajukan: {formatAdminDateTime(req.createdAt)}</span>
                    </div>

                    {safeExternalHref(req.evidenceUrl) ? (
                      <a
                        href={safeExternalHref(req.evidenceUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 break-all text-xs font-medium text-primary hover:underline"
                      >
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{req.evidenceUrl}</span>
                      </a>
                    ) : (
                      <span className="block break-all text-xs text-muted-foreground">
                        {req.evidenceUrl}
                      </span>
                    )}
                  </div>

                  {req.status === "pending" || req.status === "info_requested" ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setGrantTier(req.requestedTier);
                          setGrantLabel("");
                          setGrantLockHandle(true);
                          setReviewTarget({
                            id: req.id,
                            handle: req.user?.handle ?? "pengguna",
                            decision: "approve",
                            requestedTier: req.requestedTier,
                          });
                        }}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                        <span>Setujui</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReviewTarget({
                            id: req.id,
                            handle: req.user?.handle ?? "pengguna",
                            decision: "request_info",
                            requestedTier: req.requestedTier,
                          })
                        }
                        className="inline-flex min-h-10 items-center rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                      >
                        Minta Info
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReviewTarget({
                            id: req.id,
                            handle: req.user?.handle ?? "pengguna",
                            decision: "reject",
                            requestedTier: req.requestedTier,
                          })
                        }
                        className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-destructive/30 bg-destructive/10 px-3 text-xs font-semibold text-destructive hover:bg-destructive/15"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  ) : (
                    <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
                      {req.status === "approved" ? "Disetujui" : "Ditolak"}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )
      ) : (
        <SocialTableRegion captionId={tableCaptionId}>
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <caption id={tableCaptionId} className="sr-only">
              Daftar akun terverifikasi Centang Biru, Centang Emas, dan Resmi Ebrystore
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Akun
                </th>
                <th scope="col" className="px-4 py-3">
                  Tier &amp; Lencana
                </th>
                <th scope="col" className="px-4 py-3">
                  Keamanan Handle
                </th>
                <th scope="col" className="px-4 py-3">
                  Masa Berlaku
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.verifiedAccounts ?? []).map((acc) => (
                <tr key={acc.userId} className="hover:bg-muted/40">
                  <th scope="row" className="px-4 py-3 font-normal">
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <span>{acc.displayName}</span>
                      <SocialVerificationBadge
                        tier={acc.verificationTier}
                        label={acc.verificationLabel}
                        size="xs"
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      @{acc.handle} · {acc.followersCount} pengikut
                    </p>
                  </th>
                  <td className="px-4 py-3">
                    <div className="space-y-1">
                      <SocialVerificationBadge
                        tier={acc.verificationTier}
                        label={acc.verificationLabel}
                        size="xs"
                        showLabel
                      />
                      <SocialCustomBadgeChips badges={acc.customBadges} />
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      {acc.verificationLockHandle ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                          <Lock className="size-3" aria-hidden="true" /> Handle dikunci
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Handle bebas</span>
                      )}
                      {acc.verificationReviewRequired ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-warning-foreground dark:text-warning">
                          <ShieldAlert className="size-3" aria-hidden="true" /> Perlu tinjau ulang!
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-muted-foreground">
                    {acc.verificationExpiresAt
                      ? formatAdminDateTime(acc.verificationExpiresAt)
                      : "Permanen"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setEditTier(acc.rawTier);
                        setEditLabel(acc.verificationLabel ?? "");
                        setEditExpiresDays("");
                        setEditLockHandle(acc.verificationLockHandle);
                        setEditBadges(acc.customBadges);
                        setEditUserTarget({
                          userId: acc.userId,
                          handle: acc.handle,
                          currentTier: acc.rawTier,
                          currentLabel: acc.verificationLabel ?? "",
                          currentLock: acc.verificationLockHandle,
                          currentBadges: acc.customBadges,
                        });
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-muted"
                    >
                      <BadgeCheck className="size-3.5 text-info" aria-hidden="true" />
                      <span>Atur / Cabut</span>
                    </button>
                  </td>
                </tr>
              ))}
              {(data?.verifiedAccounts.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada akun terverifikasi yang cocok.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      )}

      {/* Dialog Review Pengajuan */}
      <SocialConfirmDialog
        open={Boolean(reviewTarget)}
        onOpenChange={(v) => {
          if (!v) setReviewTarget(null);
        }}
        title={
          reviewTarget?.decision === "approve"
            ? `Setujui verifikasi untuk @${reviewTarget.handle}?`
            : reviewTarget?.decision === "request_info"
              ? `Minta info tambahan dari @${reviewTarget?.handle}?`
              : `Tolak pengajuan @${reviewTarget?.handle}?`
        }
        description="Keputusan ini akan langsung mengirim notifikasi ke pengguna dan dicatat dalam Audit Log Super Admin."
        confirmLabel={
          reviewTarget?.decision === "approve"
            ? "Setujui & Aktifkan Lencana"
            : reviewTarget?.decision === "request_info"
              ? "Kirim Permintaan Info"
              : "Tolak Pengajuan"
        }
        destructive={reviewTarget?.decision === "reject"}
        minReasonLength={4}
        pending={mutating}
        extraFields={
          reviewTarget?.decision === "approve" ? (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <div>
                <label htmlFor="grant-tier" className="block font-semibold">
                  Tier Lencana
                </label>
                <select
                  id="grant-tier"
                  value={grantTier}
                  onChange={(e) =>
                    setGrantTier(e.target.value as Exclude<SocialVerificationTier, "none">)
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                >
                  {(
                    Object.keys(SOCIAL_VERIFICATION_META) as Array<
                      Exclude<SocialVerificationTier, "none">
                    >
                  ).map((tier) => (
                    <option key={tier} value={tier}>
                      {SOCIAL_VERIFICATION_META[tier].shortLabel} -{" "}
                      {SOCIAL_VERIFICATION_META[tier].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="grant-label" className="block font-semibold">
                  Label khusus (opsional)
                </label>
                <input
                  id="grant-label"
                  type="text"
                  maxLength={60}
                  value={grantLabel}
                  onChange={(e) => setGrantLabel(e.target.value)}
                  placeholder="Contoh: Kreator Terverifikasi"
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={grantLockHandle}
                  onChange={(e) => setGrantLockHandle(e.target.checked)}
                />
                <span>Kunci perubahan @handle (anti-peniruan)</span>
              </label>
            </div>
          ) : reviewTarget?.decision === "reject" ? (
            <div className="rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <label htmlFor="reject-cooldown" className="block font-semibold">
                Jeda pengajuan ulang (hari)
              </label>
              <input
                id="reject-cooldown"
                type="number"
                min={0}
                max={180}
                value={rejectCooldownDays}
                onChange={(e) => setRejectCooldownDays(e.target.value)}
                className="mt-1 h-9 w-28 rounded-lg border border-input bg-background px-2.5 text-xs tabular-nums"
              />
            </div>
          ) : null
        }
        onConfirm={handleConfirmReview}
      />

      {/* Dialog Edit / Cabut Verifikasi Langsung */}
      <SocialConfirmDialog
        open={Boolean(editUserTarget)}
        onOpenChange={(v) => {
          if (!v) setEditUserTarget(null);
        }}
        title={`Kelola Verifikasi @${editUserTarget?.handle ?? ""}`}
        description="Ubah tier verifikasi, kunci handle, pasang lencana komunitas, atau pilih 'Tanpa Verifikasi' untuk mencabut Centang Biru."
        confirmLabel={editTier === "none" ? "Cabut Verifikasi" : "Simpan Perubahan Lencana"}
        destructive={editTier === "none"}
        minReasonLength={6}
        pending={mutating}
        extraFields={
          <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-3 text-xs">
            <div>
              <label htmlFor="edit-tier" className="block font-semibold">
                Status Verifikasi Primer
              </label>
              <select
                id="edit-tier"
                value={editTier}
                onChange={(e) => setEditTier(e.target.value as SocialVerificationTier)}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
              >
                <option value="none">Tanpa Verifikasi (Cabut)</option>
                <option value="verified_blue">Centang Biru - Akun Terverifikasi</option>
                <option value="official_brand">Centang Emas - Brand Resmi</option>
                <option value="ebrystore_official">Resmi Ebrystore (Platform/Support)</option>
              </select>
            </div>

            {editTier !== "none" ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="edit-label" className="block font-semibold">
                      Label khusus
                    </label>
                    <input
                      id="edit-label"
                      type="text"
                      maxLength={60}
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      placeholder="Opsional"
                      className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-exp" className="block font-semibold">
                      Masa berlaku (hari)
                    </label>
                    <input
                      id="edit-exp"
                      type="number"
                      min={1}
                      max={3650}
                      value={editExpiresDays}
                      onChange={(e) => setEditExpiresDays(e.target.value)}
                      placeholder="Kosong = permanen"
                      className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editLockHandle}
                    onChange={(e) => setEditLockHandle(e.target.checked)}
                  />
                  <span>Kunci @handle (tidak bisa diganti sendiri oleh pengguna)</span>
                </label>
              </>
            ) : null}

            <div>
              <p className="font-semibold">Lencana Komunitas (Opsional)</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {(Object.keys(SOCIAL_CUSTOM_BADGE_META) as SocialCustomBadge[]).map((b) => (
                  <label
                    key={b}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  >
                    <input
                      type="checkbox"
                      checked={editBadges.includes(b)}
                      onChange={() => toggleBadge(b)}
                    />
                    <span>{SOCIAL_CUSTOM_BADGE_META[b].label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        }
        onConfirm={handleConfirmEditUser}
      />
    </div>
  );
}
