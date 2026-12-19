import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BookOpen, CheckCircle2, Users } from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import { StudioStatusBadge } from "@/components/studio/studio-ui";
import { getPromoTeamAndSettings } from "@/lib/promo-distribution.functions";
import { PROMO_GLOSSARY_TERMS, PROMO_VISUAL_BANS } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/tim")({
  component: StudioTeamPage,
});

const ROLE_PROFILES = [
  {
    name: "Super Admin / Manajer Studio",
    perms: ["promo.view", "promo.create", "promo.approve", "promo.publish", "promo.accounts.manage"],
    summary: "Mengelola Brand Kit, koneksi akun, anggaran AI, kill-switch publikasi, serta seluruh alur konten.",
  },
  {
    name: "Admin Editorial & Penerbit",
    perms: ["promo.view", "promo.create", "promo.approve", "promo.publish"],
    summary: "Meninjau draf tim lain (aturan 2-orang), menjadwalkan kalender WIB, dan menerbitkan konten.",
  },
  {
    name: "Kreator Konten / Kreator Lepas",
    perms: ["promo.view", "promo.create"],
    summary: "Membuat tren, ide, naskah, proyek editor, dan mengunggah media tanpa akses publish langsung.",
  },
  {
    name: "Auditor / Peninjau Baca-Saja",
    perms: ["promo.view"],
    summary: "Melihat analitik, laporan, dan arsip konten tanpa izin mengubah atau menerbitkan konten.",
  },
];

function StudioTeamPage() {
  const fetchTeam = useServerFn(getPromoTeamAndSettings);
  const teamQ = useQuery({ queryKey: ["promo-settings"], queryFn: () => fetchTeam({}) });

  if (teamQ.isPending) return <AdminLoading label="Memuat Tim, Peran & SOP..." />;
  const res = teamQ.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      {/* Matriks Peran Studio */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Peran Tim &amp; Pemisahan Tugas
            </h2>
            <p className="text-xs text-muted-foreground">
              Pembuat konten dan penerbit dipisahkan agar setiap kiriman resmi melewati review yang rapi.
            </p>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/izin">Atur Izin di Admin</Link>
          </Button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {ROLE_PROFILES.map((role) => (
            <article key={role.name} className="rounded-lg border border-border bg-background p-4">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-primary" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-foreground">{role.name}</h3>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">{role.summary}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {role.perms.map((p) => (
                  <StudioStatusBadge key={p} label={p} tone="neutral" />
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* SOP Produksi & Kebijakan Konten */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <BookOpen className="size-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-foreground">
              SOP Produksi Konten Rutin
            </h2>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
            {res.settings.sop_text}
          </p>
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Kebijakan Konten &amp; Jasa Akademik
            </h3>
            <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
              {res.settings.content_policy_text}
            </p>
          </div>
        </section>

        {/* Glosarium & Larangan Visual Anti-Slop */}
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">
            Glosarium Istilah &amp; Panduan Visual
          </h2>
          <dl className="mt-3 space-y-2 text-xs">
            {PROMO_GLOSSARY_TERMS.map((g) => (
              <div key={g.term} className="rounded-lg border border-border bg-background px-3 py-2">
                <dt className="font-semibold text-foreground">{g.term}</dt>
                <dd className="mt-0.5 text-muted-foreground">{g.meaning}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">Yang Dihindari dalam Konten Visual:</p>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
              {PROMO_VISUAL_BANS.map((ban) => (
                <li key={ban} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>{ban}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
