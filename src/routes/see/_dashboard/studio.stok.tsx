import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, ExternalLink, Loader2, Search, ShieldCheck } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminError, useCan } from "@/components/admin/admin-ui";
import { EmptyWell, Reveal, SectionCard, StatusPill } from "@/components/growth/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  importStockVideoToLibrary,
  searchStockVideos,
  type StockVideoItem,
} from "@/lib/promo-studio.functions";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/see/_dashboard/studio/stok")({
  component: PromoStockVideoPage,
});

function PromoStockVideoPage() {
  const queryClient = useQueryClient();
  const canCreate = useCan("promo.create");
  const searchFn = useServerFn(searchStockVideos);
  const importFn = useServerFn(importStockVideoToLibrary);

  const [provider, setProvider] = useState<"pexels" | "pixabay">("pexels");
  const [orientation, setOrientation] = useState<"vertical" | "landscape" | "square">("vertical");
  const [inputQuery, setInputQuery] = useState("workspace laptop typing");
  const [activeQuery, setActiveQuery] = useState("workspace laptop typing");
  const [importingId, setImportingId] = useState<string | null>(null);

  const searchQ = useQuery({
    queryKey: ["promo-stock-search", provider, orientation, activeQuery],
    queryFn: () => searchFn({ data: { provider, orientation, query: activeQuery } }),
    enabled: activeQuery.trim().length >= 2,
    staleTime: 60_000,
  });

  const importMutation = useMutation({
    mutationFn: (item: StockVideoItem) => {
      setImportingId(item.externalId);
      return importFn({
        data: {
          provider: item.provider,
          externalId: item.externalId,
          title: item.title,
          downloadUrl: item.downloadUrl,
          pageUrl: item.pageUrl,
          creatorName: item.creatorName,
          durationSec: item.durationSec,
          width: item.width,
          height: item.height,
          orientation,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.duplicate
          ? "Video ini sudah tersimpan di Pustaka Media."
          : "Salinan video lolos SSRF guard + magic bytes dan tersimpan ke Pustaka Media.",
      );
      void queryClient.invalidateQueries({ queryKey: ["promo-assets"] });
      void queryClient.invalidateQueries({ queryKey: ["promo-studio-summary"] });
    },
    onSettled: () => setImportingId(null),
  });

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const clean = inputQuery.trim();
    if (clean.length < 2) {
      toast.error("Masukkan minimal 2 karakter kata kunci.");
      return;
    }
    setActiveQuery(clean);
  }

  const data = searchQ.data;
  if (data && data.forbidden) {
    return <AdminError message="Izin promo.view diperlukan untuk membuka Stok Video." />;
  }

  return (
    <Reveal>
      <div className="space-y-6">
        <SectionCard
          title="Cari stok video bebas royalti"
          description="Pencarian footage bebas royalti dengan cache 24 jam dan impor salinan lokal ber-atribusi kreator tanpa hotlink."
        >
          <form onSubmit={handleSearch} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[180px_180px_minmax(0,1fr)_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="stock-provider">Penyedia</Label>
              <Select value={provider} onValueChange={(v) => setProvider(v as "pexels" | "pixabay")}>
                <SelectTrigger id="stock-provider" className="min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pexels">Pexels Video</SelectItem>
                  <SelectItem value="pixabay">Pixabay Video</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stock-orientation">Orientasi</Label>
              <Select
                value={orientation}
                onValueChange={(v) => setOrientation(v as "vertical" | "landscape" | "square")}
              >
                <SelectTrigger id="stock-orientation" className="min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vertical">Vertikal (9:16 Reels)</SelectItem>
                  <SelectItem value="square">Persegi (1:1)</SelectItem>
                  <SelectItem value="landscape">Lanskap (16:9)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stock-q">Kata kunci (Inggris disarankan)</Label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="stock-q"
                  type="search"
                  value={inputQuery}
                  onChange={(e) => setInputQuery(e.target.value)}
                  placeholder="Contoh: student studying laptop, minimal desk, coding"
                  className="min-h-11 pl-9 text-base sm:text-sm"
                />
              </div>
            </div>

            <div className="flex items-end">
              <Button type="submit" disabled={searchQ.isFetching} className="min-h-11 w-full lg:w-auto">
                {searchQ.isFetching ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  "Cari stok"
                )}
              </Button>
            </div>
          </form>
        </SectionCard>

        {data && !data.configured ? (
          <SectionCard
            title={`Kunci API ${provider === "pexels" ? "Pexels" : "Pixabay"} belum terpasang di server`}
            description="Kunci API dikelola di sisi server. Sambil menunggu kunci API, Anda tetap bisa mengunggah video langsung lewat Pustaka Media."
          >
            <div className="space-y-2 text-xs text-muted-foreground">
              <p>
                Tambahkan variabel lingkungan{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-foreground">
                  {provider === "pexels" ? "PEXELS_API_KEY" : "PIXABAY_API_KEY"}
                </code>{" "}
                pada konfigurasi server produksi lalu muat ulang layanan agar pencarian langsung
                aktif.
              </p>
              <p className="flex items-center gap-1.5 text-foreground">
                <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                <span>
                  Saat aktif, setiap video yang diimpor otomatis disimpan ke Pustaka Media lengkap dengan atribusi kreator.
                </span>
              </p>
            </div>
          </SectionCard>
        ) : data?.error ? (
          <AdminError message={data.error} />
        ) : searchQ.isPending ? (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Mencari footage di {provider}...
          </div>
        ) : !data || data.items.length === 0 ? (
          <EmptyWell>
            Tidak ada footage yang cocok untuk &ldquo;{activeQuery}&rdquo;. Coba kata kunci bahasa
            Inggris yang lebih umum.
          </EmptyWell>
        ) : (
          <SectionCard
            title={`Hasil ${provider === "pexels" ? "Pexels" : "Pixabay"} (${data.items.length})`}
            description={
              data.cached
                ? "Disajikan dari cache 24 jam internal (hemat kuota & patuh aturan API)."
                : "Disajikan langsung dari API resmi dan di-cache selama 24 jam."
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.items.map((item) => (
                <article
                  key={`${item.provider}-${item.externalId}`}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/40"
                >
                  <div className="relative aspect-[9/12] w-full overflow-hidden border-b border-border bg-zinc-950">
                    {item.previewImage ? (
                      <img
                        src={item.previewImage}
                        alt={item.title}
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : null}
                    <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">
                      {item.durationSec}d · {item.width}x{item.height}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-1 text-sm font-semibold text-foreground">
                        {item.title}
                      </h3>
                      <StatusPill tone="success">{item.provider}</StatusPill>
                    </div>
                    <p className="text-xs text-muted-foreground">Kreator: {item.creatorName}</p>
                    <p className="text-[11px] text-muted-foreground">{item.licenseLabel}</p>
                    <div className="mt-auto flex items-center gap-2 pt-2">
                      {canCreate ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={importingId === item.externalId}
                          onClick={() => importMutation.mutate(item)}
                          className="min-h-10 flex-1 gap-1.5 font-semibold"
                        >
                          {importingId === item.externalId ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                              Mengimpor...
                            </>
                          ) : (
                            <>
                              <Download className="size-3.5" aria-hidden="true" />
                              Simpan ke Pustaka
                            </>
                          )}
                        </Button>
                      ) : null}
                      {safeExternalHref(item.pageUrl) ? (
                        <Button asChild variant="outline" size="icon" className="min-h-10 min-w-10">
                          <a
                            href={safeExternalHref(item.pageUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Buka halaman sumber ${item.title}`}
                          >
                            <ExternalLink className="size-4" aria-hidden="true" />
                          </a>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </SectionCard>
        )}
      </div>
    </Reveal>
  );
}
