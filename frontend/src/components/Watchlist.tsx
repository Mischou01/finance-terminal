import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { watchlistApi } from "../api";
import { compact, pctPoints, tone } from "../format";
import { type Column, DataTable } from "./DataTable";
import { TableSkeleton } from "./Loading";
import { Failed } from "./SectorPanel";
import { Sparkline } from "./Sparkline";
import { LivePrice, SymbolCell } from "./ui";
import { useSparks } from "../hooks";
import { useLive, withLive } from "../live";
import type { Quote } from "../api";

export function Watchlist({ onOpen }: { onOpen: (symbol: string) => void }) {
  const qc = useQueryClient();
  const [active, setActive] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [newList, setNewList] = useState("");

  const lists = useQuery({ queryKey: ["watchlists"], queryFn: watchlistApi.all });
  const current = active ?? lists.data?.[0]?.id ?? null;

  const quotes = useQuery({
    queryKey: ["watchlist-quotes", current],
    queryFn: () => watchlistApi.quotes(current!),
    enabled: current !== null,
    refetchInterval: 60_000,
  });

  const symbols = (quotes.data ?? []).map((r) => r.symbol);
  const sparks = useSparks(symbols);
  const live = useLive(symbols);
  const rows = quotes.data && withLive(quotes.data, live);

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
      render: (r) => <LivePrice value={r.price} /> },
    { key: "day", header: "Day", align: "right", width: 84, sort: (r) => r.change_percent,
      render: (r) => <span className={`num ${tone(r.change_percent)}`}>{pctPoints(r.change_percent)}</span> },
    { key: "volume", header: "Volume", align: "right", width: 90, sort: (r) => r.volume,
      render: (r) => <span className="num text-[var(--color-ink-2)]">{compact(r.volume)}</span> },
    { key: "cap", header: "Cap", align: "right", width: 90, sort: (r) => r.market_cap,
      render: (r) => <span className="num">{compact(r.market_cap)}</span> },
    { key: "remove", header: "", align: "right", width: 80,
      render: (r) => (
        <button
          onClick={(e) => { e.stopPropagation(); dropSymbol.mutate(r.symbol); }}
          className="text-[11px] text-[var(--color-ink-3)] hover:text-[var(--color-down)]"
          title={`Remove ${r.symbol}`}
        >
          Remove
        </button>
      ) },
  ];

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["watchlists"] });
    qc.invalidateQueries({ queryKey: ["watchlist-quotes"] });
  };
  const addSymbol = useMutation({
    mutationFn: (symbol: string) => watchlistApi.add(current!, symbol),
    onSuccess: refresh,
  });
  const dropSymbol = useMutation({
    mutationFn: (symbol: string) => watchlistApi.drop(current!, symbol),
    onSuccess: refresh,
  });
  const createList = useMutation({
    mutationFn: (name: string) => watchlistApi.create(name),
    onSuccess: refresh,
  });

  if (lists.isLoading) return <TableSkeleton rows={6} />;
  if (lists.error) return <Failed message={String(lists.error)} />;

  const all = lists.data ?? [];

  return (
    <section className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-rule)] px-3 py-2">
        {all.map((w) => (
          <button
            key={w.id}
            onClick={() => setActive(w.id)}
            className="border px-2.5 py-1 text-[11px] font-medium transition-colors"
            style={{
              borderColor: w.id === current ? "var(--color-brass)" : "var(--color-rule)",
              color: w.id === current ? "var(--color-brass)" : "var(--color-ink-2)",
            }}
          >
            {w.name}
            <span className="num ml-1.5 text-[var(--color-ink-3)]">{w.symbols.length}</span>
          </button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newList.trim()) createList.mutate(newList.trim());
            setNewList("");
          }}
        >
          <input
            value={newList}
            onChange={(e) => setNewList(e.target.value)}
            placeholder="New list"
            className="w-[90px] border border-[var(--color-rule)] bg-transparent px-2 py-1 text-[11px] placeholder:text-[var(--color-ink-3)]"
          />
        </form>
      </div>

      {current === null ? (
        <p className="px-4 py-6 text-[12px] text-[var(--color-ink-3)]">
          Name a list above to start tracking symbols.
        </p>
      ) : (
        <>
          <form
            className="flex gap-2 border-b border-[var(--color-rule)] px-3 py-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) addSymbol.mutate(draft.trim().toUpperCase());
              setDraft("");
            }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Add a symbol"
              className="w-[150px] border border-[var(--color-rule)] bg-transparent px-2 py-1 text-[11px] uppercase placeholder:normal-case placeholder:text-[var(--color-ink-3)]"
            />
            <button
              type="submit"
              className="border border-[var(--color-brass)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-brass)]"
            >
              Add
            </button>
          </form>

          <div className="min-h-0 flex-1 overflow-auto">
            {quotes.isLoading && <TableSkeleton rows={6} />}
            {rows && (
              <DataTable
                rows={rows}
                rowKey={(r) => r.symbol}
                onRowClick={(r) => onOpen(r.symbol)}
                columns={columns}
              />
            )}
            {quotes.data?.length === 0 && (
              <p className="px-4 py-6 text-[12px] text-[var(--color-ink-3)]">
                This list is empty. Add a symbol above.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
