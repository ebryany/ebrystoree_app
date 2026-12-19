import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Save, SlidersHorizontal } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudioEmptyState, StudioStatusBadge } from "@/components/studio/studio-ui";
import { updateFounderSkill } from "@/lib/promo-founder-os.functions";

type SkillRow = {
  id: string;
  slug: string;
  pipeline_kind: "marketing" | "outreach";
  step_order: number;
  name: string;
  description: string;
  system_instruction: string;
  is_enabled: boolean;
};

export function FounderOsSkillsTab({ skills }: { skills: SkillRow[] }) {
  const qc = useQueryClient();
  const updateSkillFn = useServerFn(updateFounderSkill);

  const [draftInstructions, setDraftInstructions] = useState<Record<string, string>>({});
  const [draftEnabled, setDraftEnabled] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const saveMut = useMutation({
    mutationFn: async (skill: SkillRow) => {
      setSavingId(skill.id);
      return updateSkillFn({
        data: {
          skillId: skill.id,
          is_enabled: draftEnabled[skill.id] ?? skill.is_enabled,
          system_instruction: draftInstructions[skill.id] ?? skill.system_instruction,
        },
      });
    },
    onSuccess: (res) => {
      setSavingId(null);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Konfigurasi Skill diperbarui.");
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
    onError: () => {
      setSavingId(null);
      toast.error("Gagal menyimpan perubahan skill.");
    },
  });

  if (skills.length === 0) {
    return (
      <StudioEmptyState
        title="Daftar Skills Pipeline belum tersedia"
        description="Terapkan migrasi 20261218020000_studio_composio_founder_os.sql untuk memuat 10 modul Skill Marketing dan Outreach."
      />
    );
  }

  const groups: Array<{ title: string; subtitle: string; kind: "marketing" | "outreach" }> = [
    {
      title: "Pipeline 1: Marketing & Content Skills (5 Langkah)",
      subtitle: "Dipakai saat menjalankan 1-Click Founder Playbook di Tab Marketing.",
      kind: "marketing",
    },
    {
      title: "Pipeline 2: Investor & Client Outreach Skills (5 Langkah)",
      subtitle: "Dipakai saat riset prospek, penulisan email pitch, cek anti-spam, drip Gmail, dan deteksi balasan.",
      kind: "outreach",
    },
  ];

  return (
    <div className="space-y-6">
      {groups.map((grp) => {
        const list = skills.filter((s) => s.pipeline_kind === grp.kind);
        return (
          <section key={grp.kind} className="space-y-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-semibold text-foreground">{grp.title}</h2>
                <p className="text-xs text-muted-foreground">{grp.subtitle}</p>
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              {list.map((skill) => {
                const enabled = draftEnabled[skill.id] ?? skill.is_enabled;
                const instruction = draftInstructions[skill.id] ?? skill.system_instruction;
                return (
                  <article key={skill.id} className="rounded-xl border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-foreground">{skill.name}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">{skill.description}</p>
                      </div>
                      <StudioStatusBadge
                        label={enabled ? "Aktif" : "Nonaktif"}
                        tone={enabled ? "success" : "neutral"}
                      />
                    </div>

                    <div className="mt-3">
                      <label htmlFor={`skill-inst-${skill.id}`} className="block text-[11px] font-medium text-muted-foreground">
                        Instruksi Sistem / Aturan Skill
                      </label>
                      <Textarea
                        id={`skill-inst-${skill.id}`}
                        rows={3}
                        value={instruction}
                        onChange={(e) =>
                          setDraftInstructions((p) => ({ ...p, [skill.id]: e.target.value }))
                        }
                        className="mt-1 text-xs leading-relaxed"
                      />
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) =>
                            setDraftEnabled((p) => ({ ...p, [skill.id]: e.target.checked }))
                          }
                          className="size-4 accent-primary"
                        />
                        Aktifkan di pipeline
                      </label>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingId === skill.id}
                        onClick={() => saveMut.mutate(skill)}
                        className="h-8 gap-1.5 text-xs"
                      >
                        <Save className="size-3.5" aria-hidden="true" />
                        Simpan
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
