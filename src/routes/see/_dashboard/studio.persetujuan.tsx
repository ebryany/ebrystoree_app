import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, RotateCcw, XCircle } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  decidePromoApproval,
  listPromoApprovalQueue,
} from "@/lib/promo-distribution.functions";
import { formatWibDateTime } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/persetujuan")({
  component: StudioApprovalsPage,
});

const CHECKLIST_ITEMS = [
  { key: "license", label: "Lisensi media & audio sudah jelas" },
  { key: "claims", label: "Bebas klaim akademik/nilai terlarang" },
  { key: "price", label: "Harga sinkron dengan katalog terbaru" },
  { key: "ai_label", label: "Label AI sesuai bila memakai b-roll/gambar AI" },
  { key: "utm", label: "Tautan tujuan dan UTM valid" },
];

function StudioApprovalsPage() {
  const qc = useQueryClient();
  const fetchQueue = useServerFn(listPromoApprovalQueue);
  const decideFn = useServerFn(decidePromoApproval);

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, Record<string, boolean>>>({});

  const queueQ = useQuery({ queryKey: ["promo-approvals"], queryFn: () => fetchQueue({}) });

  const decideMut = useMutation({
    mutationFn: (vars: {
      entityType: "script" | "post";
      entityId: string;
      decision: "approved" | "changes_requested" | "rejected";
    }) =>
      decideFn({
        data: {
          ...vars,
          note: notes[vars.entityId] || undefined,
          checklist: checks[vars.entityId] ?? {},
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Keputusan review tercatat.");
        void qc.invalidateQueries({ queryKey: ["promo-approvals"] });
        void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
      }
    },
  });

  if (queueQ.isPending) return <AdminLoading label="Memuat Antrean Persetujuan..." />;
  const res = queueQ.data;
  if (!res || res.forbidden) return null;

  const allPending = [
    ...res.pendingScripts.map((s) => ({
      entityType: "script" as const,
      id: s.id,
      title: s.title,
      authorId: s.author_id,
      meta: `Naskah · ~${s.estimated_duration_sec} detik`,
      updatedAt: s.updated_at,
    })),
    ...res.pendingPosts.map((p) => ({
      entityType: "post" as const,
      id: p.id,
      title: p.title,
      authorId: p.author_id,
      meta: `Posting · ${p.is_ai_labeled ? "Label AI aktif" : "Non-AI"} · ${p.target_path || "/"}`,
      updatedAt: p.updated_at,
    })),
  ];

  return (
    <div className="space-y-6">
      <StudioStatStrip
        items={[
          { label: "Total menunggu review", value: allPending.length, tone: allPending.length > 0 ? "warning" : "default" },
          { label: "Naskah menunggu", value: res.pendingScripts.length },
          { label: "Posting menunggu", value: res.pendingPosts.length },
          { label: "Riwayat review", value: res.history.length, tone: "primary" },
        ]}
      />

      {allPending.length === 0 ? (
        <StudioEmptyState
          title="Tidak ada draf menunggu persetujuan"
          description="Ajukan naskah dari halaman Naskah & Caption atau draf dari Buat Posting untuk memulai alur review 2-orang."
        />
      ) : (
        <div className="space-y-4">
          {allPending.map((item) => {
            const isOwnDraft = item.authorId === res.currentUserId;
            const itemChecks = checks[item.id] ?? {};
            return (
              <article key={item.id} className="rounded-xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <StudioStatusBadge
                        label={item.entityType === "script" ? "Naskah" : "Posting"}
                        tone="primary"
                      />
                      <h2 className="font-display text-base font-semibold text-foreground">{item.title}</h2>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.meta} · Diperbarui {formatWibDateTime(item.updatedAt)}
                    </p>
                  </div>
                  {isOwnDraft ? (
                    <StudioStatusBadge label="Draf Anda sendiri (butuh reviewer lain)" tone="warning" />
                  ) : null}
                </div>

                {/* Checklist Pra-Publish */}
                <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CHECKLIST_ITEMS.map((c) => (
                    <label
                      key={c.key}
                      className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(itemChecks[c.key])}
                        onChange={(e) =>
                          setChecks((prev) => ({
                            ...prev,
                            [item.id]: { ...(prev[item.id] ?? {}), [c.key]: e.target.checked },
                          }))
                        }
                      />
                      <span>{c.label}</span>
                    </label>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Input
                    value={notes[item.id] ?? ""}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    placeholder="Catatan review atau permintaan revisi..."
                    className="min-w-[220px] flex-1 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isOwnDraft || decideMut.isPending}
                    onClick={() =>
                      decideMut.mutate({
                        entityType: item.entityType,
                        entityId: item.id,
                        decision: "approved",
                      })
                    }
                  >
                    <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                    Setujui
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isOwnDraft || decideMut.isPending}
                    onClick={() =>
                      decideMut.mutate({
                        entityType: item.entityType,
                        entityId: item.id,
                        decision: "changes_requested",
                      })
                    }
                  >
                    <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" />
                    Minta Revisi
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isOwnDraft || decideMut.isPending}
                    onClick={() =>
                      decideMut.mutate({
                        entityType: item.entityType,
                        entityId: item.id,
                        decision: "rejected",
                      })
                    }
                  >
                    <XCircle className="mr-1.5 size-3.5" aria-hidden="true" />
                    Tolak
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Riwayat Persetujuan */}
      {res.history.length > 0 ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">Riwayat Review Terakhir</h2>
          <ul className="mt-3 divide-y divide-border text-xs">
            {res.history.slice(0, 10).map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="flex items-center gap-2">
                  <StudioStatusBadge
                    label={h.decision}
                    tone={
                      h.decision === "approved"
                        ? "success"
                        : h.decision === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  />
                  <span className="font-medium text-foreground">{h.entity_type}</span>
                  {h.note ? <span className="text-muted-foreground">· {h.note}</span> : null}
                </div>
                <span className="tabular-nums text-muted-foreground">{formatWibDateTime(h.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
