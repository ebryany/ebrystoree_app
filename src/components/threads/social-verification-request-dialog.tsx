import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  ShieldAlert,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getMySocialVerificationState,
  submitSocialVerificationRequest,
} from "@/lib/social-threads.functions";
import {
  SOCIAL_VERIFICATION_META,
  type SocialVerificationCategory,
} from "@/lib/social-threads.shared";
import { safeExternalHref } from "@/lib/utils";
import { SocialCustomBadgeChips, SocialVerificationBadge } from "./social-verification-badge";

const CATEGORY_OPTIONS: Array<{ value: SocialVerificationCategory; label: string }> = [
  { value: "creator", label: "Kreator Konten / Produk Digital" },
  { value: "seller_brand", label: "Toko / Brand Resmi" },
  { value: "educator", label: "Edukator / Mentor Akademik" },
  { value: "public_figure", label: "Tokoh / Komunitas Publik" },
];

export function SocialVerificationRequestDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getMySocialVerificationState);
  const submitFn = useServerFn(submitSocialVerificationRequest);

  const urlId = useId();
  const noteId = useId();

  const [requestedTier, setRequestedTier] = useState<"verified_blue" | "official_brand">(
    "verified_blue",
  );
  const [category, setCategory] = useState<SocialVerificationCategory>("creator");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState<{ url: boolean; note: boolean }>({
    url: false,
    note: false,
  });
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [liveError, setLiveError] = useState("");

  const stateQuery = useQuery({
    queryKey: ["my-social-verification"],
    queryFn: () => fetchState({}),
    enabled: open,
    staleTime: 30_000,
  });

  const data = stateQuery.data;

  const urlError =
    (touched.url || submitted) && !/^https?:\/\/[^/\s]+/i.test(evidenceUrl.trim())
      ? "Masukkan tautan bukti resmi yang diawali https:// (misal portofolio, Instagram, GitHub, atau website)."
      : "";
  const noteError =
    (touched.note || submitted) && note.trim().length < 10
      ? "Jelaskan singkat identitas dan kontribusi Anda minimal 10 karakter."
      : "";

  const hasActivePending =
    data?.latestRequest?.status === "pending" || data?.latestRequest?.status === "info_requested";
  const inCooldown = Boolean(
    data?.latestRequest?.cooldownUntil && Date.parse(data.latestRequest.cooldownUntil) > Date.now(),
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    setTouched({ url: true, note: true });

    if (!/^https?:\/\/[^/\s]+/i.test(evidenceUrl.trim())) {
      setLiveError("Tautan bukti tidak valid. Masukkan tautan resmi yang diawali https://.");
      document.getElementById(urlId)?.focus();
      return;
    }
    if (note.trim().length < 10) {
      setLiveError("Catatan pengajuan minimal 10 karakter.");
      document.getElementById(noteId)?.focus();
      return;
    }

    setLiveError("");
    setSubmitting(true);
    try {
      const res = await submitFn({
        data: {
          requestedTier,
          category,
          evidenceUrl: evidenceUrl.trim(),
          note: note.trim(),
        },
      });
      if (!res.ok) {
        setLiveError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan verifikasi terkirim ke antrean Super Admin.");
      setEvidenceUrl("");
      setNote("");
      setSubmitted(false);
      setTouched({ url: false, note: false });
      await queryClient.invalidateQueries({ queryKey: ["my-social-verification"] });
    } catch {
      toast.error("Gagal mengirim pengajuan verifikasi. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bottom-0 left-0 right-0 top-auto flex max-h-[90dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-[24px] rounded-b-none border-x-0 border-b-0 border-t border-border/80 bg-card p-0 text-foreground shadow-[var(--elev-3)] [&>button]:hidden sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:max-h-[86dvh] sm:max-w-[520px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-border/80">
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-border" />
        </div>

        <DialogHeader className="shrink-0 space-y-0 border-b border-border/75 px-4 py-3 text-left sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border/75 bg-surface text-primary">
                <BadgeCheck className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <DialogTitle className="font-display text-[15.5px] font-bold tracking-[-0.02em] text-foreground">
                  Verifikasi Akun Teras
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Lencana resmi membantu komunitas mengenali kreator dan toko asli di Teras &amp;
                  Reels.
                </DialogDescription>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Tutup dialog verifikasi"
              className="ios-press grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground transition-colors hover:bg-surface-selected hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:p-5">
        <div aria-live="polite" className="sr-only">
          {liveError}
        </div>

        {stateQuery.isPending ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
            <span>Memuat status verifikasi...</span>
          </div>
        ) : data?.migrationPending ? (
          <div className="rounded-xl border border-border/80 bg-surface/65 p-4 text-xs text-muted-foreground">
            Sistem verifikasi Centang Biru sedang dalam persiapan server. Coba kembali beberapa saat
            lagi.
          </div>
        ) : data ? (
          <div className="space-y-4">
            {/* Status verifikasi saat ini */}
            {data.verificationTier !== "none" ? (
              <div className="rounded-xl border border-primary/30 bg-surface-selected/55 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SocialVerificationBadge
                    tier={data.verificationTier}
                    label={data.verificationLabel}
                    size="md"
                    showLabel
                  />
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {data.verificationExpiresAt
                      ? `Berlaku s.d. ${new Date(data.verificationExpiresAt).toLocaleDateString("id-ID", { dateStyle: "medium" })}`
                      : "Aktif permanen"}
                  </span>
                </div>
                <p className="mt-2 text-xs text-foreground/85">
                  {SOCIAL_VERIFICATION_META[data.verificationTier].description}
                </p>
                {data.verificationLockHandle ? (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <Lock className="size-3.5 text-primary" aria-hidden="true" />
                    <span>Handle akun dikunci untuk perlindungan anti-peniruan.</span>
                  </p>
                ) : null}
                {data.verificationReviewRequired ? (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-warning-foreground dark:text-warning">
                    <ShieldAlert className="size-3.5" aria-hidden="true" />
                    <span>
                      Perubahan profil Anda sedang dalam antrean tinjauan ulang Super Admin.
                    </span>
                  </p>
                ) : null}
                <SocialCustomBadgeChips badges={data.customBadges} className="mt-2.5" />
              </div>
            ) : null}

            {/* Ringkasan kelayakan profil */}
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/80 bg-surface/55 p-3 text-center">
              <div>
                <p className="text-[11px] text-muted-foreground">Kiriman aktif</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums text-foreground">
                  {data.eligibility.postsCount}
                </p>
              </div>
              <div className="border-x border-border/70">
                <p className="text-[11px] text-muted-foreground">Pengikut</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums text-foreground">
                  {data.eligibility.followersCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Toko aktif</p>
                <p className="mt-0.5 text-xs font-semibold text-foreground">
                  {data.eligibility.hasActiveStore ? "Ya" : "Belum"}
                </p>
              </div>
            </div>

            {/* Riwayat pengajuan terakhir */}
            {data.latestRequest ? (
              <div className="rounded-xl border border-border/80 bg-surface/40 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    {data.latestRequest.status === "approved" ? (
                      <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                    ) : data.latestRequest.status === "rejected" ? (
                      <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
                    ) : (
                      <Clock className="size-4 text-warning-foreground dark:text-warning" aria-hidden="true" />
                    )}
                    <span>
                      Status pengajuan terakhir:{" "}
                      {data.latestRequest.status === "pending"
                        ? "Menunggu tinjauan"
                        : data.latestRequest.status === "info_requested"
                          ? "Perlu info tambahan"
                          : data.latestRequest.status === "approved"
                            ? "Disetujui"
                            : "Belum disetujui"}
                    </span>
                  </span>
                  <span className="tabular-nums text-[11px] text-muted-foreground">
                    {new Date(data.latestRequest.createdAt).toLocaleDateString("id-ID", {
                      dateStyle: "medium",
                    })}
                  </span>
                </div>
                {data.latestRequest.reviewNote ? (
                  <p className="mt-1.5 rounded-lg border border-border/70 bg-card p-2 text-foreground/85">
                    Catatan Super Admin: {data.latestRequest.reviewNote}
                  </p>
                ) : null}
                {safeExternalHref(data.latestRequest.evidenceUrl) ? (
                  <a
                    href={safeExternalHref(data.latestRequest.evidenceUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="size-3" aria-hidden="true" />
                    <span className="truncate">{data.latestRequest.evidenceUrl}</span>
                  </a>
                ) : (
                  <span className="mt-1.5 block truncate text-[11px] text-muted-foreground">
                    {data.latestRequest.evidenceUrl}
                  </span>
                )}
              </div>
            ) : null}

            {/* Form pengajuan baru */}
            {data.verificationTier === "none" ? (
              !data.applicationsEnabled ? (
                <p className="rounded-xl border border-border/80 bg-surface/65 p-3.5 text-xs text-muted-foreground">
                  Pendaftaran verifikasi Centang Biru sedang ditutup sementara oleh Super Admin.
                </p>
              ) : data.eligibility.hasBlockingSanction ? (
                <p className="rounded-xl border border-destructive/30 bg-destructive/8 p-3.5 text-xs text-destructive">
                  Akun dengan pembatasan sosial aktif belum memenuhi syarat untuk mengajukan
                  verifikasi.
                </p>
              ) : hasActivePending ? (
                <p className="rounded-xl border border-border/80 bg-surface/65 p-3.5 text-xs text-foreground/85">
                  Pengajuan Anda sedang dalam antrean tinjauan Super Administrator. Anda akan
                  menerima notifikasi segera setelah keputusan diterbitkan.
                </p>
              ) : inCooldown && data.latestRequest?.cooldownUntil ? (
                <p className="rounded-xl border border-border/80 bg-surface/65 p-3.5 text-xs text-muted-foreground">
                  Anda dapat mengajukan verifikasi kembali setelah{" "}
                  <strong className="text-foreground">
                    {new Date(data.latestRequest.cooldownUntil).toLocaleDateString("id-ID", {
                      dateStyle: "long",
                    })}
                  </strong>
                  .
                </p>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-3.5 pt-1">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setRequestedTier("verified_blue")}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        requestedTier === "verified_blue"
                          ? "border-primary/50 bg-surface-selected/65"
                          : "border-border/80 bg-card hover:bg-surface/65"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <BadgeCheck className="size-4 fill-sky-500 text-white" aria-hidden="true" />
                        <span>Centang Biru</span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Untuk kreator, penulis, mentor, atau tokoh publik.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={!data.eligibility.hasActiveStore}
                      onClick={() => setRequestedTier("official_brand")}
                      className={`rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        requestedTier === "official_brand"
                          ? "border-primary/50 bg-surface-selected/65"
                          : "border-border/80 bg-card hover:bg-surface/65"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <BadgeCheck
                          className="size-4 fill-amber-500 text-white"
                          aria-hidden="true"
                        />
                        <span>Centang Emas</span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Khusus pemilik Toko aktif / brand digital resmi.
                      </p>
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor={`${urlId}-cat`}
                      className="block text-xs font-semibold text-foreground"
                    >
                      Kategori akun
                    </label>
                    <select
                      id={`${urlId}-cat`}
                      value={category}
                      onChange={(e) => setCategory(e.target.value as SocialVerificationCategory)}
                      className="mt-1 h-10 w-full rounded-xl border border-border/80 bg-surface/55 px-3 text-sm text-foreground focus:border-primary focus:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={urlId} className="block text-xs font-semibold text-foreground">
                      Tautan bukti identitas atau portofolio
                    </label>
                    <p id={`${urlId}-hint`} className="mt-0.5 text-[11px] text-muted-foreground">
                      Diawali https:// (contoh: website resmi, Instagram, YouTube, LinkedIn, atau
                      GitHub).
                    </p>
                    <input
                      id={urlId}
                      type="url"
                      required
                      value={evidenceUrl}
                      onChange={(e) => setEvidenceUrl(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, url: true }))}
                      placeholder="https://instagram.com/namaanda"
                      aria-invalid={urlError ? "true" : "false"}
                      aria-describedby={urlError ? `${urlId}-hint ${urlId}-err` : `${urlId}-hint`}
                      className="mt-1.5 h-10 w-full rounded-xl border border-border/80 bg-surface/55 px-3 text-sm text-foreground focus:border-primary focus:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
                    />
                    {urlError ? (
                      <p
                        id={`${urlId}-err`}
                        className="mt-1 flex items-center gap-1 text-xs text-destructive"
                      >
                        <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{urlError}</span>
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label htmlFor={noteId} className="block text-xs font-semibold text-foreground">
                      Catatan singkat untuk peninjau
                    </label>
                    <p id={`${noteId}-hint`} className="mt-0.5 text-[11px] text-muted-foreground">
                      Minimal 10 karakter. Jelaskan karya, keahlian, atau toko Anda di Ebrystore.
                    </p>
                    <textarea
                      id={noteId}
                      rows={3}
                      required
                      maxLength={500}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, note: true }))}
                      placeholder="Contoh: Kreator template Notion & produk UI di Ebrystore sejak 2025..."
                      aria-invalid={noteError ? "true" : "false"}
                      aria-describedby={
                        noteError ? `${noteId}-hint ${noteId}-err` : `${noteId}-hint`
                      }
                      className="mt-1.5 w-full rounded-xl border border-border/80 bg-surface/55 px-3 py-2 text-sm text-foreground focus:border-primary focus:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
                    />
                    {noteError ? (
                      <p
                        id={`${noteId}-err`}
                        className="mt-1 flex items-center gap-1 text-xs text-destructive"
                      >
                        <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{noteError}</span>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-3">
                    <button
                      type="button"
                      onClick={() => onOpenChange(false)}
                      className="ios-press inline-flex min-h-10 items-center rounded-xl border border-border/80 bg-surface/65 px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="ios-press inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {submitting ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : null}
                      <span>Kirim pengajuan</span>
                    </button>
                  </div>
                </form>
              )
            ) : null}
          </div>
        ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
