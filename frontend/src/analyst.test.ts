import { describe, expect, test } from "bun:test";
import { cellOf, split } from "./analyst";

describe("split", () => {
  test("folds five buckets into three", () => {
    const s = split({ strong_buy: 6, buy: 20, hold: 13, sell: 3, strong_sell: 3 });
    expect(s).toEqual({ bullish: 26, neutral: 13, bearish: 6, total: 45 });
  });
});

describe("cellOf", () => {
  test("the high end lands in the last cell, not past it", () => {
    expect(cellOf(100, 0, 100, 20)).toEqual({ index: 19, off: null });
    expect(cellOf(0, 0, 100, 20)).toEqual({ index: 0, off: null });
  });
  test("outside the range clamps and says which side", () => {
    expect(cellOf(150, 0, 100, 20)).toEqual({ index: 19, off: "above" });
    expect(cellOf(-5, 0, 100, 20)).toEqual({ index: 0, off: "below" });
  });
});
