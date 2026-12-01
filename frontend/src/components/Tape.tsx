import type { Quote } from "../api";
import { pctPoints, tone } from "../format";
import { useLive, withLive } from "../live";
import { LivePrice } from "./ui";

/** Streams between the minute refetches, so a tracker moves as it trades. */
export function Tape({ quotes: fetched }: { quotes: Quote[] }) {
  const quotes = withLive(fetched, useLive(fetched.map((q) => q.symbol)));
  return (
    // The fade marks the tape as scrollable rather than letting the last quote
    // look arbitrarily truncated.
    <div className="relative shrink-0 border-b border-[var(--color-rule)] bg-[var(--color-panel)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10"
        style={{
          background:
            "linear-gradient(to right, transparent, var(--color-panel))",
        }}
      />
      <div className="flex items-stretch gap-0 overflow-x-auto overflow-y-hidden">
        {quotes.map((q) => (
          <div
            key={q.symbol}
            className="flex shrink-0 items-baseline gap-2 border-r border-[var(--color-rule)] px-3 py-1.5"
          >
            <span className="text-[11px] font-semibold text-[var(--color-ink-2)]">
              {q.symbol.replace("^", "").replace("-USD", "").replace("=X", "").replace("=F", "")}
            </span>
            <LivePrice value={q.price} className="text-[12px] text-[var(--color-ink)]" />
            <span className={`num text-[11px] ${tone(q.change_percent)}`}>
              {pctPoints(q.change_percent)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
