import { useEffect, useRef } from "react";

import { fmtPriceUsd, useTrences } from "./trences-context";

export type OhlcvBar = {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export function TrencesOhlcvChart({
  candles,
  height = 220,
  emptyLabel = "Belum cukup data candlestick OHLCV untuk pasangan ini.",
}: {
  candles: OhlcvBar[];
  height?: number;
  emptyLabel?: string;
}) {
  const { resolvedTheme } = useTrences();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !candles || candles.length < 2) return;

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let chartInstance: { remove: () => void; applyOptions: (o: Record<string, unknown>) => void } | null = null;

    const isDark = resolvedTheme === "dark";
    const bgColor = isDark ? "#121317" : "#ffffff";
    const textColor = isDark ? "#a1a9b8" : "#525d6d";
    const gridColor = isDark ? "#1e2129" : "#f1f4f8";
    const borderColor = isDark ? "#232731" : "#eaeef3";
    const upColor = isDark ? "#10b981" : "#0e7c71";
    const downColor = isDark ? "#f87171" : "#dc2626";
    const crossColor = isDark ? "#2dd4bf" : "#111418";

    void import("lightweight-charts").then(({ CandlestickSeries, ColorType, createChart }) => {
      if (disposed || !el) return;

      const bySec = new Map<number, OhlcvBar>();
      for (const c of candles) {
        const sec = c.ts > 1e12 ? Math.floor(c.ts / 1000) : Math.floor(c.ts);
        if (!Number.isFinite(sec) || sec <= 0) continue;
        bySec.set(sec, c);
      }
      const sorted = Array.from(bySec.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([time, c]) => ({
          time: time as any,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));

      if (sorted.length < 2) return;

      const chart = createChart(el, {
        width: el.clientWidth || 560,
        height,
        layout: {
          background: { type: ColorType.Solid, color: bgColor },
          textColor,
          fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace',
          fontSize: 10,
        },
        grid: {
          vertLines: { color: gridColor },
          horzLines: { color: gridColor },
        },
        rightPriceScale: { borderColor },
        timeScale: { borderColor, timeVisible: true, secondsVisible: false },
        crosshair: {
          vertLine: { color: crossColor, width: 1, style: 2 },
          horzLine: { color: crossColor, width: 1, style: 2 },
        },
        localization: {
          priceFormatter: (p: number) => fmtPriceUsd(p),
        },
      });
      chartInstance = chart;

      const series = chart.addSeries(CandlestickSeries, {
        upColor,
        downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
        priceFormat: {
          type: "custom",
          minMove: 0.00000001,
          formatter: (p: number) => fmtPriceUsd(p),
        },
      });

      series.setData(sorted);
      chart.timeScale().fitContent();

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver((entries) => {
          const w = entries[0]?.contentRect?.width;
          if (w && w > 0) chart.applyOptions({ width: Math.floor(w) });
        });
        resizeObserver.observe(el);
      }
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      chartInstance?.remove();
    };
  }, [candles, height, resolvedTheme]);

  if (!candles || candles.length < 2) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-[var(--trn-border)] bg-[var(--trn-surface)] text-xs text-[var(--trn-ink-dim)]"
        style={{ height }}
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Grafik candlestick OHLCV interaktif"
      className="w-full overflow-hidden rounded-xl border border-[var(--trn-border)]"
      style={{ height }}
    />
  );
}
