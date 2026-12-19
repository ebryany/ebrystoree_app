import { useState, type FormEvent } from "react";
import { FlaskConical, Play, RefreshCw } from "@/components/icons/lucide-compat";

import { AdminTableEmptyRow } from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  describeDigiflazzRc,
  DIGIFLAZZ_SANDBOX_PRESETS,
} from "@/lib/digiflazz";
import type {
  DigiflazzAdminCommand,
  DigiflazzCatalogRow,
  DigiflazzSandboxRunRow,
} from "@/lib/digiflazz-admin.functions";
import {
  CopyInlineControl,
  formatDateTimeId,
  formatRupiah,
  parseIntSafe,
  ProviderStatusBadge,
  ResponsiveTableWrap,
} from "./shared";

interface SandboxTabProps {
  sandboxKeyReady: boolean;
  catalog: DigiflazzCatalogRow[];
  runs: DigiflazzSandboxRunRow[];
  busy: boolean;
  onRefresh: () => void;
  onCommand: (cmd: DigiflazzAdminCommand) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

export function DigiflazzSandboxTab({
  sandboxKeyReady,
  catalog,
  runs,
  busy,
  onRefresh,
  onCommand,
}: SandboxTabProps) {
  const defaultSku = catalog[0]?.buyer_sku_code ?? "xld10";
  const [skuCode, setSkuCode] = useState(defaultSku);
  const [customerNo, setCustomerNo] = useState(DIGIFLAZZ_SANDBOX_PRESETS[0].customerNo);
  const [maxPrice, setMaxPrice] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedMax = parseIntSafe(maxPrice, 0);
    void onCommand({
      action: "sandbox_test",
      buyerSkuCode: skuCode.trim(),
      customerNo: customerNo.trim(),
      maxPriceIdr: parsedMax > 0 ? parsedMax : undefined,
    });
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <DetailCard
            title="Uji Transaksi Sandbox (Nol Rupiah)"
            description="Selalu memakai Development Key dengan flag testing: true dan prefix SBX-. Tidak pernah memotong saldo Production."
          >
            {!sandboxKeyReady ? (
              <div className="rounded-lg border border-warning/40 bg-warning/15 p-3.5 text-xs text-warning-foreground dark:text-warning">
                Simpan <strong>Username</strong> dan <strong>Development Key (Sandbox)</strong> di
                Tab Koneksi terlebih dahulu untuk menjalankan simulator ini.
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="mt-3 space-y-4">
              <div className="space-y-1.5">
                <Label>Preset Nomor Resmi Digiflazz</Label>
                <div className="grid grid-cols-2 gap-2">
                  {DIGIFLAZZ_SANDBOX_PRESETS.map((preset) => {
                    const selected = customerNo === preset.customerNo;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setCustomerNo(preset.customerNo)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          selected
                            ? "border-foreground bg-foreground/5 font-semibold text-foreground"
                            : "border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                        }`}
                      >
                        <p className="truncate font-medium text-foreground">{preset.label}</p>
                        <p className="mt-0.5 font-mono text-[11px]">{preset.customerNo}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="df-sbx-sku">Kode SKU Prabayar (buyer_sku_code)</Label>
                <Input
                  id="df-sbx-sku"
                  value={skuCode}
                  onChange={(e) => setSkuCode(e.target.value)}
                  placeholder="Contoh: xld10 atau tsel5"
                  disabled={busy}
                  required
                  className="min-h-11 font-mono"
                />
                {catalog.length > 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    Tip: Anda bisa menyalin <code>buyer_sku_code</code> dari Tab Katalog.
                  </p>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="df-sbx-no">Nomor Tujuan Uji</Label>
                  <Input
                    id="df-sbx-no"
                    value={customerNo}
                    onChange={(e) => setCustomerNo(e.target.value)}
                    disabled={busy}
                    required
                    className="min-h-11 font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="df-sbx-max">max_price Opsional (Rp)</Label>
                  <Input
                    id="df-sbx-max"
                    type="number"
                    min={0}
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="Kosongkan jika bebas"
                    disabled={busy}
                    className="min-h-11 tabular-nums"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={busy || !sandboxKeyReady || !skuCode.trim() || !customerNo.trim()}
                className="min-h-11 w-full gap-2"
              >
                <Play className="size-4" aria-hidden="true" />
                Kirim Uji Sandbox
              </Button>
            </form>
          </DetailCard>
        </div>

        <div className="lg:col-span-7">
          <DetailCard
            title="Riwayat Pengujian Sandbox"
            description="Jika menguji nomor 087800001233 atau 087800001234, klik Muat Ulang beberapa detik kemudian untuk melihat pembaruan status dari Webhook."
            actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 gap-1.5"
                onClick={onRefresh}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Muat Ulang
              </Button>
            }
          >
            <ResponsiveTableWrap label="Tabel riwayat pengujian Sandbox Digiflazz">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2.5">Ref ID</th>
                    <th scope="col" className="px-3 py-2.5">SKU & Tujuan</th>
                    <th scope="col" className="px-3 py-2.5">Status / RC</th>
                    <th scope="col" className="px-3 py-2.5">SN & Webhook</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {runs.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={5}
                      message="Belum ada pengujian Sandbox. Pilih preset nomor di sebelah kiri lalu klik Kirim Uji Sandbox."
                    />
                  ) : (
                    runs.map((run) => (
                      <tr key={run.id} className="hover:bg-muted/25">
                        <td className="px-3 py-2.5 align-top">
                          <div className="flex items-center gap-1">
                            <code className="font-mono text-xs font-semibold text-foreground">
                              {run.ref_id}
                            </code>
                            <CopyInlineControl
                              value={run.ref_id}
                              label={`Salin Ref ID sandbox ${run.ref_id}`}
                            />
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {formatDateTimeId(run.created_at)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-top font-mono text-xs">
                          <p className="font-semibold text-foreground">{run.buyer_sku_code}</p>
                          <p className="text-muted-foreground">{run.customer_no}</p>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <ProviderStatusBadge status={run.status} />
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {run.rc ? `RC ${run.rc}: ${describeDigiflazzRc(run.rc)}` : run.message || "-"}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-top text-xs">
                          {run.sn ? (
                            <code className="block max-w-40 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                              {run.sn}
                            </code>
                          ) : (
                            <span className="text-muted-foreground">Belum ada SN</span>
                          )}
                          {run.webhook_received_at ? (
                            <Badge
                              variant="outline"
                              className="mt-1 border-success/35 bg-success/10 text-[10px] text-success"
                            >
                              Webhook diterima
                            </Badge>
                          ) : (
                            <span className="mt-1 block text-[11px] text-muted-foreground">
                              Respons langsung
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right align-top font-mono text-xs tabular-nums">
                          {run.price_idr ? formatRupiah(run.price_idr) : "-"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ResponsiveTableWrap>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <FlaskConical className="size-3.5 text-accent" aria-hidden="true" />
              Semua baris uji Sandbox tersimpan terpisah di <code>digiflazz_private.sandbox_runs</code>{" "}
              dan tidak memengaruhi laporan omzet produksi.
            </p>
          </DetailCard>
        </div>
      </div>
    </div>
  );
}
