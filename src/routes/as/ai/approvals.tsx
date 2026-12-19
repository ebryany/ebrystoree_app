import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, X } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import {
  AiStateBanner,
  AiStatusBadge,
  AiTableRegion,
} from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import {
  getAiControlPlaneOverview,
  reviewAiActionProposal,
} from "@/lib/ai-system.functions";

export const Route = createFileRoute("/as/ai/approvals")({
  component: AiApprovalsPage,
});

function AiApprovalsPage() {
  const queryClient = useQueryClient();
  const canReview = useCan("ai.approvals.review");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const submitReview = useServerFn(reviewAiActionProposal);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [notes, setNotes] = useState<Record<string, string>>({});
  const captionId = useId();

  const reviewMut = useMutation({
    mutationFn: (payload: { proposalId: string; decision: "approved" | "rejected"; reviewNote: string }) =>
      submitReview({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.status === "approved" ? "Proposal disetujui." : "Proposal ditolak.");
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => toast.error("Gagal memproses tinjauan proposal."),
  });

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat antrian persetujuan Human-in-the-Loop"
        detail="Mengambil daftar proposal non-finansial dari public.ai_action_proposals."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Antrian persetujuan gagal dimuat"
        detail="Periksa izin akun atau koneksi server."
      />
    );
  }

  const proposals = overviewQ.data.proposals;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Antrian Persetujuan AI (Human-in-the-Loop)</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Seluruh usulan perubahan copy, flag moderasi, atau eskalasi anomali order wajib ditinjau manusia. Proposal berisiko tinggi menolak self-approval di level SQL.
        </p>
      </div>

      {proposals.length === 0 ? (
        <AiStateBanner
          tone="empty"
          title="Belum ada proposal aksi AI dalam antrian"
          detail="Saat Seller Copilot atau Admin Analyst membuat draf copy, flag moderasi, atau eskalasi anomali, daftarnya akan muncul di sini untuk disetujui atau ditolak."
        />
      ) : (
        <AiTableRegion captionId={captionId} caption="Daftar proposal aksi AI yang menunggu atau sudah ditinjau">
          <thead className="sticky top-0 z-10 bg-muted text-xs font-semibold text-muted-foreground">
            <tr>
              <th scope="col" className="border-b border-border px-3.5 py-2.5">Jenis Aksi &amp; Target</th>
              <th scope="col" className="border-b border-border px-3.5 py-2.5">Risiko &amp; Status</th>
              <th scope="col" className="border-b border-border px-3.5 py-2.5">Ringkasan Payload</th>
              <th scope="col" className="border-b border-border px-3.5 py-2.5">Keputusan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {proposals.map((prop) => {
              const pending = prop.status === "pending";
              const noteVal = notes[prop.id] ?? "";
              return (
                <tr key={prop.id} className="align-top">
                  <th scope="row" className="px-3.5 py-3 font-medium">
                    <div className="font-mono text-xs font-semibold">{prop.action_type}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {prop.target_entity_type}
                      {prop.target_entity_id ? ` · ${prop.target_entity_id.slice(0, 8)}` : ""}
                    </div>
                  </th>
                  <td className="px-3.5 py-3">
                    <div className="flex flex-col gap-1">
                      <AiStatusBadge
                        tone={
                          prop.status === "approved"
                            ? "ok"
                            : prop.status === "rejected" || prop.status === "failed"
                              ? "danger"
                              : prop.status === "pending"
                                ? "warn"
                                : "neutral"
                        }
                        label={`${prop.status} (${prop.risk_tier})`}
                      />
                      {prop.requires_dual_control ? (
                        <span className="text-xs text-muted-foreground">Wajib dual-control</span>
                      ) : null}
                    </div>
                  </td>
                  <td className="max-w-sm px-3.5 py-3">
                    <pre className="max-h-28 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-xs text-foreground">
                      {prop.payloadJsonText}
                    </pre>
                  </td>
                  <td className="px-3.5 py-3">
                    {pending && canReview ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          aria-label={`Catatan review proposal ${prop.id}`}
                          placeholder="Catatan singkat review..."
                          value={noteVal}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [prop.id]: e.target.value }))}
                          className="min-h-10 w-full min-w-44 rounded-lg border border-input bg-background px-2.5 text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={reviewMut.isPending}
                            onClick={() =>
                              reviewMut.mutate({
                                proposalId: prop.id,
                                decision: "approved",
                                reviewNote: noteVal,
                              })
                            }
                            className="min-h-10 gap-1"
                          >
                            {reviewMut.isPending ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Check className="size-3.5" aria-hidden="true" />
                            )}
                            Setujui
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={reviewMut.isPending}
                            onClick={() =>
                              reviewMut.mutate({
                                proposalId: prop.id,
                                decision: "rejected",
                                reviewNote: noteVal,
                              })
                            }
                            className="min-h-10 gap-1"
                          >
                            <X className="size-3.5" aria-hidden="true" />
                            Tolak
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {prop.review_note || (pending ? "Butuh izin ai.approvals.review" : "Sudah ditinjau")}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </AiTableRegion>
      )}
    </div>
  );
}
