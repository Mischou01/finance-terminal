import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import {
  NavLink,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api } from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { IndustryPanel } from "./components/IndustryPanel";
import { Mosaic } from "./components/Mosaic";
import { Portfolio } from "./components/Portfolio";
import { Movers } from "./components/Movers";
import { Failed, SectorPanel, Skeleton } from "./components/SectorPanel";
import { Tape } from "./components/Tape";
import { TickerView } from "./components/TickerView";
import { Watchlist } from "./components/Watchlist";
import { useSparks } from "./hooks";
import { overPeriod, PERIODS, periodOf } from "./periods";
import { OpenSymbol } from "./symbol-context";

const NAV: [string, string][] = [
  ["/", "Market"],
  ["/movers", "Movers"],
  ["/watchlist", "Watchlist"],
  ["/portfolio", "Portfolio"],
];

function MarketView() {
  const [params, setParams] = useSearchParams();
  const sector = params.get("sector");
  const industry = params.get("industry");
  const period = periodOf(params.get("period"));
  // Every view change keeps the rest of the URL, so picking a sector keeps the period.
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next);
  };

  const sectors = useQuery({ queryKey: ["sectors"], queryFn: api.sectors });
  const symbols = useMemo(
    () => (period.id === "day" ? [] : (sectors.data ?? []).flatMap((s) => s.top_companies.map((c) => c.symbol))),
    [period.id, sectors.data],
  );
  const sparks = useSparks(symbols, period.range);
  // Until the period's returns arrive the map stays on the day, drawn on the day's
  // scale, rather than colouring day moves as if they were a month's.
  const ready = period.id === "day" || sparks.data !== undefined;
  const shown = ready ? period : PERIODS[0];
  const tiles = useMemo(
    () => (sectors.data && shown.id !== "day" && sparks.data ? overPeriod(sectors.data, sparks.data) : sectors.data),
    [sectors.data, sparks.data, shown.id],
  );

  // Open on the heaviest sector so the detail pane is never dead on arrival.
  const heaviest = sectors.data?.reduce((a, b) =>
    (a.market_weight ?? 0) >= (b.market_weight ?? 0) ? a : b,
  )?.key;
  const activeSector = sector ?? heaviest ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <div className="flex items-baseline gap-4">
          <h1 className="text-[15px] font-semibold">Sectors by market weight</h1>
          <div className="flex items-center gap-1" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                onClick={() => go({ period: p.id === "day" ? null : p.id })}
                aria-pressed={p.id === period.id}
                className="px-1.5 py-0.5 text-[11px] transition-colors"
                style={{
                  color: p.id === period.id ? "var(--color-ground)" : "var(--color-ink-2)",
                  background: p.id === period.id ? "var(--color-brass)" : "transparent",
                }}
              >
                {p.label}
              </button>
            ))}
            {!ready && <span className="ml-1 text-[11px] text-[var(--color-ink-3)]">loading {period.label}…</span>}
          </div>
        </div>
        <p className="text-[11px] text-[var(--color-ink-3)]">
          Sector area is share of total market cap, split into its largest companies;
          fill is {shown.id === "day" ? <>today&rsquo;s move</> : <>the return over {shown.label}</>}.
          A name opens it, the band selects the sector.
        </p>
      </div>
      <div className="h-[50%] min-h-[300px] shrink-0 px-4 pb-3">
        {sectors.isLoading && <Skeleton label="Loading sectors" />}
        {sectors.error && <Failed message={String(sectors.error)} />}
        {tiles && (
          <Mosaic
            sectors={tiles}
            selected={activeSector}
            onSelect={(key) => go({ sector: key, industry: null })}
            scale={shown.scale}
            suffix={shown.id === "day" ? "" : ` over ${shown.label}`}
          />
        )}
      </div>
      <div className="min-h-0 flex-1 border-t border-[var(--color-rule)]">
        {industry ? (
          <IndustryPanel
            industryKey={industry}
            onBack={() => go({ industry: null })}
          />
        ) : activeSector ? (
          <SectorPanel
            sectorKey={activeSector}
            onDrillIndustry={(key) => go({ sector: activeSector, industry: key })}
          />
        ) : null}
      </div>
    </div>
  );
}

function TickerRoute() {
  const { symbol = "" } = useParams();
  const navigate = useNavigate();
  return <TickerView symbol={symbol.toUpperCase()} onClose={() => navigate(-1)} />;
}

export default function App() {
  const navigate = useNavigate();
  const openSymbol = useCallback(
    (s: string) => navigate(`/s/${s.toUpperCase()}`),
    [navigate],
  );

  const trackers = useQuery({
    queryKey: ["trackers"],
    queryFn: api.trackers,
    refetchInterval: 60_000,
  });

  return (
    <OpenSymbol.Provider value={openSymbol}>
      <div className="flex h-full flex-col">
        {trackers.data && <Tape quotes={trackers.data} />}

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[132px] shrink-0 flex-col border-r border-[var(--color-rule)] bg-[var(--color-panel)]">
            <div className="border-b border-[var(--color-rule)] px-3 py-3">
              <div className="text-[13px] font-bold tracking-tight">Terminal</div>
              <div className="text-[10px] text-[var(--color-ink-3)]">local market data</div>
            </div>
            {NAV.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className="border-l-2 px-3 py-2 text-left text-[12px] font-medium transition-colors"
                style={({ isActive }) => ({
                  borderColor: isActive ? "var(--color-brass)" : "transparent",
                  color: isActive ? "var(--color-ink)" : "var(--color-ink-2)",
                  background: isActive ? "var(--color-panel-2)" : "transparent",
                })}
              >
                {label}
              </NavLink>
            ))}
            <div className="mt-auto border-t border-[var(--color-rule)] px-3 py-2 text-[10px] leading-relaxed text-[var(--color-ink-3)]">
              <kbd className="num">Ctrl K</kbd> to search
            </div>
          </aside>

          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <Routes>
              <Route path="/" element={<MarketView />} />
              <Route path="/movers" element={<Movers />} />
              <Route path="/watchlist" element={<Watchlist onOpen={openSymbol} />} />
              <Route path="/portfolio" element={<Portfolio />} />
              <Route path="/s/:symbol" element={<TickerRoute />} />
            </Routes>
          </main>
        </div>

        <CommandPalette onPick={openSymbol} />
      </div>
    </OpenSymbol.Provider>
  );
}
