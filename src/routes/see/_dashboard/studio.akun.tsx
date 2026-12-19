import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Link2, Plus, Unlink } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { StudioStatStrip, StudioStatusBadge } from "@/components/studio/studio-ui";
import {
  listPromoAccountsSafe,
  registerPromoAccountProfile,
  revokePromoAccount,
} from "@/lib/promo-distribution.functions";
import {
  PROMO_CHANNEL_LABELS,
  PROMO_CHANNEL_SPEC_RULES,
  type PromoChannel,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/akun")({
  component: StudioAccountsPage,
});

function StudioAccountsPage() {
  const qc = useQueryClient();
  const fetchAccounts = useServerFn(listPromoAccountsSafe);
  const registerFn = useServerFn(registerPromoAccountProfile);
  const revokeFn = useServerFn(revokePromoAccount);

  const [platform, setPlatform] = useState<PromoChannel>("youtube");
  const [label, setLabel] = useState("");
  const [extId, setExtId] = useState("");
  const [isSandbox, setIsSandbox] = useState(true);
  const [dailyLimit, setDailyLimit] = useState(5);

  const accQ = useQuery({ queryKey: ["promo-accounts-safe"], queryFn: () => fetchAccounts({}) });

  const registerMut = useMutation({
    mutationFn: () =>
      registerFn({
        data: {
          platform,
          account_label: label,
          external_account_id: extId,
          is_sandbox: isSandbox,
          daily_limit_override: dailyLimit,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Profil kanal didaftarkan.");
        setLabel("");
        setExtId("");
        void qc.invalidateQueries({ queryKey: ["promo-accounts-safe"] });
      }
    },
  });

  const revokeMut = useMutation({
    mutationFn: (accountId: string) => revokeFn({ data: { accountId } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Koneksi akun dicabut.");
        void qc.invalidateQueries({ queryKey: ["promo-accounts-safe"] });
      }
    },
  });

  if (accQ.isPending) return <AdminLoading label="Memuat Akun Terhubung..." />;
  const res = accQ.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <StudioStatStrip
        items={[
          { label: "Teras Internal", value: "Aktif Penuh", tone: "primary", hint: "Tanpa OAuth eksternal" },
          {
            label: "Akun terdaftar",
            value: res.accounts.length,
            hint: `${res.accounts.filter((a) => a.status === "active").length} aktif`,
          },
          {
            label: "Stok Pexels / Pixabay",
            value: res.integrations.pexelsConfigured || res.integrations.pixabayConfigured ? "Siap" : "Opsional",
            hint: "Unggah langsung tetap aktif",
          },
          {
            label: "Generator AI Server",
            value: res.integrations.aiConfigured ? "Aktif" : "Mode Katalog",
            hint: "Template & katalog berjalan penuh",
          },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3.5">
        <div className="min-w-0">
          <p className="font-display text-sm font-semibold text-foreground">
            Butuh koneksi 1-klik Gmail, Google Drive, Sheets, LinkedIn, Instagram & X?
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Gunakan Composio OAuth Hub di Founder OS untuk menghubungkan akun pemasaran dan pipeline outreach investor tanpa mengelola token OAuth manual.
          </p>
        </div>
        <Button asChild size="sm">
          <Link to={"/see/studio/composio" as never}>Buka Founder OS & Composio</Link>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form Tambah Profil Akun */}
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">
            Daftarkan Profil Kanal Resmi
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Catat akun resmi atau akun sandbox uji serta batas posting harian internal per kanal.
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              registerMut.mutate();
            }}
          >
            <div>
              <label className="text-xs font-medium text-foreground">Platform</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PromoChannel)}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-sm"
              >
                {Object.entries(PROMO_CHANNEL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Label akun</label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Contoh: @ebrystore.official"
                required
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Handle / Channel ID</label>
              <Input
                value={extId}
                onChange={(e) => setExtId(e.target.value)}
                placeholder="Contoh: UCxxxx atau page_id"
                required
                className="mt-1 font-mono text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Batas posting harian internal</label>
              <Input
                type="number"
                min={1}
                max={50}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={isSandbox} onChange={(e) => setIsSandbox(e.target.checked)} />
              Tandai sebagai akun uji / mode private-unlisted
            </label>
            <Button type="submit" disabled={registerMut.isPending} className="w-full">
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              Simpan Profil Kanal
            </Button>
          </form>
        </section>

        {/* Daftar Akun + Checklist Prasyarat Platform */}
        <section className="space-y-4 lg:col-span-2">
          <div className="rounded-xl border border-primary/30 bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-foreground">
                  Teras Ebrystore (Kanal Bawaan)
                </h3>
              </div>
              <StudioStatusBadge label="Terhubung Penuh" tone="success" />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Terintegrasi langsung dengan linimasa Teras dan Etalase produk Ebrystore tanpa perlu App Review pihak ketiga.
            </p>
          </div>

          {res.accounts.map((acc) => (
            <article
              key={acc.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link2 className="size-4 text-muted-foreground" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-foreground">{acc.account_label}</h3>
                  <StudioStatusBadge label={PROMO_CHANNEL_LABELS[acc.platform]} tone="neutral" />
                  <StudioStatusBadge
                    label={acc.status}
                    tone={acc.status === "active" ? "success" : acc.status === "revoked" ? "danger" : "warning"}
                  />
                  {acc.is_sandbox ? <StudioStatusBadge label="Mode Uji" tone="neutral" /> : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  ID: <span className="font-mono">{acc.external_account_id}</span> · Kuota internal:{" "}
                  {acc.daily_limit_override ?? 5}/hari
                </p>
              </div>
              {acc.status !== "revoked" ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" size="sm" variant="outline" className="h-8 text-xs">
                      <Unlink className="mr-1 size-3.5" aria-hidden="true" />
                      Cabut
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Cabut koneksi {acc.account_label}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Seluruh token tersimpan di server akan dihapus dan publikasi ke akun ini berhenti.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Batal</AlertDialogCancel>
                      <AlertDialogAction onClick={() => revokeMut.mutate(acc.id)}>
                        Cabut Koneksi
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
            </article>
          ))}

          {/* Panduan Prasyarat & App Review per Platform */}
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Checklist Prasyarat &amp; Batas Resmi Platform
            </h2>
            <ul className="mt-3 space-y-2 text-xs">
              {(Object.keys(PROMO_CHANNEL_SPEC_RULES) as PromoChannel[]).map((ch) => (
                <li key={ch} className="rounded-lg border border-border bg-background px-3 py-2">
                  <p className="font-semibold text-foreground">
                    {PROMO_CHANNEL_LABELS[ch]} (maks {PROMO_CHANNEL_SPEC_RULES[ch].maxDurationSec} dtk ·{" "}
                    {PROMO_CHANNEL_SPEC_RULES[ch].maxSizeMb} MB)
                  </p>
                  <p className="mt-0.5 text-muted-foreground">{PROMO_CHANNEL_SPEC_RULES[ch].notes}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
