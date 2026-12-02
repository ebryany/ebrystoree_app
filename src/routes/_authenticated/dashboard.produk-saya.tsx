import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { InlineEmpty } from "@/components/ebry/cards";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Button } from "@/components/ui/button";
import { StockCodeAccess } from "@/components/ebry/stock-code-access";
import { downloadEntitlement, listMyEntitlements } from "@/lib/orders.functions";
import { cn, optimizedMediaUrl } from "@/lib/utils";
import { CalendarClock, Download, FileArchive, Loader2, ShieldOff, TimerOff } from "lucide-react";

function daysLeft(iso: string | null): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export const Route = createFileRoute("/_authenticated/dashboard/produk-saya")({
  head: () => ({
    meta: [
      { title: "Produk Saya | Ebrystore" },
      {
        name: "description",
        content: "Pustaka produk digital Anda beserta sisa kuota unduhan dan masa berlaku.",
      },
      { property: "og:title", content: "Produk Saya | Ebrystore" },
      { property: "og:description", content: "Unduh produk digital yang sudah Anda beli." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProdukSaya,
});

function ProdukSaya() {
  const queryClient = useQueryClient();
  const fetchItems = useServerFn(listMyEntitlements);
  const download = useServerFn(downloadEntitlement);
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isPending, error } = useQuery({
    queryKey: ["my-entitlements"],
    queryFn: () => fetchItems({}),
  });

  useRealtimeRefresh({
    channel: "my-entitlements",
    tables: ["digital_entitlements", "download_logs"],
    keys: [["my-entitlements"]],
  });

  async function handleDownload(id: string) {
    setBusyId(id);
    try {
      const result = await download({ data: { entitlementId: id } });
      if (!result.ok) return toast.error(result.error);
      toast.success(`Tautan unduhan tersedia. Sisa kuota: ${result.remaining}`);
      window.location.href = result.url;
      await queryClient.invalidateQueries({ queryKey: ["my-entitlements"] });
    } catch {
      toast.error("Unduhan gagal disiapkan. Muat ulang pustaka sebelum mencoba kembali.");
    } finally {
      setBusyId(null);
    }
  }

  const items = data?.items ?? [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-5">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Produk saya
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Pustaka berkas digital, akun, dan kode pembelian Anda. Periksa akses sebelum
            mengonfirmasi penerimaan pesanan.
          </p>
        </div>
        {!isPending && items.length > 0 ? (
          <p className="text-xs font-medium tabular-nums text-muted-foreground sm:text-sm">
            {items.length} aset tersimpan
          </p>
        ) : null}
      </header>

      {isPending ? (
        <AdminLoading label="Memuat pustaka..." />
      ) : error ? (
        <AdminError />
      ) : data.error ? (
        <AdminError message={data.error} />
      ) : items.length === 0 ? (
        <div className="border-b border-border/80 py-6">
          <InlineEmpty
            icon={FileArchive}
            text="Belum ada produk digital yang bisa diunduh."
            actionLabel="Ke katalog"
            to="/dashboard/produk"
          />
        </div>
      ) : (
        <ul className="divide-y divide-border/80 border-b border-border/80">
          {items.map((e: any, index: number) => {
            const remaining = Number(e.download_limit) - Number(e.download_count);
            const expired = e.valid_until ? new Date(e.valid_until) < new Date() : false;
            const revoked = Boolean(e.revoked_at);
            const limit = Math.max(1, Number(e.download_limit));
            const usedPct = Math.min(100, Math.round((Number(e.download_count) / limit) * 100));
            const left = daysLeft(e.valid_until);
            const product = e.digital_products ?? {};
            const isCode = product.delivery_mode === "code";
            const quotaExhausted = !isCode && remaining <= 0;
            const locked = revoked || expired || quotaExhausted;
            return (
              <li key={e.id} className={cn("py-6 first:pt-0", index >= 4 && "cv-card")}>
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 flex-1 items-start gap-4">
                    <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border/80 bg-surface text-muted-foreground sm:size-16">
                      {product.thumbnail_url ? (
                        <img
                          src={optimizedMediaUrl(product.thumbnail_url, 128)}
                          alt=""
                          width={64}
                          height={64}
                          loading="lazy"
                          decoding="async"
                          aria-hidden="true"
                          className="size-full object-cover"
                        />
                      ) : (
                        <FileArchive className="size-6" aria-hidden="true" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-base font-semibold leading-snug text-foreground">
                          {product.name ?? "Produk"}
                        </h2>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold",
                            revoked
                              ? "bg-destructive/10 text-destructive"
                              : expired || quotaExhausted
                                ? "bg-muted text-muted-foreground"
                                : "bg-primary/10 text-primary",
                          )}
                        >
                          {revoked ? (
                            <>
                              <ShieldOff className="size-3" aria-hidden="true" /> Dicabut
                            </>
                          ) : expired ? (
                            <>
                              <TimerOff className="size-3" aria-hidden="true" /> Kedaluwarsa
                            </>
                          ) : quotaExhausted ? (
                            "Kuota habis"
                          ) : (
                            "Aktif"
                          )}
                        </span>
                      </div>

                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <CalendarClock className="size-3.5" aria-hidden="true" />
                        {e.valid_until
                          ? `Berlaku s/d ${new Date(e.valid_until).toLocaleDateString("id-ID", { dateStyle: "medium" })}`
                          : "Tanpa batas waktu"}
                        {left !== null && left > 0 && left <= 30 ? ` · ${left} hari lagi` : ""}
                      </p>

                      {!isCode ? (
                        <div className="mt-3.5 max-w-md">
                          <div className="flex items-baseline justify-between text-xs">
                            <span className="font-medium text-foreground">
                              Sisa {Math.max(0, remaining)} dari {e.download_limit} unduhan
                            </span>
                            <span className="tabular-nums text-muted-foreground">{usedPct}%</span>
                          </div>
                          <div
                            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={usedPct}
                            aria-label="Kuota unduhan terpakai"
                          >
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-500",
                                remaining <= 0
                                  ? "bg-destructive"
                                  : remaining <= 1
                                    ? "bg-warning"
                                    : "bg-primary",
                              )}
                              style={{ width: `${usedPct}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3.5 max-w-lg">
                          <StockCodeAccess entitlementId={e.id} locked={locked} />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                    {!isCode ? (
                      <Button
                        className="min-h-11 gap-2 font-semibold"
                        disabled={busyId === e.id || locked}
                        onClick={() => handleDownload(e.id)}
                      >
                        {busyId === e.id ? (
                          <>
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />{" "}
                            Menyiapkan...
                          </>
                        ) : (
                          <>
                            <Download className="size-4" aria-hidden="true" /> Unduh
                          </>
                        )}
                      </Button>
                    ) : null}
                    <Button asChild variant="outline" size="sm" className="min-h-11">
                      <Link to="/dashboard/pesanan/$id" params={{ id: e.order_id }}>
                        Pesanan
                      </Link>
                    </Button>
                    {product.slug ? (
                      <Button asChild variant="ghost" size="sm" className="min-h-11 shrink-0">
                        <Link to="/produk/$slug" params={{ slug: product.slug }}>
                          Detail
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
