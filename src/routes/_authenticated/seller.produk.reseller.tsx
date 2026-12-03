import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, ImageOff, Search, X } from "lucide-react";

import {
  SellerAlertBanner,
  SellerField,
  SellerPageHeader,
  SellerSectionCard,
} from "@/components/seller/seller-ui";
import { CardSkeleton, EmptyState } from "@/components/ebry/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import {
  createResellerProduct,
  getResellerCatalog,
  type ResellerCatalogItem,
} from "@/lib/lhie-reseller.functions";
import { checkResellerPrice, parseIdr, suggestResellerPrice } from "@/lib/reseller-pricing";
import { listProductCategories } from "@/lib/seller.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/seller/produk/reseller")({
  head: () => ({
    meta: [
      { title: "Tambahkan Produk Reseller Otomatis | Ebrystore" },
      {
        name: "description",
        content: "Pilih produk digital dari katalog reseller Ebrystore dan jual di toko Anda.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResellerProductPage,
});

const ribuan = (digits: string) =>
  digits ? new Intl.NumberFormat("id-ID").format(Number(digits)) : "";
const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, 10);

const PRICE_REASON: Record<string, string> = {
  empty: "Isi harga jual.",
  below_cost: "Harga jual tidak boleh di bawah modal.",
  below_minimum: "Harga jual di bawah harga minimum yang ditetapkan admin.",
  too_high: "Harga jual terlalu besar.",
};

const EMPTY_ITEMS: ResellerCatalogItem[] = [];

function ResellerProductPage() {
  const fetchCatalog = useServerFn(getResellerCatalog);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const formRef = useRef<HTMLDivElement>(null);

  const catalogQ = useQuery({
    queryKey: ["reseller-catalog"],
    queryFn: () => fetchCatalog({}),
  });
  const catalog = catalogQ.data?.catalog;
  const items = catalog?.items ?? EMPTY_ITEMS;

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) =>
      [item.name, item.short_description, item.category_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
  }, [items, q]);

  const selected = items.find((item) => item.id === selectedId) ?? null;

  function choose(item: ResellerCatalogItem) {
    setSelectedId(item.id);
    // Di layar sempit form berada di bawah daftar; arahkan fokus ke sana.
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="min-w-0 space-y-6">
      <SellerPageHeader
        title="Tambahkan Produk Reseller Otomatis"
        description="Pilih produk dari katalog Ebrystore, atur tampilan dan harga jual, lalu tayangkan di toko Anda. Kode produk dikirim otomatis ke pembeli."
        backTo="/seller/produk"
        backLabel="Kembali ke daftar produk"
      />

      {catalogQ.isPending ? (
        <CardSkeleton rows={2} />
      ) : catalogQ.data?.error ? (
        <SellerAlertBanner tone="danger" title="Katalog reseller tidak dapat dimuat">
          {catalogQ.data.error}
        </SellerAlertBanner>
      ) : !catalog?.enabled ? (
        <EmptyState
          icon={X}
          title="Toko Anda belum diizinkan menjadi reseller"
          description={
            catalog?.store_active === false
              ? "Fitur ini hanya untuk toko aktif yang dipilih admin Ebrystore."
              : "Hubungi admin Ebrystore bila Anda ingin mengikuti program reseller otomatis."
          }
          action={
            <Button asChild variant="outline" className="min-h-11 rounded-lg">
              <Link to="/seller/produk">Kembali ke produk</Link>
            </Button>
          }
        />
      ) : (
        <>
          <section aria-labelledby="how-reseller-works" className="border-y border-border/80 py-4">
            <h2 id="how-reseller-works" className="text-sm font-semibold text-foreground">
              Dua cara berjualan sebagai reseller
            </h2>
            <ol className="mt-2 grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
              <li>
                <strong className="font-medium text-foreground">
                  1. Jual otomatis di toko Anda (tanpa deposit):
                </strong>{" "}
                tambahkan produk ke toko Anda, pembeli bayar ke Ebrystore, kode terkirim otomatis,
                dan selisih profit masuk ke saldo toko setelah pesanan diterima.
              </li>
              <li>
                <strong className="font-medium text-foreground">
                  2. Beli langsung pakai Saldo Ebrystore (jual manual WA/IG):
                </strong>{" "}
                klik <span className="font-medium text-foreground">Beli langsung</span> untuk
                checkout produk resmi dengan harga modal reseller dan kirim kodenya ke pembeli Anda.
              </li>
            </ol>
          </section>

          {!catalog.supplier_ready ? (
            <SellerAlertBanner tone="warning" title="Pengiriman otomatis sedang dijeda">
              Produk tetap bisa ditambahkan, tetapi pembeli baru bisa checkout setelah pengiriman
              otomatis aktif kembali.
            </SellerAlertBanner>
          ) : null}

          <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
            <section aria-labelledby="reseller-list-heading" className="min-w-0 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 id="reseller-list-heading" className="text-base font-semibold text-foreground">
                  Katalog reseller{" "}
                  <span className="font-normal tabular-nums text-muted-foreground">
                    ({items.length})
                  </span>
                </h2>
                <label className="relative block sm:w-64">
                  <span className="sr-only">Cari produk katalog</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    name="q"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Cari produk..."
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="min-h-11 rounded-lg pl-9"
                  />
                </label>
              </div>

              {visible.length === 0 ? (
                <EmptyState
                  icon={Search}
                  className="border-0"
                  title={items.length === 0 ? "Katalog belum tersedia" : "Produk tidak ditemukan"}
                  description={
                    items.length === 0
                      ? "Admin belum membuka produk untuk reseller. Coba lagi nanti."
                      : "Coba kata kunci lain."
                  }
                />
              ) : (
                <ul className="divide-y divide-border/80 border-y border-border/80">
                  {visible.map((item) => {
                    const cost = parseIdr(item.reseller_cost_idr) ?? 0;
                    const isSelected = item.id === selectedId;
                    const owned = Boolean(item.my_product_id);
                    return (
                      <li key={item.id} className="flex items-center gap-3 py-3">
                        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border/70 bg-surface">
                          {item.thumbnail_url && isRenderableImageUrl(item.thumbnail_url) ? (
                            <img
                              src={optimizedMediaUrl(item.thumbnail_url, 240)}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="size-full object-cover"
                            />
                          ) : (
                            <ImageOff className="size-5 text-muted-foreground" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {item.name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            Modal{" "}
                            <span className="font-medium tabular-nums text-foreground">
                              {formatRupiah(cost)}
                            </span>
                            {item.category_name ? ` · ${item.category_name}` : ""}
                            {item.available
                              ? item.stock !== null
                                ? ` · Stok ${item.stock}`
                                : " · Tersedia"
                              : " · Stok kosong"}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                          {item.platform_product_slug && item.available ? (
                            <Button
                              asChild
                              variant="ghost"
                              className="min-h-10 rounded-lg text-xs text-muted-foreground hover:text-foreground"
                            >
                              <Link
                                to="/checkout/produk/$slug"
                                params={{ slug: item.platform_product_slug }}
                              >
                                Beli langsung
                              </Link>
                            </Button>
                          ) : null}
                          {owned ? (
                            <Button asChild variant="ghost" className="min-h-10 rounded-lg">
                              <Link to="/seller/produk/$id" params={{ id: item.my_product_id! }}>
                                <Check className="size-4" aria-hidden="true" />
                                Sudah di toko
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant={isSelected ? "default" : "outline"}
                              className="min-h-10 rounded-lg"
                              aria-pressed={isSelected}
                              onClick={() => choose(item)}
                            >
                              {isSelected ? "Dipilih" : "Pilih"}
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <div ref={formRef} className="min-w-0 scroll-mt-24 lg:sticky lg:top-24 lg:self-start">
              {selected ? (
                <ResellerProductForm
                  key={selected.id}
                  item={selected}
                  onCancel={() => setSelectedId(null)}
                />
              ) : (
                <div className="border-y border-border/80 py-8 text-center">
                  <p className="text-sm font-medium text-foreground">Belum ada produk dipilih</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Pilih produk dari katalog untuk mengatur harga jual dan melihat estimasi profit.
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ResellerProductForm({
  item,
  onCancel,
}: {
  item: ResellerCatalogItem;
  onCancel: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const create = useServerFn(createResellerProduct);
  const fetchCategories = useServerFn(listProductCategories);

  const cost = parseIdr(item.reseller_cost_idr) ?? 0;
  const minimum = parseIdr(item.min_selling_price_idr);

  const [name, setName] = useState(item.name);
  const [shortDescription, setShortDescription] = useState(item.short_description ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [thumbnailUrl, setThumbnailUrl] = useState(item.thumbnail_url ?? "");
  const [categoryId, setCategoryId] = useState(item.category_id ?? "");
  const [price, setPrice] = useState(String(suggestResellerPrice(cost, minimum)));
  const [publish, setPublish] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<{ price?: boolean; name?: boolean; thumb?: boolean }>({});
  const priceRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);

  const categoriesQ = useQuery({
    queryKey: ["product-categories"],
    queryFn: () => fetchCategories({}),
  });

  const priceNumber = Number(price || 0);
  const check = checkResellerPrice(priceNumber, cost, minimum);
  const thumbOk = thumbnailUrl.trim() === "" || isRenderableImageUrl(thumbnailUrl.trim());
  const priceError =
    (submitted || touched.price) && !check.valid ? PRICE_REASON[check.reason] : undefined;
  const nameError =
    (submitted || touched.name) && name.trim().length < 3
      ? "Nama produk minimal 3 karakter."
      : undefined;
  const thumbError =
    (submitted || touched.thumb) && !thumbOk ? "URL gambar tidak valid." : undefined;

  const mutation = useMutation({
    mutationFn: () =>
      create({
        data: {
          catalogId: item.id,
          name: name.trim(),
          price: priceNumber,
          shortDescription: shortDescription.trim() || undefined,
          description: description.trim() || undefined,
          thumbnailUrl: thumbnailUrl.trim() || undefined,
          categoryId: categoryId || null,
          publish,
        },
      }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.status === "published"
          ? "Produk reseller sudah tayang di toko Anda."
          : "Produk reseller disimpan sebagai draf.",
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-store-products"] }),
        qc.invalidateQueries({ queryKey: ["reseller-catalog"] }),
      ]);
      navigate({ to: "/seller/produk/$id", params: { id: res.product_id } });
    },
    onError: () => toast.error("Produk reseller gagal dibuat."),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!check.valid) {
      priceRef.current?.focus();
      return;
    }
    if (name.trim().length < 3) {
      nameRef.current?.focus();
      return;
    }
    if (!thumbOk) {
      thumbRef.current?.focus();
      return;
    }
    mutation.mutate();
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="reseller-form-heading">
      <SellerSectionCard
        title="Atur produk di toko Anda"
        headingId="reseller-form-heading"
        description={item.name}
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" className="min-h-11 rounded-lg" disabled={mutation.isPending}>
              {mutation.isPending ? "Menyimpan..." : publish ? "Tambahkan ke toko" : "Simpan draf"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 rounded-lg"
              onClick={onCancel}
            >
              Batal
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <SellerField id="rs-price" label="Harga jual (Rp)" required error={priceError}>
              <Input
                ref={priceRef}
                id="rs-price"
                name="price"
                value={ribuan(price)}
                onChange={(e) => setPrice(onlyDigits(e.target.value))}
                onBlur={() => setTouched((prev) => ({ ...prev, price: true }))}
                inputMode="numeric"
                required
                aria-invalid={priceError ? "true" : "false"}
                aria-describedby={
                  priceError ? "rs-price-summary rs-price-error" : "rs-price-summary"
                }
                className="min-h-11 text-base tabular-nums"
              />
            </SellerField>
            <dl
              id="rs-price-summary"
              aria-live="polite"
              className="mt-3 divide-y divide-border/70 border-y border-border/70 text-sm"
            >
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Modal produk</dt>
                <dd className="tabular-nums text-foreground">{formatRupiah(cost)}</dd>
              </div>
              {minimum !== null ? (
                <div className="flex items-center justify-between py-2">
                  <dt className="text-muted-foreground">Harga jual minimum</dt>
                  <dd className="tabular-nums text-foreground">{formatRupiah(minimum)}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between py-2">
                <dt className="font-medium text-foreground">Estimasi profit per penjualan</dt>
                <dd
                  className={cn(
                    "font-semibold tabular-nums",
                    check.profit < 0 ? "text-destructive" : "text-foreground",
                  )}
                >
                  {formatRupiah(check.profit)}
                  {priceNumber > 0 ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      ({check.marginPercent}%)
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              Biaya admin checkout (bila ada) ditambahkan ke tagihan pembeli dan tidak mengurangi
              profit Anda.
            </p>
          </div>

          <SellerField
            id="rs-name"
            label="Nama produk"
            required
            counter={`${name.length}/160`}
            error={nameError}
          >
            <Input
              ref={nameRef}
              id="rs-name"
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
              maxLength={160}
              required
              aria-invalid={nameError ? "true" : "false"}
              aria-describedby={nameError ? "rs-name-error" : undefined}
              className="min-h-11"
            />
          </SellerField>

          <SellerField id="rs-category" label="Kategori">
            <select
              id="rs-category"
              name="category_id"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Tanpa kategori</option>
              {(categoriesQ.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </SellerField>

          <SellerField
            id="rs-short"
            label="Deskripsi singkat"
            counter={`${shortDescription.length}/300`}
          >
            <Input
              id="rs-short"
              name="short_description"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              maxLength={300}
              className="min-h-11"
            />
          </SellerField>

          <SellerField
            id="rs-desc"
            label="Deskripsi lengkap"
            counter={`${description.length}/5000`}
          >
            <Textarea
              id="rs-desc"
              name="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              maxLength={5000}
            />
          </SellerField>

          <SellerField
            id="rs-thumb"
            label="URL gambar"
            hint="Kosongkan untuk memakai gambar bawaan katalog."
            error={thumbError}
          >
            <Input
              ref={thumbRef}
              id="rs-thumb"
              name="thumbnail_url"
              value={thumbnailUrl}
              onChange={(e) => setThumbnailUrl(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, thumb: true }))}
              maxLength={500}
              placeholder="https://..."
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={thumbError ? "true" : "false"}
              aria-describedby={thumbError ? "rs-thumb-hint rs-thumb-error" : "rs-thumb-hint"}
              className="min-h-11"
            />
          </SellerField>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">Setelah disimpan</legend>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name="rs-publish"
                checked={publish}
                onChange={() => setPublish(true)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Langsung tayang di toko
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name="rs-publish"
                checked={!publish}
                onChange={() => setPublish(false)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Simpan sebagai draf
            </label>
          </fieldset>
        </div>
      </SellerSectionCard>
    </form>
  );
}
