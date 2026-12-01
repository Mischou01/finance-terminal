import type { SectorSummary, Spark } from "./api";

export type Period = "day" | "1w" | "1m" | "3m" | "ytd" | "1y";

/** `range` is Yahoo's; `scale` widens the colour band, roughly with the square root of
 *  time, since typical moves grow that way: a 4% day is large, a 4% month is not. */
export const PERIODS: { id: Period; label: string; range: string; scale: number }[] = [
  { id: "day", label: "Day", range: "1d", scale: 1 },
  { id: "1w", label: "1W", range: "5d", scale: 2.5 },
  { id: "1m", label: "1M", range: "1mo", scale: 5 },
  { id: "3m", label: "3M", range: "3mo", scale: 8 },
  { id: "ytd", label: "YTD", range: "ytd", scale: 15 },
  { id: "1y", label: "1Y", range: "1y", scale: 15 },
];

export const periodOf = (id: string | null): (typeof PERIODS)[number] =>
  PERIODS.find((p) => p.id === id) ?? PERIODS[0];

/** Return over the spark's window in percent points, measured from the close before
 *  the window opened, so the first day's move counts. */
export function periodReturn(s: Spark | undefined): number | null {
  if (!s?.previous_close || !s.close.length) return null;
  return (s.close[s.close.length - 1] / s.previous_close - 1) * 100;
}

/**
 * The sectors with every move replaced by its return over the period. A sector's own
 * figure is the cap-weighted mean of the companies it carries -- the same proxy its day
 * move uses -- and companies without a return are left out of it rather than counted
 * as flat.
 */
export function overPeriod(sectors: SectorSummary[], sparks: Record<string, Spark>): SectorSummary[] {
  return sectors.map((s) => {
    const companies = s.top_companies.map((c) => ({ ...c, change_percent: periodReturn(sparks[c.symbol]) }));
    const weighted = companies.filter((c) => c.change_percent !== null && c.market_weight);
    const total = weighted.reduce((a, c) => a + c.market_weight!, 0);
    const change = total
      ? weighted.reduce((a, c) => a + c.change_percent! * c.market_weight!, 0) / total
      : null;
    return { ...s, top_companies: companies, change_percent: change };
  });
}
