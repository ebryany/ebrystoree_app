import { useCallback, useEffect, useRef, useState } from "react";
import {
  BellRing,
  Check,
  Copy,
  Download,
  Lock,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Zap,
} from "lucide-react";

import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { ANDROID_APP_RELEASE } from "@/lib/mobile-app-release";
import { cn } from "@/lib/utils";

const APP_HIGHLIGHTS = [
  {
    icon: Zap,
    title: "Ringan & instan",
    body: "Ukuran ringkas sekitar 14 MB dengan native splash screen, transisi mulus, dan cache cepat.",
  },
  {
    icon: BellRing,
    title: "Push notifikasi Firebase",
    body: "Kabar pesanan, chat toko, dan top-up masuk real-time lengkap dengan suara notifikasi.",
  },
  {
    icon: ReceiptText,
    title: "QRIS, Saldo & struk resmi",
    body: "Alur checkout identik dengan website beserta top-up 3 langkah dan struk digital otomatis.",
  },
  {
    icon: Lock,
    title: "Izin minimal & HTTPS-only",
    body: "Ditandatangani sertifikat rilis produksi tanpa izin overlay, mikrofon, atau penyimpanan lama.",
  },
] as const;

let lastCopyAnnouncement = "";

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

/**
 * Bagian unduh aplikasi resmi Android di beranda Ebrystore.
 * Mengikuti ritme arsitektural terbuka `SellerJoinSection` serta panduan Modern Web Guidance
 * (`copy-button` & `card`): `<article>` semantik tanpa nested controls, tombol salin SHA-256
 * yang tidak pernah di-disable saat feedback, serta live region `role="status"` terpisah di luar button.
 */
export function MobileAppDownloadSection() {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);
  const shaCodeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const reportCopy = useCallback((ok: boolean) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setCopyState("idle");
    setAnnouncement("");

    let message = ok ? "SHA-256 disalin" : "Gagal menyalin";
    if (message === lastCopyAnnouncement) {
      message += "\u00A0";
    }
    lastCopyAnnouncement = message;

    window.requestAnimationFrame(() => {
      setCopyState(ok ? "copied" : "failed");
      setAnnouncement(message);
    });

    timerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      setAnnouncement("");
      timerRef.current = null;
    }, 2200);
  }, []);

  const handleCopySha = useCallback(async () => {
    const text = (shaCodeRef.current?.innerText ?? ANDROID_APP_RELEASE.arm64.sha256).trim();
    if (!text) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        reportCopy(true);
        return;
      }
      reportCopy(legacyCopyText(text));
    } catch {
      reportCopy(legacyCopyText(text));
    }
  }, [reportCopy]);

  return (
    <section
      id="download-app"
      aria-labelledby="download-app-heading"
      className="scroll-mt-20 relative overflow-hidden border-t border-border pt-14 sm:pt-20"
    >
      <ScrollRevealSection className="pb-14">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-start lg:gap-12">
          {/* Kolom Kiri: Headline + Aksi Unduh Utama */}
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-primary">
              <Smartphone className="size-4" aria-hidden="true" />
              <span>Aplikasi Android {ANDROID_APP_RELEASE.appName}</span>
            </p>

            <ScrollLineMask>
              <h2
                id="download-app-heading"
                className="mt-2.5 max-w-[21ch] font-display text-2xl font-bold leading-[1.12] tracking-[-0.028em] text-foreground sm:text-3xl lg:text-[2.4rem]"
              >
                Teras, katalog, dan chat kini{" "}
                <span className="text-primary">lebih cepat di HP Android.</span>
              </h2>
            </ScrollLineMask>

            <ScrollRevealItem index={0} yOffset={18}>
              <p className="mt-3.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                Pasang aplikasi Android resmi {ANDROID_APP_RELEASE.appName} untuk pengalaman native
                ringan dengan login Google &amp; OTP EbryStore, push notifikasi Firebase real-time,
                transaksi QRIS &amp; Saldo MyPay, serta struk digital instan.
              </p>
            </ScrollRevealItem>

            <ScrollRevealItem index={1} yOffset={18} className="mt-6">
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={ANDROID_APP_RELEASE.arm64.href}
                  download={ANDROID_APP_RELEASE.arm64.fileName}
                  className="ebry-spring-lift inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <Download className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    Unduh APK v{ANDROID_APP_RELEASE.version} ({ANDROID_APP_RELEASE.arm64.sizeLabel})
                  </span>
                </a>

                <a
                  href={ANDROID_APP_RELEASE.armeabiV7a.href}
                  download={ANDROID_APP_RELEASE.armeabiV7a.fileName}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Versi 32-bit</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    ({ANDROID_APP_RELEASE.armeabiV7a.sizeLabel})
                  </span>
                </a>
              </div>

              <dl className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                <div className="inline-flex items-center gap-1.5">
                  <dt className="sr-only">Versi</dt>
                  <dd className="font-mono font-semibold text-foreground">
                    v{ANDROID_APP_RELEASE.version}
                  </dd>
                </div>
                <span aria-hidden="true">·</span>
                <div className="inline-flex items-center gap-1.5">
                  <dt className="sr-only">Kebutuhan sistem</dt>
                  <dd>{ANDROID_APP_RELEASE.minAndroid}</dd>
                </div>
                <span aria-hidden="true">·</span>
                <div className="inline-flex items-center gap-1.5">
                  <dt className="sr-only">Arsitektur</dt>
                  <dd>{ANDROID_APP_RELEASE.arm64.abi} (rekomendasi)</dd>
                </div>
                <span aria-hidden="true">·</span>
                <div className="inline-flex items-center gap-1.5">
                  <dt className="sr-only">Keamanan koneksi</dt>
                  <dd>Signed Release &amp; HTTPS-only</dd>
                </div>
              </dl>
            </ScrollRevealItem>
          </div>

          {/* Kolom Kanan: Kartu Verifikasi Integritas & Panduan Instalasi (`<article>` semantik) */}
          <ScrollRevealItem index={2} yOffset={20} className="min-w-0">
            <article
              aria-labelledby="apk-verify-heading"
              className="rounded-2xl border border-border bg-card p-5 shadow-[var(--elev-1)] sm:p-6"
            >
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-selected text-primary"
                  >
                    <ShieldCheck className="size-4" />
                  </span>
                  <h3 id="apk-verify-heading" className="text-sm font-bold text-foreground">
                    Verifikasi Keaslian &amp; Play Protect
                  </h3>
                </div>
                <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                  {ANDROID_APP_RELEASE.packageId}
                </span>
              </header>

              <div className="mt-4 space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      SHA-256 File APK (arm64)
                    </span>
                    <span className="relative inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopySha}
                        data-copied={copyState === "copied" ? "" : undefined}
                        data-failed={copyState === "failed" ? "" : undefined}
                        className={cn(
                          "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                          copyState === "copied" && "border-primary/50 text-primary",
                        )}
                      >
                        {copyState === "copied" ? (
                          <Check className="size-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          Salin<span className="sr-only"> checksum SHA-256 file APK</span>
                        </span>
                      </button>
                      <span
                        role="status"
                        aria-live="polite"
                        className={cn(
                          "pointer-events-none rounded-md bg-foreground px-2 py-0.5 text-[11px] font-medium text-background transition-opacity duration-150 motion-reduce:transition-none",
                          announcement ? "opacity-100" : "sr-only opacity-0",
                        )}
                      >
                        {announcement}
                      </span>
                    </span>
                  </div>
                  <code
                    ref={shaCodeRef}
                    id="apk-sha256-value"
                    className="mt-1.5 block overflow-x-auto rounded-lg border border-border bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed text-muted-foreground select-all"
                  >
                    {ANDROID_APP_RELEASE.arm64.sha256}
                  </code>
                </div>

                <ol className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                  <li className="flex gap-2.5">
                    <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-surface-selected font-mono text-[10px] font-bold text-primary">
                      1
                    </span>
                    <span>
                      Unduh APK resmi langsung dari halaman ini lalu buka berkas{" "}
                      <span className="font-medium text-foreground">
                        {ANDROID_APP_RELEASE.arm64.fileName}
                      </span>
                      .
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-surface-selected font-mono text-[10px] font-bold text-primary">
                      2
                    </span>
                    <span>
                      Jika Android meminta izin pemasangan dari browser, aktifkan{" "}
                      <span className="font-medium text-foreground">
                        Izinkan dari sumber ini
                      </span>
                      .
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-surface-selected font-mono text-[10px] font-bold text-primary">
                      3
                    </span>
                    <span>
                      Jika Google Play Protect menawarkan pemindaian rilis baru di luar Play Store,
                      pilih <span className="font-medium text-foreground">Pindai aplikasi</span>{" "}
                      untuk verifikasi aman. Pengguna beta v0.1.x perlu mencopot versi lama sekali
                      sebelum memasang v{ANDROID_APP_RELEASE.version}.
                    </span>
                  </li>
                </ol>
              </div>
            </article>
          </ScrollRevealItem>
        </div>

        <ScrollHairline delay={0.12} className="mt-10" />

        {/* 4 keunggulan aplikasi dalam grid terbuka tanpa kartu bertumpuk */}
        <ol className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {APP_HIGHLIGHTS.map((item, i) => (
            <li
              key={item.title}
              className={`py-6 sm:px-6 sm:py-8 ${i === 0 ? "sm:pl-0" : ""} ${
                i >= 2 ? "sm:border-t sm:border-border lg:border-t-0" : ""
              } ${i % 2 === 1 ? "sm:border-l sm:border-border" : ""} ${
                i === APP_HIGHLIGHTS.length - 1 ? "lg:pr-0" : ""
              }`}
            >
              <ScrollRevealItem index={i + 1} stepDelay={0.075} yOffset={24}>
                <div className="flex items-center justify-between gap-2">
                  <item.icon
                    className="size-4 text-primary"
                    aria-hidden="true"
                    strokeWidth={1.75}
                  />
                  <span
                    aria-hidden="true"
                    className="font-mono text-xs font-semibold tabular-nums text-muted-foreground"
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <p className="mt-4 font-display text-sm font-bold text-foreground sm:text-base">
                  {item.title}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {item.body}
                </p>
              </ScrollRevealItem>
            </li>
          ))}
        </ol>
      </ScrollRevealSection>
    </section>
  );
}
