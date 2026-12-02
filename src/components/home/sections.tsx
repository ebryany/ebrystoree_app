import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  CreditCard,
  Download,
  FileCheck,
  FileCheck2,
  Layers,
  Network,
  Package,
  Pause,
  Play,
  Receipt,
  ShieldCheck,
  User,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring } from "motion/react";

import founderAsset from "@/assets/founder-febryanus-tambing.png.asset.json";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const paths = [
  {
    icon: Download,
    title: "Jalur produk digital",
    steps: [
      "Pilih produk lalu checkout langsung tanpa keranjang.",
      "Bayar dan unggah bukti transfer pada halaman pembayaran pesanan.",
      "Setelah pembayaran diverifikasi, akses unduhan terbit otomatis.",
      "Kuota unduhan default 5 kali dan aktif 365 hari sejak akses terbit.",
    ],
    to: "/produk" as const,
    cta: "Lihat produk digital",
  },
  {
    icon: ClipboardList,
    title: "Jalur bantuan tugas",
    steps: [
      "Pilih paket dan add-on, lalu isi kebutuhan tugas saat checkout.",
      "Setelah pembayaran diverifikasi, pesanan masuk antrean penugasan operator.",
      "Pendamping akademik mengerjakan dan mengirim progres beserta hasil.",
      "Ajukan revisi sesuai jatah paket sebelum pesanan ditutup.",
    ],
    to: "/layanan" as const,
    cta: "Lihat bantuan tugas",
  },
];

export function TwoPathSection() {
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-16">
      <h2 className="text-xl font-bold sm:text-2xl">Dua cara memesan, alur yang berbeda</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Produk digital selesai lewat unduhan, bantuan tugas selesai lewat pendampingan akademik.
        Berikut bedanya.
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {paths.map((path) => (
          <article
            key={path.title}
            className="rounded-2xl border border-border bg-card p-6 shadow-card"
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
              <path.icon className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-4 text-lg font-semibold">{path.title}</h3>
            <ol className="mt-4 space-y-3">
              {path.steps.map((step, i) => (
                <li key={step} className="flex gap-3 text-sm">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-[11px] text-secondary-foreground">
                    {i + 1}
                  </span>
                  <span className="text-muted-foreground">{step}</span>
                </li>
              ))}
            </ol>
            <Button asChild variant="outline" size="sm" className="mt-5">
              <Link to={path.to}>
                {path.cta}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}

const trackingStates = [
  {
    label: "Menunggu pembayaran",
    note: "Pesanan dibuat. Pilih bayar lewat QRIS, Saldo Ebrystore, atau kanal tersedia.",
    icon: Clock,
    badge: "Dimulai",
    tone: "muted" as const,
  },
  {
    label: "Pembayaran terverifikasi",
    note: "Pembayaran QRIS dan Saldo terkonfirmasi otomatis, atau diperiksa tim untuk transfer manual.",
    icon: CreditCard,
    badge: "Lunas",
    tone: "success" as const,
  },
  {
    label: "Diproses",
    note: "Akses produk digital terbit otomatis, atau pesanan jasa mulai dikerjakan dengan dana di escrow.",
    icon: Package,
    badge: "Berjalan",
    tone: "warning" as const,
  },
  {
    label: "Menunggu review kamu",
    note: "Hasil pengerjaan dan ruang chat pesanan tersedia untuk kamu periksa atau ajukan revisi.",
    icon: FileCheck,
    badge: "Review",
    tone: "info" as const,
  },
  {
    label: "Selesai",
    note: "Pesanan ditutup, dana jasa diteruskan ke seller, dan invoice tersimpan di riwayat akun.",
    icon: CheckCircle2,
    badge: "Selesai",
    tone: "success" as const,
  },
];

const toneClasses: Record<
  string,
  { icon: string; badge: string; card: string; title: string; note: string }
> = {
  muted: {
    icon: "bg-muted text-muted-foreground",
    badge: "border border-border bg-surface text-muted-foreground",
    card: "border-border bg-card",
    title: "text-foreground",
    note: "text-muted-foreground",
  },
  success: {
    icon: "bg-emerald-800 text-white dark:bg-success dark:text-success-foreground",
    badge:
      "border border-emerald-700/25 bg-emerald-700/12 text-emerald-900 dark:border-success/30 dark:bg-success/15 dark:text-success",
    card: "border-emerald-700/35 bg-emerald-700/5 dark:border-success/35 dark:bg-success/10",
    title: "text-foreground",
    note: "text-foreground/85",
  },
  warning: {
    icon: "bg-amber-800 text-white dark:bg-warning dark:text-warning-foreground",
    badge:
      "border border-amber-700/30 bg-amber-500/15 text-amber-950 dark:border-warning/30 dark:bg-warning/15 dark:text-warning",
    card: "border-amber-700/35 bg-amber-500/8 dark:border-warning/35 dark:bg-warning/10",
    title: "text-foreground",
    note: "text-foreground/85",
  },
  info: {
    icon: "bg-sky-800 text-white dark:bg-info dark:text-info-foreground",
    badge:
      "border border-sky-700/25 bg-sky-700/12 text-sky-900 dark:border-info/30 dark:bg-info/15 dark:text-info",
    card: "border-sky-700/35 bg-sky-700/5 dark:border-info/35 dark:bg-info/10",
    title: "text-foreground",
    note: "text-foreground/85",
  },
};

export function TrackingPreviewSection() {
  const [activeIndex, setActiveIndex] = useState(2);
  const [autoPlay, setAutoPlay] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start 75%", "end 60%"],
  });
  const smoothScroll = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 26,
    mass: 0.3,
  });

  useEffect(() => {
    if (reduced || userInteracted || autoPlay) return;
    return smoothScroll.on("change", (latest) => {
      const idx = Math.min(
        trackingStates.length - 1,
        Math.max(0, Math.round(latest * (trackingStates.length - 1))),
      );
      setActiveIndex(idx);
    });
  }, [autoPlay, reduced, smoothScroll, userInteracted]);

  useEffect(() => {
    if (!autoPlay || reduced) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % trackingStates.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [autoPlay, reduced]);

  const activeState = trackingStates[activeIndex] ?? trackingStates[0];
  const activeStyles = toneClasses[activeState.tone];
  const progressRatio = activeIndex / Math.max(1, trackingStates.length - 1);

  return (
    <section
      ref={sectionRef}
      aria-labelledby="tracking-preview-heading"
      className="border-t border-border pt-14 sm:pt-20"
    >
      <ScrollRevealSection>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:items-start lg:gap-16">
          <div className="min-w-0 lg:sticky lg:top-24">
            <ScrollLineMask>
              <h2
                id="tracking-preview-heading"
                className="font-display text-2xl font-bold leading-[1.12] tracking-[-0.028em] text-foreground sm:text-3xl lg:text-[2.25rem]"
              >
                Pantau pesanan tanpa <span className="text-primary">menebak-nebak</span>
              </h2>
            </ScrollLineMask>
            <ScrollRevealItem index={0} yOffset={20}>
              <p className="mt-3.5 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                Setiap perubahan status tercatat pada riwayat pesanan. Status diperbarui saat
                prosesnya berubah, jadi kamu tidak perlu menanyakan kabar pesanan satu per satu.
              </p>
            </ScrollRevealItem>

            <ScrollHairline delay={0.1} className="mt-7" />

            <ScrollRevealItem index={1} yOffset={20} className="py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                  Tahap {String(activeIndex + 1).padStart(2, "0")} /{" "}
                  {String(trackingStates.length).padStart(2, "0")}
                </span>
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-semibold",
                    activeStyles.badge,
                  )}
                >
                  {activeState.badge}
                </span>
              </div>

              <div className="mt-3 h-1 overflow-hidden rounded-full bg-border">
                <motion.div
                  animate={{ scaleX: (activeIndex + 1) / trackingStates.length }}
                  transition={
                    reduced ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 28 }
                  }
                  style={{ transformOrigin: "left" }}
                  className="h-full rounded-full bg-primary"
                />
              </div>

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeState.label}
                  initial={reduced ? false : { opacity: 0.5, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? undefined : { opacity: 0.5, y: -4 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.18 }}
                  className="mt-3"
                >
                  <p className="font-display text-sm font-bold text-foreground">
                    {activeState.label}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {activeState.note}
                  </p>
                </motion.div>
              </AnimatePresence>
            </ScrollRevealItem>

            <ScrollHairline delay={0.16} />

            <ScrollRevealItem index={2} yOffset={20}>
              <ul className="mt-5 space-y-2.5 text-sm text-muted-foreground">
                <li className="flex items-start gap-2.5">
                  <Receipt className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Nomor pesanan, invoice, dan rincian biaya tersimpan di akun.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <FileCheck2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Hasil pengerjaan dan catatan revisi tercatat per versi.</span>
                </li>
              </ul>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button asChild className="ebry-spring-lift min-h-11 rounded-control">
                  <Link to="/dashboard/pesanan" search={{ filter: "all" }}>
                    Buka pesanan saya
                    <ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
                  </Link>
                </Button>

                {!reduced ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUserInteracted(true);
                      setAutoPlay((prev) => !prev);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {autoPlay ? (
                      <>
                        <Pause className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Jeda simulasi</span>
                      </>
                    ) : (
                      <>
                        <Play className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Putar simulasi</span>
                      </>
                    )}
                  </button>
                ) : null}
              </div>
            </ScrollRevealItem>
          </div>

          <div className="relative" role="region" aria-label="Demo status pesanan">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-10 left-[19px] top-10 w-px bg-border"
            />
            <motion.span
              aria-hidden="true"
              animate={{ scaleY: progressRatio }}
              transition={
                reduced ? { duration: 0 } : { type: "spring", stiffness: 220, damping: 28 }
              }
              style={{ transformOrigin: "top" }}
              className="pointer-events-none absolute bottom-10 left-[19px] top-10 w-0.5 rounded-full bg-primary"
            />

            <ol className="relative divide-y divide-border/70">
              {trackingStates.map((state, i) => {
                const isActive = i === activeIndex;
                const isPast = i < activeIndex;
                const tone = isActive || isPast ? state.tone : "muted";
                const styles = toneClasses[tone];

                return (
                  <li key={state.label} className="group relative">
                    <ScrollRevealItem index={i} stepDelay={0.075} yOffset={24}>
                      <button
                        type="button"
                        onClick={() => {
                          setUserInteracted(true);
                          setAutoPlay(false);
                          setActiveIndex(i);
                        }}
                        className="flex w-full items-start gap-4 py-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        aria-pressed={isActive}
                      >
                        <span
                          className={cn(
                            "relative z-10 mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full ring-4 ring-background transition-transform duration-200 motion-reduce:transition-none",
                            styles.icon,
                            isActive ? "scale-105" : "",
                          )}
                          aria-hidden="true"
                        >
                          <state.icon className="size-4" />
                        </span>

                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p
                              className={cn(
                                "font-display text-sm font-bold transition-colors sm:text-base",
                                isActive
                                  ? "text-foreground"
                                  : "text-foreground/75 group-hover:text-foreground",
                              )}
                            >
                              {state.label}
                            </p>
                            <span
                              className={cn(
                                "shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                                isActive ? styles.badge : "text-muted-foreground",
                              )}
                            >
                              {isActive ? state.badge : isPast ? "Lewat" : "Berikutnya"}
                            </span>
                          </div>
                          <p
                            className={cn(
                              "mt-1 text-xs leading-relaxed sm:text-sm",
                              isActive ? styles.note : "text-muted-foreground",
                            )}
                          >
                            {state.note}
                          </p>
                        </div>
                      </button>
                    </ScrollRevealItem>
                  </li>
                );
              })}
            </ol>

            <p className="mt-3 text-center text-xs text-muted-foreground md:hidden">
              Ketuk langkah untuk melihat detail status.
            </p>
          </div>
        </div>
      </ScrollRevealSection>
    </section>
  );
}

const trustPoints = [
  {
    icon: ShieldCheck,
    title: "Harga dan status dihitung di server",
    body: "Total pesanan dan status pembayaran tidak pernah ditentukan dari sisi browser.",
  },
  {
    icon: Receipt,
    title: "Pembayaran diperiksa manusia",
    body: "Bukti transfer diverifikasi tim keuangan sebelum pesanan diproses, lengkap dengan catatan keputusan.",
  },
  {
    icon: Layers,
    title: "Riwayat pesanan tersimpan",
    body: "Pesanan, invoice, hasil pengerjaan, dan revisi tersimpan pada akunmu.",
  },
  {
    icon: Download,
    title: "Akses unduhan terkendali",
    body: "Produk digital diberikan lewat tautan berbatas waktu, bukan file publik.",
  },
];

export function TrustSection() {
  return (
    <section className="border-y border-border bg-surface">
      <div className="mx-auto w-full max-w-6xl px-4 py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
          Keamanan transaksi
        </p>
        <h2 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
          Kenapa lewat Ebrystore
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Standar kerja yang sama kami terapkan pada setiap pesanan, dari pembayaran sampai serah
          terima.
        </p>
        <div className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2">
          {trustPoints.map((point) => (
            <article
              key={point.title}
              className="flex gap-4 bg-card p-6 transition-colors hover:bg-surface-raised"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-selected text-accent">
                <point.icon className="size-5" aria-hidden="true" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">{point.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{point.body}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const faqs = [
  {
    q: "Bagaimana cara membayar di Ebrystore?",
    a: "Kamu bisa membayar langsung memakai QRIS, Saldo Ebrystore, atau kanal transfer yang aktif pada halaman pembayaran. Total pesanan selalu dihitung di sisi server agar nominal persis.",
  },
  {
    q: "Kapan produk digital bisa diunduh?",
    a: "Setelah pembayaran terkonfirmasi lewat QRIS atau Saldo, akses produk digital langsung terbit otomatis di menu Produk Saya. Untuk transfer manual, akses aktif begitu tim keuangan memverifikasi bukti bayar.",
  },
  {
    q: "Bagaimana cara kerja Teras dan chat toko?",
    a: "Di Teras, kreator dan seller bisa mengunggah utas atau video Klip yang menautkan produk katalog secara langsung. Kamu bisa langsung bertanya lewat chat bergaya WhatsApp atau menekan tombol Beli tanpa keluar aplikasi.",
  },
  {
    q: "Bagaimana keamanan dana saat memesan jasa seller?",
    a: "Dana pesanan jasa ditahan di escrow Ebrystore sampai hasil pengerjaan dikirim dan kamu konfirmasi terima. Jika hasil belum sesuai lingkup kerja, kamu bisa mengajukan revisi sesuai kesepakatan paket.",
  },
  {
    q: "Apakah tersedia kebijakan refund?",
    a: "Refund dapat diajukan dari halaman detail pesanan dan diperiksa oleh admin. Refund parsial dimungkinkan dan nilainya tidak pernah melebihi nominal yang sudah dibayar.",
  },
  {
    q: "Berapa lama batas waktu pembayaran?",
    a: "QRIS memiliki batas waktu pembayaran sesuai masa berlaku kode bayar, sedangkan transfer manual memiliki batas 24 jam sejak pesanan dibuat sebelum otomatis kedaluwarsa.",
  },
];

export function FaqSection() {
  const detailsRefs = useRef<Array<HTMLDetailsElement | null>>([]);
  const [allExpanded, setAllExpanded] = useState(false);

  function syncExpandedState() {
    const items = detailsRefs.current.filter((el): el is HTMLDetailsElement => el !== null);
    setAllExpanded(items.length > 0 && items.every((el) => el.open));
  }

  function toggleAll() {
    const next = !allExpanded;
    for (const el of detailsRefs.current) {
      if (el) el.open = next;
    }
    setAllExpanded(next);
  }

  return (
    <section aria-labelledby="faq-heading" className="border-t border-border pt-14 sm:pt-20">
      <ScrollRevealSection>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.45fr)] lg:items-start lg:gap-16">
          <div className="min-w-0 lg:sticky lg:top-24">
            <ScrollLineMask>
              <h2
                id="faq-heading"
                className="font-display text-2xl font-bold leading-[1.12] tracking-[-0.028em] text-foreground sm:text-3xl"
              >
                Pertanyaan yang sering muncul
              </h2>
            </ScrollLineMask>
            <ScrollRevealItem index={0} yOffset={20}>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                Ringkasan aturan pembayaran QRIS dan Saldo, unduhan produk digital, escrow jasa, dan
                kebijakan refund.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={toggleAll}
                  aria-expanded={allExpanded}
                  className="inline-flex min-h-11 items-center rounded-control border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {allExpanded ? "Tutup semua" : "Buka semua"}
                </button>
                <Link
                  to="/bantuan"
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Buka pusat bantuan
                </Link>
              </div>
            </ScrollRevealItem>
          </div>

          {/* Non-exclusive native <details> accordion terbuka langsung di atas kanvas */}
          <div>
            <ScrollHairline delay={0.08} />
            <div className="divide-y divide-border border-b border-border">
              {faqs.map((faq, idx) => (
                <ScrollRevealItem key={faq.q} index={idx + 1} stepDelay={0.055} yOffset={18}>
                  <details
                    ref={(el) => {
                      detailsRefs.current[idx] = el;
                    }}
                    onToggle={syncExpandedState}
                    className="ebry-faq-details group"
                  >
                    <summary className="flex min-h-13 cursor-pointer items-center gap-3 py-4 text-left text-sm font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:text-[15px]">
                      <ChevronRight
                        className="ebry-faq-chevron size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 leading-snug">{faq.q}</span>
                    </summary>
                    <div className="pb-4 pl-7 text-sm leading-relaxed text-muted-foreground">
                      {faq.a}
                    </div>
                  </details>
                </ScrollRevealItem>
              ))}
            </div>
          </div>
        </div>
      </ScrollRevealSection>
    </section>
  );
}

export function FinalCtaSection() {
  return (
    <section className="mx-auto w-full max-w-6xl px-4 pb-20">
      <div className="relative overflow-hidden rounded-3xl bg-hero-gradient p-8 text-primary-foreground shadow-lifted sm:flex sm:items-center sm:justify-between sm:gap-8 sm:p-10">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-primary-foreground/10 blur-2xl"
        />
        <div className="relative min-w-0">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Mulai dari satu pesanan</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-primary-foreground/80">
            Buat akun untuk menyimpan pesanan, memantau progres, dan mengakses produk digital yang
            sudah kamu beli.
          </p>
        </div>
        <div className="relative mt-6 flex shrink-0 flex-col gap-3 sm:mt-0 sm:flex-row">
          <Button
            asChild
            size="lg"
            className="bg-primary-foreground text-primary hover:bg-primary-foreground/90"
          >
            <Link to="/auth">Buat akun</Link>
          </Button>
          <Button
            asChild
            size="lg"
            variant="outline"
            className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
          >
            <Link to="/bantuan">Pelajari alurnya</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

const founderInterests = [
  { icon: Network, label: "Network Analysis", desc: "Analisis & arsitektur jaringan" },
  { icon: Brain, label: "AI Development", desc: "Pengembangan kecerdasan buatan" },
  { icon: User, label: "Software Engineer", desc: "Rekayasa perangkat lunak" },
];

export function FounderSection() {
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-16">
      <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-lifted">
        <div className="grid lg:grid-cols-[1.1fr_1.9fr]">
          <div className="relative h-72 bg-surface lg:h-auto">
            <img
              src={founderAsset.url}
              alt="Febryanus Tambing, Founder Ebrystore"
              className="absolute inset-0 size-full object-cover"
              loading="lazy"
              decoding="async"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent lg:bg-gradient-to-r" />
            <div className="absolute bottom-4 left-4 text-white lg:bottom-6 lg:left-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
                Founder
              </p>
              <p className="mt-1 text-lg font-bold">Febryanus Tambing</p>
            </div>
          </div>

          <div className="p-6 sm:p-8 lg:p-10">
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-accent">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Di balik Ebrystore
            </span>
            <h2 className="mt-4 text-xl font-bold tracking-tight sm:text-2xl">
              Dibangun oleh praktisi teknologi
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Ebrystore dikembangkan dengan standar rekayasa perangkat lunak, analisis jaringan, dan
              pendekatan AI untuk memastikan setiap transaksi produk digital dan layanan
              pendampingan akademik berjalan aman, transparan, dan terukur.
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {founderInterests.map((item) => (
                <article
                  key={item.label}
                  className="flex items-start gap-3 rounded-2xl border border-border bg-surface p-4 transition-colors hover:bg-surface-raised"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <item.icon className="size-5" aria-hidden="true" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold">{item.label}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                </article>
              ))}
            </div>

            <div className="mt-6 flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Punya pertanyaan teknis atau kerja sama? Hubungi founder langsung.
              </p>
              <Button asChild variant="outline" size="sm" className="shrink-0">
                <Link to="/bantuan">
                  Hubungi kami
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
