import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowLeft,
  BadgeCheck,
  Download,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Store,
  Zap,
} from "@/components/icons/lucide-compat";

import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { StickyActionBar } from "@/components/ebry/cards";
import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { CreditUseOption } from "@/components/checkout/credit-use-option";
import { removeFromCart } from "@/lib/cart-store";
import { applyCreditToOrder, createDigitalOrder, getProductDetail } from "@/lib/orders.functions";
import { getMyResellerDirectPrice } from "@/lib/lhie-reseller.functions";
import { parseIdr } from "@/lib/reseller-pricing";
import { effectivePrice, formatRupiah } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/checkout/produk/$slug")({
  head: () => ({
    meta: [
      { title: "Checkout Produk Digital | Ebrystore" },
      {
        name: "description",
        content: "Konfirmasi pesanan produk digital Ebrystore sebelum melakukan pembayaran.",
      },
      { property: "og:title", content: "Checkout Produk Digital | Ebrystore" },
      {
        property: "og:description",
        content: "Ringkasan pesanan dan instruksi pembayaran Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  // Hanya uuid yang diteruskan; nilai lain dibuang. Harga variasi tetap dari server.
  validateSearch: (search: Record<string, unknown>): { variant?: string } => {
    const raw = typeof search.variant === "string" ? search.variant : "";
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)
      ? { variant: raw }
      : {};
  },
  component: CheckoutProduk,
});

function CheckoutProduk() {
  const { slug } = Route.useParams();
  const { variant: variantParam } = Route.useSearch();
  const navigate = useNavigate();
  const fetchDetail = useServerFn(getProductDetail);
  const fetchResellerDirectPrice = useServerFn(getMyResellerDirectPrice);
  const submitOrder = useServerFn(createDigitalOrder);
  const applyCredit = useServerFn(applyCreditToOrder);

  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [useCredit, setUseCredit] = useState(false);
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);

  const { data, isPending, error } = useQuery({
    queryKey: ["product-detail", slug],
    queryFn: () => fetchDetail({ data: { slug } }),
  });

  const loadedProduct = data?.product;
  const loadedVariants = loadedProduct?.variants ?? [];
  const resellerDirectQ = useQuery({
    queryKey: ["reseller-direct-price", loadedProduct?.id ?? ""],
    queryFn: () => fetchResellerDirectPrice({ data: { productId: loadedProduct!.id } }),
    enabled: Boolean(
      loadedProduct?.id &&
      typeof loadedProduct.supplierAvailable === "boolean" &&
      loadedVariants.length === 0,
    ),
    staleTime: 30_000,
  });

  if (isPending) {
    return (
      <Shell>
        <AdminLoading label="Memuat produk..." />
      </Shell>
    );
  }
  if (error || !data?.product) {
    return (
      <Shell>
        <AdminError message="Produk tidak tersedia untuk dipesan." />
        <Button asChild variant="outline" className="mt-4">
          <Link to="/produk">Kembali ke katalog</Link>
        </Button>
      </Shell>
    );
  }

  const p = data.product;
  const uniqueStock = (p as { delivery_mode?: string }).delivery_mode === "unique";
  const codeDelivery = (p as { delivery_mode?: string }).delivery_mode === "code";
  const stock = Number((p as { available_stock?: number }).available_stock ?? 0);
  const supplier = typeof p.supplierAvailable === "boolean";
  const soldOut = supplier ? !p.supplierAvailable : (uniqueStock || codeDelivery) && stock < 1;
  const maxQty = uniqueStock || codeDelivery ? 1 : 10;
  const downloadLimit = p.download_limit ?? 5;
  const validityDays = p.validity_days ?? 365;
  const store = (p as any).stores as { name: string; slug: string; is_platform: boolean } | null;
  // Produk bervariasi wajib memilih satu; tanpa param valid jatuh ke variasi pertama
  // (ditampilkan jelas di item pesanan, dan bisa diubah dari halaman produk).
  const variants = p.variants ?? [];
  const variant = variants.find((v) => v.id === variantParam) ?? variants[0] ?? null;
  const basePrice = Number(variant ? variant.price : p.price);
  const baseDiscount = variant ? variant.discount_price : p.discount_price;
  const retailUnit = effectivePrice(basePrice, baseDiscount === null ? null : Number(baseDiscount));
  const resellerDirectUnit = !variant
    ? parseIdr(resellerDirectQ.data?.pricing?.reseller_price)
    : null;
  const hasResellerDirectPrice =
    resellerDirectUnit !== null && resellerDirectUnit > 0 && resellerDirectUnit < retailUnit;
  const unit = hasResellerDirectPrice ? resellerDirectUnit : retailUnit;
  const subtotal = unit * quantity;
  const strikeUnit = hasResellerDirectPrice ? retailUnit : basePrice;
  const hasDiscount = unit < strikeUnit;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);

    // Analitik: pembeli mulai checkout. Dikirim sebelum order dibuat supaya
    // langkah funnel tercatat walau pembuatan order gagal.
    void import("@/lib/analytics-track").then(({ trackEvent }) =>
      trackEvent("checkout_start", `/checkout/produk/${slug}`),
    );
    const result = await submitOrder({
      data: {
        productId: p.id,
        variantId: variant?.id,
        quantity,
        idempotencyKey,
        note: note.trim() || undefined,
      },
    });

    if (!result.ok) {
      setSubmitting(false);
      toast.error(result.error);
      return;
    }

    removeFromCart(p.id, variant?.id ?? null);

    // Saldo diterapkan setelah order terbentuk. Bila gagal, pesanan tetap ada
    // dan pembeli bisa memakai saldo dari halaman pesanan.
    if (useCredit) {
      const applied = await applyCredit({ data: { orderId: result.order_id } });
      if (!applied.ok) {
        toast.warning(
          `Pesanan ${result.order_number} dibuat, tetapi saldo belum terpakai: ${applied.error} Buka halaman pesanan untuk memakai saldo.`,
        );
      }
    }

    setSubmitting(false);
    // Tanpa toast sukses redundan: halaman langsung pindah ke detail pesanan,
    // dan bila lunas dengan saldo kartu notifikasi `order.paid` dari server sudah muncul.
    navigate({ to: "/dashboard/pesanan/$id", params: { id: result.order_id } });
  }

  return (
    <Shell>
      <Link
        to="/produk/$slug"
        params={{ slug }}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Kembali ke detail produk
      </Link>

      {/* Header unboxed arsitektural (tanpa blur orb, tanpa eyebrow pill, tanpa outer card) */}
      <header className="mt-2 flex flex-col gap-4 border-b border-border/80 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Checkout produk digital
          </h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Harga dan ketersediaan dihitung ulang di server saat pesanan dibuat, tanpa biaya
            tersembunyi.
          </p>
        </div>
        <ol
          aria-label="Tahapan checkout"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-medium"
        >
          <StepItem index={1} label="Konfirmasi" active />
          <span className="h-px w-4 bg-border" aria-hidden="true" />
          <StepItem index={2} label="Pembayaran" />
          <span className="h-px w-4 bg-border" aria-hidden="true" />
          <StepItem index={3} label={supplier ? "Akses produk" : "Unduh file"} />
        </ol>
      </header>

      <form
        onSubmit={handleSubmit}
        className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
      >
        <div className="min-w-0 space-y-8">
          {/* Item pesanan */}
          <section className="border-b border-border/80 pb-8">
            <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Item pesanan
            </h2>
            <div className="mt-4 flex gap-4">
              {p.thumbnail_url ? (
                <img
                  src={p.thumbnail_url}
                  alt=""
                  className="size-24 shrink-0 rounded-xl border border-border/80 bg-surface object-cover"
                />
              ) : (
                <div
                  className="flex size-24 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-surface"
                  aria-hidden="true"
                >
                  <Download className="size-7 text-muted-foreground" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-semibold leading-snug text-foreground">
                  {p.name}
                </h3>
                {variant ? (
                  <p className="mt-1 text-sm">
                    <span className="text-muted-foreground">Variasi: </span>
                    <span className="font-medium text-foreground">{variant.name}</span>
                    {variants.length > 1 ? (
                      <Link
                        to="/produk/$slug"
                        params={{ slug }}
                        className="ml-2 text-xs font-semibold text-primary underline-offset-4 hover:underline"
                      >
                        Ubah
                      </Link>
                    ) : null}
                  </p>
                ) : null}
                {p.short_description ? (
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                    {p.short_description}
                  </p>
                ) : null}
                {store ? (
                  <Link
                    to="/toko/$slug"
                    params={{ slug: store.slug }}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary"
                  >
                    <Store className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate font-medium">{store.name}</span>
                    {store.is_platform ? (
                      <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px]">
                        <ShieldCheck className="size-3" aria-hidden="true" />
                        Official
                      </Badge>
                    ) : null}
                  </Link>
                ) : null}
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums text-foreground">
                    {formatRupiah(unit)}
                  </span>
                  {hasDiscount ? (
                    <span className="text-sm tabular-nums text-muted-foreground line-through">
                      {formatRupiah(strikeUnit)}
                    </span>
                  ) : null}
                  {hasResellerDirectPrice ? (
                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                      Harga reseller
                    </Badge>
                  ) : null}
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <Zap className="size-3" aria-hidden="true" />
                    {supplier ? "Diproses setelah pembayaran" : "Akses instan"}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-5">
              <div>
                <Label htmlFor="qty" className="text-sm font-semibold text-foreground">
                  Jumlah lisensi
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {supplier
                    ? soldOut
                      ? "Produk ini belum bisa dipesan. Coba lagi nanti."
                      : "Satu unit per pesanan. Produk diproses setelah pembayaran terverifikasi."
                    : uniqueStock
                      ? soldOut
                        ? "Stok berkas habis untuk saat ini."
                        : `Produk stok unik: 1 berkas khusus per pesanan. Sisa stok ${stock}.`
                      : codeDelivery
                        ? soldOut
                          ? "Stok habis untuk saat ini."
                          : (p as { code_kind?: string }).code_kind === "account"
                            ? `Akun siap pakai: 1 akun per pesanan. Sisa stok ${stock}.`
                            : `Kode/voucher unik: 1 per pesanan. Sisa stok ${stock}.`
                        : "Maksimal 10 lisensi per pesanan."}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-border/90 bg-background p-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Kurangi jumlah"
                  disabled={quantity <= 1 || uniqueStock || codeDelivery}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                >
                  <Minus className="size-4" aria-hidden="true" />
                </Button>
                <output id="qty" className="w-10 text-center text-sm font-semibold tabular-nums">
                  {quantity}
                </output>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Tambah jumlah"
                  disabled={quantity >= maxQty}
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </section>

          {/* Catatan opsional */}
          <section className="border-b border-border/80 pb-8">
            <Label
              htmlFor="note"
              className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            >
              Catatan untuk penjual (opsional)
            </Label>
            <Textarea
              id="note"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: kirim versi terbaru"
              className="mt-3 min-h-24 resize-y border-border/90 bg-background"
            />
            <p className="mt-2 text-right text-xs tabular-nums text-muted-foreground">
              {note.length}/500
            </p>
          </section>

          {/* Strip jaminan unboxed */}
          <ul className="grid gap-6 sm:grid-cols-3">
            <Assurance
              icon={ShieldCheck}
              title="Pembayaran terverifikasi"
              desc="Mendukung QRIS instan, transfer, dan saldo Ebrystore."
            />
            {supplier ? (
              <Assurance
                icon={Download}
                title="Akses dari detail pesanan"
                desc="Buka produk setelah hasil siap."
              />
            ) : codeDelivery ? (
              <Assurance
                icon={Download}
                title="Kode & akun tercatat"
                desc="Langsung tampil di menu Produk saya setelah bayar."
              />
            ) : (
              <Assurance
                icon={Download}
                title={`${downloadLimit}x kuota unduhan`}
                desc={`Berlaku ${validityDays} hari sejak aktif.`}
              />
            )}
            <Assurance
              icon={BadgeCheck}
              title="Harga final server"
              desc="Dihitung ulang otomatis di sisi server."
            />
          </ul>
        </div>

        {/* Ringkasan pesanan sticky rail */}
        <aside className="min-w-0">
          <div className="border-t border-border/80 pt-6 lg:sticky lg:top-24 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
            <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
              Ringkasan pesanan
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              {hasResellerDirectPrice ? (
                <>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Harga retail x {quantity}</dt>
                    <dd className="tabular-nums text-muted-foreground line-through">
                      {formatRupiah(retailUnit * quantity)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Potongan khusus reseller</dt>
                    <dd className="font-medium tabular-nums text-primary">
                      -{formatRupiah((retailUnit - unit) * quantity)}
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Harga satuan x {quantity}</dt>
                  <dd className="tabular-nums text-foreground">{formatRupiah(subtotal)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Biaya admin</dt>
                <dd className="text-muted-foreground">Dihitung server</dd>
              </div>
            </dl>
            <div className="mt-5 flex items-baseline justify-between gap-4 border-t border-border/80 pt-4">
              <span className="text-sm font-medium text-foreground">Perkiraan total</span>
              <span className="font-display text-2xl font-bold tabular-nums text-foreground">
                {formatRupiah(subtotal)}
              </span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
              Biaya admin (bila ada) ditambahkan oleh server pada saat pesanan dibuat.
            </p>

            <CreditUseOption
              estimatedTotal={subtotal}
              enabled={useCredit}
              onEnabledChange={setUseCredit}
              className="mt-5"
            />

            <Button
              type="submit"
              size="lg"
              className="mt-6 hidden min-h-12 w-full font-semibold lg:inline-flex"
              disabled={submitting || soldOut}
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Memproses...
                </>
              ) : (
                "Buat pesanan"
              )}
            </Button>
            <Button asChild variant="ghost" className="mt-2 hidden min-h-11 w-full lg:inline-flex">
              <Link to="/produk/$slug" params={{ slug }}>
                Batal
              </Link>
            </Button>
          </div>
        </aside>

        <StickyActionBar className="lg:hidden">
          <div className="flex items-center gap-3">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Perkiraan total</p>
              <p className="font-display text-lg font-bold tabular-nums">
                {formatRupiah(subtotal)}
              </p>
            </div>
            <Button
              type="submit"
              size="lg"
              className="ml-auto min-h-11 flex-1 font-semibold"
              disabled={submitting || soldOut}
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Memproses...
                </>
              ) : (
                "Buat pesanan"
              )}
            </Button>
          </div>
        </StickyActionBar>
      </form>
    </Shell>
  );
}

function StepItem({
  index,
  label,
  active = false,
}: {
  index: number;
  label: string;
  active?: boolean;
}) {
  return (
    <li
      aria-current={active ? "step" : undefined}
      className={
        active
          ? "inline-flex items-center gap-1.5 font-semibold text-foreground"
          : "inline-flex items-center gap-1.5 text-muted-foreground"
      }
    >
      <span
        className={
          active
            ? "font-mono text-[11px] font-semibold text-primary"
            : "font-mono text-[11px] text-muted-foreground/75"
        }
      >
        0{index}
      </span>
      <span>{label}</span>
    </li>
  );
}

function Assurance({
  icon: Icon,
  title,
  desc,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  desc: string;
}) {
  return (
    <li className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-tight text-foreground">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>
      </div>
    </li>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</main>
      <SiteFooter />
    </div>
  );
}
