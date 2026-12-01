import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BrowseKind, BrowseSort, CompanyRow, Quote, ScreenResult } from "../api";
import { api } from "../api";
import { asOf, compact, pct, pctPoints, price, tone } from "../format";
import { useDebounced, useSparks } from "../hooks";
import { useOpenSymbol } from "../symbol-context";
import { type Column, DataTable } from "./DataTable";
import { TableSkeleton } from "./Loading";
import { Sparkline } from "./Sparkline";
import { SymbolCell } from "./ui";

type Tab = "companies" | "etfs" | "industries";

const TABS: { id: Tab; label: string }[] = [
  { id: "companies", label: "Companies" },
  { id: "etfs", label: "ETFs" },
  { id: "industries", label: "Industries" },
];

const STOCK_SORTS: { id: BrowseSort; label: string }[] = [
  { id: "cap", label: "Largest" },
  { id: "gainers", label: "Gainers" },
  { id: "losers", label: "Losers" },
  { id: "volume", label: "Most active" },
];

const ETF_SORTS: { id: BrowseSort; label: string }[] = [
  { id: "assets", label: "Largest" },
  { id: "ytd", label: "Best YTD" },
  { id: "expense", label: "Cheapest" },
  { id: "gainers", label: "Gainers" },
];

/** Sparklines cost one upstream request per 20 symbols, so they are drawn for a
 *  curated table and dropped once a list is long enough to be a search result. */
const SPARK_LIMIT = 60;

export function SectorPanel({
  sectorKey,
  onDrillIndustry,
}: {
  sectorKey: string;
  onDrillIndustry: (key: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("companies");
  const [term, setTerm] = useState("");
  const [stockSort, setStockSort] = useState<BrowseSort>("cap");
  const [etfSort, setEtfSort] = useState<BrowseSort>("assets");
  const open = useOpenSymbol();
  const q = useDebounced(term.trim(), 300);

  const sector = useQuery({ queryKey: ["sector", sectorKey], queryFn: () => api.sector(sectorKey) });

  const kind: BrowseKind = tab === "etfs" ? "etfs" : "stocks";
  const sort = tab === "etfs" ? etfSort : stockSort;
  // The sector document's own top-fifty list is richer than a screener row (it carries
  // weights and analyst ratings), so it stays the default. Searching or re-sorting is
  // what reaches past it into the full universe.
  // The sector document's top-fifty companies carry weights and analyst ratings a
  // screener row does not, so they stay the default. Its ten "top ETFs" carry nothing
  // extra over the full category list, so the ETF tab always reads from the screener.
  const browsing = tab === "etfs" || (tab === "companies" && (q.length > 0 || sort !== "cap"));

  const browse = useQuery({
    queryKey: ["browse", sectorKey, kind, q, sort],
    queryFn: () => api.browseSector(sectorKey, { kind, q, sort }),
    enabled: browsing,
    placeholderData: (prev) => prev,
  });

  useEffect(() => setTerm(""), [sectorKey, tab]);

  const listed = browsing ? (browse.data?.quotes ?? []) : (sector.data?.top_companies ?? []);
  const sparkSymbols = useMemo(
    () => (tab === "industries" || listed.length > SPARK_LIMIT ? [] : listed.map((r) => r.symbol)),
    [tab, listed],
  );
  const sparks = useSparks(sparkSymbols);

  if (sector.isLoading) return <TableSkeleton />;
  if (sector.error) return <Failed message={String(sector.error)} />;
  const d = sector.data!;
  const universe = tab === "etfs" ? "ETFs" : "companies";

  return (
    <section className="flex h-full flex-col">
      <header className="px-4 py-2.5">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-[17px] font-semibold tracking-tight">{d.name}</h2>
          <span className={`num text-[13px] ${tone(d.change_percent)}`}>
            {pctPoints(d.change_percent)}
          </span>
          <span className="num text-[12px] text-[var(--color-ink-2)]">{compact(d.market_cap)} cap</span>
          <span className="num text-[12px] text-[var(--color-ink-2)]">
            {pct(d.market_weight, 1)} of market
          </span>
          <span className="num text-[12px] text-[var(--color-ink-2)]">
            {d.companies_count} companies
          </span>
          <AsOf stamp={d.as_of} />
        </div>
        {d.description && (
          <p className="mt-1.5 max-w-[80ch] text-[12px] leading-relaxed text-[var(--color-ink-2)]">
            {d.description}
          </p>
        )}
      </header>

      <nav className="flex items-center gap-0 border-b border-[var(--color-rule)] px-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className="relative px-3 py-2 text-[12px] font-medium transition-colors"
            style={{ color: tab === t.id ? "var(--color-ink)" : "var(--color-ink-2)" }}
          >
            {t.label}
            {t.id === "industries" && (
              <span className="num ml-1.5 text-[var(--color-ink-3)]">{d.industries.length}</span>
            )}
            {tab === t.id && (
              <span className="absolute inset-x-2 -bottom-px h-[2px] bg-[var(--color-brass)]" />
            )}
          </button>
        ))}

        {tab !== "industries" && (
          <div className="ml-auto flex items-center gap-3 py-1.5 pr-1">
            <SortChips
              options={tab === "etfs" ? ETF_SORTS : STOCK_SORTS}
              value={sort}
              onChange={tab === "etfs" ? setEtfSort : setStockSort}
            />
            <SearchBox
              value={term}
              onChange={setTerm}
              placeholder={`Search ${d.name} ${universe}`}
              busy={browsing && browse.isFetching}
            />
          </div>
        )}
      </nav>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "companies" && !browsing && (
          <DataTable
            rows={d.top_companies}
            rowKey={(c) => c.symbol}
            onRowClick={(c) => open(c.symbol)}
            columns={companyColumns(sparks.data)}
          />
        )}

        {browsing && (
          <>
            {browse.isLoading && <TableSkeleton />}
            {browse.error && <Failed message={String(browse.error)} />}
            {browse.data && (
              <>
                <DataTable
                  rows={browse.data.quotes}
                  rowKey={(r) => r.symbol}
                  onRowClick={(r) => open(r.symbol)}
                  columns={tab === "etfs" ? fundColumns : quoteColumns(sparks.data)}
                  empty={`No ${universe} in ${d.name} match “${q}”.`}
                />
                <Provenance result={browse.data} query={q} universe={universe} sector={d.name} />
              </>
            )}
          </>
        )}

        {tab === "industries" && (
          <DataTable
            rows={d.industries.filter((i) => i.key)}
            rowKey={(i) => i.key!}
            onRowClick={(i) => onDrillIndustry(i.key!)}
            initialSort={{ key: "weight", dir: "desc" }}
            columns={[
              { key: "name", header: "Industry", render: (i) => i.name, sort: (i) => i.name },
              {
                key: "day", header: "Day", align: "right", width: 80,
                sort: (i) => i.change_percent,
                render: (i) => (
                  <span className={`num ${tone(i.change_percent)}`}>{pctPoints(i.change_percent)}</span>
                ),
              },
              {
                key: "ytd", header: "YTD", align: "right", width: 80,
                sort: (i) => i.ytd_return,
                render: (i) => (
                  <span className={`num ${tone(i.ytd_return)}`}>{pct(i.ytd_return, 1)}</span>
                ),
              },
              {
                key: "weight", header: "Weight in sector", align: "right", width: 150,
                sort: (i) => i.market_weight,
                render: (i) => <WeightCell value={i.market_weight} of={0.45} />,
              },
            ]}
          />
        )}
      </div>
    </section>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
  busy,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  busy: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="relative">
      <input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (onChange(""), ref.current?.blur())}
        placeholder={placeholder}
        spellCheck={false}
        className="w-[210px] border-b border-[var(--color-rule)] bg-transparent py-1 pr-5 text-[12px] text-[var(--color-ink)] outline-none transition-colors placeholder:text-[var(--color-ink-3)] focus:border-[var(--color-brass)]"
      />
      {value && (
        <button
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-0 top-1/2 -translate-y-1/2 px-1 text-[12px] leading-none text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
        >
          ×
        </button>
      )}
      {busy && (
        <span className="absolute -bottom-px left-0 h-[2px] w-full origin-left animate-pulse bg-[var(--color-brass)]/60" />
      )}
    </div>
  );
}

function SortChips({
  options,
  value,
  onChange,
}: {
  options: { id: BrowseSort; label: string }[];
  value: BrowseSort;
  onChange: (v: BrowseSort) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className="px-1.5 py-0.5 text-[11px] transition-colors"
          style={{
            color: value === o.id ? "var(--color-ground)" : "var(--color-ink-2)",
            background: value === o.id ? "var(--color-brass)" : "transparent",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Says what was actually searched. A list that quietly stopped at the first thousand
 *  rows would otherwise read as the whole sector. */
function Provenance({
  result,
  query,
  universe,
  sector,
}: {
  result: ScreenResult;
  query: string;
  universe: string;
  sector: string;
}) {
  const partial = query && result.scanned !== null && result.scanned < result.total;
  return (
    <p className="border-t border-[var(--color-rule)] px-4 py-2 text-[11px] text-[var(--color-ink-3)]">
      {query ? (
        <>
          {result.count} of {result.total.toLocaleString()} {sector} {universe}
          {partial && `, searched across the ${result.scanned!.toLocaleString()} largest`}
        </>
      ) : (
        <>
          Showing {result.count} of {result.total.toLocaleString()} {sector} {universe}
        </>
      )}
      <AsOf stamp={result.as_of} inline />
    </p>
  );
}

function AsOf({ stamp, inline }: { stamp: number | null; inline?: boolean }) {
  if (!stamp) return null;
  const t = new Date(stamp * 1000);
  const clock = asOf(stamp);
  return (
    <span
      title={t.toLocaleString()}
      className={
        inline ? "text-[var(--color-ink-3)]" : "num ml-auto text-[11px] text-[var(--color-ink-3)]"
      }
    >
      {inline ? ` · prices as of ${clock}` : `Prices as of ${clock}`}
    </span>
  );
}

/** A number with its own magnitude drawn behind it, so a column scans as a shape. */
function WeightCell({ value, of }: { value: number | null; of: number }) {
  const w = value ? Math.min(100, (value / of) * 100) : 0;
  return (
    <div className="relative flex items-center justify-end gap-2">
      <div className="relative h-[10px] w-[64px] bg-[var(--color-panel-2)]">
        <div className="absolute inset-y-0 left-0 bg-[var(--color-ink-3)]/45" style={{ width: `${w}%` }} />
      </div>
      <span className="num w-[46px] text-right text-[var(--color-ink-2)]">{pct(value, 1)}</span>
    </div>
  );
}

type SparkMap = Record<string, { close: number[]; previous_close: number | null }> | undefined;

function trendColumn<T extends { symbol: string }>(sparks: SparkMap): Column<T> {
  return {
    key: "trend",
    header: "30 days",
    width: 80,
    render: (r) => (
      <Sparkline values={sparks?.[r.symbol]?.close} baseline={sparks?.[r.symbol]?.previous_close} />
    ),
  };
}

function companyColumns(sparks: SparkMap) {
  const cols: Column<CompanyRow>[] = [
    { key: "symbol", header: "Symbol", width: 112, sort: (c) => c.symbol,
      render: (c) => <SymbolCell symbol={c.symbol} /> },
    { key: "name", header: "Name", sort: (c) => c.name,
      render: (c) => <span className="text-[var(--color-ink-2)]">{c.name}</span> },
    trendColumn<CompanyRow>(sparks),
    { key: "price", header: "Price", align: "right", width: 90, sort: (c) => c.price,
      render: (c) => <span className="num">{price(c.price)}</span> },
    { key: "day", header: "Day", align: "right", width: 80, sort: (c) => c.change_percent,
      render: (c) => <span className={`num ${tone(c.change_percent)}`}>{pctPoints(c.change_percent)}</span> },
    { key: "ytd", header: "YTD", align: "right", width: 80, sort: (c) => c.ytd_return,
      render: (c) => <span className={`num ${tone(c.ytd_return)}`}>{pct(c.ytd_return, 1)}</span> },
    { key: "cap", header: "Cap", align: "right", width: 90, sort: (c) => c.market_cap,
      render: (c) => <span className="num">{compact(c.market_cap)}</span> },
    { key: "weight", header: "Weight", align: "right", width: 140, sort: (c) => c.market_weight,
      render: (c) => <WeightCell value={c.market_weight} of={0.25} /> },
    { key: "rating", header: "Rating", width: 100, sort: (c) => c.rating,
      render: (c) => <span className="text-[var(--color-ink-2)]">{c.rating ?? "—"}</span> },
  ];
  return cols;
}

const fundColumns: Column<Quote>[] = [
  { key: "symbol", header: "Symbol", width: 112, sort: (q) => q.symbol,
    render: (q) => <SymbolCell symbol={q.symbol} /> },
  { key: "name", header: "Name", sort: (q) => q.name,
    render: (q) => <span className="text-[var(--color-ink-2)]">{q.name}</span> },
  { key: "price", header: "Price", align: "right", width: 90, sort: (q) => q.price,
    render: (q) => <span className="num">{price(q.price)}</span> },
  { key: "day", header: "Day", align: "right", width: 80, sort: (q) => q.change_percent,
    render: (q) => <span className={`num ${tone(q.change_percent)}`}>{pctPoints(q.change_percent)}</span> },
  { key: "assets", header: "Net assets", align: "right", width: 100, sort: (q) => q.net_assets,
    render: (q) => <span className="num">{compact(q.net_assets)}</span> },
  { key: "expense", header: "Expense", align: "right", width: 84, sort: (q) => q.expense_ratio,
    render: (q) => <span className="num">{pct(q.expense_ratio, 2)}</span> },
  { key: "ytd", header: "YTD", align: "right", width: 80, sort: (q) => q.ytd_return,
    render: (q) => <span className={`num ${tone(q.ytd_return)}`}>{pct(q.ytd_return, 1)}</span> },
];

function quoteColumns(sparks: SparkMap) {
  const cols: Column<Quote>[] = [
    { key: "symbol", header: "Symbol", width: 112, sort: (q) => q.symbol,
      render: (q) => <SymbolCell symbol={q.symbol} /> },
    { key: "name", header: "Name", sort: (q) => q.name,
      render: (q) => <span className="text-[var(--color-ink-2)]">{q.name}</span> },
    trendColumn<Quote>(sparks),
    { key: "price", header: "Price", align: "right", width: 90, sort: (q) => q.price,
      render: (q) => <span className="num">{price(q.price)}</span> },
    { key: "day", header: "Day", align: "right", width: 80, sort: (q) => q.change_percent,
      render: (q) => <span className={`num ${tone(q.change_percent)}`}>{pctPoints(q.change_percent)}</span> },
    { key: "cap", header: "Cap", align: "right", width: 90, sort: (q) => q.market_cap,
      render: (q) => <span className="num">{compact(q.market_cap)}</span> },
    { key: "volume", header: "Volume", align: "right", width: 90, sort: (q) => q.volume,
      render: (q) => <span className="num">{compact(q.volume)}</span> },
    { key: "pe", header: "P/E", align: "right", width: 72, sort: (q) => q.pe_ratio,
      render: (q) => <span className="num text-[var(--color-ink-2)]">{q.pe_ratio?.toFixed(1) ?? "—"}</span> },
    { key: "exchange", header: "Exchange", width: 120,
      render: (q) => <span className="text-[var(--color-ink-3)]">{q.exchange}</span> },
  ];
  return cols;
}

export function Failed({ message }: { message: string }) {
  return (
    <div className="px-4 py-6">
      <p className="text-[12px] text-[var(--color-down)]">Could not load this view.</p>
      <p className="mt-1 max-w-[70ch] text-[11px] text-[var(--color-ink-3)]">{message}</p>
    </div>
  );
}

export function Skeleton({ label }: { label: string }) {
  return <p className="px-4 py-6 text-[12px] text-[var(--color-ink-3)]">{label}…</p>;
}
