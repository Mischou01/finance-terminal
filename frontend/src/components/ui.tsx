import { type ReactNode, useState } from "react";

import { price } from "../format";
import { useOpenSymbol } from "../symbol-context";
import { Logo } from "./Logo";

/** A ticker with its company's mark. The mark is what makes a fifty-row table
 *  scannable without reading it, so every symbol column uses this. */
export function SymbolCell({ symbol }: { symbol: string }) {
  return (
    <span className="flex items-center gap-2">
      <Logo symbol={symbol} />
      <span className="truncate font-semibold">{symbol}</span>
    </span>
  );
}

export function Panel({
  title,
  aside,
  children,
  className = "",
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel flex min-w-0 flex-col overflow-hidden ${className}`}>
      <header className="flex items-baseline justify-between border-b border-[var(--color-rule)] bg-[var(--color-panel)] px-3 py-1.5">
        <h3 className="text-[12px] font-semibold">{title}</h3>
        {aside && <span className="text-[11px] text-[var(--color-ink-3)]">{aside}</span>}
      </header>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-[var(--color-rule)]/60 px-3 py-1">
      <span className="text-[11px] text-[var(--color-ink-2)]">{label}</span>
      <span className={`num text-[12px] ${tone ?? ""}`}>{value}</span>
    </div>
  );
}

/**
 * A value's position inside a low-high band. Used for the 52-week range and the
 * analyst target spread, where the position matters more than the endpoints.
 */
export function RangeBar({
  low,
  high,
  value,
  marker,
  markerLabel,
}: {
  low: number | null;
  high: number | null;
  value: number | null;
  marker?: number | null;
  markerLabel?: string;
}) {
  if (low === null || high === null || value === null || high <= low)
    return <div className="px-3 py-2 text-[11px] text-[var(--color-ink-3)]">Not available</div>;

  const clamp = (v: number) => Math.min(100, Math.max(0, ((v - low) / (high - low)) * 100));
  const at = clamp(value);
  const markerAt = marker !== null && marker !== undefined ? clamp(marker) : null;

  return (
    <div className="px-3 py-2">
      <div className="relative h-1.5 w-full bg-[var(--color-panel-2)]">
        <div
          className="absolute inset-y-0 left-0 bg-[var(--color-ink-3)]/40"
          style={{ width: `${at}%` }}
        />
        {markerAt !== null && (
          <div
            className="absolute -top-1 h-3.5 w-0.5 bg-[var(--color-brass)]"
            style={{ left: `${markerAt}%` }}
            title={markerLabel}
          />
        )}
        <div
          className="absolute -top-1 h-3.5 w-[3px] bg-[var(--color-ink)]"
          style={{ left: `calc(${at}% - 1px)` }}
        />
      </div>
      <div className="num mt-1 flex justify-between text-[10px] text-[var(--color-ink-3)]">
        <span>{low.toFixed(2)}</span>
        <span>{high.toFixed(2)}</span>
      </div>
    </div>
  );
}

export function SymbolLink({ symbol }: { symbol: string }) {
  const open = useOpenSymbol();
  return (
    <button
      onClick={() => open(symbol)}
      className="inline-flex items-center gap-2 font-semibold hover:text-[var(--color-brass)] hover:underline"
    >
      <Logo symbol={symbol} />
      {symbol}
    </button>
  );
}

/** A price that tints briefly when a streamed tick moves it. Remounting the span on
 *  each move restarts the animation; the first value and nulls never flash. */
export function LivePrice({ value, className = "" }: { value: number | null; className?: string }) {
  const [last, setLast] = useState(value);
  const [flash, setFlash] = useState<{ dir: "up" | "down" | null; n: number }>({ dir: null, n: 0 });
  if (value !== last) {
    setLast(value);
    if (last !== null && value !== null)
      setFlash((f) => ({ dir: value > last ? "up" : "down", n: f.n + 1 }));
  }
  return (
    <span key={flash.n} className={`num ${flash.dir ? `flash-${flash.dir}` : ""} ${className}`}>
      {price(value)}
    </span>
  );
}
