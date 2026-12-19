import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  Instagram,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminTableEmptyRow, StatStrip } from "@/components/admin/admin-ui";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  previewSampleSocialReceipt,
  reviewWaSocialReceipt,
  saveWaCommerceConfig,
  type WaCommerceAdminSnapshotDTO,
} from "@/lib/wa-commerce-admin.functions";
import type {
  WaSocialReceiptFormat,
  WaSocialReceiptMode,
  WaSocialReceiptStatus,
} from "@/lib/wa-commerce-copy";
import { cn, safeExternalHref, toSafeUiErrorMessage } from "@/lib/utils";

const RECEIPT_BADGE: Record<WaSocialReceiptStatus, { label: string; cls: string }> = {
  published: {
    label: "Terbit di IG",
    cls: "border-success/35 bg-success/10 text-success",
  },
  pending_approval: {
    label: "Menunggu Persetujuan",
    cls: "border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning",
  },
  queued: {
    label: "Antrean Kirim",
    cls: "border-info/40 bg-info/10 text-info",
  },
  skipped_quota: {
    label: "Dilewati Kuota",
    cls: "border-border bg-muted text-muted-foreground",
  },
  skipped_policy: {
    label: "Dilewati Privasi",
    cls: "border-border bg-muted text-muted-foreground",
  },
  rejected: {
    label: "Ditolak",
    cls: "border-border bg-muted text-muted-foreground",
  },
  failed: {
    label: "Gagal Terbit",
    cls: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export function WaSocialReceiptTab({
  canManage,
  data,
  onRefetch,
  isFetching,
}: {
  canManage: boolean;
  data: WaCommerceAdminSnapshotDTO;
  onRefetch: () => void;
  isFetching: boolean;
}) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveWaCommerceConfig);
  const reviewFn = useServerFn(reviewWaSocialReceipt);
  const previewFn = useServerFn(previewSampleSocialReceipt);

  const [enabled, setEnabled] = useState(data.config.social_receipt_enabled);
  const [mode, setMode] = useState<WaSocialReceiptMode>(data.config.social_receipt_mode);
  const [format, setFormat] = useState<WaSocialReceiptFormat>(data.config.social_receipt_format);
  const [dailyLimit, setDailyLimit] = useState(String(data.config.social_receipt_daily_limit));
  const [minInterval, setMinInterval] = useState(String(data.config.social_receipt_min_interval_minutes));
  const [excludeAcademic, setExcludeAcademic] = useState(data.config.social_receipt_exclude_academic);
  const [igAccountId, setIgAccountId] = useState(data.config.composio_instagram_account_id ?? "");
  const [igUsername, setIgUsername] = useState(data.config.composio_instagram_username ?? "");
  const [sampleImg, setSampleImg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState("");

  useEffect(() => {
    setEnabled(data.config.social_receipt_enabled);
    setMode(data.config.social_receipt_mode);
    setFormat(data.config.social_receipt_format);
    setDailyLimit(String(data.config.social_receipt_daily_limit));
    setMinInterval(String(data.config.social_receipt_min_interval_minutes));
    setExcludeAcademic(data.config.social_receipt_exclude_academic);
    setIgAccountId(data.config.composio_instagram_account_id ?? "");
    setIgUsername(data.config.composio_instagram_username ?? "");
  }, [data.config.updated_at]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          social_receipt_enabled: enabled,
          social_receipt_mode: mode,
          social_receipt_format: format,
          social_receipt_daily_limit: Math.max(1, Math.min(15, Math.round(Number(dailyLimit)) || 6)),
          social_receipt_min_interval_minutes: Math.max(
            15,
            Math.min(360, Math.round(Number(minInterval)) || 45),
          ),
          social_receipt_exclude_academic: excludeAcademic,
          composio_instagram_account_id: igAccountId.trim(),
          composio_instagram_username: igUsername.trim().replace(/^@/, ""),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success("Pengaturan Auto-Struk Instagram disimpan.");
      setStatusNote("Pengaturan Auto-Struk Instagram berhasil disimpan.");
      void qc.invalidateQueries({ queryKey: ["admin-wa-commerce"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan pengaturan Auto-Struk.")),
  });

  const reviewMut = useMutation({
    mutationFn: (payload: { receiptId: string; action: "publish" | "reject" }) =>
      reviewFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-wa-commerce"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal memproses kartu struk.")),
  });

  const previewMut = useMutation({
    mutationFn: () => previewFn({ data: { format } }),
    onSuccess: (res) => {
      if (res.ok) setSampleImg(res.dataUrl);
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal merender pratinjau kartu struk.")),
  });

  function handleSave(e: FormEvent) {
    e.preventDefault();
    saveMut.mutate();
  }

  return (
    <div className="space-y-6">
      <div role="status" aria-live="polite" className="sr-only">
        {statusNote}
      </div>

      <StatStrip
        items={[
          {
            label: "Auto-Struk Instagram",
            value: data.config.social_receipt_enabled ? "Aktif" : "Nonaktif",
            hint: data.config.social_receipt_mode === "auto_story" ? "Mode Auto-Post Story" : "Mode Antrean Persetujuan",
            tone: data.config.social_receipt_enabled ? "success" : "neutral",
          },
          {
            label: "Koneksi Composio MCP",
            value: data.composioConfigured ? "Siap" : "Belum Disetel",
            hint: "Env server: COMPOSIO_CONSUMER_API_KEY",
            tone: data.composioConfigured ? "success" : "warning",
          },
          {
            label: "Terbit ke IG",
            value: String(data.receiptStats.published),
            hint: `Kuota maks ${data.config.social_receipt_daily_limit}/hari`,
            tone: "neutral",
          },
          {
            label: "Menunggu / Gagal",
            value: `${data.receiptStats.pendingApproval} / ${data.receiptStats.failed}`,
            hint: "Dapat diterbitkan atau ditolak manual",
            tone: data.receiptStats.failed > 0 ? "warning" : "neutral",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Form Pengaturan Auto-Struk & Composio Instagram */}
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-7">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-foreground">
                  <Instagram className="size-4" aria-hidden="true" />
                  Auto-Struk Social Proof ke Instagram (Composio MCP)
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Merender kartu struk tersamarkan (nol PII) via sharp + SVG setiap order lunas lalu
                  mengirimnya ke Instagram Business lewat Composio MCP.
                </p>
              </div>
              <Switch
                aria-label="Aktifkan Auto-Struk Instagram"
                checked={enabled}
                onCheckedChange={setEnabled}
                disabled={!canManage}
              />
            </div>

            {!data.composioConfigured ? (
              <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs">
                <p className="font-semibold text-warning-foreground dark:text-warning">
                  COMPOSIO_CONSUMER_API_KEY belum terpasang di server VPS
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  Setelah Anda klik Regenerate pada kunci Composio, pasang di <code>/srv/ebrystore/app/.env</code>{" "}
                  dan hubungkan akun Instagram Business (terhubung Facebook Page) di OAuth Composio.
                </p>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="wa-ig-mode" className="text-xs">
                  Mode Publikasi
                </Label>
                <select
                  id="wa-ig-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as WaSocialReceiptMode)}
                  disabled={!canManage}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground shadow-xs"
                >
                  <option value="auto_story">Auto-Post IG Story (berkuota harian)</option>
                  <option value="approval_queue">Masuk Antrean Persetujuan Dulu</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="wa-ig-format" className="text-xs">
                  Format Kartu Struk
                </Label>
                <select
                  id="wa-ig-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as WaSocialReceiptFormat)}
                  disabled={!canManage}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground shadow-xs"
                >
                  <option value="story_9_16">Instagram Story 9:16 (1080x1920)</option>
                  <option value="feed_4_5">Instagram Feed 4:5 (1080x1350)</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="wa-ig-limit" className="text-xs">
                  Maks Post per Hari (Anti-Spam)
                </Label>
                <Input
                  id="wa-ig-limit"
                  type="number"
                  min={1}
                  max={15}
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(e.target.value)}
                  disabled={!canManage}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-ig-interval" className="text-xs">
                  Jeda Minimal Antar Post (menit)
                </Label>
                <Input
                  id="wa-ig-interval"
                  type="number"
                  min={15}
                  max={360}
                  value={minInterval}
                  onChange={(e) => setMinInterval(e.target.value)}
                  disabled={!canManage}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="wa-ig-username" className="text-xs">
                  Username Akun Instagram (Label Publik)
                </Label>
                <Input
                  id="wa-ig-username"
                  value={igUsername}
                  onChange={(e) => setIgUsername(e.target.value)}
                  placeholder="ebrystore.official"
                  disabled={!canManage}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-ig-account-id" className="text-xs">
                  IG Business User ID (Opsional, dari Composio)
                </Label>
                <Input
                  id="wa-ig-account-id"
                  value={igAccountId}
                  onChange={(e) => setIgAccountId(e.target.value)}
                  placeholder="178414xxxxxxxxxxx"
                  disabled={!canManage}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-foreground">Kecualikan Pesanan Layanan Akademik</p>
                  <p className="text-[11px] text-muted-foreground">
                    Menjaga privasi penuh klien jasa akademik. Nama pembeli &amp; nomor pesanan selalu
                    disamarkan otomatis.
                  </p>
                </div>
              </div>
              <Switch
                aria-label="Kecualikan pesanan akademik dari struk Instagram"
                checked={excludeAcademic}
                onCheckedChange={setExcludeAcademic}
                disabled={!canManage}
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={!canManage || saveMut.isPending || !data.schemaReady}>
                {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan Auto-Struk"}
              </Button>
            </div>
          </form>
        </section>

        {/* Pratinjau Langsung Kartu Struk (Zero PII) */}
        <section className="flex flex-col justify-between space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-foreground">
                Pratinjau Kartu Struk (Zero PII)
              </h2>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={previewMut.isPending}
                onClick={() => previewMut.mutate()}
              >
                <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
                {previewMut.isPending ? "Merender..." : "Render Contoh"}
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Dirender langsung oleh server (<code>sharp</code> + SVG) tanpa teks rusak, tanpa nomor HP, tanpa
              email, dan tanpa kode produk.
            </p>
          </div>

          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 p-4">
            {sampleImg ? (
              <img
                src={sampleImg}
                alt="Contoh kartu struk social proof Ebrystore bebas PII"
                className="max-h-96 w-auto rounded-lg border border-border shadow-sm"
              />
            ) : (
              <p className="max-w-xs text-center text-xs text-muted-foreground">
                Klik <strong>Render Contoh</strong> untuk melihat tampilan kartu struk format{" "}
                <code>{format === "story_9_16" ? "Story 9:16" : "Feed 4:5"}</code>.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Antrean & Riwayat Auto-Struk */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Antrean &amp; Riwayat Publikasi Struk Instagram
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Terhubung idempoten dengan pelunasan order (1 order maksimal 1 kartu struk).
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRefetch} disabled={isFetching}>
            <RefreshCw className={cn("mr-1.5 size-3.5", isFetching && "animate-spin")} aria-hidden="true" />
            Segarkan
          </Button>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Antrean dan riwayat publikasi kartu struk Instagram"
          className="overflow-x-auto rounded-lg border border-border"
        >
          <table className="w-full min-w-[740px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Struk &amp; Produk</th>
                <th className="px-4 py-2.5 font-medium">Pembeli / Kanal</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Waktu</th>
                <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.receipts.length === 0 ? (
                <AdminTableEmptyRow
                  colSpan={5}
                  message="Belum ada kartu struk yang dibuat. Aktifkan saklar Auto-Struk di atas untuk mulai merekam transaksi lunas."
                />
              ) : (
                data.receipts.map((r) => {
                  const badge = RECEIPT_BADGE[r.status];
                  const safeImg = safeExternalHref(r.public_image_url);
                  const safeLink = safeExternalHref(r.ig_permalink);
                  return (
                    <tr key={r.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{r.product_title_public}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {r.order_number_masked} ({r.format === "story_9_16" ? "Story" : "Feed"})
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-foreground">{r.buyer_label_masked}</p>
                        <p className="text-[11px] text-muted-foreground">{r.channel_label}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={cn("font-medium", badge.cls)}>
                          {badge.label}
                        </Badge>
                        {r.error ? (
                          <p className="mt-1 max-w-xs truncate font-mono text-[11px] text-destructive">
                            {r.error}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {formatDateTime(r.published_at ?? r.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {safeImg ? (
                            <Button asChild size="sm" variant="outline">
                              <a href={safeImg} target="_blank" rel="noopener noreferrer">
                                <Eye className="mr-1 size-3.5" aria-hidden="true" />
                                Kartu
                              </a>
                            </Button>
                          ) : null}
                          {safeLink ? (
                            <Button asChild size="sm" variant="outline">
                              <a href={safeLink} target="_blank" rel="noopener noreferrer">
                                <ExternalLink className="mr-1 size-3.5" aria-hidden="true" />
                                IG
                              </a>
                            </Button>
                          ) : null}
                          {r.status !== "published" && r.status !== "rejected" ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={!canManage || reviewMut.isPending}
                                onClick={() => reviewMut.mutate({ receiptId: r.id, action: "publish" })}
                              >
                                <Send className="mr-1 size-3.5" aria-hidden="true" />
                                Terbitkan
                              </Button>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={!canManage || reviewMut.isPending}
                                  >
                                    <XCircle className="mr-1 size-3.5" aria-hidden="true" />
                                    Tolak
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>Tolak Kartu Struk Ini?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      Kartu struk <code>{r.order_number_masked}</code> tidak akan diterbitkan ke
                                      Instagram.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
                                    <AlertDialogAction
                                      onClick={() => reviewMut.mutate({ receiptId: r.id, action: "reject" })}
                                    >
                                      Ya, Tolak
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </>
                          ) : r.status === "published" ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                              <CheckCircle2 className="size-3.5" aria-hidden="true" />
                              OK
                            </span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
