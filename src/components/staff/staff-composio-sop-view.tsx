import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ExternalLink,
  Plug,
  ShieldCheck,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  acknowledgeInternalSop,
  createStaffSkillEntry,
  getStaffComposioWorkspace,
  listStaffSkillsAndSops,
  startStaffComposioOAuth,
} from "@/lib/staff/staff-comms-flow.functions";
import { safeExternalHref } from "@/lib/utils";

export function StaffComposioHrView() {
  const fetchFn = useServerFn(getStaffComposioWorkspace);
  const connectFn = useServerFn(startStaffComposioOAuth);

  const { data, isPending } = useQuery({
    queryKey: ["staff-composio-workspace"],
    queryFn: () => fetchFn(),
    staleTime: 20_000,
  });

  const connectMut = useMutation({
    mutationFn: (toolkitSlug: "gmail" | "googlecalendar" | "googledrive" | "googlesheets" | "notion" | "slack" | "github" | "linear") =>
      connectFn({ data: { toolkitSlug } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      const safe = safeExternalHref(res.redirectUrl);
      if (safe) window.open(safe, "_blank", "noopener,noreferrer");
      else toast.error("URL OAuth Composio tidak valid.");
    },
  });

  if (isPending || !data) {
    return <div className="h-80 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  const connectedSet = new Set(
    (data.connected as Array<{ toolkitSlug: string; status: string }>)
      .filter((c) => c.status.toUpperCase() === "ACTIVE")
      .map((c) => c.toolkitSlug.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
            Composio Dual-Mode HR &amp; Ops Integrations
          </p>
          <h1 className="font-display text-xl font-bold">
            Koneksi Google Workspace, Slack, Notion, Linear &amp; GitHub
          </h1>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-1 font-mono text-xs">
          <ShieldCheck className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          <span>{data.configured ? `Vault Aktif (${data.keyMasked})` : "API Key Belum Dipasang"}</span>
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(data.toolkits as Array<{
          slug: "gmail" | "googlecalendar" | "googledrive" | "googlesheets" | "notion" | "slack" | "github" | "linear";
          label: string;
          description: string;
          keyActions: string[];
        }>).map((tk) => {
          const isConnected = connectedSet.has(tk.slug.toLowerCase());
          return (
            <div key={tk.slug} className="staff-card flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold">
                    <Plug className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                    <span>{tk.label}</span>
                  </span>
                  <span
                    className={
                      isConnected
                        ? "rounded-full bg-[#C6F432]/25 px-2 py-0.5 text-[10px] font-bold text-[#2E4D00] dark:text-[#C6F432]"
                        : "rounded-full bg-foreground/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--staff-ink-muted)]"
                    }
                  >
                    {isConnected ? "Terhubung" : "Belum Aktif"}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[var(--staff-ink-muted)]">
                  {tk.description}
                </p>
              </div>
              <button
                type="button"
                disabled={!data.canManage || connectMut.isPending}
                onClick={() => connectMut.mutate(tk.slug)}
                className="mt-4 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A] disabled:opacity-45"
              >
                <span>{isConnected ? "Hubungkan Ulang" : "Hubungkan 1-Klik"}</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StaffSopSkillsView() {
  const queryClient = useQueryClient();
  const fetchFn = useServerFn(listStaffSkillsAndSops);
  const ackFn = useServerFn(acknowledgeInternalSop);
  const addSkillFn = useServerFn(createStaffSkillEntry);

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [md, setMd] = useState("---\nname: skill-baru\nrequires_human_approval: true\n---\n# Langkah Kerja\n1. Periksa data input.");

  const { data, isPending } = useQuery({
    queryKey: ["staff-sop-skills"],
    queryFn: () => fetchFn(),
    staleTime: 20_000,
  });

  const ackMut = useMutation({
    mutationFn: ({ sopId, version }: { sopId: string; version: number }) =>
      ackFn({ data: { sopId, version } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Konfirmasi pemahaman SOP tercatat.");
      void queryClient.invalidateQueries({ queryKey: ["staff-sop-skills"] });
    },
  });

  const skillMut = useMutation({
    mutationFn: () =>
      addSkillFn({
        data: {
          slug: slug.trim().toLowerCase(),
          name: name.trim(),
          department: "all",
          description: desc.trim(),
          skillMarkdown: md.trim(),
          requiresHumanApproval: true,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("EbrySkill baru terdaftar & siap dipasang sebagai Node di EbryFlow.");
      setSlug("");
      setName("");
      setDesc("");
      void queryClient.invalidateQueries({ queryKey: ["staff-sop-skills"] });
    },
  });

  if (isPending || !data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  const ackSet = new Set(
    (data.myAcks as Array<{ sop_id: string; version: number }>).map((a) => `${a.sop_id}:${a.version}`),
  );

  return (
    <div className="space-y-5">
      <div className="staff-card p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
          Playbook SOP Wajib Baca · Katalog EbrySkill (Format SKILL.md GitHub)
        </p>
        <h1 className="font-display text-xl font-bold">Pusat SOP Internal &amp; EbrySkill Nodes</h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Daftar SOP */}
        <div className="space-y-3 lg:col-span-6">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <BookOpen className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
            <span>SOP Perusahaan ({data.sops.length})</span>
          </h2>
          {(data.sops as Array<{
            id: string;
            title: string;
            department: string;
            version: number;
            summary: string;
            content_markdown: string;
          }>).map((sop) => {
            const acked = ackSet.has(`${sop.id}:${sop.version}`);
            return (
              <article key={sop.id} className="staff-card space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                      v{sop.version} · {sop.department}
                    </p>
                    <h3 className="font-display text-sm font-bold">{sop.title}</h3>
                  </div>
                  {acked ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#C6F432]/25 px-2.5 py-1 text-[10.5px] font-bold text-[#2E4D00] dark:text-[#C6F432]">
                      <CheckCircle2 className="size-3.5" />
                      <span>Sudah Dibaca</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => ackMut.mutate({ sopId: sop.id, version: sop.version })}
                      className="min-h-8 shrink-0 rounded-full bg-[#C6F432] px-3 text-[11px] font-bold text-[#08090A]"
                    >
                      Saya Sudah Baca
                    </button>
                  )}
                </div>
                <p className="text-xs text-[var(--staff-ink-muted)]">{sop.summary}</p>
                <pre className="whitespace-pre-wrap rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 font-sans text-xs leading-relaxed">
                  {sop.content_markdown}
                </pre>
              </article>
            );
          })}
        </div>

        {/* Katalog EbrySkill (SKILL.md) */}
        <div className="space-y-3 lg:col-span-6">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <Bot className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
            <span>EbrySkill Catalog · SKILL.md ({data.skills.length})</span>
          </h2>
          {data.canManageSkills ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                skillMut.mutate();
              }}
              className="staff-card space-y-2 p-4"
            >
              <p className="text-xs font-bold">Tambah / Impor SKILL.md Terverifikasi</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="slug (mis. skill-audit-po)"
                  className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 font-mono text-xs"
                />
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama Skill"
                  className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
                />
              </div>
              <input
                required
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Deskripsi singkat kegunaan node skill..."
                className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
              />
              <textarea
                required
                rows={3}
                value={md}
                onChange={(e) => setMd(e.target.value)}
                className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-2.5 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={skillMut.isPending}
                className="min-h-9 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A]"
              >
                Simpan ke Katalog EbrySkill
              </button>
            </form>
          ) : null}

          {(data.skills as Array<{
            id: string;
            slug: string;
            name: string;
            version: string;
            description: string;
            skill_markdown: string;
            allowed_mcp_tools: string[];
            requires_human_approval: boolean;
          }>).map((sk) => (
            <article key={sk.id} className="staff-card space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-[10.5px] font-bold text-[#3B6300] dark:text-[#C6F432]">
                    {sk.slug} · v{sk.version}
                  </p>
                  <h3 className="font-display text-sm font-bold">{sk.name}</h3>
                </div>
                <span className="rounded-full bg-foreground/10 px-2.5 py-0.5 text-[10px] font-semibold">
                  {sk.requires_human_approval ? "Human-in-the-Loop" : "Auto-Safe"}
                </span>
              </div>
              <p className="text-xs text-[var(--staff-ink-muted)]">{sk.description}</p>
              {sk.allowed_mcp_tools?.length > 0 ? (
                <p className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                  MCP Tools: {sk.allowed_mcp_tools.join(", ")}
                </p>
              ) : null}
              <pre className="whitespace-pre-wrap rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 font-mono text-[11px] leading-relaxed">
                {sk.skill_markdown}
              </pre>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
