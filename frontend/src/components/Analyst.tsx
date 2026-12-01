import type { Ratings } from "../api";
import { cellOf, split } from "../analyst";
import { price } from "../format";

const CELLS = 24;

/** Bullish / neutral / bearish as one bar, widths by analyst count, with the shift
 *  since three months ago underneath. */
export function RatingSplit({ now, prior }: { now: Ratings; prior: Ratings | null }) {
  const s = split(now);
  if (s.total === 0) return null;
  const old = prior ? split(prior) : null;
  const parts = [
    { key: "bullish", label: "Bullish", n: s.bullish, was: old?.bullish, color: "var(--color-up)" },
    { key: "neutral", label: "Neutral", n: s.neutral, was: old?.neutral, color: "var(--color-ink-3)" },
    { key: "bearish", label: "Bearish", n: s.bearish, was: old?.bearish, color: "var(--color-down)" },
  ];

  return (
    <div className="px-3 py-2">
      <div className="flex h-2.5 gap-px">
        {parts.map((p) =>
          p.n > 0 ? (
            <div
              key={p.key}
              title={`${p.label}: ${p.n}`}
              style={{ flex: p.n, background: p.color }}
            />
          ) : null,
        )}
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-2">
        {parts.map((p) => (
          <div key={p.key}>
            <div className="text-[10px] text-[var(--color-ink-3)]">{p.label}</div>
            <div className="num text-[12px]">
              {p.n}
              <span className="ml-1 text-[10px] text-[var(--color-ink-3)]">
                {Math.round((p.n / s.total) * 100)}%
              </span>
            </div>
            {p.was !== undefined && p.was !== p.n && (
              <div className="num text-[10px] text-[var(--color-ink-3)]">
                {p.n > p.was ? "▲" : "▼"} {Math.abs(p.n - p.was)} vs 3m ago
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Price targets as a row of squares from the lowest to the highest target. The
 *  consensus and the current price each occupy one; the squares between them are
 *  tinted for the distance the consensus implies. A price off the scale pins to the
 *  end square and says so. */
export function TargetScale({
  low,
  mean,
  high,
  current,
}: {
  low: number | null;
  mean: number | null;
  high: number | null;
  current: number | null;
}) {
  if (low === null || mean === null || high === null || high <= low)
    return <div className="px-3 py-2 text-[11px] text-[var(--color-ink-3)]">Not available</div>;

  const m = cellOf(mean, low, high, CELLS).index;
  const c = current === null ? null : cellOf(current, low, high, CELLS);
  const [from, to] = c ? [Math.min(c.index, m), Math.max(c.index, m)] : [m, m];
  const gap = c && c.index <= m ? "var(--color-up)" : "var(--color-down)";

  return (
    <div className="px-3 py-2">
      <div className="flex gap-[2px]" role="img" aria-label="Price target scale">
        {Array.from({ length: CELLS }, (_, i) => {
          const isMean = i === m;
          const isPrice = c?.index === i;
          const between = i > from && i < to;
          return (
            <div
              key={i}
              className="aspect-square flex-1 rounded-[1px]"
              style={{
                background: isPrice
                  ? "var(--color-brass)"
                  : isMean
                    ? "var(--color-ink)"
                    : between
                      ? `color-mix(in srgb, ${gap} 45%, transparent)`
                      : "var(--color-panel-2)",
              }}
              title={isPrice ? "current price" : isMean ? "consensus target" : undefined}
            />
          );
        })}
      </div>
      <div className="num mt-1.5 grid grid-cols-3 text-[11px]">
        <span>
          <span className="block text-[10px] text-[var(--color-ink-3)]">Low</span>
          {price(low)}
        </span>
        <span className="text-center">
          <span className="block text-[10px] text-[var(--color-ink-3)]">Consensus</span>
          {price(mean)}
        </span>
        <span className="text-right">
          <span className="block text-[10px] text-[var(--color-ink-3)]">High</span>
          {price(high)}
        </span>
      </div>
      <div className="mt-1.5 flex gap-3 text-[10px] text-[var(--color-ink-3)]">
        <Key color="var(--color-brass)" label={`Current ${price(current)}`} />
        <Key color="var(--color-ink)" label="Consensus" />
        {c?.off && (
          <span className="text-[var(--color-ink-2)]">
            price is {c.off === "above" ? "above the highest" : "below the lowest"} target
          </span>
        )}
      </div>
    </div>
  );
}

function Key({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="inline-block size-2 rounded-[1px]" style={{ background: color }} />
      {label}
    </span>
  );
}
