import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Gift,
  Loader2,
  ShieldCheck,
  Users,
} from "@/components/icons/lucide-compat";
import {
  getNataTournamentBySlug,
  registerNataTournamentTeam,
} from "@/lib/natagamestore/storefront.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataGameAppIcon } from "./nata-game-artwork";
import { NataShell } from "./nata-shell";

export function NataTournamentDetailView({ slug }: { slug: string }) {
  const queryClient = useQueryClient();
  const [teamName, setTeamName] = useState("");
  const [captainName, setCaptainName] = useState("");
  const [captainWa, setCaptainWa] = useState("");
  const [captainGameId, setCaptainGameId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["nata-tournament-detail", slug],
    queryFn: () => getNataTournamentBySlug({ data: { slug } }),
    staleTime: 25_000,
  });

  const trn = data?.found ? data.tournament : null;
  const isFull = trn ? trn.registered_teams >= trn.max_teams || trn.status !== "open" : true;
  const fillPct = trn && trn.max_teams > 0
    ? Math.min(100, Math.round((trn.registered_teams / trn.max_teams) * 100))
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trn || isFull) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await registerNataTournamentTeam({
        data: {
          tournamentId: trn.id,
          teamName: teamName.trim(),
          captainName: captainName.trim(),
          whatsapp: captainWa.trim(),
          captainGameId: captainGameId.trim(),
        },
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setSuccessMsg(
        `Tim "${teamName.trim()}" berhasil terdaftar! Slot saat ini: ${res.registeredTeams}/${res.maxTeams} Tim.`,
      );
      setTeamName("");
      setCaptainName("");
      setCaptainWa("");
      setCaptainGameId("");
      void queryClient.invalidateQueries({ queryKey: ["nata-tournament-detail", slug] });
      void queryClient.invalidateQueries({ queryKey: ["nata-home"] });
    } catch {
      setErrorMsg("Gangguan koneksi saat mendaftarkan tim. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NataShell brand={data?.brand} activeNav="explore">
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <a
          href={`${resolveNataHref("/")}#explore`}
          className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Explore</span>
        </a>

        {isLoading ? (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="nata-card h-72 animate-pulse lg:col-span-7" />
            <div className="nata-card h-80 animate-pulse lg:col-span-5" />
          </div>
        ) : !data?.found || !trn ? (
          <div className="nata-card mt-6 p-10 text-center">
            <h1 className="text-xl font-bold text-white">Turnamen Tidak Ditemukan</h1>
            <p className="mt-2 text-sm text-[var(--nata-muted)]">
              Turnamen komunitas ini sudah selesai atau tautannya tidak valid.
            </p>
            <a href={`${resolveNataHref("/")}#explore`} className="nata-btn-white mt-6">
              Lihat Explore
            </a>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
            {/* Kiri: Info Lengkap Turnamen + Daftar Turnamen Lain */}
            <div className="space-y-6 lg:col-span-7">
              <div className="nata-card p-6 sm:p-7">
                <div className="flex items-start gap-4">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-[var(--nata-border-strong)]">
                    <NataGameAppIcon
                      slug={trn.game_slug}
                      name={trn.game_name}
                      category="game"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[var(--nata-muted)]">{trn.game_name}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          isFull
                            ? "border border-[var(--nata-border-strong)] text-[var(--nata-muted)]"
                            : "bg-[var(--nata-accent)] text-white"
                        }`}
                      >
                        {isFull
                          ? trn.status === "ongoing"
                            ? "Sedang Berlangsung"
                            : "Pendaftaran Ditutup"
                          : "Pendaftaran Dibuka"}
                      </span>
                    </div>
                    <h1 className="nata-display mt-1.5 text-2xl font-extrabold leading-tight text-white sm:text-3xl">
                      {trn.title}
                    </h1>
                  </div>
                </div>

                {/* Matriks Spesifikasi Hairline 3-Kolom */}
                <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-[var(--nata-border)] pt-6 sm:grid-cols-3">
                  <div>
                    <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--nata-muted)]">
                      <Gift className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" />
                      Total Hadiah
                    </dt>
                    <dd className="mt-1 text-sm font-bold text-[var(--nata-gold-text)]">
                      {trn.prize_pool || "Hadiah Diamond"}
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--nata-muted)]">
                      <Users className="h-3.5 w-3.5" />
                      Kuota Tim
                    </dt>
                    <dd className="nata-num mt-1 text-sm font-bold text-white">
                      {trn.registered_teams} / {trn.max_teams} Tim
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--nata-muted)]">
                      <Calendar className="h-3.5 w-3.5" />
                      Jadwal
                    </dt>
                    <dd className="mt-1 text-sm font-bold text-white">
                      {trn.schedule_label || "Segera diumumkan"}
                    </dd>
                  </div>
                </dl>

                {/* Progress Bar Slot */}
                <div className="mt-5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--nata-surface-3)]">
                    <div
                      className="h-full rounded-full bg-[var(--nata-accent)] transition-all"
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-[var(--nata-muted)]">
                    {Math.max(0, trn.max_teams - trn.registered_teams)} slot tersisa · Verifikasi slot atomik langsung di server.
                  </p>
                </div>

                {/* Ketentuan Ringkas */}
                <div className="mt-6 border-t border-[var(--nata-border)] pt-5">
                  <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
                    <Award className="h-4 w-4 text-[var(--nata-gold-text)]" />
                    Ketentuan Peserta
                  </h2>
                  <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--nata-muted)]">
                    <li>1. Satu nomor WhatsApp dan nama tim hanya dapat mendaftar satu kali per turnamen.</li>
                    <li>2. Pastikan User ID kapten aktif untuk verifikasi bracket dan pengiriman hadiah diamond.</li>
                    <li>3. Jadwal room dan bracket resmi akan dikirim melalui WhatsApp kapten sebelum pertandingan dimulai.</li>
                  </ul>
                </div>
              </div>

              {data.others.length > 0 ? (
                <section className="nata-card p-6">
                  <h2 className="text-sm font-bold text-white">Turnamen Komunitas Lainnya</h2>
                  <ul className="mt-3 divide-y divide-[var(--nata-border)]">
                    {data.others.map((o) => (
                      <li key={o.id}>
                        <a
                          href={resolveNataHref(`/turnamen/${o.slug}`)}
                          className="group flex items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-white group-hover:text-[var(--nata-gold-text)]">
                              {o.title}
                            </p>
                            <p className="text-xs text-[var(--nata-muted)]">
                              {o.game_name} · {o.registered_teams}/{o.max_teams} Tim · {o.prize_pool}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--nata-subtle)] group-hover:text-white" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>

            {/* Kanan: Form Pendaftaran Langsung (Tanpa Pop-Up) */}
            <aside className="lg:sticky lg:top-24 lg:col-span-5">
              <form onSubmit={handleSubmit} className="nata-card space-y-4 p-6">
                <div>
                  <h2 className="text-base font-bold text-white">Pendaftaran Tim</h2>
                  <p className="mt-1 text-xs text-[var(--nata-muted)]">
                    Isi data kapten dan tim Anda untuk langsung mengunci slot pertandingan.
                  </p>
                </div>

                {errorMsg ? (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                ) : null}

                {successMsg ? (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                ) : null}

                <div>
                  <label htmlFor="nata-page-trn-team" className="block text-xs font-semibold text-white">
                    Nama Tim *
                  </label>
                  <input
                    id="nata-page-trn-team"
                    type="text"
                    required
                    disabled={isFull}
                    minLength={2}
                    maxLength={60}
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Contoh: Nata Squad ID"
                    className="nata-input mt-1.5"
                  />
                </div>

                <div>
                  <label htmlFor="nata-page-trn-cap" className="block text-xs font-semibold text-white">
                    Nama Kapten *
                  </label>
                  <input
                    id="nata-page-trn-cap"
                    type="text"
                    required
                    disabled={isFull}
                    minLength={2}
                    maxLength={80}
                    value={captainName}
                    onChange={(e) => setCaptainName(e.target.value)}
                    placeholder="Nama lengkap / IGN kapten"
                    className="nata-input mt-1.5"
                  />
                </div>

                <div>
                  <label htmlFor="nata-page-trn-wa" className="block text-xs font-semibold text-white">
                    WhatsApp Kapten *
                  </label>
                  <input
                    id="nata-page-trn-wa"
                    type="tel"
                    inputMode="tel"
                    required
                    disabled={isFull}
                    pattern="(08|628)[0-9]{8,12}"
                    value={captainWa}
                    onChange={(e) => setCaptainWa(e.target.value)}
                    placeholder="081234567890"
                    className="nata-input nata-mono mt-1.5"
                  />
                </div>

                <div>
                  <label htmlFor="nata-page-trn-gid" className="block text-xs font-semibold text-white">
                    User ID Game Kapten *
                  </label>
                  <input
                    id="nata-page-trn-gid"
                    type="text"
                    required
                    disabled={isFull}
                    minLength={3}
                    maxLength={64}
                    value={captainGameId}
                    onChange={(e) => setCaptainGameId(e.target.value)}
                    placeholder="Contoh: 123456789 (1234)"
                    className="nata-input nata-mono mt-1.5"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || isFull}
                  className="nata-btn-primary w-full"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {isFull ? "Slot Turnamen Penuh" : "Daftar Tim Sekarang"}
                </button>

                <p className="flex items-center gap-1.5 text-[11px] text-[var(--nata-subtle)]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--nata-emerald)]" />
                  <span>Gratis pendaftaran & anti-duplikasi kuota otomatis.</span>
                </p>
              </form>
            </aside>
          </div>
        )}
      </div>
    </NataShell>
  );
}
