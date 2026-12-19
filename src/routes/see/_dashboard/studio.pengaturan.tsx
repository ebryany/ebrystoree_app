import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, PauseCircle, Save } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioSchemaBanner,
  StudioStatStrip,
} from "@/components/studio/studio-ui";
import {
  exportAllPromoDataSafe,
  getPromoTeamAndSettings,
  savePromoSettings,
  togglePromoKillSwitch,
} from "@/lib/promo-distribution.functions";
import { PROMO_CHANNEL_LABELS, type PromoChannel } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/pengaturan")({
  component: StudioSettingsPage,
});

function StudioSettingsPage() {
  const qc = useQueryClient();
  const fetchSettings = useServerFn(getPromoTeamAndSettings);
  const saveFn = useServerFn(savePromoSettings);
  const killFn = useServerFn(togglePromoKillSwitch);
  const exportFn = useServerFn(exportAllPromoDataSafe);

  const settingsQ = useQuery({ queryKey: ["promo-settings"], queryFn: () => fetchSettings({}) });

  const [monthlyBudget, setMonthlyBudget] = useState(25);
  const [dailyAiLimit, setDailyAiLimit] = useState(40);
  const [dailyPostLimit, setDailyPostLimit] = useState(5);
  const [minGap, setMinGap] = useState(120);
  const [retentionDays, setRetentionDays] = useState(90);
  const [twoPerson, setTwoPerson] = useState(true);
  const [policyText, setPolicyText] = useState("");
  const [sopText, setSopText] = useState("");
  const [weeklyTargets, setWeeklyTargets] = useState<Record<string, number>>({
    teras: 5,
    youtube: 4,
    facebook_page: 4,
    instagram: 4,
    tiktok: 4,
    threads: 3,
  });
  const [killReason, setKillReason] = useState("Evaluasi jadwal dan kualitas konten");

  useEffect(() => {
    const s = settingsQ.data && !settingsQ.data.forbidden ? settingsQ.data.settings : null;
    if (!s) return;
    setMonthlyBudget(Number(s.monthly_ai_budget_usd));
    setDailyAiLimit(Number(s.daily_ai_limit_per_user));
    setDailyPostLimit(Number(s.daily_post_limit_per_account));
    setMinGap(Number(s.min_post_gap_minutes));
    setRetentionDays(Number(s.retention_days));
    setTwoPerson(Boolean(s.require_two_person_approval));
    setPolicyText(s.content_policy_text);
    setSopText(s.sop_text);
    setWeeklyTargets(s.weekly_targets_json ?? {});
  }, [settingsQ.data]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          timezone: "Asia/Jakarta",
          monthly_ai_budget_usd: monthlyBudget,
          daily_ai_limit_per_user: dailyAiLimit,
          daily_post_limit_per_account: dailyPostLimit,
          min_post_gap_minutes: minGap,
          retention_days: retentionDays,
          require_two_person_approval: twoPerson,
          content_policy_text: policyText,
          sop_text: sopText,
          weekly_targets_json: weeklyTargets,
          pinned_notes_json: [],
          notifications_json: {
            failedPublish: true,
            expiringToken: true,
            newComment: true,
            dailyDigest: false,
          },
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(`Pengaturan Studio tersimpan (v${r.version}).`);
        void qc.invalidateQueries({ queryKey: ["promo-settings"] });
        void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
      }
    },
  });

  const killMut = useMutation({
    mutationFn: (enabled: boolean) => killFn({ data: { enabled, reason: killReason } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Status kill-switch publikasi diperbarui.");
        void qc.invalidateQueries({ queryKey: ["promo-settings"] });
        void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
      }
    },
  });

  async function handleExportData() {
    const out = await exportFn({});
    if (!out.ok) {
      toast.error("Diperlukan izin promo.accounts.manage untuk ekspor data Studio.");
      return;
    }
    const blob = new Blob([out.json], { type: "application/json;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `cadangan-studio-ebrystore-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    toast.success("Cadangan data Studio (.json) diunduh.");
  }

  if (settingsQ.isPending) return <AdminLoading label="Memuat Pengaturan Studio..." />;
  const res = settingsQ.data;
  if (!res || res.forbidden) return null;

  const isKilled = Boolean(res.settings.publish_kill_switch);

  return (
    <div className="space-y-6">
      <StudioSchemaBanner schemaReady={res.schemaReady} />

      <StudioStatStrip
        items={[
          { label: "Zona waktu", value: "WIB", hint: res.settings.timezone },
          {
            label: "Pemakaian AI bulan ini",
            value: `$${res.monthSpendUsd.toFixed(2)}`,
            hint: `Batas bulanan $${monthlyBudget}`,
          },
          { label: "Retensi file & log", value: `${retentionDays} hari` },
          {
            label: "Status publikasi",
            value: isKilled ? "Dijeda (Kill-Switch)" : "Normal",
            tone: isKilled ? "danger" : "primary",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <h2 className="font-display text-base font-semibold text-foreground">
            Batas Anggaran, Kuota &amp; Target Mingguan
          </h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-foreground">Batas biaya AI bulanan (USD)</label>
              <Input
                type="number"
                min={0}
                max={5000}
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Batas generate AI per staf / hari</label>
              <Input
                type="number"
                min={1}
                max={500}
                value={dailyAiLimit}
                onChange={(e) => setDailyAiLimit(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Batas posting per akun / hari</label>
              <Input
                type="number"
                min={1}
                max={50}
                value={dailyPostLimit}
                onChange={(e) => setDailyPostLimit(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Jeda minimum antar posting (menit)</label>
              <Input
                type="number"
                min={10}
                max={1440}
                value={minGap}
                onChange={(e) => setMinGap(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Retensi file render (hari)</label>
              <Input
                type="number"
                min={7}
                max={365}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={twoPerson}
                onChange={(e) => setTwoPerson(e.target.checked)}
              />
              Wajib persetujuan 2-orang sebelum publikasi
            </label>
          </div>

          <div className="border-t border-border pt-4">
            <p className="text-xs font-semibold text-foreground">Target Konsistensi Mingguan per Kanal</p>
            <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {(["teras", "youtube", "facebook_page", "instagram", "tiktok", "threads"] as PromoChannel[]).map(
                (ch) => (
                  <label key={ch} className="text-xs text-muted-foreground">
                    <span>{PROMO_CHANNEL_LABELS[ch]}</span>
                    <Input
                      type="number"
                      min={0}
                      max={30}
                      value={weeklyTargets[ch] ?? 0}
                      onChange={(e) =>
                        setWeeklyTargets((prev) => ({ ...prev, [ch]: Number(e.target.value) }))
                      }
                      className="mt-1 h-9 tabular-nums"
                    />
                  </label>
                ),
              )}
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <div>
              <label className="text-xs font-medium text-foreground">Kebijakan Konten Tertulis</label>
              <Textarea rows={3} value={policyText} onChange={(e) => setPolicyText(e.target.value)} className="mt-1 text-xs" />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">SOP Tim Produksi</label>
              <Textarea rows={3} value={sopText} onChange={(e) => setSopText(e.target.value)} className="mt-1 text-xs" />
            </div>
          </div>

          <div className="flex justify-end border-t border-border pt-3">
            <Button type="button" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
              <Save className="mr-1.5 size-4" aria-hidden="true" />
              {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan"}
            </Button>
          </div>
        </section>

        {/* Kill-Switch Publikasi & Ekspor Cadangan */}
        <aside className="space-y-4">
          <section className="rounded-xl border border-destructive/30 bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Kill-Switch Modul Publikasi
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Hentikan seluruh jadwal publikasi otomatis seketika saat ada perubahan promo mendadak atau evaluasi konten.
            </p>
            <Input
              value={killReason}
              onChange={(e) => setKillReason(e.target.value)}
              placeholder="Alasan aktivasi / penonaktifan..."
              className="mt-3 text-xs"
            />
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant={isKilled ? "default" : "destructive"}
                  className="mt-3 w-full"
                  disabled={killMut.isPending}
                >
                  <PauseCircle className="mr-1.5 size-4" aria-hidden="true" />
                  {isKilled ? "Nonaktifkan Kill-Switch" : "Aktifkan Kill-Switch Publikasi"}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {isKilled ? "Lanjutkan publikasi terjadwal?" : "Hentikan semua publikasi sekarang?"}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Tindakan ini langsung berlaku di server dan tercatat pada log aktivitas tim.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Batal</AlertDialogCancel>
                  <AlertDialogAction onClick={() => killMut.mutate(!isKilled)}>
                    Ya, Lanjutkan
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Cadangan &amp; Ekspor Data Studio
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Unduh cadangan Brand Kit, tren, ide, naskah, template, dan konten promosi dalam format JSON bersih.
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-3 w-full"
              onClick={() => void handleExportData()}
            >
              <Download className="mr-1.5 size-4" aria-hidden="true" />
              Ekspor Data Studio (.json)
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
