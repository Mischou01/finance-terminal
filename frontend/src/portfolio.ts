import type { BenchmarkSnapshot, CompanyRow, HoldingQuote, SectorSummary } from "./api";
import type { Tick } from "./live";

export type Holding = HoldingQuote & {
  /** All in the base currency; null when the price or exchange rate is unknown. */
  value: number | null;
  day_pnl: number | null;
  pnl: number | null;
  pnl_percent: number | null;
  weight: number | null;
};

export type Totals = {
  value: number;
  cost: number;
  pnl: number;
  pnl_percent: number | null;
  day_pnl: number;
  day_percent: number | null;
  /** Holdings left out of the totals because they could not be priced. */
  unpriced: string[];
};

export const OTHER = "Other";

/** Accumulating Xetra listings: priced in EUR, dividends already inside the price, so
 *  each is what "just buying the index" would really have returned. */
export const BENCHMARKS = [
  { symbol: "VWCE.DE", label: "All-World" },
  { symbol: "EUNL.DE", label: "MSCI World" },
  { symbol: "SXR8.DE", label: "S&P 500" },
  { symbol: "SXRV.DE", label: "Nasdaq-100" },
];

export const benchLabel = (symbol: string) => BENCHMARKS.find((b) => b.symbol === symbol)?.label ?? symbol;

/** Re-price holdings with streamed ticks, then derive everything else from that. */
export function price(holdings: HoldingQuote[], ticks: Record<string, Tick>): { rows: Holding[]; totals: Totals } {
  const priced = holdings.map((h) => {
    const t = ticks[h.symbol];
    const q = t ? { ...h, price: t.price, change: t.change ?? h.change, change_percent: t.change_percent ?? h.change_percent } : h;
    const value = q.price !== null && q.fx !== null ? q.shares * q.price * q.fx : null;
    const day_pnl = q.change !== null && q.fx !== null ? q.shares * q.change * q.fx : null;
    const pnl = value !== null ? value - q.cost : null;
    return { ...q, value, day_pnl, pnl, pnl_percent: pnl !== null && q.cost > 0 ? (pnl / q.cost) * 100 : null };
  });

  const counted = priced.filter((h) => h.value !== null);
  const value = counted.reduce((a, h) => a + h.value!, 0);
  const cost = counted.reduce((a, h) => a + h.cost, 0);
  const day_pnl = counted.reduce((a, h) => a + (h.day_pnl ?? 0), 0);
  const opening = value - day_pnl;

  return {
    rows: priced.map((h) => ({ ...h, weight: h.value !== null && value ? h.value / value : null })),
    totals: {
      value,
      cost,
      pnl: value - cost,
      pnl_percent: cost > 0 ? ((value - cost) / cost) * 100 : null,
      day_pnl,
      day_percent: opening > 0 ? (day_pnl / opening) * 100 : null,
      unpriced: priced.filter((h) => h.value === null).map((h) => h.symbol),
    },
  };
}

/**
 * The portfolio in the shape the market map draws: sectors sized by their share of
 * the portfolio, each split into its holdings, each coloured by its day. Reusing the
 * map is the point -- the two read side by side with the same visual grammar.
 */
export function asSectors(rows: Holding[]): SectorSummary[] {
  const groups = new Map<string, Holding[]>();
  for (const h of rows) {
    if (!h.value || h.value <= 0) continue;
    const key = h.sector ?? OTHER;
    groups.set(key, [...(groups.get(key) ?? []), h]);
  }
  return [...groups].map(([name, hs]) => {
    const value = hs.reduce((a, h) => a + h.value!, 0);
    const moved = hs.filter((h) => h.change_percent !== null);
    const movedValue = moved.reduce((a, h) => a + h.value!, 0);
    const companies: CompanyRow[] = hs.map((h) => ({
      symbol: h.symbol,
      name: h.name,
      price: h.price,
      change_percent: h.change_percent,
      market_cap: h.value,
      market_weight: h.value! / value,
      ytd_return: null,
      target_price: null,
      rating: null,
    }));
    return {
      key: name,
      name,
      market_cap: value,
      market_weight: hs.reduce((a, h) => a + (h.weight ?? 0), 0),
      companies_count: hs.length,
      industries_count: null,
      change_percent: movedValue ? moved.reduce((a, h) => a + h.change_percent! * h.value!, 0) / movedValue : null,
      as_of: null,
      top_companies: companies,
    };
  });
}

/** Your weight beside the market's, per sector, heaviest first. Buckets the market
 *  has no figure for (funds, crypto) carry a null market weight. */
export function versusMarket(
  mine: SectorSummary[],
  market: { name: string; market_weight: number | null }[],
): { name: string; mine: number; market: number | null }[] {
  const names = new Set([...market.map((m) => m.name), ...mine.map((s) => s.name)]);
  return [...names]
    .map((name) => ({
      name,
      mine: mine.find((s) => s.name === name)?.market_weight ?? 0,
      market: market.find((m) => m.name === name)?.market_weight ?? null,
    }))
    .sort((a, b) => Math.max(b.mine, b.market ?? 0) - Math.max(a.mine, a.market ?? 0));
}

export type Versus = {
  symbol: string;
  cost: number;
  mine: number | null;
  bench: number | null;
  /** Percent returns on the same money, and the gap between them in points. */
  mine_percent: number | null;
  bench_percent: number | null;
  lead: number | null;
};

/**
 * Dated purchases valued now, both ways: as bought, and as if the same euros had gone
 * into the benchmark on the same days. Uses the already re-priced rows, so a streamed
 * tick moves both sides; the benchmark's own tick re-prices the other.
 */
export function againstBenchmark(
  rows: Holding[],
  snap: BenchmarkSnapshot,
  benchTick: Tick | undefined,
): { bySymbol: Record<string, Versus>; total: Versus } {
  const b = snap.benchmark;
  const benchPrice = benchTick?.price ?? b.price;
  const unit = benchPrice !== null && b.fx !== null ? benchPrice * b.fx : null;
  const live = Object.fromEntries(rows.map((r) => [r.symbol, r]));

  const make = (symbol: string, cost: number, mine: number | null, bench: number | null): Versus => {
    const mine_percent = mine !== null && cost > 0 ? (mine / cost - 1) * 100 : null;
    const bench_percent = bench !== null && cost > 0 ? (bench / cost - 1) * 100 : null;
    return {
      symbol, cost, mine, bench, mine_percent, bench_percent,
      lead: mine_percent !== null && bench_percent !== null ? mine_percent - bench_percent : null,
    };
  };

  const bySymbol: Record<string, Versus> = {};
  for (const h of snap.holdings) {
    const r = live[h.symbol];
    const mine = r && r.price !== null && r.fx !== null ? h.shares * r.price * r.fx : null;
    bySymbol[h.symbol] = make(h.symbol, h.cost, mine, unit !== null ? h.bench_units * unit : null);
  }
  const all = Object.values(bySymbol);
  const complete = all.every((v) => v.mine !== null && v.bench !== null);
  const total = make(
    "",
    all.reduce((a, v) => a + v.cost, 0),
    complete ? all.reduce((a, v) => a + v.mine!, 0) : null,
    complete ? all.reduce((a, v) => a + v.bench!, 0) : null,
  );
  return { bySymbol, total };
}
