import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "flexible" | "compact";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const SCRIPT_ID = "cf-turnstile-api-script";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Turnstile script failed")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile script failed"));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export type TurnstileWidgetProps = {
  siteKey: string;
  action: "login" | "signup" | "admin_login" | "growth_login" | "staff_login";
  onTokenChange: (token: string) => void;
  /** Naikkan angka ini setelah setiap percobaan submit untuk me-reset token single-use. */
  resetNonce?: number;
  className?: string;
};

/**
 * Widget Cloudflare Turnstile dengan lifecycle token single-use eksplisit.
 * Tiap instance menyimpan `widgetId` sendiri dan menjalankan `window.turnstile.reset(widgetId)`
 * setiap kali `resetNonce` berubah.
 */
export function TurnstileWidget({
  siteKey,
  action,
  onTokenChange,
  resetNonce = 0,
  className,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onTokenChange);
  const [loadError, setLoadError] = useState(false);

  onTokenRef.current = onTokenChange;

  useEffect(() => {
    if (!siteKey) return;
    let active = true;
    setLoadError(false);

    void loadTurnstileScript()
      .then(() => {
        if (!active || !containerRef.current || !window.turnstile) return;
        const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme,
          size: "flexible",
          callback: (token) => {
            onTokenRef.current(token);
          },
          "expired-callback": () => {
            onTokenRef.current("");
          },
          "error-callback": () => {
            onTokenRef.current("");
          },
        });
      })
      .catch(() => {
        if (active) setLoadError(true);
      });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // abaikan saat unmount cepat
        }
        widgetIdRef.current = null;
      }
      onTokenRef.current("");
    };
  }, [siteKey, action]);

  useEffect(() => {
    if (resetNonce === 0) return;
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // abaikan
      }
    }
    onTokenRef.current("");
  }, [resetNonce]);

  return (
    <div className={className}>
      <div ref={containerRef} className="min-h-[65px] w-full" />
      {loadError ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          Verifikasi Cloudflare Turnstile gagal dimuat. Periksa koneksi atau nonaktifkan pemblokir skrip lalu muat ulang halaman.
        </p>
      ) : null}
    </div>
  );
}
