import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import { SocStatStrip, SocStatusBadge } from "@/components/security-soc/soc-ui";
import { getSocDatabasePosture } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/database")({
  component: SocDatabasePosturePage,
});

function SocDatabasePosturePage() {
  const fetchDb = useServerFn(getSocDatabasePosture);
  const q = useQuery({ queryKey: ["soc-database"], queryFn: () => fetchDb({}) });

  if (q.isPending) return <AdminLoading label="Memeriksa postur Database, RLS & Storage..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  const snap = res.snapshot;
  const rlsRatio = `${snap.tables_with_rls}/${snap.tables_total}`;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          {
            label: "Cakupan RLS Tabel",
            value: rlsRatio,
            tone: snap.tables_with_rls === snap.tables_total ? "primary" : "danger",
          },
          {
            label: "Grant Tulis Role `anon`",
            value: snap.anon_write_grants,
            tone: snap.anon_write_grants === 0 ? "primary" : "danger",
            hint: "Wajib 0",
          },
          {
            label: "Definer Tanpa search_path",
            value: res.definerMissingSearchPath.length,
            tone: res.definerMissingSearchPath.length === 0 ? "primary" : "warning",
          },
          {
            label: "Bucket Storage Privat",
            value: `${res.buckets.filter((b) => !b.public).length}/${res.buckets.length}`,
            tone: res.buckets.every((b) => !b.public) ? "primary" : "danger",
          },
        ]}
      />

      {/* Audit Bucket Storage */}
      <section className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            Audit Privasi &amp; MIME Allowlist Storage Buckets
          </h2>
          <p className="text-xs text-muted-foreground">
            Seluruh bucket wajib privat (`public = false`) dan bebas dari MIME berisiko XSS (`image/svg+xml`, `text/html`).
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Bucket ID</th>
                <th className="px-4 py-2.5 font-medium">Visibilitas</th>
                <th className="px-4 py-2.5 font-medium">Batas Ukuran</th>
                <th className="px-4 py-2.5 font-medium">MIME Allowlist</th>
                <th className="px-4 py-2.5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {res.buckets.map((b) => (
                <tr key={b.id} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5 font-mono font-semibold text-foreground">{b.id}</td>
                  <td className="px-4 py-2.5">
                    <SocStatusBadge label={b.public ? "PUBLIK" : "Privat"} tone={b.public ? "danger" : "primary"} />
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                    {b.fileSizeLimit ? `${Math.round(b.fileSizeLimit / (1024 * 1024))} MB` : "Tak terbatas"}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{b.allowedMimeCount} tipe</td>
                  <td className="px-4 py-2.5 text-right">
                    <SocStatusBadge
                      label={b.public || b.allowsDangerousMime ? "Perlu Perbaikan" : "Aman"}
                      tone={b.public || b.allowsDangerousMime ? "danger" : "primary"}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Fungsi `SECURITY DEFINER` Tanpa `SET search_path` ({res.definerMissingSearchPath.length})
          </h2>
          {res.definerMissingSearchPath.length === 0 ? (
            <p className="mt-3 text-xs text-primary">Semua fungsi SECURITY DEFINER sudah mengunci search_path.</p>
          ) : (
            <ul className="mt-3 space-y-1.5 font-mono text-xs text-destructive">
              {res.definerMissingSearchPath.map((f, i) => (
                <li key={`${f.fn}-${i}`}>
                  {f.fn}({f.args})
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Fungsi Dapat Dieksekusi Role `anon` ({res.anonFunctions.length})
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Tinjau secara berkala agar hanya helper publik non-sensitif yang terbuka untuk `anon`.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {res.anonFunctions.slice(0, 30).map((fn) => (
              <SocStatusBadge key={fn} label={fn} tone="neutral" />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
