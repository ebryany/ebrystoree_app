import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Plus, RotateCcw, XCircle } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  listPromoDistributionData,
  retryOrCancelPromoTarget,
} from "@/lib/promo-distribution.functions";
import { PROMO_CHANNEL_LABELS, formatWibDateTime } from "@/lib/promo-studio.shared";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/see/_dashboard/studio/publikasi")({
  component: StudioPublishHistoryPage,
});

function StudioPublishHistoryPage() {
  const qc = useQueryClient();
  const fetchDist = useServerFn(listPromoDistributionData);
  const actionFn = useServerFn(retryOrCancelPromoTarget);

  const distQ = useQuery({ queryKey: ["promo-distribution"], queryFn: () => fetchDist({}) });
  const actionMut = useMutation({
    mutationFn: (vars: { targetId: string; action: "retry" | "cancel" }) => actionFn({ data: vars }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Status target publikasi diperbarui.");
        void qc.invalidateQueries({ queryKey: ["promo-distribution"] });
      }
    },
  });

  if (distQ.isPending) return <AdminLoading label="Memuat Riwayat Publikasi..." />;
  const res = distQ.data;
  if (!res || res.forbidden) return null;

  const targets = res.targets;

  return (
    <div className="space-y-6">
      <StudioStatStrip
        items={[
          { label: "Total target kanal", value: targets.length },
          {
            label: "Berhasil terbit",
            value: targets.filter((t) => t.status === "published").length,
            tone: "primary",
          },
          {
            label: "Terjadwal",
            value: targets.filter((t) => t.status === "scheduled").length,
          },
          {
            label: "Gagal (perlu retry)",
            value: targets.filter((t) => t.status === "failed").length,
            tone: targets.some((t) => t.status === "failed") ? "danger" : "default",
          },
        ]}
      />

      <div className="flex justify-end">
        <Button asChild size="sm">
          <Link to={"/see/studio/posting/baru" as never}>
            <Plus className="mr-1.5 size-4" aria-hidden="true" />
            Buat Posting Baru
          </Link>
        </Button>
      </div>

      {targets.length === 0 ? (
        <StudioEmptyState
          title="Belum ada riwayat publikasi"
          description="Posting ke Teras langsung atau jadwalkan konten lintas kanal untuk melihat riwayat dan permalink di sini."
          actionLabel="Buat Posting Pertama"
          actionTo="/see/studio/posting/baru"
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Konten &amp; Kanal</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Waktu (WIB)</th>
                <th className="px-4 py-3 font-medium">Permalink / Catatan</th>
                <th className="px-4 py-3 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {targets.map((t) => (
                <tr key={t.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <p className="font-medium text-foreground">{t.post_title}</p>
                    <p className="text-xs text-muted-foreground">
                      {PROMO_CHANNEL_LABELS[t.platform]} · key:{" "}
                      <span className="font-mono">{t.idempotency_key.slice(0, 18)}</span>
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <StudioStatusBadge
                      label={t.status}
                      tone={
                        t.status === "published"
                          ? "success"
                          : t.status === "failed"
                            ? "danger"
                            : t.status === "scheduled"
                              ? "primary"
                              : "neutral"
                      }
                    />
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-muted-foreground">
                    {formatWibDateTime(t.published_at || t.scheduled_for)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {safeExternalHref(t.permalink) ? (
                      <a
                        href={safeExternalHref(t.permalink)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        Buka tautan <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    ) : t.sanitized_error ? (
                      <span className="text-destructive">{t.sanitized_error}</span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      {t.status === "failed" || t.status === "cancelled" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => actionMut.mutate({ targetId: t.id, action: "retry" })}
                        >
                          <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                          Ulangi
                        </Button>
                      ) : null}
                      {t.status === "scheduled" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs"
                          onClick={() => actionMut.mutate({ targetId: t.id, action: "cancel" })}
                        >
                          <XCircle className="mr-1 size-3.5" aria-hidden="true" />
                          Batal
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
