import { useId, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw, Search } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import {
  AiStateBanner,
  AiStatusBadge,
  AiTableRegion,
} from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import {
  getAiControlPlaneOverview,
  searchAiKnowledgePreview,
  syncAiKnowledgeBase,
} from "@/lib/ai-system.functions";

export const Route = createFileRoute("/as/ai/knowledge")({
  component: AiKnowledgePage,
});

function AiKnowledgePage() {
  const queryClient = useQueryClient();
  const canSync = useCan("ai.knowledge.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const runSync = useServerFn(syncAiKnowledgeBase);
  const runSearch = useServerFn(searchAiKnowledgePreview);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<
    Array<{
      chunk_id: string;
      source_type: string;
      visibility_scope: string;
      taint_level: string;
      title: string;
      canonical_path: string;
      chunk_text: string;
      score: number;
    }>
  >([]);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const searchInputId = useId();
  const tableCaptionId = useId();

  const syncMut = useMutation({
    mutationFn: () => runSync({}),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Sinkronisasi selesai: ${res.syncedDocs} dokumen dan ${res.syncedChunks} chunk aktif.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => toast.error("Sinkronisasi basis pengetahuan gagal."),
  });

  const searchMut = useMutation({
    mutationFn: (q: string) => runSearch({ data: { query: q, limit: 10 } }),
    onSuccess: (res) => {
      setSearchedOnce(true);
      if (!res.ok) {
        toast.error(res.error);
        setHits([]);
        return;
      }
      setHits(res.hits);
    },
    onError: () => toast.error("Uji pencarian RAG gagal dijalankan."),
  });

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat statistik korpus RAG"
        detail="Menghitung dokumen dan potongan teks terindeks dual-FTS (Indonesian + Simple) serta trigram."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Basis pengetahuan gagal dimuat"
        detail="Periksa izin akun lalu coba muat ulang."
      />
    );
  }

  const { knowledgeStats } = overviewQ.data;

  function handleSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const clean = query.trim();
    if (clean.length < 2) {
      toast.error("Masukkan minimal 2 karakter kata kunci pencarian.");
      return;
    }
    searchMut.mutate(clean);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Basis Pengetahuan RAG (Hybrid FTS + Trigram)</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Mengindeks artikel publik, produk digital disetujui, dan jasa marketplace tanpa biaya embedding (Rp0) dan tanpa kolom privat.
          </p>
        </div>
        {canSync ? (
          <Button
            type="button"
            disabled={syncMut.isPending}
            onClick={() => syncMut.mutate()}
            className="min-h-11 gap-2"
          >
            {syncMut.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-4" aria-hidden="true" />
            )}
            Sinkronkan Korpus Publik
          </Button>
        ) : null}
      </div>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-xs text-muted-foreground">Dokumen Publik Aktif</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{knowledgeStats.activeDocuments}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Bersumber dari tabel articles, digital_products, dan marketplace_services terpublikasi.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-xs text-muted-foreground">Total Potongan Teks (Chunks) Terindeks</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{knowledgeStats.activeChunks}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Indeks GIN dual-dictionary (indonesian + simple) + pg_trgm toleran salah ketik.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <search>
          <form method="GET" onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <label htmlFor={searchInputId} className="text-sm font-medium">
                Uji Pencarian Hybrid RAG (`public.ai_search_knowledge`)
              </label>
              <input
                id={searchInputId}
                name="q"
                type="search"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Contoh: rekber, canva pro, cara topup saldo, netflx"
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
            <Button type="submit" disabled={searchMut.isPending} className="min-h-11 gap-2">
              {searchMut.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="size-4" aria-hidden="true" />
              )}
              Cari Chunk
            </Button>
          </form>
        </search>

        <div className="mt-5">
          {!searchedOnce ? (
            <AiStateBanner
              tone="empty"
              title="Belum ada kueri uji dijalankan"
              detail="Ketik kata kunci di atas untuk melihat skor ranking FTS + pg_trgm dan label taint dokumen yang masuk ke konteks AI."
            />
          ) : hits.length === 0 ? (
            <AiStateBanner
              tone="empty"
              title="Tidak ada potongan pengetahuan yang cocok"
              detail="Jalankan tombol Sinkronkan Korpus Publik bila korpus masih kosong, atau coba kata kunci lain."
            />
          ) : (
            <AiTableRegion captionId={tableCaptionId} caption="Hasil pencarian hybrid basis pengetahuan AI">
              <thead className="sticky top-0 z-10 bg-muted text-xs font-semibold text-muted-foreground">
                <tr>
                  <th scope="col" className="border-b border-border px-3.5 py-2.5">Judul &amp; Path</th>
                  <th scope="col" className="border-b border-border px-3.5 py-2.5">Sumber / Taint</th>
                  <th scope="col" className="border-b border-border px-3.5 py-2.5">Skor</th>
                  <th scope="col" className="border-b border-border px-3.5 py-2.5">Cuplikan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {hits.map((hit) => (
                  <tr key={hit.chunk_id} className="align-top">
                    <th scope="row" className="px-3.5 py-3 font-medium text-foreground">
                      <div>{hit.title}</div>
                      <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                        {hit.canonical_path}
                      </div>
                    </th>
                    <td className="px-3.5 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-xs">{hit.source_type}</span>
                        <AiStatusBadge
                          tone={hit.taint_level === "trusted_curated" ? "ok" : "warn"}
                          label={hit.taint_level}
                        />
                      </div>
                    </td>
                    <td className="px-3.5 py-3 font-mono text-xs tabular-nums">
                      {Number(hit.score).toFixed(3)}
                    </td>
                    <td className="max-w-md px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                      {hit.chunk_text.slice(0, 220)}
                      {hit.chunk_text.length > 220 ? "..." : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </AiTableRegion>
          )}
        </div>
      </section>
    </div>
  );
}
