import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, Link2, Plus, Printer } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioSchemaBanner,
  StudioStatStrip,
} from "@/components/studio/studio-ui";
import {
  createPromoShortlink,
  exportPromoAnalyticsCsv,
  getPromoAnalyticsAndReports,
} from "@/lib/promo-distribution.functions";
import { formatRupiah } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/laporan")({
  component: StudioReportsPage,
});

function StudioReportsPage() {
  const qc = useQueryClient();
  const fetchReport = useServerFn(getPromoAnalyticsAndReports);
  const createShortlinkFn = useServerFn(createPromoShortlink);
  const exportCsvFn = useServerFn(exportPromoAnalyticsCsv);

  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [targetPath, setTargetPath] = useState("/produk");
  const [utmCampaign, setUtmCampaign] = useState("promo_desember");
  const [utmSource, setUtmSource] = useState("reels");
  const [creatorCode, setCreatorCode] = useState("");
  const [voucherCode, setVoucherCode] = useState("");
  const [maxDiscount, setMaxDiscount] = useState(20);

  const reportQ = useQuery({
    queryKey: ["promo-analytics", days],
    queryFn: () => fetchReport({ data: { days } }),
  });

  const createShortlinkMut = useMutation({
    mutationFn: () =>
      createShortlinkFn({
        data: {
          code,
          label,
          target_path: targetPath,
          utm_source: utmSource,
          utm_medium: "short_video",
          utm_campaign: utmCampaign,
          creator_code: creatorCode || undefined,
          voucher_code: voucherCode || undefined,
          max_discount_pct: maxDiscount,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Tautan pendek ber-UTM dibuat.");
        setCode("");
        setLabel("");
        void qc.invalidateQueries({ queryKey: ["promo-analytics", days] });
      }
    },
  });

  async function handleExportCsv() {
    const out = await exportCsvFn({});
    if (!out.ok) {
      toast.error("Gagal mengekspor laporan CSV.");
      return;
    }
    const blob = new Blob([out.csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `laporan-studio-ebrystore-${days}hari.csv`;
    a.click();
    toast.success("Laporan CSV berhasil diunduh.");
  }

  if (reportQ.isPending) return <AdminLoading label="Menyusun Laporan Studio..." />;
  const res = reportQ.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <StudioSchemaBanner schemaReady={res.shortlinksSchemaReady} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {(["7", "30", "90"] as const).map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={days === d ? "default" : "outline"}
              onClick={() => setDays(d)}
            >
              Ringkasan {d} Hari
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void handleExportCsv()}>
            <Download className="mr-1.5 size-4" aria-hidden="true" />
            Unduh CSV
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1.5 size-4" aria-hidden="true" />
            Cetak / Simpan PDF
          </Button>
        </div>
      </div>

      <StudioStatStrip
        items={[
          { label: "Total konten terbit", value: res.contentRows.length },
          { label: "Total klik UTM", value: res.totals.clicks.toLocaleString("id-ID") },
          { label: "Order teratribusi", value: res.totals.orders, tone: "primary" },
          {
            label: "Pendapatan vs biaya produksi",
            value: formatRupiah(res.totals.revenue),
            hint: `Biaya AI/render: $${res.totalCostUsd.toFixed(2)}`,
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Pembuat Tautan Pendek Ber-UTM & Afiliasi Kreator */}
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">
            Buat Tautan Pendek UTM &amp; Voucher
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Tautan diarahkan ke path internal Ebrystore dengan batas diskon maksimum agar margin aman.
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createShortlinkMut.mutate();
            }}
          >
            <div>
              <label className="text-xs font-medium text-foreground">Label tautan</label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Contoh: Reels CV ATS Desember"
                required
                className="mt-1"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium text-foreground">Kode pendek</label>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="cv-des-01"
                  required
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Path tujuan</label>
                <Input
                  value={targetPath}
                  onChange={(e) => setTargetPath(e.target.value)}
                  placeholder="/produk"
                  required
                  className="mt-1 font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium text-foreground">utm_source</label>
                <Input
                  value={utmSource}
                  onChange={(e) => setUtmSource(e.target.value)}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">utm_campaign</label>
                <Input
                  value={utmCampaign}
                  onChange={(e) => setUtmCampaign(e.target.value)}
                  className="mt-1 font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-medium text-foreground">Kode kreator</label>
                <Input
                  value={creatorCode}
                  onChange={(e) => setCreatorCode(e.target.value)}
                  placeholder="Opsional"
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Voucher</label>
                <Input
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value)}
                  placeholder="EBRY12"
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Maks %</label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={maxDiscount}
                  onChange={(e) => setMaxDiscount(Number(e.target.value))}
                  className="mt-1 tabular-nums text-xs"
                />
              </div>
            </div>
            <Button type="submit" disabled={createShortlinkMut.isPending} className="w-full">
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              Buat Tautan UTM
            </Button>
          </form>
        </section>

        {/* Daftar Tautan Pendek UTM & Ringkasan Kampanye */}
        <section className="space-y-4 lg:col-span-2">
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Daftar Tautan UTM &amp; Afiliasi Kreator
            </h2>
            {res.shortlinks.length === 0 ? (
              <div className="mt-4">
                <StudioEmptyState
                  title="Belum ada tautan pendek UTM"
                  description="Buat tautan UTM di panel kiri untuk memantau klik per video, kreator, dan kampanye."
                />
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-border text-sm">
                {res.shortlinks.map((s) => {
                  const fullUrl = `https://app.ebrystore.my.id${s.target_path}?utm_source=${encodeURIComponent(
                    s.utm_source,
                  )}&utm_medium=${encodeURIComponent(s.utm_medium)}&utm_campaign=${encodeURIComponent(
                    s.utm_campaign,
                  )}${s.creator_code ? `&ref=${encodeURIComponent(s.creator_code)}` : ""}`;
                  return (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Link2 className="size-4 text-primary" aria-hidden="true" />
                          <p className="truncate font-semibold text-foreground">{s.label}</p>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{fullUrl}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Klik: {s.click_count}
                          {s.voucher_code ? ` · Voucher: ${s.voucher_code} (maks ${s.max_discount_pct ?? 20}%)` : ""}
                          {s.creator_code ? ` · Kreator: ${s.creator_code}` : ""}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => {
                          void navigator.clipboard?.writeText(fullUrl);
                          toast.success("Tautan UTM disalin.");
                        }}
                      >
                        <Copy className="mr-1 size-3.5" aria-hidden="true" />
                        Salin
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
