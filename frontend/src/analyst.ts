import type { Ratings } from "./api";

export type Split = { bullish: number; neutral: number; bearish: number; total: number };

export const split = (r: Ratings): Split => ({
  bullish: r.strong_buy + r.buy,
  neutral: r.hold,
  bearish: r.sell + r.strong_sell,
  total: r.strong_buy + r.buy + r.hold + r.sell + r.strong_sell,
});

/** Which of `cells` squares a value lands in on a low-high scale. Values outside the
 *  range clamp to the end cells; `off` says which side they fell off. */
export function cellOf(
  value: number,
  low: number,
  high: number,
  cells: number,
): { index: number; off: "below" | "above" | null } {
  const raw = Math.floor(((value - low) / (high - low)) * cells);
  return {
    index: Math.min(cells - 1, Math.max(0, raw)),
    off: value < low ? "below" : value > high ? "above" : null,
  };
}
