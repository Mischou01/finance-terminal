import { describe, expect, test } from "bun:test";
import type { HoldingQuote } from "./api";
import { againstBenchmark, asSectors, OTHER, price, versusMarket } from "./portfolio";

const h = (o: Partial<HoldingQuote> & { symbol: string }): HoldingQuote => ({
  shares: 1, cost: 0, name: null, currency: "EUR", quote_type: "EQUITY", sector: null,
  price: null, change: null, change_percent: null, fx: 1, market_time: null, ...o,
});

const book = [
  h({ symbol: "AAPL", shares: 2, cost: 300, price: 200, change: 10, change_percent: 5.26, fx: 0.9, sector: "Technology" }),
  h({ symbol: "SAP.DE", shares: 1, cost: 200, price: 180, change: -2, change_percent: -1.1, sector: "Technology" }),
  h({ symbol: "VWCE.DE", shares: 1, cost: 100, price: 120, change: 0, change_percent: 0, sector: "Funds" }),
  h({ symbol: "7203.T", shares: 10, cost: 50, price: 2500, fx: null }),
];

describe("price", () => {
  const { rows, totals } = price(book, {});
  const by = Object.fromEntries(rows.map((r) => [r.symbol, r]));

  test("values each holding in the base currency", () => {
    expect(by.AAPL.value).toBeCloseTo(360); // 2 * 200 * 0.9
    expect(by.AAPL.pnl).toBeCloseTo(60);
    expect(by.AAPL.pnl_percent).toBeCloseTo(20);
    expect(by.AAPL.day_pnl).toBeCloseTo(18);
  });

  test("leaves unpriceable holdings out of totals and names them", () => {
    expect(by["7203.T"].value).toBeNull();
    expect(totals.unpriced).toEqual(["7203.T"]);
    expect(totals.value).toBeCloseTo(660);
    expect(totals.cost).toBeCloseTo(600); // the unpriced lot's cost is not counted either
    expect(totals.pnl_percent).toBeCloseTo(10);
  });

  test("day percent is against the opening value", () => {
    expect(totals.day_pnl).toBeCloseTo(16);
    expect(totals.day_percent).toBeCloseTo((16 / 644) * 100);
  });

  test("weights sum to one over priced holdings", () => {
    expect(rows.reduce((a, r) => a + (r.weight ?? 0), 0)).toBeCloseTo(1);
  });

  test("a tick re-prices a holding", () => {
    const t = price(book, { AAPL: { symbol: "AAPL", price: 210, change: 20, change_percent: 10.5, time: null } });
    expect(t.rows[0].value).toBeCloseTo(378);
    expect(t.rows[0].day_pnl).toBeCloseTo(36);
  });
});

describe("asSectors", () => {
  const sectors = asSectors(price([...book, h({ symbol: "X", price: 10 })], {}).rows);
  const tech = sectors.find((s) => s.name === "Technology")!;

  test("groups holdings by sector with unknowns under Other", () => {
    expect(sectors.map((s) => s.name).sort()).toEqual(["Funds", OTHER, "Technology"]);
  });

  test("company weights are shares of their sector", () => {
    expect(tech.top_companies.reduce((a, c) => a + c.market_weight!, 0)).toBeCloseTo(1);
    expect(tech.market_cap).toBeCloseTo(540);
  });

  test("sector day move is value-weighted", () => {
    expect(tech.change_percent).toBeCloseTo((5.26 * 360 - 1.1 * 180) / 540);
  });
});

test("versusMarket includes buckets the market lacks and sorts by the larger weight", () => {
  const rows = versusMarket(
    [{ name: "Funds", market_weight: 0.6 } as never, { name: "Technology", market_weight: 0.4 } as never],
    [{ name: "Technology", market_weight: 0.3 }, { name: "Energy", market_weight: 0.05 }],
  );
  expect(rows).toEqual([
    { name: "Funds", mine: 0.6, market: null },
    { name: "Technology", mine: 0.4, market: 0.3 },
    { name: "Energy", mine: 0, market: 0.05 },
  ]);
});

describe("againstBenchmark", () => {
  const { rows } = price(book, {});
  const snap = {
    base: "EUR",
    benchmark: { symbol: "VWCE.DE", name: null, currency: "EUR", price: 100, fx: 1 },
    holdings: [
      { symbol: "AAPL", shares: 2, cost: 300, bench_units: 4 }, // mine 360, bench 400
      { symbol: "SAP.DE", shares: 1, cost: 200, bench_units: 1.5 }, // mine 180, bench 150
    ],
    series: [], undated: [], unpriced: [],
  };

  test("compares the same money both ways, per holding and in total", () => {
    const { bySymbol, total } = againstBenchmark(rows, snap, undefined);
    expect(bySymbol.AAPL.mine_percent).toBeCloseTo(20);
    expect(bySymbol.AAPL.bench_percent).toBeCloseTo(33.33);
    expect(bySymbol.AAPL.lead).toBeCloseTo(-13.33);
    expect(bySymbol["SAP.DE"].lead).toBeCloseTo(-10 - -25);
    expect(total.mine).toBeCloseTo(540);
    expect(total.bench).toBeCloseTo(550);
    expect(total.lead).toBeCloseTo((540 / 500 - 1) * 100 - (550 / 500 - 1) * 100);
  });

  test("a benchmark tick re-prices the benchmark side", () => {
    const { total } = againstBenchmark(rows, snap, { symbol: "VWCE.DE", price: 110, change: null, change_percent: null, time: null });
    expect(total.bench).toBeCloseTo(605);
  });

  test("an unpriceable holding blanks the total instead of understating it", () => {
    const { total } = againstBenchmark(rows, { ...snap, holdings: [...snap.holdings, { symbol: "7203.T", shares: 1, cost: 10, bench_units: 1 }] }, undefined);
    expect(total.mine).toBeNull();
  });
});
