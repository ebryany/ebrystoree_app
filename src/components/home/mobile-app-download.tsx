import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@astryxdesign/core/Card";
import { Check, Copy, Download, ShieldCheck, Smartphone } from "@/components/icons/lucide-compat";

import { HomeButton } from "@/components/home/home-astryx";
import { ANDROID_APP_RELEASE } from "@/lib/mobile-app-release";
import { cn } from "@/lib/utils";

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
 * Bagian unduh aplikasi resmi Android di beranda Ebrystore (ringkas & tanpa nested bezel).
 * Mengikuti Modern Web Guidance (`copy-button`): tombol salin SHA-256 tidak di-disable saat
 * feedback dan memakai live region `role="status"` terpisah di luar button.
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
      className="scroll-mt-20"
    >
      <div className="grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-12">
        {/* Kolom Kiri: Headline + Aksi Unduh Astryx */}
        <div className="min-w-0 lg:col-span-6">
          <p className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--home-accent-text)]">
            <Smartphone className="size-4" aria-hidden="true" />
            <span>Aplikasi Android {ANDROID_APP_RELEASE.appName}</span>
          </p>

          <h2
            id="download-app-heading"
            className="hp-heading mt-2.5 max-w-[20ch] text-[clamp(1.6rem,1.2rem+1.4vw,2.25rem)]"
          >
            Teras, katalog, dan chat toko di HP Android
          </h2>

          <p className="mt-3 max-w-lg text-sm leading-relaxed text-[var(--home-ink-muted)] sm:text-[15px]">
            Masuk dengan akun Google atau OTP, terima notifikasi pesanan dan chat, lalu bayar dengan
            QRIS atau Saldo Ebrystore memakai akun yang sama dengan website.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <HomeButton
              variant="primary"
              size="md"
              href={ANDROID_APP_RELEASE.arm64.href}
              download={ANDROID_APP_RELEASE.arm64.fileName}
              icon={<Download className="size-4" aria-hidden="true" />}
              label={`Unduh APK v${ANDROID_APP_RELEASE.version} (${ANDROID_APP_RELEASE.arm64.sizeLabel})`}
            />

            <HomeButton
              variant="secondary"
              size="md"
              href={ANDROID_APP_RELEASE.armeabiV7a.href}
              download={ANDROID_APP_RELEASE.armeabiV7a.fileName}
              label={`Versi 32-bit (${ANDROID_APP_RELEASE.armeabiV7a.sizeLabel})`}
            />
          </div>

          <dl className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--home-ink-muted)]">
            <div>
              <dt className="sr-only">Versi</dt>
              <dd className="font-mono font-semibold text-[var(--home-ink)]">
                v{ANDROID_APP_RELEASE.version}
              </dd>
            </div>
            <span aria-hidden="true">·</span>
            <div>
              <dt className="sr-only">Kebutuhan sistem</dt>
              <dd>{ANDROID_APP_RELEASE.minAndroid}</dd>
            </div>
            <span aria-hidden="true">·</span>
            <div>
              <dt className="sr-only">Arsitektur</dt>
              <dd>{ANDROID_APP_RELEASE.arm64.abi}</dd>
            </div>
            <span aria-hidden="true">·</span>
            <div>
              <dt className="sr-only">Keamanan</dt>
              <dd>APK bertanda tangan resmi</dd>
            </div>
          </dl>
        </div>

        {/* Kolom Kanan: Satu Astryx Card datar untuk cek keaslian SHA-256 & langkah pasang */}
        <div className="min-w-0 lg:col-span-6">
          <Card variant="muted" padding={5}>
            <article aria-labelledby="apk-verify-heading" className="space-y-4">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--home-border)] pb-3.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className="size-4 text-[var(--home-accent-text)]"
                    aria-hidden="true"
                  />
                  <h3 id="apk-verify-heading" className="text-sm font-bold text-[var(--home-ink)]">
                    Cek keaslian APK
                  </h3>
                </div>
                <span className="font-mono text-[11px] font-medium text-[var(--home-ink-muted)]">
                  {ANDROID_APP_RELEASE.packageId}
                </span>
              </header>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--home-ink)]">
                    SHA-256 file APK (arm64)
                  </span>
                  <span className="relative inline-flex items-center gap-2">
                    <HomeButton
                      variant="secondary"
                      size="sm"
                      label="Salin checksum SHA-256 file APK"
                      icon={
                        copyState === "copied" ? (
                          <Check className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="size-3.5" aria-hidden="true" />
                        )
                      }
                      onClick={handleCopySha}
                    >
                      Salin
                    </HomeButton>
                    <span
                      role="status"
                      aria-live="polite"
                      className={cn(
                        "pointer-events-none rounded-md bg-[var(--home-ink)] px-2 py-0.5 text-[11px] font-medium text-[var(--home-bg)] transition-opacity duration-150 motion-reduce:transition-none",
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
                  className="mt-2 block overflow-x-auto rounded-lg border border-[var(--home-border)] bg-[var(--home-surface)] px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--home-ink-muted)] select-all"
                >
                  {ANDROID_APP_RELEASE.arm64.sha256}
                </code>
              </div>

              <ol className="space-y-2 text-xs leading-relaxed text-[var(--home-ink-muted)]">
                <li>
                  <strong className="font-semibold text-[var(--home-ink)]">1.</strong> Unduh APK
                  lalu buka berkas{" "}
                  <span className="font-medium text-[var(--home-ink)]">
                    {ANDROID_APP_RELEASE.arm64.fileName}
                  </span>
                  .
                </li>
                <li>
                  <strong className="font-semibold text-[var(--home-ink)]">2.</strong> Bila Android
                  meminta izin browser, aktifkan{" "}
                  <span className="font-medium text-[var(--home-ink)]">
                    Izinkan dari sumber ini
                  </span>
                  .
                </li>
                <li>
                  <strong className="font-semibold text-[var(--home-ink)]">3.</strong> Pilih{" "}
                  <span className="font-medium text-[var(--home-ink)]">Pindai aplikasi</span> jika
                  Play Protect menawarkan pemindaian rilis di luar Play Store.
                </li>
              </ol>
            </article>
          </Card>
        </div>
      </div>
    </section>
  );
}
