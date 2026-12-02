import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Briefcase,
  ChevronRight,
  CreditCard,
  Download,
  FileText,
  LifeBuoy,
  MessageSquareText,
  MessagesSquare,
  PackagePlus,
  PackageSearch,
  RefreshCcw,
  RotateCcw,
  Search,
  Store,
  Wallet,
  X,
} from "lucide-react";

import { PageShell } from "@/components/page-shell";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/bantuan")({
  head: () => ({
    meta: [
      { title: "Pusat Bantuan | Ebrystore" },
      {
        name: "description",
        content:
          "Panduan membeli produk digital, memesan jasa seller, membayar via QRIS dan Saldo, memantau pesanan, mengunduh file, meminta revisi, refund, serta berjualan di Ebrystore.",
      },
      { property: "og:title", content: "Pusat Bantuan | Ebrystore" },
      {
        property: "og:description",
        content:
          "Panduan lengkap untuk pembeli dan seller di Ebrystore, dari memilih produk hingga pesanan selesai.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Bantuan,
});

type Audience = "buyer" | "seller";

type Topic = {
  id: string;
  audience: Audience;
  icon: typeof FileText;
  cardTitle: string;
  title: string;
  summary: string;
  keywords: string;
  body: ReactNode;
};

const BUYER_TOPICS: Topic[] = [
  {
    id: "beli-produk",
    audience: "buyer",
    icon: PackageSearch,
    cardTitle: "Beli produk digital",
    title: "Cara membeli produk digital",
    summary: "Dari memilih produk sampai akses unduhan atau kode terbit.",
    keywords: "produk digital beli checkout unduh file ebook template akun kode",
    body: (
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Buka{" "}
          <Link to="/produk" className="font-medium text-primary hover:underline">
            Produk digital
          </Link>{" "}
          lalu pilih produk dan variasi yang sesuai kebutuhan.
        </li>
        <li>
          Klik Beli sekarang, atau simpan ke keranjang bila ingin membandingkan beberapa produk.
        </li>
        <li>Lakukan pembayaran lewat QRIS instan, Saldo Ebrystore, atau transfer yang tersedia.</li>
        <li>
          Setelah pembayaran terverifikasi, akses unduhan atau kode/akun terbit otomatis di menu{" "}
          <Link to="/dashboard/produk-saya" className="font-medium text-primary hover:underline">
            Produk saya
          </Link>
          .
        </li>
      </ol>
    ),
  },
  {
    id: "pesan-layanan",
    audience: "buyer",
    icon: Briefcase,
    cardTitle: "Pesan jasa seller",
    title: "Cara memesan jasa seller",
    summary: "Bandingkan durasi, revisi, chat seller, lalu pesan dengan escrow.",
    keywords: "layanan jasa seller paket brief revisi escrow dana ditahan",
    body: (
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Buka{" "}
          <Link to="/layanan" className="font-medium text-primary hover:underline">
            Jasa seller
          </Link>{" "}
          dan bandingkan harga, durasi pengerjaan, serta jatah revisi.
        </li>
        <li>
          Gunakan tombol Chat pada kartu atau halaman jasa bila ingin berdiskusi sebelum memesan.
        </li>
        <li>Isi detail kebutuhan pengerjaan selengkap mungkin agar proses berjalan lancar.</li>
        <li>
          Selesaikan pembayaran. Dana ditahan sistem (escrow) sampai hasil pekerjaan dikirim dan
          Anda terima.
        </li>
      </ol>
    ),
  },
  {
    id: "pembayaran",
    audience: "buyer",
    icon: CreditCard,
    cardTitle: "Pembayaran & Saldo",
    title: "Cara pembayaran (QRIS, Saldo, dan transfer)",
    summary: "QRIS terverifikasi otomatis, Saldo Ebrystore, serta transfer manual.",
    keywords: "bayar pembayaran qris saldo topup manual transfer bukti nominal batas waktu",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>QRIS instan:</strong> Pindai kode QR di halaman detail pesanan. Status lunas
          terverifikasi otomatis oleh sistem dalam hitungan detik.
        </li>
        <li>
          <strong>Saldo Ebrystore:</strong> Isi saldo melalui{" "}
          <Link to="/dashboard/saldo" className="font-medium text-primary hover:underline">
            halaman Saldo
          </Link>{" "}
          atau gunakan saldo dari refund untuk membayar penuh maupun mengurangi sisa tagihan.
        </li>
        <li>
          <strong>Transfer manual (bila diaktifkan):</strong> Nominal transfer harus sama persis
          dengan total server, batas waktu 24 jam, dengan unggah bukti maksimal 5 MB (maksimal 3
          kali unggah ulang).
        </li>
      </ul>
    ),
  },
  {
    id: "pantau-order",
    audience: "buyer",
    icon: FileText,
    cardTitle: "Pantau pesanan",
    title: "Cara memantau pesanan",
    summary: "Status pesanan diperbarui otomatis secara real-time di akun Anda.",
    keywords: "pantau status order pesanan tracking progres",
    body: (
      <p>
        Semua pesanan tercatat di{" "}
        <Link
          to="/dashboard/pesanan"
          search={{ filter: "all" }}
          className="font-medium text-primary hover:underline"
        >
          Pesanan saya
        </Link>
        . Status diperbarui saat prosesnya berubah, mulai dari verifikasi pembayaran, pengerjaan,
        pengiriman hasil, hingga penyelesaian.
      </p>
    ),
  },
  {
    id: "unduh",
    audience: "buyer",
    icon: Download,
    cardTitle: "Unduh & akses produk",
    title: "Cara mengunduh file atau menyalin kode produk",
    summary: "Tersimpan rapi di Produk saya lengkap dengan kuota dan masa aktif.",
    keywords: "unduh download kuota masa aktif akses file kode akun",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          Akses produk muncul di{" "}
          <Link to="/dashboard/produk-saya" className="font-medium text-primary hover:underline">
            Produk saya
          </Link>{" "}
          dan halaman detail pesanan segera setelah pembayaran terverifikasi.
        </li>
        <li>
          Untuk produk berkas digital, kuota default adalah 5 kali unduh dengan masa aktif 365 hari
          (mengikuti ketentuan masing-masing produk).
        </li>
        <li>
          Untuk produk kode/voucher atau akun siap pakai, detail akses dapat langsung disalin dari
          halaman pustaka akun Anda.
        </li>
      </ul>
    ),
  },
  {
    id: "teras-klip",
    audience: "buyer",
    icon: MessageSquareText,
    cardTitle: "Teras, Klip & Auto-DM",
    title: "Mengenal Teras, video Klip, dan fitur Auto-DM",
    summary: "Temukan produk dari unggahan kreator dan terima kartu checkout di Chat.",
    keywords: "teras klip reels feed komunitas komentar auto dm chat kreator",
    body: (
      <p>
        Melalui{" "}
        <Link to="/dashboard" className="font-medium text-primary hover:underline">
          Teras
        </Link>
        , Anda dapat membaca utas, menonton video pendek Klip, serta mengetuk kartu produk atau jasa
        yang disematkan langsung oleh kreator. Jika kreator mengaktifkan Auto-DM, membalas kata
        kunci tertentu di kolom komentar akan mengirim kartu produk langsung ke ruang Chat Anda.
      </p>
    ),
  },
  {
    id: "revisi",
    audience: "buyer",
    icon: RotateCcw,
    cardTitle: "Minta revisi",
    title: "Cara meminta revisi jasa",
    summary: "Jatah revisi mengikuti kesepakatan jasa saat checkout.",
    keywords: "revisi perbaikan hasil paket jasa",
    body: (
      <p>
        Ajukan revisi dari halaman detail pesanan saat hasil pengerjaan dikirim. Jumlah revisi
        gratis mengikuti kesepakatan jasa yang dipilih; permintaan di luar lingkup atau batas revisi
        memerlukan kesepakatan tambahan.
      </p>
    ),
  },
  {
    id: "refund",
    audience: "buyer",
    icon: RefreshCcw,
    cardTitle: "Ajukan refund",
    title: "Cara mengajukan refund",
    summary: "Refund penuh maupun parsial ditinjau langsung oleh admin.",
    keywords: "refund pengembalian dana uang batal",
    body: (
      <p>
        Ajukan refund dari halaman detail pesanan dengan menuliskan alasan yang jelas. Refund
        parsial dimungkinkan dengan persetujuan admin. Total refund atas satu pesanan tidak melebihi
        total yang sudah dibayar, dan refund produk digital akan mencabut akses unduhan terkait.
      </p>
    ),
  },
  {
    id: "dukungan",
    audience: "buyer",
    icon: LifeBuoy,
    cardTitle: "Hubungi dukungan",
    title: "Cara menghubungi dukungan",
    summary: "Lewat Chat ke toko resmi atau dari halaman pesanan terkait.",
    keywords: "kontak dukungan bantuan support komplain chat admin",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          Untuk masalah pesanan, buka pesanan terkait di{" "}
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            className="font-medium text-primary hover:underline"
          >
            Pesanan saya
          </Link>{" "}
          agar riwayat kasusnya terlihat langsung oleh tim kami.
        </li>
        <li>
          Untuk pertanyaan umum, tekan tombol Chat di halaman{" "}
          <Link
            to="/toko/$slug"
            params={{ slug: "ebrystore-official" }}
            className="font-medium text-primary hover:underline"
          >
            Ebrystore Official
          </Link>
          . Balasan akan muncul di menu Chat pada dashboard.
        </li>
      </ul>
    ),
  },
];

const SELLER_TOPICS: Topic[] = [
  {
    id: "seller-buka-toko",
    audience: "seller",
    icon: Store,
    cardTitle: "Buka toko seller",
    title: "Cara membuka toko di Ebrystore",
    summary: "Daftar akun, lengkapi profil toko, lalu mulai berjualan.",
    keywords: "seller buka toko jualan daftar verifikasi profil toko",
    body: (
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Daftar atau masuk akun melalui{" "}
          <Link to="/auth" className="font-medium text-primary hover:underline">
            halaman masuk
          </Link>
          .
        </li>
        <li>
          Buka{" "}
          <Link to="/seller" className="font-medium text-primary hover:underline">
            Dashboard Seller
          </Link>{" "}
          untuk melengkapi nama, slug, dan deskripsi toko Anda.
        </li>
        <li>
          Setelah toko aktif, halaman toko Anda dapat dikunjungi pembeli lengkap dengan daftar
          produk digital dan jasa yang tersedia.
        </li>
      </ol>
    ),
  },
  {
    id: "seller-publikasi",
    audience: "seller",
    icon: PackagePlus,
    cardTitle: "Tayangkan produk & jasa",
    title: "Cara menayangkan produk dan jasa",
    summary: "Tulis detail jelas; setiap jasa ditinjau admin sebelum tayang.",
    keywords: "seller upload produk digital jasa moderasi review admin harga variasi",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          Untuk produk digital, unggah berkas atau stok kode/akun lalu tentukan harga serta variasi
          bila diperlukan.
        </li>
        <li>
          Untuk jasa seller, lengkapi ruang lingkup, pengecualian, durasi pengerjaan, dan batas
          revisi agar ekspektasi pembeli jelas sejak awal.
        </li>
        <li>Setiap jasa seller ditinjau admin terlebih dahulu sebelum tayang di katalog publik.</li>
      </ul>
    ),
  },
  {
    id: "seller-chat-pesanan",
    audience: "seller",
    icon: MessagesSquare,
    cardTitle: "Chat, Auto-DM & pesanan",
    title: "Menangani chat pembeli, Auto-DM, dan pesanan masuk",
    summary: "Diskusikan kebutuhan di Chat, sematkan produk di Teras, dan kirim hasil.",
    keywords: "seller chat pembeli pesanan order kirim hasil revisi auto dm teras",
    body: (
      <p>
        Pembeli dapat menghubungi toko Anda melalui tombol Chat sebelum memesan, atau menerima kartu
        katalog otomatis dari fitur Auto-DM pada unggahan Teras Anda. Saat pesanan masuk, pantau
        statusnya di dashboard seller, kirim hasil pekerjaan sesuai durasi yang disepakati, dan
        tanggapi permintaan revisi dalam batas kesepakatan jasa.
      </p>
    ),
  },
  {
    id: "seller-saldo",
    audience: "seller",
    icon: Wallet,
    cardTitle: "Saldo & pencairan",
    title: "Saldo toko dan pencairan pendapatan",
    summary: "Pendapatan dilepas ke saldo toko setelah pembeli menerima hasil.",
    keywords: "seller saldo pendapatan withdraw pencairan rekening dana ditahan escrow",
    body: (
      <p>
        Dana pembayaran pembeli ditahan sistem selama pengerjaan berlangsung. Pendapatan baru
        dilepas ke saldo toko setelah pembeli mengonfirmasi penerimaan atau transaksi dinyatakan
        selesai, kemudian dapat dipantau dan ditarik melalui menu Saldo &amp; Penarikan di dashboard
        seller.
      </p>
    ),
  },
];

const ALL_TOPICS = [...BUYER_TOPICS, ...SELLER_TOPICS];

const AUDIENCE_TABS: Array<{ id: Audience; label: string; count: number }> = [
  { id: "buyer", label: "Pembeli", count: BUYER_TOPICS.length },
  { id: "seller", label: "Seller", count: SELLER_TOPICS.length },
];

function Bantuan() {
  const [audience, setAudience] = useState<Audience>("buyer");
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const trimmedQuery = query.trim().toLowerCase();
  const activeAudienceTopics = audience === "buyer" ? BUYER_TOPICS : SELLER_TOPICS;

  const results = useMemo(() => {
    if (!trimmedQuery) return activeAudienceTopics;
    return ALL_TOPICS.filter((t) =>
      `${t.cardTitle} ${t.title} ${t.summary} ${t.keywords}`.toLowerCase().includes(trimmedQuery),
    );
  }, [trimmedQuery, activeAudienceTopics]);

  const allExpanded = results.length > 0 && results.every((t) => openIds.has(t.id));

  function openTopic(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  function toggleAll() {
    if (allExpanded) {
      setOpenIds(new Set());
    } else {
      setOpenIds(new Set(results.map((t) => t.id)));
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % AUDIENCE_TABS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + AUDIENCE_TABS.length) % AUDIENCE_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = AUDIENCE_TABS.length - 1;
    else return;

    event.preventDefault();
    const nextTab = AUDIENCE_TABS[nextIndex];
    setAudience(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
  }

  return (
    <PageShell>
      <div className="min-h-[60vh] bg-background">
        <div className="mx-auto w-full max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-9 lg:px-8">
          <ScrollRevealSection>
            <nav
              aria-label="Breadcrumb"
              className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm"
            >
              <Link
                to="/"
                className="inline-flex min-h-11 items-center rounded-md transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Beranda
              </Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="text-foreground">
                Pusat bantuan
              </span>
            </nav>

            <div className="max-w-2xl">
              <ScrollLineMask>
                <h1 className="font-display text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.06]">
                  Ada yang bisa kami bantu?
                </h1>
              </ScrollLineMask>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
                Panduan singkat untuk pembeli dan seller di Ebrystore, dari memilih produk hingga
                pesanan selesai.
              </p>

              <div role="search" className="relative mt-6 max-w-xl">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari topik: QRIS, saldo, refund, unduh, buka toko..."
                  aria-label="Cari topik bantuan"
                  className="h-12 rounded-xl border-border/90 bg-card/60 pl-10 pr-11 text-sm shadow-none focus-visible:bg-background"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Hapus pencarian bantuan"
                    className="absolute right-0.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            <ScrollHairline className="mt-8" />
          </ScrollRevealSection>

          <div className="pt-6">
            {trimmedQuery === "" ? (
              <div className="mb-8 border-b border-border/80">
                <div
                  role="tablist"
                  aria-label="Kategori panduan"
                  className="flex items-center gap-6"
                >
                  {AUDIENCE_TABS.map((tab, index) => {
                    const selected = audience === tab.id;
                    return (
                      <button
                        key={tab.id}
                        ref={(el) => {
                          tabRefs.current[index] = el;
                        }}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setAudience(tab.id)}
                        onKeyDown={(e) => handleTabKeyDown(e, index)}
                        className={cn(
                          "ebry-saas-tab inline-flex min-h-11 items-center gap-2 pb-2.5 pt-1 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selected
                            ? "text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{tab.label}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Pintasan topik unboxed dalam grid garis tipis */}
            {trimmedQuery === "" ? (
              <section aria-labelledby="pintasan-topik-heading" className="mb-10">
                <h2 id="pintasan-topik-heading" className="sr-only">
                  Pintasan topik {audience === "buyer" ? "pembeli" : "seller"}
                </h2>
                <div className="grid grid-cols-1 divide-y divide-border/70 border-y border-border/80 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
                  {activeAudienceTopics.map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => openTopic(topic.id)}
                      className="group flex min-h-11 min-w-0 items-start gap-3 py-4 text-left transition-colors hover:bg-surface/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:border-b sm:border-border/70 sm:px-4"
                    >
                      <topic.icon
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                          {topic.cardTitle}
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                          {topic.summary}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Daftar topik menggunakan native <details>/<summary> non-eksklusif (modern-web-guidance: accordion) */}
            <section aria-labelledby="topik-bantuan-heading">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-3">
                  <h2
                    id="topik-bantuan-heading"
                    className="font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                  >
                    {trimmedQuery
                      ? `Hasil pencarian untuk "${query.trim()}"`
                      : audience === "buyer"
                        ? "Panduan pembeli"
                        : "Panduan seller"}
                  </h2>
                  <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
                    {results.length} topik
                  </p>
                </div>

                {results.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={allExpanded}
                    onClick={toggleAll}
                    className="inline-flex min-h-11 items-center rounded-md px-2 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {allExpanded ? "Tutup semua" : "Buka semua"}
                  </button>
                ) : null}
              </div>

              {results.length === 0 ? (
                <div className="border-y border-dashed border-border py-12 text-center">
                  <p className="text-base font-semibold text-foreground">Topik tidak ditemukan</p>
                  <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                    Coba kata kunci lain seperti &ldquo;QRIS&rdquo;, &ldquo;revisi&rdquo;,
                    &ldquo;unduh&rdquo;, atau &ldquo;buka toko&rdquo;.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-4 min-h-11 rounded-control"
                    onClick={() => setQuery("")}
                  >
                    Tampilkan semua topik
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-border/80 border-y border-border/80">
                  {results.map((topic) => {
                    const isOpen = openIds.has(topic.id);
                    return (
                      <details
                        key={topic.id}
                        id={topic.id}
                        open={isOpen}
                        onToggle={(event) => {
                          const nextOpen = event.currentTarget.open;
                          setOpenIds((prev) => {
                            const next = new Set(prev);
                            if (nextOpen) next.add(topic.id);
                            else next.delete(topic.id);
                            return next;
                          });
                        }}
                        className="ebry-faq-details min-w-0 scroll-mt-24"
                      >
                        <summary className="flex min-h-14 w-full cursor-pointer items-start gap-3 py-4 text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <ChevronRight
                            className="ebry-faq-chevron mt-1 size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="break-words text-sm font-semibold text-foreground sm:text-base">
                                {topic.title}
                              </span>
                              {trimmedQuery ? (
                                <span className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                  {topic.audience === "buyer" ? "Pembeli" : "Seller"}
                                </span>
                              ) : null}
                            </span>
                            <span className="mt-0.5 block break-words text-xs font-normal text-muted-foreground">
                              {topic.summary}
                            </span>
                          </span>
                        </summary>
                        <div className="pb-5 pl-7 text-sm leading-relaxed text-muted-foreground">
                          {topic.body}
                        </div>
                      </details>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Footer tindakan bantuan unboxed */}
            <div className="mt-14 grid gap-8 border-t border-border/80 pt-10 sm:grid-cols-2 sm:gap-12">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
                  Masih butuh bantuan?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Buka pesanan terkait di akun Anda supaya tim kami bisa melihat riwayat kasusnya
                  secara lengkap.
                </p>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <Button
                    asChild
                    className="min-h-11 max-w-full whitespace-normal rounded-control text-center font-semibold"
                  >
                    <Link to="/dashboard/pesanan" search={{ filter: "all" }}>
                      Buka pesanan saya
                      <ArrowRight className="ml-1.5 size-4 shrink-0" aria-hidden="true" />
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="min-h-11 max-w-full whitespace-normal rounded-control text-center"
                  >
                    <Link to="/toko/$slug" params={{ slug: "ebrystore-official" }}>
                      Chat toko resmi
                    </Link>
                  </Button>
                </div>
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
                  Ketentuan lengkap
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Detail aturan layanan, privasi, dan pengembalian dana tersedia di halaman
                  kebijakan Ebrystore.
                </p>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <Button
                    asChild
                    variant="outline"
                    className="min-h-11 max-w-full whitespace-normal rounded-control text-center"
                  >
                    <Link to="/syarat-ketentuan">Syarat &amp; ketentuan</Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="min-h-11 max-w-full whitespace-normal rounded-control text-center"
                  >
                    <Link to="/kebijakan-refund">Kebijakan refund</Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
