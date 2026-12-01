import { useQuery } from "@tanstack/react-query";
import type { EarningsQuarter } from "../api";
import { tickerApi } from "../api";
import { compact, pct, pctPoints, price, tone } from "../format";
import { PriceChart } from "./PriceChart";
import { Failed, Skeleton } from "./SectorPanel";
import { Logo } from "./Logo";
import { useLive } from "../live";
import { LivePrice, Panel, RangeBar, Stat } from "./ui";
import { RatingSplit, TargetScale } from "./Analyst";

export function TickerView({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["ticker", symbol], queryFn: () => tickerApi.detail(symbol) });
  const tick = useLive([symbol])[symbol];

  if (q.isLoading) return <Skeleton label={`Loading ${symbol}`} />;
  if (q.error) return <Failed message={String(q.error)} />;
  const { profile, stats, next_earnings: next, earnings_history: history } = q.data!;
  const { ratings, ratings_prior: ratingsPrior } = q.data!;
  // Streamed ticks include extended-hours trades, so outside the regular session they
  // feed the extended line and leave the regular close alone.
  const regular = !stats.market_state || stats.market_state === "REGULAR";
  const livePrice = regular ? tick?.price : undefined;
  const liveChange = regular ? tick?.change_percent : undefined;
  const ext = q.data!.extended;
  const extPrice = tick && !regular ? tick.price : ext?.price;
  const extChange =
    tick && !regular && stats.price
      ? ((tick.price - stats.price) / stats.price) * 100
      : ext?.change_percent;

  return (
    <div className="flex h-full flex-col overflow-auto">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-[var(--color-rule)] px-4 py-2.5">
        <button
          onClick={onClose}
          className="text-[11px] font-medium text-[var(--color-brass)] hover:underline"
        >
          Close
        </button>
        <Logo symbol={profile.symbol} size={22} />
        <h2 className="text-[17px] font-semibold">{profile.symbol}</h2>
        <span className="text-[13px] text-[var(--color-ink-2)]">{profile.name}</span>
        <LivePrice value={livePrice ?? stats.price} className="text-[15px] font-semibold" />
        <span className={`num text-[13px] ${tone(liveChange ?? stats.change_percent)}`}>
          {pctPoints(liveChange ?? stats.change_percent)}
        </span>
        {ext && extPrice !== undefined && (
          <span className="num text-[12px] text-[var(--color-ink-2)]">
            {ext.session === "pre" ? "pre-market" : "after hours"}{" "}
            <LivePrice value={extPrice} />{" "}
            <span className={tone(extChange)}>{pctPoints(extChange)}</span>
          </span>
        )}
        {profile.sector && (
          <span className="text-[11px] text-[var(--color-ink-3)]">
            {profile.sector} · {profile.industry}
          </span>
        )}
        {profile.exchange && (
          <span className="text-[11px] text-[var(--color-ink-3)]">{profile.exchange}</span>
        )}
      </header>

      <div className="h-[300px] shrink-0 border-b border-[var(--color-rule)]">
        <PriceChart symbol={symbol} />
      </div>

      <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-3">
        <Panel title="Key statistics">
          <Stat label="Previous close" value={price(stats.previous_close)} />
          <Stat label="Open" value={price(stats.open)} />
          <Stat label="Day range" value={`${price(stats.day_low)} – ${price(stats.day_high)}`} />
          <Stat label="Volume" value={compact(stats.volume)} />
          <Stat label="Average volume" value={compact(stats.avg_volume)} />
          <Stat label="Market cap" value={compact(stats.market_cap)} />
          <Stat label="P/E (trailing)" value={stats.trailing_pe?.toFixed(1) ?? "—"} />
          <Stat label="P/E (forward)" value={stats.forward_pe?.toFixed(1) ?? "—"} />
          <Stat label="EPS" value={stats.eps?.toFixed(2) ?? "—"} />
          <Stat label="Beta" value={stats.beta?.toFixed(2) ?? "—"} />
          <Stat label="Dividend yield" value={pct(stats.dividend_yield, 2)} />
          <Stat
            label="Profit margin"
            value={pct(stats.profit_margin, 1)}
            tone={tone(stats.profit_margin)}
          />
          <Stat
            label="Revenue growth"
            value={pct(stats.revenue_growth, 1)}
            tone={tone(stats.revenue_growth)}
          />
          <div className="px-3 pt-2 text-[11px] text-[var(--color-ink-2)]">52-week range</div>
          <RangeBar
            low={stats.week52_low}
            high={stats.week52_high}
            value={stats.price}
          />
        </Panel>

        <Panel
          title="Earnings"
          aside={next?.date ? `next ${next.date}${next.is_estimate ? " (est.)" : ""}` : undefined}
        >
          {next && (
            <div className="border-b border-[var(--color-rule)] px-3 py-2">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] text-[var(--color-ink-2)]">Consensus EPS</span>
                <span className="num text-[13px] font-semibold">
                  {next.eps_avg?.toFixed(2) ?? "—"}
                </span>
              </div>
              <div className="num mt-0.5 text-[11px] text-[var(--color-ink-3)]">
                range {next.eps_low?.toFixed(2) ?? "—"} – {next.eps_high?.toFixed(2) ?? "—"}
                {next.revenue_avg ? ` · revenue ${compact(next.revenue_avg)}` : ""}
              </div>
            </div>
          )}
          <SurpriseHistory history={history} />
        </Panel>

        <Panel
          title="Analyst view"
          aside={stats.analyst_count ? `${stats.analyst_count} analysts` : undefined}
        >
          <Stat
            label="Recommendation"
            value={stats.recommendation?.replace("_", " ") ?? "—"}
          />
          <Stat label="Mean target" value={price(stats.target_mean)} />
          <Stat
            label="Implied upside"
            value={
              stats.target_mean && stats.price
                ? pctPoints(((stats.target_mean - stats.price) / stats.price) * 100)
                : "—"
            }
            tone={
              stats.target_mean && stats.price
                ? tone(stats.target_mean - stats.price)
                : undefined
            }
          />
          {ratings && <RatingSplit now={ratings} prior={ratingsPrior} />}
          <div className="px-3 pt-1 text-[11px] text-[var(--color-ink-2)]">Price targets</div>
          <TargetScale
            low={stats.target_low}
            mean={stats.target_mean}
            high={stats.target_high}
            current={stats.price}
          />
          {profile.summary && (
            <p className="max-h-[150px] overflow-auto px-3 py-2 text-[11px] leading-relaxed text-[var(--color-ink-2)]">
              {profile.summary}
            </p>
          )}
        </Panel>
      </div>

      <div className="px-3 pb-3">
        <NewsPanel symbol={symbol} />
      </div>
    </div>
  );
}

function NewsPanel({ symbol }: { symbol: string }) {
  const q = useQuery({ queryKey: ["news", symbol], queryFn: () => tickerApi.news(symbol) });
  const items = q.data ?? [];

  return (
    <Panel title="Recent coverage" aside={items.length ? `${items.length} stories` : undefined}>
      {q.isLoading && (
        <p className="px-3 py-3 text-[11px] text-[var(--color-ink-3)]">Loading coverage…</p>
      )}
      {!q.isLoading && items.length === 0 && (
        <p className="px-3 py-3 text-[11px] text-[var(--color-ink-3)]">
          No recent stories for {symbol}.
        </p>
      )}
      <ul>
        {items.map((n) => (
          <li key={n.link} className="border-b border-[var(--color-rule)]/60 last:border-0">
            <a
              href={n.link}
              target="_blank"
              rel="noreferrer"
              className="flex items-baseline gap-3 px-3 py-1.5 hover:bg-[var(--color-panel)]"
            >
              <span className="min-w-0 flex-1 truncate text-[12px]">{n.title}</span>
              <span className="shrink-0 text-[10px] text-[var(--color-ink-3)]">{n.publisher}</span>
              <span className="num shrink-0 text-[10px] text-[var(--color-ink-3)]">
                {n.published ? new Date(n.published * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Beat/miss is polarity data, so it gets the diverging pair and a signed label. */
function SurpriseHistory({ history }: { history: EarningsQuarter[] }) {
  if (history.length === 0)
    return <p className="px-3 py-3 text-[11px] text-[var(--color-ink-3)]">No reported quarters.</p>;

  const peak = Math.max(...history.map((h) => Math.abs(h.surprise ?? 0)), 0.01);

  return (
    <div className="px-3 py-2">
      <div className="mb-1 flex justify-between text-[11px] text-[var(--color-ink-2)]">
        <span>Reported vs estimate</span>
        <span className="text-[var(--color-ink-3)]">surprise</span>
      </div>
      {history.map((h) => {
        const s = h.surprise ?? 0;
        const width = (Math.abs(s) / peak) * 46;
        return (
          <div key={h.quarter ?? h.period} className="flex items-center gap-2 py-[3px]">
            <span className="num w-[68px] shrink-0 text-[11px] text-[var(--color-ink-2)]">
              {h.quarter}
            </span>
            <span className="num w-[84px] shrink-0 text-[11px]">
              {h.eps_estimate?.toFixed(2) ?? "—"} → {h.eps_actual?.toFixed(2) ?? "—"}
            </span>
            <div className="relative h-3 flex-1">
              <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--color-rule)]" />
              <div
                className="absolute inset-y-[3px] rounded-[2px]"
                style={{
                  width: `${width}%`,
                  left: s >= 0 ? "50%" : `calc(50% - ${width}%)`,
                  background: s >= 0 ? "var(--color-up)" : "var(--color-down)",
                }}
              />
            </div>
            <span className={`num w-[52px] shrink-0 text-right text-[11px] ${tone(s)}`}>
              {s >= 0 ? "+" : ""}
              {(s * 100).toFixed(1)}%
            </span>
          </div>
        );
      })}
    </div>
  );
}
