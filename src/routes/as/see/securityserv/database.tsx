import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocErrorState,
  SocSectionCard,
  SocStatStrip,
  SocStatusBadge,
  SocTableRegion,
} from "@/components/security-soc/soc-ui";
import { getSocDatabasePosture } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/database")({
  component: SocDatabasePosturePage,
});

function SocDatabasePosturePage() {
  const fetchDb = useServerFn(getSocDatabasePosture);
  const q = useQuery({ queryKey: ["soc-database"], queryFn: () => fetchDb({}) });

  if (q.isPending) return <AdminLoading label="Memeriksa postur Database, RLS & Storage..." />;
  if (q.isError) {
    return (
      <SocErrorState
        title="Gagal memeriksa postur Database"
        description="Snapshot RLS dan Storage buckets belum dapat diambil."
        onRetry={() => void q.refetch()}
      />
    );
  }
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
            label: "Grant Tulis Role anon",
            value: snap.anon_write_grants,
            tone: snap.anon_write_grants === 0 ? "primary" : "danger",
            hint: "Target: 0 tabel",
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

      <SocSectionCard
        headingId="soc-buckets-heading"
        title="Audit Privasi & MIME Allowlist Storage Buckets"
        description="Seluruh bucket wajib privat (public = false) dan bebas dari MIME berisiko XSS (image/svg+xml, text/html)."
        bodyClassName="p-0"
      >
        <SocTableRegion labelledBy="soc-buckets-heading" className="rounded-none rounded-b-xl border-0">
          <table className="soc-responsive-stack text-left text-xs">
            <caption className="sr-only">
              Daftar status privasi dan batas MIME seluruh bucket Supabase Storage
            </caption>
            <thead className="border-b border-border bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="bg-muted/50 px-5 py-3 font-semibold">
                  Bucket ID
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Visibilitas
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Batas Ukuran
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  MIME Allowlist
                </th>
                <th scope="col" className="bg-muted/50 px-5 py-3 text-right font-semibold">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {res.buckets.map((b) => (
                <tr key={b.id} className="transition-colors hover:bg-muted/30">
                  <td data-label="Bucket ID" className="px-5 py-3 font-mono font-semibold text-foreground">
                    {b.id}
                  </td>
                  <td data-label="Visibilitas" className="px-4 py-3">
                    <SocStatusBadge
                      label={b.public ? "PUBLIK" : "Privat"}
                      tone={b.public ? "danger" : "primary"}
                    />
                  </td>
                  <td data-label="Batas Ukuran" className="px-4 py-3 tabular-nums text-muted-foreground">
                    {b.fileSizeLimit ? `${Math.round(b.fileSizeLimit / (1024 * 1024))} MB` : "Tak terbatas"}
                  </td>
                  <td data-label="MIME Allowlist" className="px-4 py-3 tabular-nums text-muted-foreground">
                    {b.allowedMimeCount} tipe
                  </td>
                  <td data-label="Status" className="px-5 py-3 text-right">
                    <SocStatusBadge
                      label={b.public || b.allowsDangerousMime ? "Perlu Perbaikan" : "Aman"}
                      tone={b.public || b.allowsDangerousMime ? "danger" : "primary"}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SocTableRegion>
      </SocSectionCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <SocSectionCard
          title={`Fungsi SECURITY DEFINER Tanpa search_path (${res.definerMissingSearchPath.length})`}
        >
          {res.definerMissingSearchPath.length === 0 ? (
            <p className="text-xs font-medium text-primary">
              Semua fungsi SECURITY DEFINER sudah mengunci search_path.
            </p>
          ) : (
            <ul className="space-y-1.5 font-mono text-xs text-destructive">
              {res.definerMissingSearchPath.map((f, i) => (
                <li key={`${f.fn}-${i}`}>
                  {f.fn}({f.args})
                </li>
              ))}
            </ul>
          )}
        </SocSectionCard>

        <SocSectionCard
          title={`Fungsi Dapat Dieksekusi Role anon (${res.anonFunctions.length})`}
          description="Tinjau secara berkala agar hanya helper baca publik non-sensitif yang terbuka untuk anon."
        >
          <div className="flex flex-wrap gap-1.5">
            {res.anonFunctions.map((fn) => (
              <span
                key={fn}
                className="rounded-md border border-border bg-muted px-2.5 py-1 font-mono text-[11px] text-foreground"
              >
                {fn}
              </span>
            ))}
          </div>
        </SocSectionCard>
      </div>
    </div>
  );
}
