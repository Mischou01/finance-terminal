import { useQuery } from "@tanstack/react-query";
import type { CompanyRow } from "../api";
import { api } from "../api";
import { compact, pct, pctPoints, price, tone } from "../format";
import { useSparks } from "../hooks";
import { useOpenSymbol } from "../symbol-context";
import { type Column, DataTable } from "./DataTable";
import { TableSkeleton } from "./Loading";
import { Failed } from "./SectorPanel";
import { Sparkline } from "./Sparkline";
import { SymbolCell } from "./ui";

export function IndustryPanel({ industryKey, onBack }: { industryKey: string; onBack: () => void }) {
  const open = useOpenSymbol();
  const q = useQuery({ queryKey: ["industry", industryKey], queryFn: () => api.industry(industryKey) });
  const sparks = useSparks((q.data?.top_companies ?? []).map((c) => c.symbol));

  if (q.isLoading) return <TableSkeleton />;
  if (q.error) return <Failed message={String(q.error)} />;
  const d = q.data!;

  const columns: Column<CompanyRow>[] = [
    { key: "symbol", header: "Symbol", width: 112, sort: (c) => c.symbol,
      render: (c) => <SymbolCell symbol={c.symbol} /> },
    { key: "name", header: "Name", sort: (c) => c.name,
      render: (c) => <span className="text-[var(--color-ink-2)]">{c.name}</span> },
    { key: "trend", header: "30 days", width: 80,
      render: (c) => (
        <Sparkline values={sparks.data?.[c.symbol]?.close} baseline={sparks.data?.[c.symbol]?.previous_close} />
      ) },
    { key: "price", header: "Price", align: "right", width: 90, sort: (c) => c.price,
      render: (c) => <span className="num">{price(c.price)}</span> },
    { key: "day", header: "Day", align: "right", width: 80, sort: (c) => c.change_percent,
      render: (c) => <span className={`num ${tone(c.change_percent)}`}>{pctPoints(c.change_percent)}</span> },
    { key: "ytd", header: "YTD", align: "right", width: 80, sort: (c) => c.ytd_return,
      render: (c) => <span className={`num ${tone(c.ytd_return)}`}>{pct(c.ytd_return, 1)}</span> },
    { key: "cap", header: "Cap", align: "right", width: 90, sort: (c) => c.market_cap,
      render: (c) => <span className="num">{compact(c.market_cap)}</span> },
    { key: "rating", header: "Rating", width: 100, sort: (c) => c.rating,
      render: (c) => <span className="text-[var(--color-ink-2)]">{c.rating ?? "—"}</span> },
  ];

  return (
    <section className="flex h-full flex-col">
      <header className="border-b border-[var(--color-rule)] px-4 py-2.5">
        <button onClick={onBack} className="mb-1.5 text-[11px] font-medium text-[var(--color-brass)] hover:underline">
          Back to sector
        </button>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-[17px] font-semibold tracking-tight">{d.name}</h2>
          <span className="num text-[12px] text-[var(--color-ink-2)]">{compact(d.market_cap)} cap</span>
          <span className="num text-[12px] text-[var(--color-ink-2)]">{d.companies_count} companies</span>
        </div>
        {d.description && (
          <p className="mt-1.5 max-w-[80ch] text-[12px] leading-relaxed text-[var(--color-ink-2)]">
            {d.description}
          </p>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <DataTable rows={d.top_companies} rowKey={(c) => c.symbol} onRowClick={(c) => open(c.symbol)} columns={columns} />
      </div>
    </section>
  );
}
