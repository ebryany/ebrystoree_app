import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ExternalLink,
  RefreshCcw,
  Save,
  Settings2,
  TrendingUp,
  Wallet,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getAdminTerasPpobOverview,
  saveAdminTerasPpobStorefrontConfig,
} from "@/lib/admin-terasppob.functions";
import { formatRupiah } from "@/lib/format";
import { PPOB_GROUPS, type PpobGroupKey } from "@/lib/terasppob";
import { toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/terasppob")({
  head: () => ({
    meta: [
      { title: "Bisnis & Profit TerasPPOB | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Pantau laba bersih riil PPOB, deposit Digiflazz, performa kategori, dan kontrol etalase /terasppob.",
      },
    ],
  }),
  component: AdminTerasPpobPage,
});

function formatShortDate(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const JOB_STATE_LABEL: Record<string, { label: string; variant: "secondary" | "destructive" | "outline" }> = {
  succeeded: { label: "Sukses", variant: "secondary" },
  failed_refunded: { label: "Auto-Refund", variant: "destructive" },
  review: { label: "Review", variant: "destructive" },
  queued: { label: "Antre", variant: "outline" },
  dispatching: { label: "Kirim", variant: "outline" },
  pending: { label: "Pending", variant: "outline" },
};

function AdminTerasPpobPage() {
  const canManage = useCan("settings.manage");
  const canVerify = useCan("payments.verify");
  const allowed = canManage && canVerify;
  const queryClient = useQueryClient();

  const fetchOverview = useServerFn(getAdminTerasPpobOverview);
  const saveConfig = useServerFn(saveAdminTerasPpobStorefrontConfig);

  const overviewQ = useQuery({
    queryKey: ["admin-terasppob-overview"],
    queryFn: () => fetchOverview(),
    enabled: allowed,
    staleTime: 20_000,
  });

  const [hiddenGroups, setHiddenGroups] = useState<PpobGroupKey[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [lowDepositThreshold, setLowDepositThreshold] = useState("100000");

  useEffect(() => {
    const cfg = (overviewQ.data as any)?.storefrontConfig;
    if (!cfg) return;
    setHiddenGroups(cfg.hiddenGroups ?? []);
    setAnnouncement(cfg.announcement ?? "");
    setLowDepositThreshold(String(cfg.lowDepositThresholdIdr ?? 100000));
  }, [overviewQ.data]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveConfig({
        data: {
          hiddenGroups,
          announcement: announcement.trim(),
          lowDepositThresholdIdr: Math.max(0, Number.parseInt(lowDepositThreshold, 10) || 0),
        },
      }),
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error("Izin settings.manage + payments.verify dibutuhkan.");
      if (!res?.ok) return toast.error(res?.error ?? "Pengaturan gagal disimpan.");
      toast.success("Pengaturan etalase TerasPPOB disimpan dan cache disegarkan.");
      void queryClient.invalidateQueries({ queryKey: ["admin-terasppob-overview"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan pengaturan.")),
  });

  if (!allowed) return <ForbiddenState permission="settings.manage + payments.verify" />;
  if (overviewQ.isPending) return <AdminLoading label="Memuat data profit & etalase TerasPPOB..." />;
  if (overviewQ.error || !overviewQ.data) {
    return <AdminError message="Data TerasPPOB gagal dimuat." />;
  }
  if (overviewQ.data.forbidden) {
    return <ForbiddenState permission={overviewQ.data.permission} />;
  }
  if (overviewQ.data.error !== null) {
    return <AdminError message={overviewQ.data.error} />;
  }

  const { control, summary, categories, recentTransactions } = overviewQ.data;

  const toggleHidden = (key: PpobGroupKey) => {
    setHiddenGroups((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        crumb="Bisnis TerasPPOB"
        title="Dashboard Bisnis & Profit TerasPPOB"
        description="Pantau laba bersih riil terhadap modal supplier Digiflazz, saldo deposit, performa kategori, serta kontrol etalase publik /terasppob."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/settings/digiflazz"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:bg-muted"
            >
              <Settings2 className="size-4" aria-hidden="true" />
              Kelola SKU &amp; Margin
            </Link>
            <a
              href="/terasppob"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted"
            >
              Buka Etalase
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
            <Button
              variant="outline"
              size="sm"
              className="min-h-10 gap-1.5"
              disabled={overviewQ.isFetching}
              onClick={() => void overviewQ.refetch()}
            >
              <RefreshCcw
                className={`size-4 ${overviewQ.isFetching ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Segarkan
            </Button>
          </div>
        }
      />

      {control.lowDeposit ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
            <div>
              <p className="font-semibold text-destructive">
                Saldo Deposit Digiflazz di Bawah Ambang Peringatan
              </p>
              <p className="text-xs text-muted-foreground">
                Saldo tercatat {formatRupiah(control.depositIdr)} (terakhir dicek{" "}
                {formatShortDate(control.depositCheckedAt)}). Segera isi saldo Digiflazz agar
                transaksi pelanggan tidak gagal otomatis.
              </p>
            </div>
          </div>
          <Link
            to="/admin/settings/digiflazz"
            className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-destructive px-3 text-xs font-semibold text-destructive-foreground"
          >
            Cek Deposit
          </Link>
        </div>
      ) : null}

      <StatStrip
        items={[
          {
            label: "Laba Bersih Riil",
            value: formatRupiah(summary.realizedProfitIdr),
            hint: `Margin efektif ${summary.marginPercent}% · 30h: ${formatRupiah(summary.profit30d)}`,
            tone: summary.realizedProfitIdr > 0 ? "success" : "neutral",
          },
          {
            label: "Omzet PPOB Sukses",
            value: formatRupiah(summary.grossRevenueIdr),
            hint: `7h: ${formatRupiah(summary.rev7d)} (${summary.tx7d} tx)`,
            tone: "accent",
          },
          {
            label: "Modal Supplier Riil",
            value: formatRupiah(summary.actualCostIdr),
            hint: `${summary.offeringsActive} SKU aktif di etalase`,
            tone: "neutral",
          },
          {
            label: "Deposit Digiflazz",
            value: formatRupiah(control.depositIdr),
            hint: control.paused
              ? "Layanan dijeda"
              : `Mode ${control.mode} · ${control.enabled ? "Aktif" : "Off"}`,
            tone: control.lowDeposit ? "danger" : control.paused ? "warning" : "success",
          },
          {
            label: "Sukses / Auto-Refund",
            value: `${summary.jobsSucceeded} / ${summary.jobsRefunded}`,
            hint: `${summary.jobsPending} berjalan · ${summary.jobsReview} review`,
            tone: summary.jobsReview > 0 ? "warning" : "neutral",
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Performa per Kategori */}
        <div className="lg:col-span-7">
          <DetailCard title="Performa & Kesiapan per Kategori">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Kategori</th>
                    <th className="py-2 pr-3 text-right font-medium">SKU Aktif</th>
                    <th className="py-2 pr-3 text-right font-medium">Tx Sukses</th>
                    <th className="py-2 pr-3 text-right font-medium">Omzet</th>
                    <th className="py-2 pr-3 text-right font-medium">Profit</th>
                    <th className="py-2 text-right font-medium">Etalase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {categories.map((cat) => {
                    const isHidden = hiddenGroups.includes(cat.key);
                    return (
                      <tr key={cat.key}>
                        <td className="py-2.5 pr-3 font-semibold">{cat.label}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {cat.readySkus}/{cat.activeSkus}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {cat.succeededCount}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {formatRupiah(cat.revenueIdr)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-success">
                          {formatRupiah(cat.profitIdr)}
                        </td>
                        <td className="py-2.5 text-right">
                          <Badge variant={isHidden ? "outline" : cat.activeSkus > 0 ? "secondary" : "outline"}>
                            {isHidden ? "Disembunyikan" : cat.activeSkus > 0 ? "Tampil" : "0 SKU"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </DetailCard>
        </div>

        {/* Kontrol Etalase TerasPPOB */}
        <div className="lg:col-span-5">
          <DetailCard title="Kontrol Etalase /terasppob">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold">Visibilitas Kategori di Etalase</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Sembunyikan kategori yang belum memiliki SKU aktif (misal Game/Voucher) bila tidak
                  ingin tampil di Beranda TerasPPOB.
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {PPOB_GROUPS.map((g) => {
                    const visible = !hiddenGroups.includes(g.key);
                    return (
                      <label
                        key={g.key}
                        className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 text-xs font-medium hover:bg-muted/60"
                      >
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={() => toggleHidden(g.key)}
                          className="size-4 accent-primary"
                        />
                        <span className="truncate">{g.shortLabel}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ppob-announcement" className="text-xs">
                  Pengumuman Etalase (Opsional)
                </Label>
                <Input
                  id="ppob-announcement"
                  maxLength={240}
                  value={announcement}
                  onChange={(e) => setAnnouncement(e.target.value)}
                  placeholder="Contoh: Cut-off PLN setiap hari pukul 23.45 - 00.15 WIB"
                  className="min-h-10 text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Kosongkan untuk menyembunyikan banner pengumuman di /terasppob.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ppob-low-deposit" className="text-xs">
                  Ambang Peringatan Deposit Menipis (Rp)
                </Label>
                <Input
                  id="ppob-low-deposit"
                  inputMode="numeric"
                  value={lowDepositThreshold}
                  onChange={(e) => setLowDepositThreshold(e.target.value.replace(/[^\d]/g, ""))}
                  className="min-h-10 font-mono text-xs tabular-nums"
                />
              </div>

              <Button
                className="min-h-10 w-full gap-2"
                disabled={saveMut.isPending}
                onClick={() => saveMut.mutate()}
              >
                <Save className="size-4" aria-hidden="true" />
                {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan Etalase"}
              </Button>
            </div>
          </DetailCard>
        </div>
      </div>

      {/* Transaksi PPOB Terbaru & Margin per Transaksi */}
      <DetailCard title="Transaksi TerasPPOB Terbaru & Margin Riil">
        {recentTransactions.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            <Wallet className="mx-auto mb-2 size-8 opacity-60" aria-hidden="true" />
            Belum ada transaksi TerasPPOB yang tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Waktu &amp; Order</th>
                  <th className="py-2 pr-3 font-medium">Produk &amp; Tujuan</th>
                  <th className="py-2 pr-3 text-right font-medium">Jual</th>
                  <th className="py-2 pr-3 text-right font-medium">Modal</th>
                  <th className="py-2 pr-3 text-right font-medium">Profit</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recentTransactions.map((tx) => {
                  const st = JOB_STATE_LABEL[tx.state] ?? { label: tx.state, variant: "outline" as const };
                  return (
                    <tr key={tx.id}>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span className="block font-medium">{formatShortDate(tx.createdAt)}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {tx.orderNumber || tx.refId}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="block font-semibold">{tx.displayName}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {tx.customerNo}
                          {tx.providerSn ? ` · SN ${tx.providerSn.slice(0, 14)}...` : ""}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {formatRupiah(tx.sellingPriceIdr)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-muted-foreground">
                        {formatRupiah(tx.costIdr)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-success">
                        {tx.profitIdr > 0 ? `+${formatRupiah(tx.profitIdr)}` : "-"}
                      </td>
                      <td className="py-2.5 text-right">
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <TrendingUp className="size-3.5" aria-hidden="true" />
            Webhook Digiflazz 24 jam: {summary.webhooks24h} masuk ({summary.webhooksInvalid24h} sig
            invalid)
          </span>
          <Link to="/admin/settings/digiflazz" className="font-semibold text-primary hover:underline">
            Buka Rekonsiliasi &amp; Reseller Digiflazz
          </Link>
        </div>
      </DetailCard>
    </div>
  );
}
