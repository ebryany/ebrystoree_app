/**
 * Kolektor Real User Monitoring (RUM) Core Web Vitals tanpa dependency eksternal.
 *
 * Mematuhi `modern-web-guidance` (`full-session-analytics`):
 * - Menggunakan `fetchLater()` bila didukung browser (Chrome/Edge 135+) dengan polyfill
 *   resmi berbasis `visibilitychange` + `fetch(..., { keepalive: true })` / `sendBeacon`
 *   agar halaman tetap memenuhi syarat bfcache dan seluruh sesi terekam andal.
 * - Mengamati LCP, INP, CLS, dan TTFB via native `PerformanceObserver` (`buffered: true`).
 * - Mengabaikan path portal internal (`/admin`, `/as`, `/see`).
 */

type MetricName = "LCP" | "INP" | "CLS" | "TTFB";
type MetricRating = "good" | "needs-improvement" | "poor";

type FetchLaterInit = RequestInit & { activateAfter?: number };
type FetchLaterResult = { readonly activated: boolean };
type FetchLaterFn = (input: RequestInfo | URL, init?: FetchLaterInit) => FetchLaterResult;

const VITALS_ENDPOINT = "/api/public/analytics/vitals";

let started = false;

function ensureFetchLaterPolyfill(): FetchLaterFn | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const g = globalThis as typeof globalThis & { fetchLater?: FetchLaterFn };
  if (typeof g.fetchLater === "function") return g.fetchLater;

  g.fetchLater = function fetchLaterPolyfill(
    url: RequestInfo | URL,
    init: FetchLaterInit = {},
  ): FetchLaterResult {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    let activated = false;

    function sendNow() {
      if (!(init.signal && init.signal.aborted)) {
        if ("keepalive" in Request.prototype || init.method !== "POST" || init.headers) {
          void fetch(url, Object.assign({}, init, { keepalive: true })).catch(() => {});
          activated = true;
        } else if (typeof navigator.sendBeacon === "function") {
          activated = navigator.sendBeacon(String(url), init.body as BodyInit | null);
        }
      }
      destroy();
    }

    function destroy() {
      document.removeEventListener("visibilitychange", sendNow);
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    }

    if (document.visibilityState === "hidden") {
      queueMicrotask(sendNow);
    } else {
      document.addEventListener("visibilitychange", sendNow);
      if (typeof init.activateAfter === "number" && init.activateAfter >= 0) {
        timeoutHandle = setTimeout(sendNow, init.activateAfter);
      }
    }

    if (init.signal) {
      init.signal.addEventListener("abort", destroy);
    }

    return {
      get activated() {
        return activated;
      },
    };
  };

  return g.fetchLater;
}

function rateMetric(name: MetricName, value: number): MetricRating {
  if (name === "LCP") return value <= 2500 ? "good" : value <= 4000 ? "needs-improvement" : "poor";
  if (name === "INP") return value <= 200 ? "good" : value <= 500 ? "needs-improvement" : "poor";
  if (name === "CLS") return value <= 0.1 ? "good" : value <= 0.25 ? "needs-improvement" : "poor";
  return value <= 800 ? "good" : value <= 1800 ? "needs-improvement" : "poor";
}

function isSkippedPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/as" ||
    lower.startsWith("/as/") ||
    lower === "/see" ||
    lower.startsWith("/see/")
  );
}

export function initWebVitalsRum(): void {
  if (started || typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return;
  }
  const initialPath = window.location.pathname || "/";
  if (isSkippedPath(initialPath)) return;
  const fetchLaterFn = ensureFetchLaterPolyfill();
  if (!fetchLaterFn) return;

  started = true;

  const collected = new Map<MetricName, number>();
  let controller: AbortController | null = null;

  function scheduleBeacon(): void {
    if (collected.size === 0) return;
    if (controller) controller.abort();
    controller = new AbortController();

    const metrics = Array.from(collected.entries()).map(([name, value]) => ({
      name,
      value: name === "CLS" ? Math.round(value * 1000) / 1000 : Math.round(value),
      rating: rateMetric(name, value),
    }));

    try {
      fetchLaterFn!(VITALS_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: initialPath.slice(0, 200), metrics }),
        signal: controller.signal,
      });
    } catch {
      // Abaikan quota error agar tidak pernah mengganggu pengalaman halaman
    }
  }

  function record(name: MetricName, value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    const prev = collected.get(name);
    if (prev !== undefined && Math.abs(prev - value) < (name === "CLS" ? 0.005 : 5)) return;
    collected.set(name, value);
    scheduleBeacon();
  }

  // 1. TTFB dari Navigation Timing
  try {
    const nav = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (nav && nav.responseStart > 0) {
      record("TTFB", nav.responseStart);
    }
  } catch {
    /* abaikan */
  }

  // 2. LCP
  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) record("LCP", last.startTime);
    });
    lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
  } catch {
    /* abaikan */
  }

  // 3. CLS (akumulasi shift tanpa input terbaru)
  try {
    let clsValue = 0;
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<
        PerformanceEntry & { hadRecentInput?: boolean; value?: number }
      >) {
        if (!entry.hadRecentInput && typeof entry.value === "number") {
          clsValue += entry.value;
        }
      }
      record("CLS", clsValue);
    });
    clsObs.observe({ type: "layout-shift", buffered: true });
  } catch {
    /* abaikan */
  }

  // 4. INP (durasi interaksi terburuk)
  try {
    let maxInp = 0;
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<
        PerformanceEntry & { interactionId?: number }
      >) {
        if (entry.interactionId && entry.duration > maxInp) {
          maxInp = entry.duration;
        }
      }
      if (maxInp > 0) record("INP", maxInp);
    });
    inpObs.observe({
      type: "event",
      buffered: true,
      durationThreshold: 40,
    } as PerformanceObserverInit);
  } catch {
    /* abaikan */
  }
}
