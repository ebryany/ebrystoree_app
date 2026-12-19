import { useId, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Plus } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import {
  AiStateBanner,
  AiStatusBadge,
  AiTableRegion,
} from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import {
  createAiGuardrailRule,
  getAiControlPlaneOverview,
  toggleAiGuardrailRule,
} from "@/lib/ai-system.functions";

export const Route = createFileRoute("/as/ai/guardrails")({
  component: AiGuardrailsPage,
});

function AiGuardrailsPage() {
  const queryClient = useQueryClient();
  const canManage = useCan("ai.agents.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const createRule = useServerFn(createAiGuardrailRule);
  const toggleRule = useServerFn(toggleAiGuardrailRule);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [ruleCode, setRuleCode] = useState("");
  const [stage, setStage] = useState<"input" | "tool_arg" | "rag_chunk" | "output">("input");
  const [pattern, setPattern] = useState("");
  const [action, setAction] = useState<"block" | "redact" | "flag">("block");
  const [severity, setSeverity] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("HIGH");

  const rulesCaptionId = useId();
  const tracesCaptionId = useId();

  const createMut = useMutation({
    mutationFn: () =>
      createRule({
        data: { ruleCode: ruleCode.trim().toUpperCase(), stage, pattern: pattern.trim(), action, severity },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRuleCode("");
      setPattern("");
      toast.success("Aturan guardrail berhasil ditambahkan.");
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => toast.error("Gagal menambah aturan guardrail."),
  });

  const toggleMut = useMutation({
    mutationFn: (payload: { id: string; isActive: boolean }) => toggleRule({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
  });

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat aturan guardrail dan jejak eksekusi"
        detail="Membaca daftar filter prompt-injection, DLP, dan trace tool dari ai_private."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Data guardrail gagal dimuat"
        detail="Coba muat ulang atau periksa izin akun."
      />
    );
  }

  const { guardrailRules, traces } = overviewQ.data;

  function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    createMut.mutate();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Guardrails Keamanan &amp; Jejak Audit Tool</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Filter deterministik terhadap prompt injection, eksfiltrasi gambar Markdown, kebocoran secret, dan catatan pemanggilan tool teraudit.
        </p>
      </div>

      {canManage ? (
        <form method="POST" onSubmit={handleCreate} className="space-y-4 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Tambah Aturan Guardrail Baru</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="gr-code" className="text-xs font-medium text-muted-foreground">
                Kode Aturan (KAPITAL)
              </label>
              <input
                id="gr-code"
                required
                pattern="[A-Z0-9_]{3,64}"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="INJ_CUSTOM_RULE"
                value={ruleCode}
                onChange={(e) => setRuleCode(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="gr-stage" className="text-xs font-medium text-muted-foreground">
                Tahap Pemeriksaan
              </label>
              <select
                id="gr-stage"
                value={stage}
                onChange={(e) => setStage(e.target.value as typeof stage)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="input">input</option>
                <option value="rag_chunk">rag_chunk</option>
                <option value="tool_arg">tool_arg</option>
                <option value="output">output</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="gr-action" className="text-xs font-medium text-muted-foreground">
                Tindakan
              </label>
              <select
                id="gr-action"
                value={action}
                onChange={(e) => setAction(e.target.value as typeof action)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="block">block</option>
                <option value="redact">redact</option>
                <option value="flag">flag</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="gr-sev" className="text-xs font-medium text-muted-foreground">
                Severitas
              </label>
              <select
                id="gr-sev"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as typeof severity)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <label htmlFor="gr-pattern" className="text-xs font-medium text-muted-foreground">
                Pola Regex (case-insensitive)
              </label>
              <input
                id="gr-pattern"
                required
                minLength={2}
                maxLength={260}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Contoh: (transfer\s+pribadi|kode\s+voucher\s+rahasia)"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
            <Button type="submit" disabled={createMut.isPending} className="min-h-11 gap-2">
              {createMut.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-4" aria-hidden="true" />
              )}
              Tambah Aturan
            </Button>
          </div>
        </form>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Daftar Aturan Guardrail ({guardrailRules.length})</h2>
        {guardrailRules.length === 0 ? (
          <AiStateBanner
            tone="empty"
            title="Belum ada aturan guardrail kustom"
            detail="Tambahkan aturan baru di atas atau terapkan migrasi Fase 1 untuk memuat 5 aturan default."
          />
        ) : (
          <AiTableRegion captionId={rulesCaptionId} caption="Tabel aturan guardrail AI aktif dan nonaktif">
            <thead className="sticky top-0 z-10 bg-muted text-xs font-semibold text-muted-foreground">
              <tr>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Kode</th>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Tahap / Aksi</th>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Pola</th>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {guardrailRules.map((rule) => (
                <tr key={rule.id}>
                  <th scope="row" className="px-3.5 py-3 font-mono text-xs font-semibold">
                    {rule.rule_code}
                  </th>
                  <td className="px-3.5 py-3 text-xs">
                    <span className="font-mono">{rule.stage}</span> · <strong>{rule.action}</strong> ({rule.severity})
                  </td>
                  <td className="max-w-sm truncate px-3.5 py-3 font-mono text-xs text-muted-foreground">
                    {rule.pattern}
                  </td>
                  <td className="px-3.5 py-3">
                    {canManage ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={rule.is_active ? "outline" : "default"}
                        disabled={toggleMut.isPending}
                        onClick={() => toggleMut.mutate({ id: rule.id, isActive: !rule.is_active })}
                        className="min-h-9"
                      >
                        {rule.is_active ? "Aktif (Matikan)" : "Nonaktif (Hidupkan)"}
                      </Button>
                    ) : (
                      <AiStatusBadge tone={rule.is_active ? "ok" : "neutral"} label={rule.is_active ? "Aktif" : "Nonaktif"} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </AiTableRegion>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Jejak Eksekusi Tool Terbaru ({traces.length})</h2>
        {traces.length === 0 ? (
          <AiStateBanner
            tone="empty"
            title="Belum ada jejak eksekusi tool tercatat"
            detail="Setiap pemanggilan tool dari agen Web atau Mobile akan tercatat secara scrubbed di tabel ini."
          />
        ) : (
          <AiTableRegion captionId={tracesCaptionId} caption="Jejak eksekusi tool AI terbaru">
            <thead className="sticky top-0 z-10 bg-muted text-xs font-semibold text-muted-foreground">
              <tr>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Agen &amp; Tool</th>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Keputusan</th>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Latensi</th>
                <th scope="col" className="border-b border-border px-3.5 py-2.5">Sinyal Injeksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {traces.map((t) => (
                <tr key={t.id}>
                  <th scope="row" className="px-3.5 py-2.5 font-mono text-xs">
                    {t.agent_key} · {t.tool_name}
                  </th>
                  <td className="px-3.5 py-2.5">
                    <AiStatusBadge
                      tone={t.decision === "allowed" || t.decision === "proposed" ? "ok" : "danger"}
                      label={t.decision}
                    />
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-xs tabular-nums">
                    {t.latency_ms !== null ? `${t.latency_ms} ms` : "-"}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-xs text-muted-foreground">
                    {t.injection_signals.length > 0 ? t.injection_signals.join(", ") : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </AiTableRegion>
        )}
      </section>
    </div>
  );
}
