import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import { AiStateBanner, AiStatusBadge } from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import { getAiControlPlaneOverview, updateAiAgentPolicy } from "@/lib/ai-system.functions";
import type { AiAgentKey } from "@/lib/ai-system.server";

export const Route = createFileRoute("/as/ai/agents")({
  component: AiAgentsPage,
});

function AiAgentsPage() {
  const queryClient = useQueryClient();
  const canManage = useCan("ai.agents.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const savePolicy = useServerFn(updateAiAgentPolicy);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [selectedKey, setSelectedKey] = useState<AiAgentKey>("buyer_assistant");
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        isActive: boolean;
        allowMobile: boolean;
        systemPrompt: string;
        maxInputTokens: number;
        maxOutputTokens: number;
        maxToolCalls: number;
        maxHistoryTurns: number;
        modelOverride: string;
      }
    >
  >({});

  const saveMut = useMutation({
    mutationFn: (payload: {
      agentKey: AiAgentKey;
      isActive: boolean;
      allowMobile: boolean;
      systemPrompt: string;
      maxInputTokens: number;
      maxOutputTokens: number;
      maxToolCalls: number;
      maxHistoryTurns: number;
      modelOverride: string | null;
    }) => savePolicy({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Kebijakan agen diperbarui ke versi v${res.version}.`);
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => toast.error("Gagal memperbarui kebijakan agen."),
  });

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat registri 5 persona agen AI"
        detail="Mengambil kebijakan prompt terversi, allowlist tool, dan isolasi kanal dari ai_private.agent_policies."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Daftar kebijakan agen tidak dapat dimuat"
        detail="Periksa izin akun atau status migrasi database."
      />
    );
  }

  const policies = overviewQ.data.policies;
  if (policies.length === 0) {
    return (
      <AiStateBanner
        tone="empty"
        title="Belum ada baris kebijakan agen di database"
        detail="Terapkan migrasi 20261209120000_ai_system_crossplatform_foundation.sql untuk mengisi 5 persona awal (guest_catalog, buyer_assistant, seller_copilot, operator_helper, admin_analyst)."
      />
    );
  }

  const current = policies.find((p) => p.agent_key === selectedKey) ?? policies[0];
  const form = drafts[current.agent_key] ?? {
    isActive: current.is_active,
    allowMobile: current.allow_mobile,
    systemPrompt: current.system_prompt,
    maxInputTokens: current.max_input_tokens,
    maxOutputTokens: current.max_output_tokens,
    maxToolCalls: current.max_tool_calls,
    maxHistoryTurns: current.max_history_turns,
    modelOverride: current.model_override ?? "",
  };

  function patchForm(partial: Partial<typeof form>) {
    setDrafts((prev) => ({
      ...prev,
      [current.agent_key]: { ...form, ...partial },
    }));
  }

  function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    saveMut.mutate({
      agentKey: current.agent_key as AiAgentKey,
      isActive: form.isActive,
      allowMobile: current.requires_admin_portal ? false : form.allowMobile,
      systemPrompt: form.systemPrompt,
      maxInputTokens: Number(form.maxInputTokens),
      maxOutputTokens: Number(form.maxOutputTokens),
      maxToolCalls: Number(form.maxToolCalls),
      maxHistoryTurns: Number(form.maxHistoryTurns),
      modelOverride: form.modelOverride.trim() || null,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Kebijakan &amp; Persona Agen AI</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Setiap persona terisolasi menurut peran, batas token, allowlist tool, dan larangan keras kanal mobile untuk agen staf.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <div className="space-y-2" role="list" aria-label="Daftar persona agen">
          {policies.map((p) => {
            const active = p.agent_key === current.agent_key;
            return (
              <button
                key={p.agent_key}
                type="button"
                onClick={() => setSelectedKey(p.agent_key as AiAgentKey)}
                className={`w-full rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  active
                    ? "border-primary bg-primary/8"
                    : "border-border bg-card hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold">{p.agent_key}</span>
                  <AiStatusBadge tone={p.is_active ? "ok" : "neutral"} label={`v${p.version}`} />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {p.requires_admin_portal
                    ? "Web Portal Staf saja (Mobile diblokir)"
                    : p.allow_mobile
                      ? "Web + Aplikasi Teras Sosial"
                      : "Web Storefront saja"}
                </p>
              </button>
            );
          })}
        </div>

        <form method="POST" onSubmit={handleSave} className="space-y-5 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
            <div>
              <h2 className="font-mono text-base font-semibold">{current.agent_key}</h2>
              <p className="text-xs text-muted-foreground">
                SHA-256 prompt: <code className="font-mono">{current.prompt_sha256.slice(0, 16)}...</code> · Tool diizinkan:{" "}
                {current.allowed_tools.join(", ") || "tidak ada"}
              </p>
            </div>
            <AiStatusBadge
              tone={current.requires_admin_portal ? "warn" : "neutral"}
              label={current.requires_admin_portal ? "Wajib Admin Portal Cookie" : "User / Store RLS"}
            />
          </div>

          <fieldset disabled={!canManage || saveMut.isPending} className="space-y-4">
            <legend className="sr-only">Pengaturan kebijakan {current.agent_key}</legend>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-12 cursor-pointer items-center justify-between rounded-lg border border-border px-3.5 py-2.5 text-sm">
                <span className="font-medium">Aktifkan persona ini</span>
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => patchForm({ isActive: e.target.checked })}
                  className="size-4 accent-primary"
                />
              </label>

              <label
                className={`flex min-h-12 items-center justify-between rounded-lg border border-border px-3.5 py-2.5 text-sm ${
                  current.requires_admin_portal ? "opacity-60" : "cursor-pointer"
                }`}
              >
                <span className="font-medium">
                  Izinkan di Mobile API {current.requires_admin_portal ? "(Terkunci Mati)" : ""}
                </span>
                <input
                  type="checkbox"
                  disabled={current.requires_admin_portal}
                  checked={current.requires_admin_portal ? false : form.allowMobile}
                  onChange={(e) => patchForm({ allowMobile: e.target.checked })}
                  className="size-4 accent-primary"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="agent-system-prompt" className="text-sm font-medium">
                System Prompt (Terisolasi di ai_private, tidak dapat dibaca klien)
              </label>
              <textarea
                id="agent-system-prompt"
                name="systemPrompt"
                rows={6}
                required
                minLength={20}
                maxLength={12000}
                value={form.systemPrompt}
                onChange={(e) => patchForm({ systemPrompt: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm leading-relaxed"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="max-in" className="text-xs font-medium text-muted-foreground">
                  Max Input Tokens
                </label>
                <input
                  id="max-in"
                  type="number"
                  min={500}
                  max={32000}
                  value={form.maxInputTokens}
                  onChange={(e) => patchForm({ maxInputTokens: Number(e.target.value) })}
                  className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="max-out" className="text-xs font-medium text-muted-foreground">
                  Max Output Tokens
                </label>
                <input
                  id="max-out"
                  type="number"
                  min={128}
                  max={8192}
                  value={form.maxOutputTokens}
                  onChange={(e) => patchForm({ maxOutputTokens: Number(e.target.value) })}
                  className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="max-tools" className="text-xs font-medium text-muted-foreground">
                  Max Tool Calls
                </label>
                <input
                  id="max-tools"
                  type="number"
                  min={0}
                  max={10}
                  value={form.maxToolCalls}
                  onChange={(e) => patchForm({ maxToolCalls: Number(e.target.value) })}
                  className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="max-turns" className="text-xs font-medium text-muted-foreground">
                  Max History Turns
                </label>
                <input
                  id="max-turns"
                  type="number"
                  min={1}
                  max={30}
                  value={form.maxHistoryTurns}
                  onChange={(e) => patchForm({ maxHistoryTurns: Number(e.target.value) })}
                  className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="model-override" className="text-sm font-medium">
                Model Override Opsional (kosongkan untuk mengikuti model default 9Router)
              </label>
              <input
                id="model-override"
                type="text"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Contoh: gpt-4.1-mini"
                value={form.modelOverride}
                onChange={(e) => patchForm({ modelOverride: e.target.value })}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
          </fieldset>

          <div className="flex justify-end border-t border-border pt-4">
            {canManage ? (
              <Button type="submit" disabled={saveMut.isPending} className="min-h-11 gap-2">
                {saveMut.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                Simpan Versi Baru (v{current.version + 1})
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Butuh izin ai.agents.manage untuk menyimpan.</span>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
