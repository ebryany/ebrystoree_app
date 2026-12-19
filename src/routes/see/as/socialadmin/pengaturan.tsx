import { useEffect, useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { HardDrive, Plus, Save, Shield, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  formatAdminDateTime,
  formatBytesCompact,
  SocialConfirmDialog,
  SocialMigrationBanner,
  SocialPageHeader,
  SocialStatCell,
  SocialTableRegion,
} from "@/components/social-admin/social-admin-primitives";
import {
  getSocialGovernanceSettingsAdmin,
  getSocialStorageAuditAdmin,
  manageSocialModerationRuleAdmin,
  purgeOrphanSocialReelsAdmin,
  updateSocialGovernanceSettingsAdmin,
} from "@/lib/social-admin.functions";
import {
  DEFAULT_SOCIAL_GOVERNANCE_FLAGS,
  type SocialGovernanceFlags,
  type SocialModerationRuleType,
} from "@/lib/social-threads.shared";

export const Route = createFileRoute("/see/as/socialadmin/pengaturan")({
  component: SocialAdminSettingsPage,
});

const FLAG_META: Array<{
  key: keyof SocialGovernanceFlags;
  label: string;
  desc: string;
  danger?: boolean;
}> = [
  {
    key: "social_enabled",
    label: "Aktifkan Ekosistem Teras & Klip",
    desc: "Saklar utama. Mematikan ini menghentikan seluruh mutasi sosial di seluruh platform.",
    danger: true,
  },
  {
    key: "social_read_only",
    label: "Mode Baca-Saja Darurat (Read-Only)",
    desc: "Pengguna tetap bisa membaca feed, tetapi posting, balasan, dan unggahan dijeda sementara.",
    danger: true,
  },
  {
    key: "social_posting_enabled",
    label: "Publikasi Kiriman & Balasan Baru",
    desc: "Izinkan pengguna membuat utas dan komentar baru di Teras.",
  },
  {
    key: "social_reels_upload_enabled",
    label: "Unggah Video Klip (MP4/WebM)",
    desc: "Izinkan pembuatan signed upload URL ke bucket privat social-reels.",
  },
  {
    key: "social_autodm_enabled",
    label: "Auto-DM Kata Kunci Balasan",
    desc: "Aktifkan pengiriman pesan otomatis ke Chat Toko ketika balasan cocok kata kunci.",
  },
  {
    key: "social_autodm_seller_only",
    label: "Batasi Auto-DM Khusus Pemilik Toko Aktif",
    desc: "Mencegah akun non-seller membuka percakapan spam ke kotak masuk Tim Ebrystore.",
  },
  {
    key: "social_freebie_enabled",
    label: "Tautan Freebie Lead Magnet",
    desc: "Izinkan kreator melampirkan tautan file gratis eksternal pada kiriman.",
  },
  {
    key: "social_polls_enabled",
    label: "Polling Interaktif",
    desc: "Izinkan pembuatan polling baru di komposer Teras.",
  },
  {
    key: "social_verification_applications_enabled",
    label: "Buka Pengajuan Verifikasi Centang Biru",
    desc: "Izinkan pengguna mengirim form pengajuan Centang Biru / Emas dari halaman profil.",
  },
];

const RULE_TYPE_LABELS: Record<SocialModerationRuleType, string> = {
  blocked_domain: "Domain Freebie Terblokir",
  blocked_keyword: "Kata Kunci Terlarang",
  reserved_handle: "Handle Terproteksi (Anti-Peniruan)",
};

function SocialAdminSettingsPage() {
  const queryClient = useQueryClient();
  const fetchSettingsFn = useServerFn(getSocialGovernanceSettingsAdmin);
  const updateSettingsFn = useServerFn(updateSocialGovernanceSettingsAdmin);
  const manageRuleFn = useServerFn(manageSocialModerationRuleAdmin);
  const fetchStorageFn = useServerFn(getSocialStorageAuditAdmin);
  const purgeReelsFn = useServerFn(purgeOrphanSocialReelsAdmin);

  const rulesCaptionId = useId();
  const auditCaptionId = useId();

  const [draftFlags, setDraftFlags] = useState<SocialGovernanceFlags>(
    DEFAULT_SOCIAL_GOVERNANCE_FLAGS,
  );
  const [confirmFlagsOpen, setConfirmFlagsOpen] = useState(false);
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [mutating, setMutating] = useState(false);

  const [newRuleType, setNewRuleType] = useState<SocialModerationRuleType>("blocked_domain");
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleNote, setNewRuleNote] = useState("");

  const settingsQuery = useQuery({
    queryKey: ["social-admin-settings"],
    queryFn: () => fetchSettingsFn({}),
    staleTime: 20_000,
  });

  const storageQuery = useQuery({
    queryKey: ["social-admin-storage"],
    queryFn: () => fetchStorageFn({}),
    staleTime: 60_000,
  });

  const data =
    settingsQuery.data &&
    !("forbidden" in settingsQuery.data && settingsQuery.data.forbidden) &&
    "flags" in settingsQuery.data
      ? settingsQuery.data
      : null;

  const storage =
    storageQuery.data &&
    !("forbidden" in storageQuery.data && storageQuery.data.forbidden) &&
    "summary" in storageQuery.data
      ? storageQuery.data
      : null;

  useEffect(() => {
    if (data?.flags) setDraftFlags(data.flags);
  }, [data?.flags]);

  async function handleSaveFlags(reason: string) {
    setMutating(true);
    try {
      const res = await updateSettingsFn({ data: { flags: draftFlags, reason } });
      if ("forbidden" in res && res.forbidden) {
        toast.error("Akses ditolak.");
        return;
      }
      if ("ok" in res && !res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("message" in res ? res.message : "Pengaturan kill-switch disimpan.");
      setConfirmFlagsOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["social-admin-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-overview"] }),
      ]);
    } catch {
      toast.error("Gagal menyimpan pengaturan.");
    } finally {
      setMutating(false);
    }
  }

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (newRulePattern.trim().length < 2) {
      toast.error("Masukkan pola minimal 2 karakter.");
      return;
    }
    setMutating(true);
    try {
      const res = await manageRuleFn({
        data: {
          mode: "add",
          ruleType: newRuleType,
          pattern: newRulePattern.trim(),
          action: "block",
          note: newRuleNote.trim(),
        },
      });
      if ("forbidden" in res && res.forbidden) {
        toast.error("Akses ditolak.");
        return;
      }
      if ("ok" in res && !res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Aturan moderasi ditambahkan.");
      setNewRulePattern("");
      setNewRuleNote("");
      await queryClient.invalidateQueries({ queryKey: ["social-admin-settings"] });
    } catch {
      toast.error("Gagal menambah aturan.");
    } finally {
      setMutating(false);
    }
  }

  async function handleToggleRule(id: string, isActive: boolean) {
    const res = await manageRuleFn({ data: { mode: "toggle", id, isActive } });
    if ("ok" in res && res.ok) {
      toast.success("Status aturan diperbarui.");
      await queryClient.invalidateQueries({ queryKey: ["social-admin-settings"] });
    }
  }

  async function handleDeleteRule(id: string) {
    const res = await manageRuleFn({ data: { mode: "delete", id } });
    if ("ok" in res && res.ok) {
      toast.success("Aturan dihapus.");
      await queryClient.invalidateQueries({ queryKey: ["social-admin-settings"] });
    }
  }

  async function handlePurgeStorage(reason: string) {
    const paths = (storage?.reclaimablePaths ?? []).map((p) => p.path).slice(0, 50);
    if (!paths.length) return;
    setMutating(true);
    try {
      const res = await purgeReelsFn({ data: { paths, reason } });
      if ("forbidden" in res && res.forbidden) {
        toast.error("Akses ditolak.");
        return;
      }
      if ("ok" in res && !res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("message" in res ? res.message : "File yatim dibersihkan.");
      setConfirmPurgeOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["social-admin-storage"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-settings"] }),
      ]);
    } catch {
      toast.error("Gagal membersihkan storage.");
    } finally {
      setMutating(false);
    }
  }

  if (settingsQuery.isPending) {
    return <AdminLoading label="Memuat pengaturan & audit sosial..." />;
  }

  return (
    <div className="space-y-6">
      <SocialPageHeader
        title="Pengaturan, Kill-Switch, Media & Audit Log"
        description="Kontrol darurat Teras & Klip, daftar blokir domain/kata/handle, tata kelola storage video 30 MB, dan jejak audit Super Admin."
      />

      <SocialMigrationBanner pending={data?.migrationPending} />

      {/* 1. Saklar Kill-Switch */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="font-display text-sm font-bold text-foreground">
              Saklar Fitur &amp; Kill-Switch Darurat
            </h2>
            <p className="text-xs text-muted-foreground">
              Perubahan langsung ditegakkan di seluruh endpoint server Teras &amp; Klip dalam
              hitungan detik.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmFlagsOpen(true)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95"
          >
            <Save className="size-3.5" aria-hidden="true" />
            <span>Simpan Perubahan</span>
          </button>
        </div>

        <div className="mt-3 divide-y divide-border">
          {FLAG_META.map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center justify-between gap-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">{item.label}</p>
                <p className="text-[11px] text-muted-foreground">{item.desc}</p>
              </div>
              <input
                type="checkbox"
                checked={draftFlags[item.key]}
                onChange={(e) =>
                  setDraftFlags((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
                className="size-4 shrink-0 accent-primary"
              />
            </label>
          ))}
        </div>
      </section>

      {/* 2. Guardrail Rules (Domain / Keyword / Reserved Handle) */}
      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-foreground">
            <Shield className="size-4 text-primary" aria-hidden="true" />
            <span>Aturan Guardrail (Domain Freebie, Kata Terlarang, Reserved Handle)</span>
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Ditegakkan otomatis pada saat publikasi kiriman, Auto-DM, tautan Freebie, dan ubah
            handle.
          </p>
        </div>

        <form onSubmit={handleAddRule} className="grid gap-2 sm:grid-cols-[190px_1fr_1fr_auto]">
          <select
            aria-label="Tipe aturan"
            value={newRuleType}
            onChange={(e) => setNewRuleType(e.target.value as SocialModerationRuleType)}
            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-medium"
          >
            {(Object.keys(RULE_TYPE_LABELS) as SocialModerationRuleType[]).map((k) => (
              <option key={k} value={k}>
                {RULE_TYPE_LABELS[k]}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newRulePattern}
            onChange={(e) => setNewRulePattern(e.target.value)}
            placeholder={
              newRuleType === "blocked_domain"
                ? "contoh: bit.ly atau phishing.xyz"
                : newRuleType === "reserved_handle"
                  ? "contoh: cs_resmi"
                  : "contoh: slot gacor"
            }
            className="h-10 rounded-xl border border-input bg-background px-3 text-xs"
          />
          <input
            type="text"
            value={newRuleNote}
            onChange={(e) => setNewRuleNote(e.target.value)}
            placeholder="Catatan alasan (opsional)"
            className="h-10 rounded-xl border border-input bg-background px-3 text-xs"
          />
          <button
            type="submit"
            disabled={mutating}
            className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-60"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Tambah</span>
          </button>
        </form>

        <SocialTableRegion captionId={rulesCaptionId}>
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <caption id={rulesCaptionId} className="sr-only">
              Daftar aturan moderasi otomatis Teras &amp; Klip
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Tipe
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Pola
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Catatan
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.rules ?? []).map((rule) => (
                <tr key={rule.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2.5 font-medium text-muted-foreground">
                    {RULE_TYPE_LABELS[rule.ruleType]}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-foreground">
                    {rule.pattern}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{rule.note || "-"}</td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleRule(rule.id, !rule.isActive)}
                        className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted"
                      >
                        {rule.isActive ? "Aktif" : "Nonaktif"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRule(rule.id)}
                        aria-label={`Hapus aturan ${rule.pattern}`}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {(data?.rules.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                    Belum ada aturan tambahan.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      </section>

      {/* 3. Storage Bucket social-reels & Rate Limit */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-foreground">
              <HardDrive className="size-4 text-primary" aria-hidden="true" />
              <span>Audit Storage Video Klip (Bucket social-reels)</span>
            </h2>
            {(storage?.reclaimablePaths.length ?? 0) > 0 ? (
              <button
                type="button"
                onClick={() => setConfirmPurgeOpen(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 text-xs font-semibold text-destructive hover:bg-destructive/15"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>Bersihkan {storage?.reclaimablePaths.length} File Yatim</span>
              </button>
            ) : null}
          </div>

          <div className="mt-4 grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-xl border border-border sm:grid-cols-4 sm:divide-y-0">
            <SocialStatCell label="Total Objek" value={storage?.summary.totalObjects ?? 0} />
            <SocialStatCell label="Video Aktif" value={storage?.summary.liveCount ?? 0} />
            <SocialStatCell
              label="Yatim / Dihapus"
              value={(storage?.summary.orphanCount ?? 0) + (storage?.summary.deletedPostCount ?? 0)}
              tone={
                (storage?.summary.orphanCount ?? 0) + (storage?.summary.deletedPostCount ?? 0) > 0
                  ? "warning"
                  : "default"
              }
            />
            <SocialStatCell
              label="Bisa Dihemat"
              value={formatBytesCompact(storage?.summary.reclaimableBytes ?? 0)}
              hint={`Total ${formatBytesCompact(storage?.summary.totalBytes ?? 0)}`}
            />
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-5">
          <h2 className="font-display text-sm font-bold text-foreground">
            Kebijakan Rate-Limit Aktif
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Total pelanggaran rate-limit 7 hari terakhir:{" "}
            <strong>{data?.rateLimitHits7d ?? 0}</strong>
          </p>
          <ul className="mt-3 divide-y divide-border text-xs">
            {(data?.rateLimitPolicies ?? []).map((p) => (
              <li key={p.bucket} className="flex items-center justify-between py-2">
                <code className="font-mono text-[11px] font-semibold text-foreground">
                  {p.bucket}
                </code>
                <span className="tabular-nums text-muted-foreground">
                  {p.limit} req / {p.windowSeconds}d
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* 4. Audit Log Khusus Social Admin */}
      <section className="space-y-3">
        <h2 className="font-display text-sm font-bold text-foreground">
          Audit Log Super Admin Sosial (30 Terbaru)
        </h2>
        <SocialTableRegion captionId={auditCaptionId}>
          <table className="w-full min-w-[740px] border-collapse text-left text-xs">
            <caption id={auditCaptionId} className="sr-only">
              Riwayat 30 tindakan audit terbaru pada dashboard Social Admin
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Waktu
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Aksi
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Alasan / Catatan
                </th>
                <th scope="col" className="px-4 py-2.5">
                  IP
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.audits ?? []).map((a) => (
                <tr key={a.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                    {formatAdminDateTime(a.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-foreground">
                    {a.action}
                  </td>
                  <td className="max-w-md px-4 py-2.5 text-foreground/90">{a.reason || "-"}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                    {a.ipAddress || "-"}
                  </td>
                </tr>
              ))}
              {(data?.audits.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                    Belum ada catatan audit sosial.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      </section>

      <SocialConfirmDialog
        open={confirmFlagsOpen}
        onOpenChange={setConfirmFlagsOpen}
        title="Terapkan perubahan kill-switch & fitur Teras?"
        description="Perubahan berlaku global dan langsung memengaruhi akses pengguna di Teras & Klip."
        confirmLabel="Simpan Pengaturan"
        destructive={!draftFlags.social_enabled || draftFlags.social_read_only}
        minReasonLength={4}
        pending={mutating}
        onConfirm={handleSaveFlags}
      />

      <SocialConfirmDialog
        open={confirmPurgeOpen}
        onOpenChange={setConfirmPurgeOpen}
        title={`Hapus permanen ${storage?.reclaimablePaths.length ?? 0} video yatim/terhapus?`}
        description="Server akan memverifikasi ulang bahwa tidak ada satu pun file yang masih tertaut pada kiriman aktif sebelum menghapusnya dari bucket social-reels."
        confirmLabel="Ya, Bersihkan Storage"
        destructive
        minReasonLength={6}
        pending={mutating}
        onConfirm={handlePurgeStorage}
      />
    </div>
  );
}
