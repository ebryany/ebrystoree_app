import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  RefreshCcw,
  Save,
  ShieldCheck,
  Smartphone,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  ForbiddenState,
  StatStrip,
  useCan,
} from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  getAdminMobileReleaseConfig,
  saveAdminMobileReleaseConfig,
} from "@/lib/admin-mobile-release.functions";
import { safeExternalHref, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/mobile-app")({
  head: () => ({
    meta: [
      { title: "Aplikasi Mobile Android | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Kelola versi rilis APK Android Teras Sosial, kebijakan wajib update, tautan unduhan, dan checksum produksi.",
      },
    ],
  }),
  component: AdminMobileAppPage,
});

function AdminMobileAppPage() {
  const canView = useCan("settings.view");
  const canManage = useCan("settings.manage");
  const queryClient = useQueryClient();

  const fetchConfig = useServerFn(getAdminMobileReleaseConfig);
  const saveConfig = useServerFn(saveAdminMobileReleaseConfig);

  const configQ = useQuery({
    queryKey: ["admin-mobile-release"],
    queryFn: () => fetchConfig(),
    enabled: canView,
    staleTime: 20_000,
  });

  const [latestVersion, setLatestVersion] = useState("");
  const [minVersion, setMinVersion] = useState("");
  const [apkDownloadUrl, setApkDownloadUrl] = useState("");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  useEffect(() => {
    const d = configQ.data;
    if (!d || d.forbidden) return;
    setLatestVersion(d.releaseConfig.latestVersion);
    setMinVersion(d.releaseConfig.minVersion);
    setApkDownloadUrl(d.releaseConfig.apkDownloadUrl);
    setReleaseNotes(d.meta.releaseNotes);
    setMaintenanceMode(d.meta.maintenanceMode);
    setMaintenanceMessage(d.meta.maintenanceMessage);
  }, [configQ.data]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveConfig({
        data: {
          latestVersion: latestVersion.trim(),
          minVersion: minVersion.trim(),
          apkDownloadUrl: apkDownloadUrl.trim(),
          releaseNotes: releaseNotes.trim(),
          maintenanceMode,
          maintenanceMessage: maintenanceMessage.trim(),
        },
      }),
    onSuccess: (res: any) => {
      setConfirmSaveOpen(false);
      if (res?.forbidden) return toast.error("Izin settings.manage dibutuhkan.");
      if (!res?.ok) return toast.error(res?.error ?? "Gagal menyimpan konfigurasi rilis mobile.");
      toast.success("Konfigurasi rilis Aplikasi Mobile diperbarui dan disinkronkan ke API.");
      void queryClient.invalidateQueries({ queryKey: ["admin-mobile-release"] });
    },
    onError: (err) => {
      setConfirmSaveOpen(false);
      toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan konfigurasi mobile."));
    },
  });

  if (!canView) return <ForbiddenState permission="settings.view" />;
  if (configQ.isPending) return <AdminLoading label="Memuat konfigurasi Aplikasi Mobile..." />;
  if (configQ.data?.forbidden) return <ForbiddenState permission={configQ.data.permission} />;
  if (configQ.error || !configQ.data) {
    return <AdminError message="Konfigurasi Aplikasi Mobile gagal dimuat." />;
  }

  const { releaseConfig, bundleRelease } = configQ.data;
  const forceUpdateActive =
    releaseConfig.minVersion === releaseConfig.latestVersion &&
    releaseConfig.latestVersion !== "1.0.0";
  const arm64FullUrl = `https://app.ebrystore.my.id${bundleRelease.arm64.href}`;
  const armv7FullUrl = `https://app.ebrystore.my.id${bundleRelease.armeabiV7a.href}`;
  const safeApkHref = safeExternalHref(releaseConfig.apkDownloadUrl);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        crumb="Aplikasi Mobile"
        title="Manajemen Rilis Aplikasi Mobile Android"
        description="Atur versi terbaru (/v1/app/config), ambang wajib update, URL APK produksi, dan pantau integritas tanda tangan rilis Teras Sosial."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="min-h-10 gap-1.5"
            disabled={configQ.isFetching}
            onClick={() => void configQ.refetch()}
          >
            <RefreshCcw
              className={`size-4 ${configQ.isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Segarkan
          </Button>
        }
      />

      <StatStrip
        items={[
          {
            label: "Versi Terbaru Live",
            value: `v${releaseConfig.latestVersion}`,
            hint: `Bundle web: v${bundleRelease.version} (code ${bundleRelease.versionCode})`,
            tone: "accent",
          },
          {
            label: "Versi Minimum Wajib",
            value: `v${releaseConfig.minVersion}`,
            hint: forceUpdateActive ? "Force update aktif" : "Update opsional di aplikasi",
            tone: forceUpdateActive ? "warning" : "success",
          },
          {
            label: "Package ID",
            value: bundleRelease.packageId,
            hint: bundleRelease.minAndroid,
            tone: "neutral",
          },
          {
            label: "Status Pemeliharaan",
            value: maintenanceMode ? "Maintenance" : "Normal",
            hint: maintenanceMode ? "Banner pemeliharaan aktif" : "Aplikasi beroperasi normal",
            tone: maintenanceMode ? "danger" : "success",
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <DetailCard title="Konfigurasi Rilis & Propagasi /v1/app/config">
            {!canManage ? (
              <p className="mb-4 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Mode baca saja (settings.view). Diperlukan izin settings.manage untuk mengubah versi
                rilis.
              </p>
            ) : null}

            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="mobile-latest-ver">Versi Terbaru (SemVer)</Label>
                  <Input
                    id="mobile-latest-ver"
                    value={latestVersion}
                    disabled={!canManage}
                    onChange={(e) => setLatestVersion(e.target.value)}
                    placeholder="1.4.4"
                    className="min-h-10 font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mobile-min-ver">Versi Minimum (Wajib Update)</Label>
                  <Input
                    id="mobile-min-ver"
                    value={minVersion}
                    disabled={!canManage}
                    onChange={(e) => setMinVersion(e.target.value)}
                    placeholder="1.0.0"
                    className="min-h-10 font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Aplikasi dengan versi di bawah angka ini wajib mengunduh APK terbaru.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mobile-apk-url">URL Unduhan APK Utama</Label>
                <Input
                  id="mobile-apk-url"
                  value={apkDownloadUrl}
                  disabled={!canManage}
                  onChange={(e) => setApkDownloadUrl(e.target.value)}
                  placeholder={arm64FullUrl}
                  className="min-h-10 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canManage}
                    onClick={() => {
                      setLatestVersion(bundleRelease.version);
                      setApkDownloadUrl(arm64FullUrl);
                    }}
                    className="h-8 text-xs"
                  >
                    Pakai Preset ARM64 v{bundleRelease.version}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canManage}
                    onClick={() => {
                      setLatestVersion(bundleRelease.version);
                      setApkDownloadUrl(armv7FullUrl);
                    }}
                    className="h-8 text-xs"
                  >
                    Pakai Preset ARMv7 v{bundleRelease.version}
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mobile-release-notes">Catatan Rilis (Changelog)</Label>
                <Textarea
                  id="mobile-release-notes"
                  rows={4}
                  maxLength={1000}
                  disabled={!canManage}
                  value={releaseNotes}
                  onChange={(e) => setReleaseNotes(e.target.value)}
                  placeholder="Contoh: Redesain penuh TerasPPOB, perbaikan performa, dan optimasi keamanan..."
                />
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2.5">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">Mode Pemeliharaan Aplikasi Mobile</p>
                    <p className="text-xs text-muted-foreground">
                      Tandai status maintenance dan tampilkan pesan informasi ke pengguna mobile.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={maintenanceMode}
                    onChange={(e) => setMaintenanceMode(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                </label>
                {maintenanceMode ? (
                  <Input
                    maxLength={240}
                    disabled={!canManage}
                    value={maintenanceMessage}
                    onChange={(e) => setMaintenanceMessage(e.target.value)}
                    placeholder="Contoh: Aplikasi sedang ditingkatkan selama 10 menit."
                    className="min-h-10 text-xs"
                  />
                ) : null}
              </div>

              <Button
                className="min-h-11 w-full gap-2 sm:w-auto"
                disabled={!canManage || saveMut.isPending}
                onClick={() => setConfirmSaveOpen(true)}
              >
                <Save className="size-4" aria-hidden="true" />
                {saveMut.isPending ? "Menyimpan..." : "Simpan & Publikasikan Konfigurasi"}
              </Button>
            </div>
          </DetailCard>
        </div>

        <div className="space-y-5 lg:col-span-5">
          <DetailCard title="Integritas Paket & Sertifikat Produksi">
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Smartphone className="size-4" aria-hidden="true" />
                  Nama Aplikasi
                </span>
                <span className="font-semibold">{bundleRelease.appName}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Tanggal Build</span>
                <span className="font-mono">{bundleRelease.releaseDate}</span>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
                  Signing Cert SHA-256
                </p>
                <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                  {bundleRelease.signingCertSha256}
                </p>
              </div>

              {[bundleRelease.arm64, bundleRelease.armeabiV7a].map((arch) => (
                <div key={arch.abi} className="rounded-lg border border-border p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{arch.label}</span>
                    <Badge variant="secondary">{arch.sizeLabel}</Badge>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground">{arch.fileName}</p>
                  <p className="break-all font-mono text-[10px] text-muted-foreground">
                    SHA-256: {arch.sha256}
                  </p>
                  <a
                    href={arch.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 pt-1 font-semibold text-primary hover:underline"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    Unduh {arch.abi}
                  </a>
                </div>
              ))}

              {safeApkHref ? (
                <a
                  href={safeApkHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 text-xs font-semibold hover:bg-muted"
                >
                  Uji Tautan APK Aktif
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              ) : null}
            </div>
          </DetailCard>
        </div>
      </div>

      <AlertDialog open={confirmSaveOpen} onOpenChange={setConfirmSaveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-warning-foreground dark:text-warning" aria-hidden="true" />
              Publikasikan Konfigurasi Rilis Mobile?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Perubahan akan langsung terbaca oleh aplikasi Android melalui endpoint{" "}
              <span className="font-mono">/v1/app/config</span> (versi terbaru{" "}
              <strong>v{latestVersion}</strong>, minimum <strong>v{minVersion}</strong>). Pastikan
              file APK tujuan sudah tersedia di server sebelum mengaktifkan wajib update.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={saveMut.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
              {saveMut.isPending ? "Menyimpan..." : "Ya, simpan konfigurasi"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
