import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, ChevronRight, Link2, Search, X } from "@/components/icons/lucide-compat";

import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSectionScrollspy } from "@/hooks/use-section-scrollspy";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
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

type TopicGroupId =
  "grup-belanja" | "grup-akses" | "grup-kendala" | "grup-mulai-seller" | "grup-transaksi-seller";

type Topic = {
  id: string;
  audience: Audience;
  groupId: TopicGroupId;
  title: string;
  summary: string;
  keywords: string;
  body: ReactNode;
};

type TopicGroup = {
  id: TopicGroupId;
  audience: Audience;
  code: string;
  label: string;
  description: string;
};

const TOPIC_GROUPS: TopicGroup[] = [
  {
    id: "grup-belanja",
    audience: "buyer",
    code: "01",
    label: "Belanja & Pembayaran",
    description: "Memilih produk digital, memesan jasa ber-escrow, dan menyelesaikan tagihan.",
  },
  {
    id: "grup-akses",
    audience: "buyer",
    code: "02",
    label: "Pesanan, Unduhan & Teras",
    description: "Memantau status transaksi, mengakses file atau kode, dan fitur Auto-DM di Teras.",
  },
  {
    id: "grup-kendala",
    audience: "buyer",
    code: "03",
    label: "Revisi, Refund & Dukungan",
    description:
      "Langkah saat hasil jasa perlu diperbaiki, dana perlu dikembalikan, atau butuh bantuan tim.",
  },
  {
    id: "grup-mulai-seller",
    audience: "seller",
    code: "01",
    label: "Membuka Toko & Katalog",
    description: "Menyiapkan profil toko dan menayangkan produk digital maupun jasa.",
  },
  {
    id: "grup-transaksi-seller",
    audience: "seller",
    code: "02",
    label: "Chat, Pesanan & Pencairan",
    description: "Menangani pesanan masuk, pengiriman hasil, dan pelepasan saldo toko.",
  },
];

const BUYER_TOPICS: Topic[] = [
  {
    id: "beli-produk",
    audience: "buyer",
    groupId: "grup-belanja",
    title: "Cara membeli produk digital",
    summary: "Dari memilih variasi produk sampai file unduhan atau kode akses terbit.",
    keywords: "produk digital beli checkout unduh file ebook template akun kode",
    body: (
      <ol className="list-decimal space-y-2.5 pl-5">
        <li>
          Buka{" "}
          <Link to="/produk" className="font-medium text-primary underline underline-offset-4">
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
          <Link
            to="/dashboard/produk-saya"
            className="font-medium text-primary underline underline-offset-4"
          >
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
    groupId: "grup-belanja",
    title: "Cara memesan jasa seller",
    summary: "Bandingkan durasi, jatah revisi, diskusikan di Chat, lalu bayar dengan escrow.",
    keywords: "layanan jasa seller paket brief revisi escrow dana ditahan",
    body: (
      <ol className="list-decimal space-y-2.5 pl-5">
        <li>
          Buka{" "}
          <Link to="/layanan" className="font-medium text-primary underline underline-offset-4">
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
    groupId: "grup-belanja",
    title: "Cara pembayaran (QRIS, Saldo, dan transfer)",
    summary: "QRIS terverifikasi otomatis, Saldo Ebrystore, serta aturan transfer manual.",
    keywords: "bayar pembayaran qris saldo topup manual transfer bukti nominal batas waktu",
    body: (
      <ul className="list-disc space-y-2.5 pl-5">
        <li>
          <strong className="font-semibold text-foreground">QRIS instan:</strong> Pindai kode QR di
          halaman detail pesanan. Status lunas terverifikasi otomatis oleh sistem dalam hitungan
          detik.
        </li>
        <li>
          <strong className="font-semibold text-foreground">Saldo Ebrystore:</strong> Isi saldo
          melalui{" "}
          <Link
            to="/dashboard/saldo"
            className="font-medium text-primary underline underline-offset-4"
          >
            halaman Saldo
          </Link>{" "}
          atau gunakan saldo dari refund untuk membayar penuh maupun mengurangi sisa tagihan.
        </li>
        <li>
          <strong className="font-semibold text-foreground">
            Transfer manual (bila diaktifkan):
          </strong>{" "}
          Nominal transfer harus sama persis dengan total server, batas waktu 24 jam, dengan unggah
          bukti maksimal 5 MB (maksimal 3 kali unggah ulang).
        </li>
      </ul>
    ),
  },
  {
    id: "pantau-order",
    audience: "buyer",
    groupId: "grup-akses",
    title: "Cara memantau status pesanan",
    summary: "Seluruh tahap transaksi diperbarui otomatis di halaman akun Anda.",
    keywords: "pantau status order pesanan tracking progres",
    body: (
      <p>
        Semua pesanan tercatat di{" "}
        <Link
          to="/dashboard/pesanan"
          search={{ filter: "all" }}
          className="font-medium text-primary underline underline-offset-4"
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
    groupId: "grup-akses",
    title: "Cara mengunduh file atau menyalin kode produk",
    summary: "Tersimpan di Produk saya lengkap dengan kuota unduh dan masa aktif.",
    keywords: "unduh download kuota masa aktif akses file kode akun",
    body: (
      <ul className="list-disc space-y-2.5 pl-5">
        <li>
          Akses produk muncul di{" "}
          <Link
            to="/dashboard/produk-saya"
            className="font-medium text-primary underline underline-offset-4"
          >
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
    groupId: "grup-akses",
    title: "Mengenal Teras, Reels, dan fitur Auto-DM",
    summary: "Temukan produk dari kiriman kreator dan terima kartu checkout di ruang Chat.",
    keywords: "teras klip reels feed komunitas komentar auto dm chat kreator",
    body: (
      <p>
        Melalui{" "}
        <Link to="/dashboard" className="font-medium text-primary underline underline-offset-4">
          Teras
        </Link>
        , Anda dapat membaca utas, menonton video pendek Reels, serta mengetuk kartu produk atau
        jasa yang disematkan langsung oleh kreator. Jika kreator mengaktifkan Auto-DM, membalas kata
        kunci tertentu di kolom komentar akan mengirim kartu produk langsung ke ruang Chat Anda.
      </p>
    ),
  },
  {
    id: "revisi",
    audience: "buyer",
    groupId: "grup-kendala",
    title: "Cara meminta revisi jasa",
    summary: "Ajukan revisi dari halaman pesanan sesuai jatah revisi yang disepakati.",
    keywords: "revisi perbaikan hasil paket jasa",
    body: (
      <p>
        Ajukan revisi dari halaman detail pesanan saat hasil pengerjaan dikirim. Jumlah revisi
        gratis mengikuti kesepakatan jasa yang dipilih. Permintaan di luar lingkup atau batas revisi
        memerlukan kesepakatan tambahan bersama seller.
      </p>
    ),
  },
  {
    id: "refund",
    audience: "buyer",
    groupId: "grup-kendala",
    title: "Cara mengajukan refund",
    summary: "Pengajuan refund penuh maupun parsial ditinjau langsung oleh admin.",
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
    groupId: "grup-kendala",
    title: "Cara menghubungi dukungan",
    summary: "Buka halaman pesanan terkait atau kirim pesan ke toko resmi Ebrystore.",
    keywords: "kontak dukungan bantuan support komplain chat admin",
    body: (
      <ul className="list-disc space-y-2.5 pl-5">
        <li>
          Untuk kendala pesanan, buka pesanan terkait di{" "}
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            className="font-medium text-primary underline underline-offset-4"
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
            className="font-medium text-primary underline underline-offset-4"
          >
            Ebrystore Official
          </Link>
          . Balasan akan muncul di menu Chat pada dashboard Anda.
        </li>
      </ul>
    ),
  },
];

const SELLER_TOPICS: Topic[] = [
  {
    id: "seller-buka-toko",
    audience: "seller",
    groupId: "grup-mulai-seller",
    title: "Cara membuka toko di Ebrystore",
    summary: "Daftar akun, lengkapi profil toko, lalu mulai menayangkan katalog.",
    keywords: "seller buka toko jualan daftar verifikasi profil toko",
    body: (
      <ol className="list-decimal space-y-2.5 pl-5">
        <li>
          Daftar atau masuk akun melalui{" "}
          <Link to="/auth" className="font-medium text-primary underline underline-offset-4">
            halaman masuk
          </Link>
          .
        </li>
        <li>
          Buka{" "}
          <Link to="/seller" className="font-medium text-primary underline underline-offset-4">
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
    groupId: "grup-mulai-seller",
    title: "Cara menayangkan produk dan jasa",
    summary: "Lengkapi spesifikasi dengan jelas; setiap jasa ditinjau admin sebelum tayang.",
    keywords: "seller upload produk digital jasa moderasi review admin harga variasi",
    body: (
      <ul className="list-disc space-y-2.5 pl-5">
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
    groupId: "grup-transaksi-seller",
    title: "Menangani chat pembeli, Auto-DM, dan pesanan masuk",
    summary:
      "Diskusikan kebutuhan di Chat, sematkan produk di Teras, lalu kirim hasil tepat waktu.",
    keywords: "seller chat pembeli pesanan order kirim hasil revisi auto dm teras",
    body: (
      <p>
        Pembeli dapat menghubungi toko Anda melalui tombol Chat sebelum memesan, atau menerima kartu
        katalog otomatis dari fitur Auto-DM pada kiriman Teras Anda. Saat pesanan masuk, pantau
        statusnya di dashboard seller, kirim hasil pekerjaan sesuai durasi yang disepakati, dan
        tanggapi permintaan revisi dalam batas kesepakatan jasa.
      </p>
    ),
  },
  {
    id: "seller-saldo",
    audience: "seller",
    groupId: "grup-transaksi-seller",
    title: "Saldo toko dan pencairan pendapatan",
    summary: "Dana dilepas ke saldo toko setelah pembeli menerima hasil atau transaksi selesai.",
    keywords: "seller saldo pendapatan withdraw pencairan rekening dana ditahan escrow tarik",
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

const QUICK_KEYWORDS = ["QRIS", "Unduh", "Escrow", "Revisi", "Refund", "Tarik saldo"] as const;

function Bantuan() {
  const settings = useWebsiteSettings();
  const [audience, setAudience] = useState<Audience>("buyer");
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(["beli-produk"]));
  const [copiedTopicId, setCopiedTopicId] = useState<string | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const trimmedQuery = query.trim().toLowerCase();
  const activeAudienceTopics = audience === "buyer" ? BUYER_TOPICS : SELLER_TOPICS;
  const activeGroups = useMemo(
    () => TOPIC_GROUPS.filter((g) => g.audience === audience),
    [audience],
  );

  const activeGroupIds = useMemo(() => activeGroups.map((g) => g.id), [activeGroups]);
  const activeScrollGroup = useSectionScrollspy(trimmedQuery ? [] : activeGroupIds);

  const results = useMemo(() => {
    if (!trimmedQuery) return activeAudienceTopics;
    return ALL_TOPICS.filter((t) =>
      `${t.title} ${t.summary} ${t.keywords}`.toLowerCase().includes(trimmedQuery),
    );
  }, [trimmedQuery, activeAudienceTopics]);

  const allExpanded = results.length > 0 && results.every((t) => openIds.has(t.id));

  // Sinkronisasi deep-link URL fragment (#pembayaran, #seller-buka-toko, dll.)
  useEffect(() => {
    if (typeof window === "undefined") return;

    function syncFromHash() {
      const hash = window.location.hash.replace(/^#/, "").trim();
      if (!hash) return;
      const target = ALL_TOPICS.find((t) => t.id === hash);
      if (!target) return;
      setQuery("");
      setAudience(target.audience);
      setOpenIds((prev) => {
        const next = new Set(prev);
        next.add(target.id);
        return next;
      });
      requestAnimationFrame(() => {
        document.getElementById(target.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  function openTopic(topic: Topic) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      next.add(topic.id);
      return next;
    });
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${topic.id}`);
    }
    requestAnimationFrame(() => {
      document.getElementById(topic.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function toggleAll() {
    if (allExpanded) {
      setOpenIds(new Set());
    } else {
      setOpenIds(new Set(results.map((t) => t.id)));
    }
  }

  async function copyTopicLink(topicId: string) {
    if (typeof window === "undefined" || !navigator.clipboard) return;
    const url = `${window.location.origin}/bantuan#${topicId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTopicId(topicId);
      window.setTimeout(() => {
        setCopiedTopicId((cur) => (cur === topicId ? null : cur));
      }, 2000);
    } catch {
      // Clipboard bisa dibatasi browser non-secure; lewati tanpa crash.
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

  const supportEmail = settings.site_support_email ? String(settings.site_support_email) : "";
  const supportHours = settings.site_operating_hours ? String(settings.site_operating_hours) : "";

  return (
    <PageShell>
      <div className="min-h-[60dvh] bg-background">
        {/* Band 1: Header arsitektural asimetris dengan pencarian + meja aksi cepat */}
        <header className="border-b border-border/80 bg-surface/65">
          <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-5 sm:px-6 sm:pb-12 sm:pt-8 lg:px-8">
            <nav
              aria-label="Breadcrumb"
              className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm"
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

            <div className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:items-end lg:gap-12">
              <div className="min-w-0">
                <h1 className="font-display text-[clamp(1.85rem,1.25rem+2.4vw,3rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground">
                  Pusat bantuan Ebrystore
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Jawaban praktis soal pembelian produk digital, jasa ber-escrow, pembayaran QRIS
                  dan Saldo, sampai pencairan toko seller.
                </p>

                <div role="search" className="relative mt-6 max-w-xl">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    ref={searchInputRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cari topik: QRIS, saldo, refund, unduh, buka toko..."
                    aria-label="Cari topik bantuan"
                    className="h-12 rounded-control border-border bg-background pl-10 pr-11 text-base shadow-none sm:text-sm"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Hapus pencarian bantuan"
                      className="absolute right-0.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-control text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {/* Kata kunci cepat yang langsung memfilter panduan */}
                <div
                  role="group"
                  aria-label="Kata kunci populer"
                  className="mt-3 flex flex-wrap items-center gap-1.5"
                >
                  <span className="mr-1 text-xs font-medium text-muted-foreground">
                    Sering dicari:
                  </span>
                  {QUICK_KEYWORDS.map((kw) => {
                    const active = trimmedQuery === kw.toLowerCase();
                    return (
                      <button
                        key={kw}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setQuery(active ? "" : kw)}
                        className={cn(
                          "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground/85 hover:border-foreground/35 hover:text-foreground",
                        )}
                      >
                        {kw}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Meja jalur cepat operasional (bukan grid kartu dekoratif) */}
              <aside
                aria-label="Jalur cepat akun"
                className="rounded-xl border border-border bg-card p-5"
              >
                <p className="text-sm font-semibold text-foreground">Perlu cek langsung di akun?</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Sebagian besar kendala transaksi paling cepat ditangani langsung dari halaman
                  terkait.
                </p>

                <ul className="mt-4 divide-y divide-border/75 border-t border-border/75">
                  <li>
                    <Link
                      to="/dashboard/pesanan"
                      search={{ filter: "all" }}
                      className="group flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>Cek status pesanan &amp; pembayaran</span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/dashboard/produk-saya"
                      className="group flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>Unduh file &amp; salin kode produk</span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/toko/$slug"
                      params={{ slug: "ebrystore-official" }}
                      className="group flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>Chat tim Ebrystore Official</span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                </ul>

                {supportHours || supportEmail ? (
                  <div className="mt-3 border-t border-border/75 pt-3 text-xs leading-relaxed text-muted-foreground">
                    {supportHours ? <p>{supportHours}</p> : null}
                    {supportEmail ? (
                      <p className="mt-0.5">
                        Email:{" "}
                        <a
                          href={`mailto:${supportEmail}`}
                          className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                        >
                          {supportEmail}
                        </a>
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </aside>
            </div>
          </div>
        </header>

        {/* Band 2: Ruang referensi utama (Tab audiens + Rail indeks sticky + Daftar panduan) */}
        <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-10 lg:px-8">
          {trimmedQuery === "" ? (
            <div className="mb-8 border-b border-border/80">
              <div
                role="tablist"
                aria-label="Kategori panduan"
                className="flex items-center gap-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {AUDIENCE_TABS.map((tab, index) => {
                  const selected = audience === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`bantuan-tab-${tab.id}`}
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
                        "ebry-saas-tab inline-flex min-h-11 shrink-0 items-center gap-2 pb-2.5 pt-1 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span>{tab.label}</span>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div
            className={cn(
              trimmedQuery === "" && "lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12",
            )}
          >
            {/* Rail indeks kiri desktop (scrollspy aktif + tautan kebijakan) */}
            {trimmedQuery === "" ? (
              <aside className="hidden lg:block">
                <div className="sticky top-24 space-y-8">
                  <nav
                    aria-label="Daftar bagian panduan"
                    data-orientation="vertical"
                    className="ebry-scrollspy-nav space-y-1"
                  >
                    <p className="mb-2.5 text-xs font-semibold text-foreground">Bagian panduan</p>
                    {activeGroups.map((group) => {
                      const isActive = activeScrollGroup === group.id;
                      const groupTopics = activeAudienceTopics.filter(
                        (t) => t.groupId === group.id,
                      );
                      return (
                        <div key={group.id} className="pb-2">
                          <a
                            href={`#${group.id}`}
                            aria-current={isActive ? "true" : undefined}
                            className={cn(
                              "flex items-baseline gap-2 border-l-2 border-transparent py-1.5 pl-3 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              isActive && "target-current",
                            )}
                          >
                            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                              {group.code}
                            </span>
                            <span>{group.label}</span>
                          </a>
                          <ul className="mt-0.5 space-y-0.5 pl-7">
                            {groupTopics.map((topic) => (
                              <li key={topic.id}>
                                <button
                                  type="button"
                                  onClick={() => openTopic(topic)}
                                  className="w-full py-1 text-left text-xs leading-snug text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {topic.title}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </nav>

                  <div className="border-t border-border/80 pt-5">
                    <p className="text-xs font-semibold text-foreground">Dokumen kebijakan</p>
                    <ul className="mt-2.5 space-y-1 text-xs">
                      <li>
                        <Link
                          to="/syarat-ketentuan"
                          className="inline-flex min-h-9 items-center text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Syarat &amp; ketentuan
                        </Link>
                      </li>
                      <li>
                        <Link
                          to="/kebijakan-refund"
                          className="inline-flex min-h-9 items-center text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Kebijakan refund
                        </Link>
                      </li>
                      <li>
                        <Link
                          to="/kebijakan-privasi"
                          className="inline-flex min-h-9 items-center text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Kebijakan privasi
                        </Link>
                      </li>
                    </ul>
                  </div>
                </div>
              </aside>
            ) : null}

            {/* Panel daftar panduan utama */}
            <div
              role={trimmedQuery === "" ? "tabpanel" : undefined}
              aria-labelledby={trimmedQuery === "" ? `bantuan-tab-${audience}` : undefined}
              className="min-w-0"
            >
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-3">
                  <h2
                    id="topik-bantuan-heading"
                    className="font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                  >
                    {trimmedQuery
                      ? `Hasil untuk "${query.trim()}"`
                      : audience === "buyer"
                        ? "Panduan pembeli"
                        : "Panduan seller"}
                  </h2>
                  <p
                    className="font-mono text-xs tabular-nums text-muted-foreground"
                    aria-live="polite"
                  >
                    {results.length} topik
                  </p>
                </div>

                {results.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={allExpanded}
                    onClick={toggleAll}
                    className="inline-flex min-h-11 items-center rounded-control px-2.5 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {allExpanded ? "Tutup semua" : "Buka semua"}
                  </button>
                ) : null}
              </div>

              {results.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface/65 px-5 py-10 sm:px-8">
                  <p className="font-display text-base font-semibold text-foreground">
                    Tidak ada panduan yang cocok dengan &ldquo;{query.trim()}&rdquo;
                  </p>
                  <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
                    Coba kata kunci yang lebih singkat seperti QRIS, unduh, revisi, atau buka toko.
                    Jika kendala Anda spesifik pada satu transaksi, langsung hubungi tim kami lewat
                    Chat toko resmi.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 rounded-control"
                      onClick={() => {
                        setQuery("");
                        searchInputRef.current?.focus();
                      }}
                    >
                      Tampilkan semua topik
                    </Button>
                    <Button asChild className="min-h-11 rounded-control font-semibold">
                      <Link to="/toko/$slug" params={{ slug: "ebrystore-official" }}>
                        Chat Ebrystore Official
                      </Link>
                    </Button>
                  </div>
                </div>
              ) : trimmedQuery ? (
                <div className="divide-y divide-border/80 border-y border-border/80">
                  {results.map((topic) => (
                    <TopicAccordionItem
                      key={topic.id}
                      topic={topic}
                      isOpen={openIds.has(topic.id)}
                      showAudienceTag
                      copied={copiedTopicId === topic.id}
                      onCopyLink={() => void copyTopicLink(topic.id)}
                      onToggle={(nextOpen) => {
                        setOpenIds((prev) => {
                          const next = new Set(prev);
                          if (nextOpen) next.add(topic.id);
                          else next.delete(topic.id);
                          return next;
                        });
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-10">
                  {activeGroups.map((group) => {
                    const groupTopics = activeAudienceTopics.filter((t) => t.groupId === group.id);
                    return (
                      <section
                        key={group.id}
                        id={group.id}
                        tabIndex={-1}
                        aria-labelledby={`${group.id}-heading`}
                        className="scroll-mt-28"
                      >
                        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="font-mono text-xs font-medium tabular-nums text-primary">
                            {group.code}
                          </span>
                          <h3
                            id={`${group.id}-heading`}
                            className="font-display text-base font-semibold tracking-tight text-foreground sm:text-lg"
                          >
                            {group.label}
                          </h3>
                        </div>
                        <p className="mb-4 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                          {group.description}
                        </p>

                        <div className="divide-y divide-border/80 border-y border-border/80">
                          {groupTopics.map((topic) => (
                            <TopicAccordionItem
                              key={topic.id}
                              topic={topic}
                              isOpen={openIds.has(topic.id)}
                              showAudienceTag={false}
                              copied={copiedTopicId === topic.id}
                              onCopyLink={() => void copyTopicLink(topic.id)}
                              onToggle={(nextOpen) => {
                                setOpenIds((prev) => {
                                  const next = new Set(prev);
                                  if (nextOpen) next.add(topic.id);
                                  else next.delete(topic.id);
                                  return next;
                                });
                              }}
                            />
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}

              {/* Band 3: Eskalasi dukungan terfokus (tanpa duplikasi footer kebijakan desktop) */}
              <section
                aria-labelledby="bantuan-lanjut-heading"
                className="mt-14 rounded-2xl border border-border bg-card p-6 sm:p-8"
              >
                <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 max-w-xl">
                    <h2
                      id="bantuan-lanjut-heading"
                      className="font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                    >
                      Belum ketemu jawaban yang dicari?
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      Buka detail pesanan di akun Anda agar tim kami bisa memeriksa riwayat
                      transaksi secara lengkap, atau kirim pesan lewat Chat ke Ebrystore Official.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button asChild className="min-h-11 rounded-control px-4 font-semibold">
                      <Link to="/dashboard/pesanan" search={{ filter: "all" }}>
                        Buka pesanan saya
                      </Link>
                    </Button>
                    <Button asChild variant="outline" className="min-h-11 rounded-control px-4">
                      <Link to="/toko/$slug" params={{ slug: "ebrystore-official" }}>
                        Chat toko resmi
                      </Link>
                    </Button>
                  </div>
                </div>

                {/* Tautan kebijakan ringkas khusus mobile & tablet (di desktop sudah di rail kiri) */}
                <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border/75 pt-4 text-xs text-muted-foreground lg:hidden">
                  <Link
                    to="/syarat-ketentuan"
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:text-primary hover:underline"
                  >
                    Syarat &amp; ketentuan
                  </Link>
                  <Link
                    to="/kebijakan-refund"
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:text-primary hover:underline"
                  >
                    Kebijakan refund
                  </Link>
                  <Link
                    to="/kebijakan-privasi"
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:text-primary hover:underline"
                  >
                    Kebijakan privasi
                  </Link>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

function TopicAccordionItem({
  topic,
  isOpen,
  showAudienceTag,
  copied,
  onCopyLink,
  onToggle,
}: {
  topic: Topic;
  isOpen: boolean;
  showAudienceTag: boolean;
  copied: boolean;
  onCopyLink: () => void;
  onToggle: (open: boolean) => void;
}) {
  return (
    <details
      id={topic.id}
      open={isOpen}
      onToggle={(event) => onToggle(event.currentTarget.open)}
      className="ebry-faq-details min-w-0 scroll-mt-24"
    >
      <summary className="flex min-h-14 w-full cursor-pointer items-start gap-3 py-4 text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight
          className="ebry-faq-chevron mt-1 size-4 shrink-0 text-primary"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-words text-sm font-semibold text-foreground sm:text-[15.5px]">
              {topic.title}
            </span>
            {showAudienceTag ? (
              <span className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {topic.audience === "buyer" ? "Pembeli" : "Seller"}
              </span>
            ) : null}
          </span>
          <span className="mt-1 block break-words text-xs leading-relaxed font-normal text-muted-foreground">
            {topic.summary}
          </span>
        </span>
      </summary>

      <div className="pb-5 pl-7 pr-2 text-sm leading-7 text-foreground/85">
        {topic.body}
        <div className="mt-4">
          <button
            type="button"
            onClick={onCopyLink}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 -ml-2 text-xs font-medium text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copied ? (
              <Check className="size-3.5 text-primary" aria-hidden="true" />
            ) : (
              <Link2 className="size-3.5" aria-hidden="true" />
            )}
            <span>{copied ? "Tautan topik tersalin" : "Salin tautan topik"}</span>
          </button>
        </div>
      </div>
    </details>
  );
}
