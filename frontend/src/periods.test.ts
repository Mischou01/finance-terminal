import { describe, expect, test } from "bun:test";
import type { CompanyRow, SectorSummary } from "./api";
import { overPeriod, periodOf, periodReturn } from "./periods";

const company = (symbol: string, market_weight: number | null): CompanyRow => ({
  symbol, name: null, price: null, change_percent: 9, market_cap: null,
  market_weight, ytd_return: null, target_price: null, rating: null,
});

const sector: SectorSummary = {
  key: "technology", name: "Technology", market_cap: null, market_weight: 0.3,
  companies_count: null, industries_count: null, change_percent: 1, as_of: null,
  top_companies: [company("A", 0.75), company("B", 0.25), company("C", 0.5)],
};

describe("periodReturn", () => {
  test("measures from the close before the window", () => {
    expect(periodReturn({ close: [105, 110], previous_close: 100, change_percent: null })).toBeCloseTo(10);
  });
  test("is null without a baseline", () => {
    expect(periodReturn({ close: [1, 2], previous_close: null, change_percent: null })).toBeNull();
    expect(periodReturn(undefined)).toBeNull();
  });
});

describe("overPeriod", () => {
  const [s] = overPeriod([sector], {
    A: { close: [110], previous_close: 100, change_percent: null }, // +10
    B: { close: [90], previous_close: 100, change_percent: null }, // -10
    // C has no spark: excluded from the mean, not counted as flat
  });

  test("replaces each company's move with its period return", () => {
    expect(s.top_companies.map((c) => c.change_percent)).toEqual([
      expect.closeTo(10), expect.closeTo(-10), null,
    ]);
  });

  test("weights the sector by market weight over companies that have a return", () => {
    expect(s.change_percent).toBeCloseTo(5); // (10*.75 - 10*.25) / 1.0
  });

  test("does not touch the input", () => {
    expect(sector.change_percent).toBe(1);
    expect(sector.top_companies[0].change_percent).toBe(9);
  });
});

test("unknown period ids fall back to the day", () => {
  expect(periodOf("bogus").id).toBe("day");
  expect(periodOf(null).id).toBe("day");
});
