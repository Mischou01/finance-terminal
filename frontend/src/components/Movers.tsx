import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Quote } from "../api";
import { api } from "../api";
import { asOf, compact, pctPoints, price, tone } from "../format";
import { useSparks } from "../hooks";
import { useOpenSymbol } from "../symbol-context";
import { type Column, DataTable } from "./DataTable";
import { TableSkeleton } from "./Loading";
import { Failed } from "./SectorPanel";
import { Sparkline } from "./Sparkline";
import { SymbolCell } from "./ui";

// Yahoo's predefined screens, relabelled in the language a reader actually uses.
// `note` says what a list is actually ranked on, since several of these names promise
// more than the underlying screen delivers.
const SCREENS: { id: string; label: string; note: string }[] = [
  { id: "day_gainers", label: "Gainers",
    note: "Up more than 3% today, above $2B market cap. Ranked by day move." },
  { id: "day_losers", label: "Losers",
    note: "Down more than 2.5% today, above $2B market cap. Ranked by day move." },
  { id: "most_actives", label: "Most active",
    note: "Above $2B market cap, more than 5M shares traded. Ranked by volume." },
  { id: "most_shorted_stocks", label: "Most shorted",
    note: "Ranked by short interest as a share of shares outstanding — FINRA reports that twice a month, so it lags the price beside it by up to two weeks." },
  { id: "small_cap_gainers", label: "Small-cap gainers",
    note: "Under $2B market cap and up more than 2% today. Ranked by day move." },
  { id: "undervalued_growth_stocks", label: "Undervalued growth",
    note: "P/E under 20, PEG under 1, EPS growth above 25%. Ranked by volume." },
  { id: "aggressive_small_caps", label: "Aggressive small caps",
    note: "$50M–$2B market cap with EPS growth above 25%. Ranked by volume." },
  { id: "growth_technology_stocks", label: "Growth technology",
    note: "Technology names with revenue and EPS growth above 25%. Ranked by volume." },
  { id: "top_etfs_us", label: "Top ETFs",
    note: "US ETFs rated four or five stars. Ranked by day move." },
  { id: "top_performing_etfs", label: "Best YTD ETFs",
    note: "US ETFs above $100M in net assets. Ranked by year-to-date return." },
  { id: "bond_etfs", label: "Bond ETFs",
    note: "US bond-category ETFs. Ranked by expense ratio, cheapest first." },
];

export function Movers() {
  const [screen, setScreen] = useState(SCREENS[0]);
  const open = useOpenSymbol();
  const q = useQuery({
    queryKey: ["screen", screen.id],
    queryFn: () => api.predefined(screen.id, 50),
  });
  const sparks = useSparks((q.data?.quotes ?? []).map((r) => r.symbol));

  const columns: Column<Quote>[] = [
    { key: "symbol", header: "Symbol", width: 112, sort: (r) => r.symbol,
      render: (r) => <SymbolCell symbol={r.symbol} /> },
    { key: "name", header: "Name", sort: (r) => r.name,
      render: (r) => <span className="text-[var(--color-ink-2)]">{r.name}</span> },
    { key: "trend", header: "30 days", width: 80,
      render: (r) => (
        <Sparkline values={sparks.data?.[r.symbol]?.close} baseline={sparks.data?.[r.symbol]?.previous_close} />
      ) },
    { key: "price", header: "Price", align: "right", width: 90, sort: (r) => r.price,
      render: (r) => <span className="num">{price(r.price)}</span> },
    { key: "day", header: "Day", align: "right", width: 84, sort: (r) => r.change_percent,
      render: (r) => <span className={`num ${tone(r.change_percent)}`}>{pctPoints(r.change_percent)}</span> },
    { key: "volume", header: "Volume", align: "right", width: 90, sort: (r) => r.volume,
      render: (r) => <span className="num text-[var(--color-ink-2)]">{compact(r.volume)}</span> },
    { key: "cap", header: "Cap", align: "right", width: 90, sort: (r) => r.market_cap,
      render: (r) => <span className="num">{compact(r.market_cap)}</span> },
    { key: "pe", header: "P/E", align: "right", width: 70, sort: (r) => r.pe_ratio,
      render: (r) => (
        <span className="num text-[var(--color-ink-2)]">{r.pe_ratio ? r.pe_ratio.toFixed(1) : "—"}</span>
      ) },
  ];

  return (
    <section className="flex h-full flex-col">
      <div className="flex flex-wrap gap-1 border-b border-[var(--color-rule)] px-3 py-2">
        {SCREENS.map((s) => (
          <button
            key={s.id}
            onClick={() => setScreen(s)}
            className="rounded-[var(--radius)] border px-2.5 py-1 text-[11px] font-medium transition-colors"
            style={{
              borderColor: s.id === screen.id ? "var(--color-brass)" : "var(--color-rule)",
              color: s.id === screen.id ? "var(--color-brass)" : "var(--color-ink-2)",
              background: s.id === screen.id ? "color-mix(in oklab, var(--color-brass) 12%, transparent)" : "transparent",
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {q.isLoading && <TableSkeleton rows={12} />}
        {q.error && <Failed message={String(q.error)} />}
        {q.data && (
          <>
            <p className="px-4 py-2 text-[11px] leading-relaxed text-[var(--color-ink-3)]">
              {q.data.total.toLocaleString()} matches, showing {q.data.count}
              {q.data.as_of &&
                ` · prices as of ${asOf(q.data.as_of)}`}
              <span className="mt-0.5 block max-w-[86ch]">{screen.note}</span>
            </p>
            <DataTable rows={q.data.quotes} rowKey={(r) => r.symbol} onRowClick={(r) => open(r.symbol)} columns={columns} />
          </>
        )}
      </div>
    </section>
  );
}
