import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import {
  exportSocAuditCsv,
  listSocUnifiedAuditTrail,
} from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/audit")({
  component: SocUnifiedAuditPage,
});

function SocUnifiedAuditPage() {
  const fetchAudit = useServerFn(listSocUnifiedAuditTrail);
  const exportCsvFn = useServerFn(exportSocAuditCsv);

  const [domain, setDomain] = useState<"all" | "core" | "commerce" | "teras" | "studio" | "security">("all");
  const [qText, setQText] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["soc-audit", domain, qText],
    queryFn: () => fetchAudit({ data: { domain, q: qText.trim() || undefined } }),
  });

  async function handleExport() {
    const out = await exportCsvFn({});
    if (!out.ok) {
      toast.error("Gagal mengekspor CSV audit.");
      return;
    }
    const blob = new Blob([out.csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `audit-trail-ebrystore-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    toast.success("Audit Trail CSV aman (anti formula injection) diunduh.");
  }

  if (q.isPending) return <AdminLoading label="Memuat Audit Trail Terpadu..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "Semua" },
              { id: "security", label: "Security & Auth" },
              { id: "commerce", label: "Commerce" },
              { id: "teras", label: "Teras" },
              { id: "studio", label: "Studio Promosi" },
            ] as const
          ).map((d) => (
            <Button
              key={d.id}
              type="button"
              size="sm"
              variant={domain === d.id ? "default" : "outline"}
              onClick={() => setDomain(d.id)}
            >
              {d.label}
            </Button>
          ))}
          <Input
            value={qText}
            onChange={(e) => setQText(e.target.value)}
            placeholder="Filter action (mis. promo., social., security.)"
            className="h-9 w-56 text-xs"
          />
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void handleExport()}>
          <Download className="mr-1.5 size-4" aria-hidden="true" />
          Ekspor CSV
        </Button>
      </div>

      {res.items.length === 0 ? (
        <SocEmptyState title="Tidak ada audit log cocok" description="Coba ubah filter domain atau kata kunci." />
      ) : (
        <div className="space-y-2">
          {res.items.map((item) => {
            const open = expandedId === item.id;
            return (
              <article key={item.id} className="rounded-xl border border-border bg-card px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-foreground">{item.action}</span>
                    <SocStatusBadge label={item.entity_type} tone="neutral" />
                    {item.actor_role ? <SocStatusBadge label={item.actor_role} tone="primary" /> : null}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-muted-foreground">{item.ip || "-"}</span>
                    <span className="tabular-nums text-muted-foreground">{formatSocWib(item.created_at)}</span>
                    {item.beforeText || item.afterText ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px]"
                        onClick={() => setExpandedId(open ? null : item.id)}
                      >
                        {open ? "Tutup Diff" : "Lihat Diff"}
                      </Button>
                    ) : null}
                  </div>
                </div>
                {item.reason ? <p className="mt-1 text-muted-foreground">Alasan: {item.reason}</p> : null}
                {open ? (
                  <div className="mt-3 grid gap-2 border-t border-border pt-3 sm:grid-cols-2">
                    <div>
                      <p className="font-semibold text-muted-foreground">Sebelum</p>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11px]">
                        {item.beforeText || "(kosong)"}
                      </pre>
                    </div>
                    <div>
                      <p className="font-semibold text-muted-foreground">Sesudah</p>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11px]">
                        {item.afterText || "(kosong)"}
                      </pre>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
