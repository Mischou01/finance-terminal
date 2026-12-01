import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Logo } from "./Logo";

/** Cmd/Ctrl-K symbol search. Opening a result is the only action. */
export function CommandPalette({ onPick }: { onPick: (symbol: string) => void }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
    else {
      setTerm("");
      setCursor(0);
    }
  }, [open]);

  const results = useQuery({
    queryKey: ["search", term],
    queryFn: () => api.search(term),
    enabled: open && term.trim().length > 0,
  });
  const rows = results.data ?? [];

  if (!open) return null;

  const choose = (symbol: string) => {
    onPick(symbol);
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-start justify-center bg-black/50 pt-[12vh]"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-[min(560px,92vw)] border border-[var(--color-rule)] bg-[var(--color-panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setCursor((c) => Math.min(c + 1, rows.length - 1));
            if (e.key === "ArrowUp") setCursor((c) => Math.max(c - 1, 0));
            if (e.key === "Enter" && rows[cursor]) choose(rows[cursor].symbol);
          }}
          placeholder="Search a company or symbol"
          className="w-full border-b border-[var(--color-rule)] bg-transparent px-3 py-2.5 text-[13px] outline-none placeholder:text-[var(--color-ink-3)]"
        />
        <ul className="max-h-[340px] overflow-auto">
          {rows.map((r, i) => (
            <li key={r.symbol}>
              <button
                onMouseEnter={() => setCursor(i)}
                onClick={() => choose(r.symbol)}
                className="flex w-full items-center gap-3 px-3 py-1.5 text-left"
                style={{ background: i === cursor ? "var(--color-panel-2)" : "transparent" }}
              >
                <Logo symbol={r.symbol} size={18} />
                <span className="num w-[74px] shrink-0 text-[12px] font-semibold">{r.symbol}</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--color-ink-2)]">
                  {r.name}
                </span>
                <span className="text-[10px] text-[var(--color-ink-3)]">{r.exchange}</span>
              </button>
            </li>
          ))}
          {term && rows.length === 0 && !results.isLoading && (
            <li className="px-3 py-3 text-[12px] text-[var(--color-ink-3)]">
              Nothing matches “{term}”.
            </li>
          )}
          {!term && (
            <li className="px-3 py-3 text-[12px] text-[var(--color-ink-3)]">
              Type to search. Enter opens, Escape closes.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
