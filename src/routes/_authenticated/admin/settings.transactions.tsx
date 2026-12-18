import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { AdminError, AdminLoading, AdminPageHeader, EmptyRow, ForbiddenState, useCan } from "@/components/admin/admin-ui";
import { DigitalpediaSettingsPanel } from "@/components/admin/digitalpedia-settings-panel";
import { SennpayySettingsPanel } from "@/components/admin/sennpayy-settings-panel";
import { ShopeepayQrisSettingsPanel } from "@/components/admin/shopeepay-qris-settings-panel";
import { DetailCard, formatDateTime } from "@/components/admin/tx-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listSettings, updateSetting } from "@/lib/admin-transaction.functions";
import { toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/settings/transactions")({
  head: () => ({
    meta: [
      { title: "Pengaturan Transaksi | Admin Ebrystore" },
      { name: "description", content: "Atur penomoran, batas pembayaran, refund window, biaya admin, dan metode manual." },
      { property: "og:title", content: "Pengaturan Transaksi | Admin Ebrystore" },
      { property: "og:description", content: "Konfigurasi aturan transaksi Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminTransactionSettings,
});

const GROUPS: { title: string; description?: string; keys: string[] }[] = [
  {
    title: "Penomoran & mata uang",
    keys: ["order_number_prefix", "invoice_number_prefix", "currency_default", "store_name"],
  },
  {
    title: "Batas waktu & biaya",
    keys: ["order_expiry_hours", "manual_payment_deadline_hours", "refund_window_days", "admin_fee", "auto_cancel_unpaid"],
  },
  {
    title: "Pembayaran manual",
    description: "Nomor dan nama pemilik akan ditampilkan ke pelanggan pada instruksi pembayaran.",
    keys: [
      "manual_payment_active",
      "manual_payment_method",
      "manual_payment_number",
      "manual_payment_holder",
      "manual_payment_instruction",
    ],
  },
  {
    title: "Berkas & unggahan",
    keys: ["proof_file_max_mb", "proof_allowed_types", "proof_reupload_limit", "product_file_max_mb"],
  },
  {
    title: "Provider pembayaran",
    description: "Kredensial provider tidak pernah disimpan atau ditampilkan di sini, hanya melalui secret backend.",
    keys: ["payment_provider", "payment_provider_mode"],
  },
  {
    title: "Akses produk digital",
    keys: ["download_limit_default", "download_validity_days"],
  },
];

function AdminTransactionSettings() {
  const qc = useQueryClient();
  const canView = useCan("settings.view");
  const canManage = useCan("settings.manage");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const lastSyncedRef = useRef<Record<string, string>>({});

  const fetchSettings = useServerFn(listSettings);
  const save = useServerFn(updateSetting);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => fetchSettings({}),
    enabled: canView,
  });

  const items = useMemo<any[]>(() => ((data as any)?.items ?? []) as any[], [data]);

  useEffect(() => {
    if (!items.length) return;
    setDraft((prev) => {
      const next: Record<string, string> = { ...prev };
      for (const s of items) {
        const serialized = JSON.stringify(s.value);
        const prevSynced = lastSyncedRef.current[s.key];
        // Pertahankan editan lokal yang belum disimpan pada key lain.
        if (prev[s.key] === undefined || prev[s.key] === prevSynced) {
          next[s.key] = serialized;
        }
        lastSyncedRef.current[s.key] = serialized;
      }
      return next;
    });
  }, [items]);

  const mutation = useMutation({
    mutationFn: (payload: { key: string; value: string }) => save({ data: payload }),
    onSuccess: (res: any, payload) => {
      if (res?.forbidden) return toast.error(`Izin ${res.permission} dibutuhkan.`);
      if (!res.ok) return toast.error(res.error);
      toast.success("Pengaturan disimpan.");
      lastSyncedRef.current[payload.key] = payload.value;
      void qc.invalidateQueries({ queryKey: ["admin-settings"] });
      void qc.invalidateQueries({ queryKey: ["website-settings"] });
      void qc.invalidateQueries({ queryKey: ["public-website-settings"] });
    },
    onError: (e: unknown) => toast.error(toSafeUiErrorMessage(e, "Gagal menyimpan pengaturan.")),
  });

  if (!canView) return <ForbiddenState permission="settings.view" />;
  if (isPending) return <AdminLoading />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;
  if (error || (data as any)?.error) return <AdminError message={(data as any)?.error ?? "Pengaturan tidak dapat dimuat."} />;

  const byKey = new Map(items.map((s) => [s.key, s]));
  const grouped = new Set(GROUPS.flatMap((g) => g.keys));
  const others = items.filter((s) => !grouped.has(s.key));

  const renderRow = (key: string) => {
    const setting = byKey.get(key);
    if (!setting) return null;
    const inputId = `setting-${key}`;
    const value = draft[key] ?? "";
    const dirty = value !== JSON.stringify(setting.value);
    return (
      <div key={key} className="grid gap-2 border-b border-border py-3 last:border-0 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <Label htmlFor={inputId}>{key}</Label>
          {setting.description ? <p className="text-xs text-muted-foreground">{setting.description}</p> : null}
          <Input
            id={inputId}
            className="mt-1 font-mono text-sm"
            value={value}
            disabled={!canManage}
            onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Diperbarui {formatDateTime(setting.updated_at)} · format JSON
          </p>
        </div>
        <Button
          size="sm"
          className="min-h-11"
          disabled={!canManage || !dirty || mutation.isPending}
          onClick={() => mutation.mutate({ key, value })}
        >
          Simpan
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Pengaturan Transaksi"
        crumb="Pengaturan transaksi"
        description="Nilai disimpan sebagai JSON dan divalidasi di server. Perubahan tercatat pada audit log."
      />

      {!canManage ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          Anda hanya memiliki akses baca (settings.view). Perubahan memerlukan izin settings.manage.
        </p>
      ) : null}

      <ShopeepayQrisSettingsPanel />
      <DigitalpediaSettingsPanel />
      <SennpayySettingsPanel />

      {GROUPS.map((g) => {
        const rows = g.keys.map(renderRow).filter(Boolean);
        return (
          <DetailCard key={g.title} title={g.title} description={g.description}>
            {rows.length ? <div>{rows}</div> : <EmptyRow message="Belum ada pengaturan pada kelompok ini." />}
          </DetailCard>
        );
      })}

      {others.length ? (
        <DetailCard title="Pengaturan lain">
          <div>{others.map((s) => renderRow(s.key))}</div>
        </DetailCard>
      ) : null}
    </div>
  );
}
