import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import type { Lot, Suggestion } from "../api";
import { api, ApiError, benchmarkApi, portfolioApi } from "../api";
import { asOf, money, pct, pctPoints, tone } from "../format";
import { useLive } from "../live";
import {
  againstBenchmark, asSectors, BENCHMARKS, benchLabel, type Holding, price, type Versus as Lead, versusMarket,
} from "../portfolio";
import { useOpenSymbol } from "../symbol-context";
import { Benchmark } from "./Benchmark";
import { type Column, DataTable } from "./DataTable";
import { TableSkeleton } from "./Loading";
import { Mosaic } from "./Mosaic";
import { Failed } from "./SectorPanel";
import { LivePrice, SymbolCell } from "./ui";

export function Portfolio() {
  const qc = useQueryClient();
  const open = useOpenSymbol();
  const [sector, setSector] = useState<string | null>(null);
  const [hidden, setHidden] = useHidden();
  const amount = (s: string) => (hidden ? MASK : s);

  const snap = useQuery({ queryKey: ["portfolio"], queryFn: portfolioApi.get, refetchInterval: 60_000 });
  const market = useQuery({ queryKey: ["sectors"], queryFn: api.sectors });
  const holdings = useMemo(() => snap.data?.holdings ?? [], [snap.data]);
  const [benchSymbol, setBenchSymbol] = useStored(BENCH_KEY, BENCHMARKS[0].symbol);
  const ticks = useLive([...holdings.map((h) => h.symbol), benchSymbol]);
  const bench = useQuery({
    queryKey: ["benchmark", benchSymbol],
    queryFn: () => benchmarkApi.get(benchSymbol),
    enabled: holdings.length > 0,
    placeholderData: (prev) => prev,
    retry: false,
  });

  const { rows, totals } = useMemo(() => price(holdings, ticks), [holdings, ticks]);
  const sectors = useMemo(() => asSectors(rows), [rows]);
  const versus = useMemo(() => versusMarket(sectors, market.data ?? []), [sectors, market.data]);
  const leads = useMemo(
    () => (bench.data && !bench.error ? againstBenchmark(rows, bench.data, ticks[bench.data.benchmark.symbol]) : null),
    [rows, bench.data, bench.error, ticks],
  );

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["portfolio"] });
    qc.invalidateQueries({ queryKey: ["benchmark"] });
  };
  const remove = useMutation({ mutationFn: portfolioApi.remove, onSuccess: refresh });

  if (snap.isLoading) return <TableSkeleton rows={8} />;
  if (snap.error) return <Failed message={String(snap.error)} />;
  const { base, lots } = snap.data!;
  const shown = sector ? rows.filter((r) => (r.sector ?? "Other") === sector) : rows;
  const stamp = Math.max(0, ...rows.map((r) => ticks[r.symbol]?.time ?? r.market_time ?? 0));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <header className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-[var(--color-rule)] px-4 py-3">
        <h1 className="text-[15px] font-semibold">Portfolio</h1>
        {lots.length > 0 && (
          <>
            {!hidden && <Figure label="Value" value={money(totals.value, base)} />}
            <Figure
              label="Today"
              value={hidden ? pctPoints(totals.day_percent) : `${money(totals.day_pnl, base, true)} (${pctPoints(totals.day_percent)})`}
              tone={tone(totals.day_pnl)}
            />
            <Figure
              label="Total return"
              value={hidden ? pctPoints(totals.pnl_percent) : `${money(totals.pnl, base, true)} (${pctPoints(totals.pnl_percent)})`}
              tone={tone(totals.pnl)}
            />
            {!hidden && <Figure label="Paid" value={money(totals.cost, base)} />}
          </>
        )}
        <span className="ml-auto flex items-baseline gap-4">
          {stamp > 0 && (
            <span className="num text-[11px] text-[var(--color-ink-3)]">Prices as of {asOf(stamp)}</span>
          )}
          <button
            onClick={() => setHidden(!hidden)}
            aria-pressed={hidden}
            title="Hide every amount and share count, keep percentages (for screen sharing)"
            className="border px-2 py-0.5 text-[11px] font-medium transition-colors"
            style={{
              borderColor: hidden ? "var(--color-brass)" : "var(--color-rule)",
              color: hidden ? "var(--color-brass)" : "var(--color-ink-2)",
            }}
          >
            {hidden ? "Amounts hidden" : "Hide amounts"}
          </button>
        </span>
      </header>

      {totals.unpriced.length > 0 && (
        <p className="border-b border-[var(--color-rule)] px-4 py-2 text-[11px] text-[var(--color-down)]">
          Left out of the totals, no price or exchange rate: {totals.unpriced.join(", ")}.
        </p>
      )}

      {sectors.length > 0 && (
        <div className="grid shrink-0 grid-cols-1 gap-3 p-3 lg:grid-cols-[2fr_1fr]">
          <div className="h-[260px]">
            <Mosaic
              // Tile area already shows proportions; only the absolute figures go.
              sectors={hidden ? sectors.map((s) => ({ ...s, market_cap: null })) : sectors}
              selected={sector}
              onSelect={(k) => setSector((s) => (s === k ? null : k))}
              describe={(s) => `${hidden ? "" : `${money(s.market_cap, base)}, `}${pct(s.market_weight, 1)} of portfolio`}
            />
          </div>
          <Versus rows={versus} />
        </div>
      )}

      {lots.length > 0 && (
        <Benchmark
          symbol={benchSymbol}
          onPick={setBenchSymbol}
          data={bench.data}
          error={bench.error}
          loading={bench.isFetching}
          total={leads?.total ?? null}
          base={base}
          amount={amount}
        />
      )}

      <div className="border-t border-[var(--color-rule)]">
        {sector && (
          <button
            onClick={() => setSector(null)}
            className="px-4 pt-2 text-[11px] font-medium text-[var(--color-brass)] hover:underline"
          >
            Showing {sector} only, show all
          </button>
        )}
        {rows.length > 0 && (
          <DataTable
            rows={shown}
            rowKey={(r) => r.symbol}
            onRowClick={(r) => open(r.symbol)}
            initialSort={{ key: "value", dir: "desc" }}
            columns={holdingColumns(base, amount, leads?.bySymbol ?? null, benchLabel(benchSymbol))}
          />
        )}
      </div>

      <Lots lots={lots} base={base} amount={amount} onAdded={refresh} onRemove={(id) => remove.mutate(id)} />
    </div>
  );
}

function Figure({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-[11px] text-[var(--color-ink-3)]">{label}</span>
      <span className={`num text-[14px] font-semibold ${tone}`}>{value}</span>
    </span>
  );
}

/** Two bars per sector so over- and under-weights read at a glance. The market is
 *  Yahoo's US sector weights; funds are their own bucket, not looked through. */
function Versus({ rows }: { rows: { name: string; mine: number; market: number | null }[] }) {
  const top = Math.max(0.01, ...rows.flatMap((r) => [r.mine, r.market ?? 0]));
  return (
    <section className="flex min-h-0 flex-col border border-[var(--color-rule)] bg-[var(--color-panel)]">
      <header className="flex items-baseline justify-between border-b border-[var(--color-rule)] px-3 py-1.5">
        <span className="text-[12px] font-semibold">You vs the US market</span>
        <span className="flex gap-3 text-[10px] text-[var(--color-ink-3)]">
          <Key color="var(--color-brass)" label="you" />
          <Key color="var(--color-ink-3)" label="market" />
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-1.5">
        {rows.map((r) => (
          <div key={r.name} className="grid grid-cols-[110px_1fr_44px] items-center gap-2 py-[3px]">
            <span className="truncate text-[11px] text-[var(--color-ink-2)]" title={r.name}>{r.name}</span>
            <div className="flex flex-col gap-[2px]">
              <Bar value={r.mine} of={top} color="var(--color-brass)" />
              <Bar value={r.market ?? 0} of={top} color="var(--color-ink-3)" />
            </div>
            <span className="num text-right text-[10.5px] text-[var(--color-ink-2)]">{pct(r.mine, 0)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Bar({ value, of, color }: { value: number; of: number; color: string }) {
  return <div className="h-[5px]" style={{ width: `${(value / of) * 100}%`, background: color }} />;
}

function Key({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="inline-block h-[6px] w-[10px]" style={{ background: color }} />
      {label}
    </span>
  );
}

function holdingColumns(
  base: string,
  amount: (s: string) => string,
  leads: Record<string, Lead> | null,
  bench: string,
): Column<Holding>[] {
  const signed = (v: number | null) => <span className={`num ${tone(v)}`}>{amount(money(v, base, true))}</span>;
  const cols: Column<Holding>[] = [
    { key: "symbol", header: "Symbol", width: 112, sort: (r) => r.symbol, render: (r) => <SymbolCell symbol={r.symbol} /> },
    { key: "name", header: "Name", sort: (r) => r.name,
      render: (r) => <span className="text-[var(--color-ink-2)]">{r.name}</span> },
    { key: "shares", header: "Shares", align: "right", width: 80, sort: (r) => r.shares,
      render: (r) => <span className="num">{amount(shareCount(r.shares))}</span> },
    { key: "price", header: "Price", align: "right", width: 110, sort: (r) => r.price,
      render: (r) => (
        <span className="flex items-baseline justify-end gap-1">
          <LivePrice value={r.price} />
          <span className="text-[10px] text-[var(--color-ink-3)]">{r.currency}</span>
        </span>
      ) },
    { key: "day", header: "Day", align: "right", width: 76, sort: (r) => r.change_percent,
      render: (r) => <span className={`num ${tone(r.change_percent)}`}>{pctPoints(r.change_percent)}</span> },
    { key: "daypnl", header: "Day P&L", align: "right", width: 100, sort: (r) => r.day_pnl, render: (r) => signed(r.day_pnl) },
    { key: "value", header: "Value", align: "right", width: 110, sort: (r) => r.value,
      render: (r) => <span className="num">{amount(money(r.value, base))}</span> },
    { key: "cost", header: "Paid", align: "right", width: 100, sort: (r) => r.cost,
      render: (r) => <span className="num text-[var(--color-ink-2)]">{amount(money(r.cost, base))}</span> },
    { key: "pnl", header: "Return", align: "right", width: 110, sort: (r) => r.pnl, render: (r) => signed(r.pnl) },
    { key: "pnlpct", header: "Return %", align: "right", width: 84, sort: (r) => r.pnl_percent,
      render: (r) => <span className={`num ${tone(r.pnl_percent)}`}>{pctPoints(r.pnl_percent, 1)}</span> },
    { key: "lead", header: `vs ${bench}`, align: "right", width: 96, sort: (r) => leads?.[r.symbol]?.lead,
      render: (r) => {
        const l = leads?.[r.symbol];
        if (!l) return <span className="text-[var(--color-ink-3)]" title="No purchase date">—</span>;
        return (
          <span
            className={`num ${tone(l.lead)}`}
            title={`${pctPoints(l.mine_percent, 1)} on your dated purchases vs ${pctPoints(l.bench_percent, 1)} in ${bench}`}
          >
            {l.lead === null ? "—" : `${l.lead >= 0 ? "+" : ""}${l.lead.toFixed(1)} pts`}
          </span>
        );
      } },
    { key: "weight", header: "Weight", align: "right", width: 70, sort: (r) => r.weight,
      render: (r) => <span className="num text-[var(--color-ink-2)]">{pct(r.weight, 1)}</span> },
  ];
  // Without a working comparison the column would only say "no date" for everything.
  return leads ? cols : cols.filter((c) => c.key !== "lead");
}

function Lots({
  lots,
  base,
  amount,
  onAdded,
  onRemove,
}: {
  lots: Lot[];
  base: string;
  amount: (s: string) => string;
  onAdded: () => void;
  onRemove: (id: number) => void;
}) {
  const [symbol, setSymbol] = useState("");
  const [shares, setShares] = useState("");
  const [cost, setCost] = useState("");
  const [date, setDate] = useState("");
  const add = useMutation({
    mutationFn: portfolioApi.add,
    onSuccess: () => {
      setSymbol("");
      setShares("");
      setCost("");
      setDate("");
      onAdded();
    },
  });

  const suggestions: Suggestion[] =
    add.error instanceof ApiError ? ((add.error.detail as { suggestions?: Suggestion[] })?.suggestions ?? []) : [];

  const submit = (e: FormEvent | null, pick?: string) => {
    e?.preventDefault();
    if (pick) setSymbol(pick);
    add.mutate({
      symbol: (pick ?? symbol).trim().toUpperCase(),
      shares: Number(shares),
      cost: Number(cost),
      ...(date ? { bought_on: date } : {}),
    });
  };

  const field = "border border-[var(--color-rule)] bg-transparent px-2 py-1 text-[11px] placeholder:text-[var(--color-ink-3)]";
  const columns: Column<Lot>[] = [
    { key: "symbol", header: "Symbol", width: 112, sort: (l) => l.symbol, render: (l) => <SymbolCell symbol={l.symbol} /> },
    { key: "shares", header: "Shares", align: "right", width: 90, sort: (l) => l.shares,
      render: (l) => <span className="num">{amount(shareCount(l.shares))}</span> },
    { key: "cost", header: "Paid", align: "right", width: 110, sort: (l) => l.cost,
      render: (l) => <span className="num">{amount(money(l.cost, base))}</span> },
    { key: "date", header: "Bought", width: 110, sort: (l) => l.bought_on,
      render: (l) => <span className="num text-[var(--color-ink-2)]">{l.bought_on ?? "—"}</span> },
    { key: "remove", header: "", align: "right",
      render: (l) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`Remove ${amount(shareCount(l.shares))} ${l.symbol} bought for ${amount(money(l.cost, base))}?`)) onRemove(l.id);
          }}
          className="text-[11px] text-[var(--color-ink-3)] hover:text-[var(--color-down)]"
        >
          Remove
        </button>
      ) },
  ];

  return (
    <section className="border-t border-[var(--color-rule)]">
      <div className="px-4 pt-3">
        <h2 className="text-[13px] font-semibold">Purchases</h2>
        <p className="mt-0.5 max-w-[80ch] text-[11px] leading-relaxed text-[var(--color-ink-3)]">
          One row per buy. Enter what you paid in total in {base}, fees included, as your broker
          statement shows it; returns then include currency moves without tracking past rates.
          Use Yahoo symbols: SAP.DE for Xetra, VWCE.DE for an ETF, VOD.L for London, BTC-USD.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Symbol" required
          className={`${field} w-[110px] uppercase placeholder:normal-case`} />
        <input value={shares} onChange={(e) => setShares(e.target.value)} placeholder="Shares" required
          type="number" step="any" min="0" className={`${field} num w-[90px]`} />
        <input value={cost} onChange={(e) => setCost(e.target.value)} placeholder={`Total paid (${base})`} required
          type="number" step="any" min="0" className={`${field} num w-[130px]`} />
        <input value={date} onChange={(e) => setDate(e.target.value)} type="date" title="Purchase date (optional)"
          className={`${field} num w-[130px] text-[var(--color-ink-2)]`} />
        <button type="submit" disabled={add.isPending}
          className="border border-[var(--color-brass)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-brass)] disabled:opacity-50">
          {add.isPending ? "Checking…" : "Add"}
        </button>
        {add.error && <span className="text-[11px] text-[var(--color-down)]">{add.error.message}</span>}
        {suggestions.length > 0 && (
          <span className="flex items-center gap-1.5 text-[11px] text-[var(--color-ink-3)]">
            Did you mean
            {suggestions.map((s) => (
              <button
                key={s.symbol}
                type="button"
                onClick={() => submit(null, s.symbol)}
                title={`Add as ${s.symbol}${s.name ? ` (${s.name}${s.exchange ? `, ${s.exchange}` : ""})` : ""}`}
                className="border border-[var(--color-rule)] px-1.5 py-0.5 font-semibold text-[var(--color-ink)] hover:border-[var(--color-brass)]"
              >
                {s.symbol}
                {s.exchange && <span className="ml-1 font-normal text-[var(--color-ink-3)]">{s.exchange}</span>}
              </button>
            ))}
          </span>
        )}
      </form>
      {lots.length > 0 ? (
        <DataTable rows={lots} rowKey={(l) => String(l.id)} columns={columns} />
      ) : (
        <p className="px-4 pb-6 text-[12px] text-[var(--color-ink-3)]">
          No purchases yet. Add one above and the map, the comparison and the totals fill in.
        </p>
      )}
    </section>
  );
}

const MASK = "•••";
const HIDDEN_KEY = "ft.portfolio.hidden";
const BENCH_KEY = "ft.portfolio.benchmark";

function useStored(key: string, fallback: string): [string, (v: string) => void] {
  const [value, set] = useState(() => localStorage.getItem(key) ?? fallback);
  return [
    value,
    (v) => {
      localStorage.setItem(key, v);
      set(v);
    },
  ];
}

const shareCount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });

/** Remembered across restarts, so a screen share started with amounts hidden does not
 *  reveal them on the next launch. */
function useHidden(): [boolean, (v: boolean) => void] {
  const [hidden, set] = useState(() => localStorage.getItem(HIDDEN_KEY) === "1");
  return [
    hidden,
    (v) => {
      localStorage.setItem(HIDDEN_KEY, v ? "1" : "0");
      set(v);
    },
  ];
}
