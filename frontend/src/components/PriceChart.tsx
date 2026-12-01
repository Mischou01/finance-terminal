import { useQuery } from "@tanstack/react-query";
import {
  BaselineSeries,
  CandlestickSeries,
  createChart,
  LineStyle,
  type AutoscaleInfo,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { SPANS, type Span, tickerApi } from "../api";
import { compact, price } from "../format";
import { SessionMarks } from "./sessionMarks";

const C = {
  up: "#3dd68c",
  down: "#f2615c",
  ink2: "#94a8bd",
  ink3: "#5d7086",
  rule: "#243244",
  brass: "#e8a33d",
};

type Mode = "line" | "candles";

function tickFormat(span: Span, ts: number): string {
  const d = new Date(ts * 1000);
  if (span === "1D" || span === "5D" || span === "1M")
    return d.toLocaleString("en-US", {
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    });
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function PriceChart({ symbol }: { symbol: string }) {
  const [span, setSpan] = useState<Span>("1M");
  const [mode, setMode] = useState<Mode>("line");
  const [extended, setExtended] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Baseline" | "Candlestick"> | null>(null);
  const [hover, setHover] = useState<{ value: number; time: number } | null>(null);

  const q = useQuery({
    queryKey: ["candles", symbol, span],
    queryFn: () => tickerApi.candles(symbol, span),
  });

  /**
   * The reference every colour decision hangs off: the close before this window
   * opened. Above it the period is up, below it down -- which is why a red day can
   * still be green for most of its length.
   */
  const baseline = useMemo(() => {
    const pts = q.data?.points ?? [];
    return q.data?.previous_close ?? (pts.length ? pts[0].c : null);
  }, [q.data]);

  const session = q.data?.span === "1D" ? q.data.session : null;

  // The one-day fetch always carries extended hours; the toggle only trims them.
  const points = useMemo(() => {
    const all = q.data?.points ?? [];
    return session && !extended ? all.filter((p) => p.t >= session.start && p.t < session.end) : all;
  }, [q.data, session, extended]);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      layout: {
        background: { color: "transparent" },
        textColor: C.ink2,
        fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
        fontSize: 11,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: C.rule, style: LineStyle.Dotted } },
      rightPriceScale: { borderColor: C.rule, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: C.rule, timeVisible: true, secondsVisible: false },
      crosshair: {
        mode: 1,
        vertLine: { color: C.ink2, width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#243244" },
        horzLine: { color: C.ink2, width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#243244" },
      },
      handleScale: false,
      handleScroll: false,
      autoSize: true,
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !q.data || baseline === null) return;
    if (seriesRef.current) chart.removeSeries(seriesRef.current);

    let series: ISeriesApi<"Baseline" | "Candlestick">;
    if (mode === "candles") {
      const candles = chart.addSeries(CandlestickSeries, {
        upColor: C.up,
        downColor: C.down,
        borderUpColor: C.up,
        borderDownColor: C.down,
        wickUpColor: C.up,
        wickDownColor: C.down,
      });
      candles.setData(
        points
          .filter((p) => p.o !== null && p.h !== null && p.l !== null)
          .map((p) => ({
            time: p.t as UTCTimestamp,
            open: p.o!,
            high: p.h!,
            low: p.l!,
            close: p.c,
          })),
      );
      series = candles;
    } else {
      // Baseline series splits the fill and the stroke at `baseValue`, so the line
      // is green where it sits above the open and red where it falls below.
      const area = chart.addSeries(BaselineSeries, {
        baseValue: { type: "price", price: baseline },
        topLineColor: C.up,
        topFillColor1: `${C.up}44`,
        topFillColor2: `${C.up}05`,
        bottomLineColor: C.down,
        bottomFillColor1: `${C.down}05`,
        bottomFillColor2: `${C.down}44`,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      area.setData(points.map((p) => ({ time: p.t as UTCTimestamp, value: p.c })));
      series = area;
    }

    // Price lines do not count towards autoscale, so a gap leaves the line off-screen.
    series.applyOptions({
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const r = original();
        if (!r?.priceRange) return r;
        return {
          ...r,
          priceRange: {
            minValue: Math.min(r.priceRange.minValue, baseline),
            maxValue: Math.max(r.priceRange.maxValue, baseline),
          },
        };
      },
    });

    series.createPriceLine({
      price: baseline,
      color: C.ink3,
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      title: q.data.span === "1D" ? "prev close" : "open",
    });

    if (session && extended) {
      // Snap to real bars: the first one inside the session and the first one past it.
      const opens = points.find((p) => p.t >= session.start);
      const closes = points.find((p) => p.t >= session.end);
      const hasPre = opens !== undefined && opens.t > points[0].t;
      series.attachPrimitive(
        new SessionMarks(hasPre ? opens.t : null, closes?.t ?? null, C.ink3, `${C.ink3}1c`),
      );
    }

    seriesRef.current = series;
    chart.timeScale().fitContent();

    const onMove = (param: Parameters<Parameters<IChartApi["subscribeCrosshairMove"]>[0]>[0]) => {
      const point = param.seriesData.get(series) as
        | { value?: number; close?: number }
        | undefined;
      const value = point?.value ?? point?.close;
      if (!param.time || value === undefined) setHover(null);
      else setHover({ value, time: param.time as number });
    };
    chart.subscribeCrosshairMove(onMove);
    return () => chart.unsubscribeCrosshairMove(onMove);
  }, [q.data, points, session, extended, baseline, mode]);

  const last = points.at(-1)?.c ?? null;
  const shown = hover?.value ?? last;
  const delta = shown !== null && baseline ? ((shown - baseline) / baseline) * 100 : null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3">
        <div className="flex items-baseline gap-3">
          <span className="num text-[19px] font-semibold">{price(shown)}</span>
          {delta !== null && (
            <span className="num text-[13px]" style={{ color: delta >= 0 ? C.up : C.down }}>
              {delta >= 0 ? "+" : ""}
              {delta.toFixed(2)}% over {span}
            </span>
          )}
          <span className="text-[11px] text-[var(--color-ink-3)]">
            {hover ? tickFormat(span, hover.time) : `${q.data?.interval ?? ""} bars`}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {session && (
            <button
              onClick={() => setExtended((v) => !v)}
              aria-pressed={extended}
              title="Show pre-market and after-hours trading"
              className="rounded-[var(--radius)] border border-[var(--color-rule)] px-2 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                color: extended ? "var(--color-ground)" : "var(--color-ink-2)",
                background: extended ? "var(--color-brass)" : "transparent",
              }}
            >
              After-hours
            </button>
          )}
          <div className="flex overflow-hidden rounded-[var(--radius)] border border-[var(--color-rule)]">
            {(["line", "candles"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                aria-pressed={m === mode}
                className="px-2 py-0.5 text-[11px] font-medium capitalize transition-colors"
                style={{
                  color: m === mode ? "var(--color-ground)" : "var(--color-ink-2)",
                  background: m === mode ? "var(--color-brass)" : "transparent",
                }}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex gap-0.5">
            {SPANS.map((s) => (
              <button
                key={s}
                onClick={() => setSpan(s)}
                aria-pressed={s === span}
                className="rounded-[var(--radius)] px-2 py-0.5 text-[11px] font-medium transition-colors"
                style={{
                  color: s === span ? "var(--color-ground)" : "var(--color-ink-2)",
                  background: s === span ? "var(--color-brass)" : "transparent",
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative min-h-[220px] flex-1 px-2 pb-2">
        <div ref={box} className="h-full w-full" />
        {q.isLoading && (
          <p className="absolute inset-0 grid place-items-center text-[12px] text-[var(--color-ink-3)]">
            Loading {span} history…
          </p>
        )}
        {q.error && (
          <p className="absolute inset-0 grid place-items-center text-[12px] text-[var(--color-down)]">
            No price history for {symbol}.
          </p>
        )}
      </div>

      {q.data && (
        <p className="px-4 pb-2 text-[11px] text-[var(--color-ink-3)]">
          {points.length} bars · dotted line is the {span === "1D" ? "previous close" : "period open"} at{" "}
          {price(baseline)}
          {session && extended ? " · shaded area is outside regular hours" : ""}
          {q.data.points.at(-1)?.v ? ` · last volume ${compact(q.data.points.at(-1)!.v)}` : ""}
        </p>
      )}
    </div>
  );
}
