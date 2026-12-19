import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Layers, RotateCcw, XCircle } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  listPromoRenders,
  updatePromoRenderStatus,
} from "@/lib/promo-production.functions";
import { formatWibDateTime } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/render")({
  component: StudioRenderQueuePage,
});

function StudioRenderQueuePage() {
  const qc = useQueryClient();
  const fetchRenders = useServerFn(listPromoRenders);
  const actionFn = useServerFn(updatePromoRenderStatus);

  const rendersQ = useQuery({
    queryKey: ["promo-renders"],
    queryFn: () => fetchRenders({}),
  });

  const actionMut = useMutation({
    mutationFn: (vars: { id: string; action: "retry" | "cancel" }) => actionFn({ data: vars }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Status antrean render diperbarui.");
        void qc.invalidateQueries({ queryKey: ["promo-renders"] });
      }
    },
  });

  if (rendersQ.isPending) return <AdminLoading label="Memuat Antrean Render..." />;
  const res = rendersQ.data;
  if (!res || res.forbidden) return null;

  const items = res.items;
  const totalCost = items.reduce((a, r) => a + Number(r.cost_usd ?? 0), 0);

  return (
    <div className="space-y-6">
      <StudioStatStrip
        items={[
          { label: "Total job render", value: items.length },
          {
            label: "Menunggu / berjalan",
            value: items.filter((r) => r.status === "queued" || r.status === "rendering").length,
            tone: "warning",
          },
          {
            label: "Selesai",
            value: items.filter((r) => r.status === "completed").length,
            tone: "primary",
          },
          {
            label: "Total biaya tercatat",
            value: `$${totalCost.toFixed(2)}`,
            hint: "Template kode = $0,00",
          },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Worker render dijalankan terpisah dari proses web utama agar performa toko &amp; checkout tidak terpengaruh.
        </p>
        <Button asChild size="sm">
          <Link to={"/see/studio/template" as never}>
            <Layers className="mr-1.5 size-4" aria-hidden="true" />
            Buat Job dari Template
          </Link>
        </Button>
      </div>

      {items.length === 0 ? (
        <StudioEmptyState
          title="Antrean render masih kosong"
          description="Pilih salah satu dari 12 template animasi atau simpan proyek Editor Video untuk memulai render MP4."
          actionLabel="Buka Template Animasi"
          actionTo="/see/studio/template"
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Job &amp; Template</th>
                <th className="px-4 py-3 font-medium">Spesifikasi</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Waktu (WIB)</th>
                <th className="px-4 py-3 font-medium text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((job) => {
                const props = job.props_json as {
                  title?: string;
                  templateSlug?: string;
                  aspectRatio?: string;
                  durationSec?: number;
                };
                const tone =
                  job.status === "completed"
                    ? "success"
                    : job.status === "failed"
                      ? "danger"
                      : job.status === "queued" || job.status === "rendering"
                        ? "warning"
                        : "neutral";
                return (
                  <tr key={job.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{props.title || "Render Video"}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {props.templateSlug || "-"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-muted-foreground">
                      {props.aspectRatio || "9:16"} · {props.durationSec ?? 18} dtk · $
                      {Number(job.cost_usd ?? 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <StudioStatusBadge label={job.status} tone={tone} />
                      {job.error_code ? (
                        <p className="mt-1 text-[11px] text-destructive">{job.error_code}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-muted-foreground">
                      {formatWibDateTime(job.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {job.status === "failed" || job.status === "cancelled" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            disabled={actionMut.isPending}
                            onClick={() => actionMut.mutate({ id: job.id, action: "retry" })}
                          >
                            <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                            Ulangi
                          </Button>
                        ) : null}
                        {job.status === "queued" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 text-xs text-muted-foreground"
                            disabled={actionMut.isPending}
                            onClick={() => actionMut.mutate({ id: job.id, action: "cancel" })}
                          >
                            <XCircle className="mr-1 size-3.5" aria-hidden="true" />
                            Batalkan
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
