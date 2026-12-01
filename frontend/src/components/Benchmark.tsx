import { createChart, type IChartApi, LineSeries, LineStyle } from "lightweight-charts";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { BenchmarkSnapshot, Suggestion } from "../api";
import { ApiError } from "../api";
import { money, pctPoints, tone } from "../format";
import { BENCHMARKS, benchLabel, type Versus } from "../portfolio";

const C = { you: "#e8a33d", bench: "#94a8bd", ink2: "#94a8bd", rule: "#243244" };

export function Benchmark({
  symbol,
  onPick,
  data,
  error,
  loading,
  total,
  base,
  amount,
}: {
  symbol: string;
  onPick: (symbol: string) => void;
  data: BenchmarkSnapshot | undefined;
  error: Error | null;
  loading: boolean;
  total: Versus | null;
  base: string;
  amount: (s: string) => string;
}) {
  const [draft, setDraft] = useState("");
  const custom = !BENCHMARKS.some((b) => b.symbol === symbol);
  const suggestions: Suggestion[] =
    error instanceof ApiError ? ((error.detail as { suggestions?: Suggestion[] })?.suggestions ?? []) : [];
  const label = benchLabel(symbol);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) onPick(draft.trim().toUpperCase());
    setDraft("");
  };

  return (
    <section className="mx-3 mb-3 border border-[var(--color-rule)] bg-[var(--color-panel)]">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--color-rule)] px-3 py-1.5">
        <span className="text-[12px] font-semibold">Against a benchmark</span>
        <span className="text-[11px] text-[var(--color-ink-3)]">same money, same days</span>
        <div className="ml-auto flex flex-wrap items-center gap-1" role="group" aria-label="Benchmark">
          {BENCHMARKS.map((b) => (
            <Chip key={b.symbol} active={b.symbol === symbol} onClick={() => onPick(b.symbol)} title={b.symbol}>
              {b.label}
            </Chip>
          ))}
          {custom && (
            <Chip active onClick={() => {}} title={data?.benchmark.name ?? symbol}>
              {symbol}
            </Chip>
          )}
          <form onSubmit={submit}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Other symbol"
              spellCheck={false}
              className="ml-1 w-[96px] border-b border-[var(--color-rule)] bg-transparent py-0.5 text-[11px] uppercase outline-none placeholder:normal-case placeholder:text-[var(--color-ink-3)] focus:border-[var(--color-brass)]"
            />
          </form>
        </div>
      </header>

      {error ? (
        <div className="flex flex-wrap items-center gap-2 px-3 py-3 text-[11px]">
          <span className="text-[var(--color-down)]">{error.message}.</span>
          {suggestions.length > 0 && <span className="text-[var(--color-ink-3)]">Did you mean</span>}
          {suggestions.map((s) => (
            <Chip key={s.symbol} active={false} onClick={() => onPick(s.symbol)} title={s.name ?? s.symbol}>
              {s.symbol} <span className="text-[var(--color-ink-3)]">{s.exchange}</span>
            </Chip>
          ))}
          <Chip active={false} onClick={() => onPick(BENCHMARKS[0].symbol)} title="Back to the default">
            Use {BENCHMARKS[0].label}
          </Chip>
        </div>
      ) : !data ? (
        <p className="px-3 py-4 text-[11px] text-[var(--color-ink-3)]">{loading ? `Loading ${label}…` : ""}</p>
      ) : data.holdings.length === 0 ? (
        <p className="px-3 py-4 text-[11px] text-[var(--color-ink-3)]">
          Comparing needs purchase dates. Add the date when entering a purchase; purchases without
          one ({data.undated.join(", ") || "none yet"}) are left out.
        </p>
      ) : (
        <div className={`grid grid-cols-1 gap-3 p-3 lg:grid-cols-[260px_1fr] ${loading ? "opacity-60" : ""}`}>
          <Summary total={total} label={label} data={data} base={base} amount={amount} />
          <div className="h-[190px]">
            <BenchChart series={data.series} label={label} />
          </div>
        </div>
      )}
    </section>
  );
}

function Summary({
  total,
  label,
  data,
  base,
  amount,
}: {
  total: Versus | null;
  label: string;
  data: BenchmarkSnapshot;
  base: string;
  amount: (s: string) => string;
}) {
  const lead = total?.lead ?? null;
  const gap = total && total.mine !== null && total.bench !== null ? total.mine - total.bench : null;
  const left = [...data.undated.map((s) => `${s} (no date)`), ...data.unpriced.map((s) => `${s} (no price history)`)];
  return (
    <div className="flex flex-col gap-1.5 text-[11px]">
      <Line color={C.you} label="Your dated purchases" value={pctPoints(total?.mine_percent ?? null, 1)} />
      <Line color={C.bench} label={`Same money in ${label}`} value={pctPoints(total?.bench_percent ?? null, 1)} />
      <div className="mt-1 border-t border-[var(--color-rule)] pt-2">
        <div className={`num text-[17px] font-semibold ${tone(lead)}`}>
          {lead === null ? "—" : `${Math.abs(lead).toFixed(1)} pts ${lead >= 0 ? "ahead" : "behind"}`}
        </div>
        <div className="text-[var(--color-ink-2)]">
          {gap === null ? "" : `${amount(money(gap, base, true))} against holding ${label} instead`}
        </div>
      </div>
      <p className="mt-auto leading-relaxed text-[var(--color-ink-3)]">
        {left.length > 0 && <>Leaves out {left.join(", ")}. </>}
        Dividends you received are not recorded, so payers read slightly low.
      </p>
    </div>
  );
}

function Line({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="flex items-center gap-1.5 text-[var(--color-ink-2)]">
        <span className="inline-block h-[2px] w-[12px]" style={{ background: color }} />
        {label}
      </span>
      <span className="num text-[13px] font-semibold">{value}</span>
    </div>
  );
}

function Chip({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className="px-1.5 py-0.5 text-[11px] transition-colors"
      style={{
        color: active ? "var(--color-ground)" : "var(--color-ink-2)",
        background: active ? "var(--color-brass)" : "transparent",
      }}
    >
      {children}
    </button>
  );
}

/** Return on money in so far, for both. Plotted in percent rather than euros so the
 *  chart says nothing the privacy toggle would have to hide, and so a new purchase
 *  does not read as a jump in performance. */
function BenchChart({ series, label }: { series: BenchmarkSnapshot["series"]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      layout: { background: { color: "transparent" }, textColor: C.ink2, fontFamily: '"IBM Plex Sans", system-ui, sans-serif', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: C.rule, style: LineStyle.Dotted } },
      rightPriceScale: { borderColor: C.rule },
      timeScale: { borderColor: C.rule },
      localization: { priceFormatter: (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%` },
      handleScale: false,
      handleScroll: false,
      autoSize: true,
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const pct = (key: "mine" | "bench") =>
      series.filter((p) => p.invested > 0).map((p) => ({ time: p.day, value: (p[key] / p.invested - 1) * 100 }));
    const bench = chart.addSeries(LineSeries, { color: C.bench, lineWidth: 2, title: label, priceLineVisible: false });
    const mine = chart.addSeries(LineSeries, { color: C.you, lineWidth: 2, title: "You", priceLineVisible: false });
    bench.setData(pct("bench"));
    mine.setData(pct("mine"));
    mine.createPriceLine({ price: 0, color: C.rule, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
    chart.timeScale().fitContent();
    return () => {
      // On unmount the chart's own cleanup runs first and disposes it; removing series
      // from a disposed chart throws and takes the page down with it.
      if (!chartRef.current) return;
      chart.removeSeries(bench);
      chart.removeSeries(mine);
    };
  }, [series, label]);

  return <div ref={box} className="h-full w-full" />;
}
