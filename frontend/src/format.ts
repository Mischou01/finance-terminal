export const pct = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined ? "—" : `${(v * 100).toFixed(digits)}%`;

/** Yahoo returns day moves already scaled to percent, unlike its ratio fields. */
export const pctPoints = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;

export const compact = (v: number | null | undefined): string => {
  if (v === null || v === undefined) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v.toFixed(2);
};

export const price = (v: number | null | undefined): string =>
  v === null || v === undefined
    ? "—"
    : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Colour is reserved for direction; null reads as neutral, never as flat. */
export const tone = (v: number | null | undefined): string =>
  v === null || v === undefined ? "text-[var(--color-ink-2)]" : v >= 0 ? "text-[var(--color-up)]" : "text-[var(--color-down)]";

/** A bare clock reads as today; after a close or over a weekend that is wrong, so
 *  any stamp from an earlier day carries its date. Rendered in the viewer's zone. */
export const asOf = (epochSeconds: number): string => {
  const t = new Date(epochSeconds * 1000);
  const clock: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
  return t.toDateString() === new Date().toDateString()
    ? t.toLocaleTimeString([], clock)
    : t.toLocaleString([], { weekday: "short", month: "short", day: "numeric", ...clock });
};

/** An amount in a currency, e.g. "€12,345.67". `signed` adds "+" to gains. */
export const money = (v: number | null | undefined, currency: string, signed = false): string => {
  if (v === null || v === undefined) return "—";
  const s = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(v);
  return signed && v > 0 ? `+${s}` : s;
};
