import { useEffect, useState } from "react";
import { BASE } from "./api";

export type Tick = {
  symbol: string;
  price: number;
  change: number | null;
  /** Percent points, like Quote.change_percent. */
  change_percent: number | null;
  time: number | null;
};

type Listener = { symbols: Set<string>; onTick: (t: Tick) => void };

// Browsers cap connections per origin at six, so every component sharing one
// EventSource matters: it is reopened for the union whenever that union changes.
const listeners = new Set<Listener>();
const latest = new Map<string, Tick>();
let source: EventSource | null = null;
let openFor = "";
let pending = false;

function reconcile() {
  pending = false;
  const union = [...new Set([...listeners].flatMap((l) => [...l.symbols]))].sort().join(",");
  if (union === openFor) return;
  source?.close();
  source = null;
  openFor = union;
  if (!union) return;
  source = new EventSource(`${BASE}/api/stream?symbols=${encodeURIComponent(union)}`);
  source.onmessage = (e) => {
    const t: Tick = JSON.parse(e.data);
    latest.set(t.symbol, t);
    for (const l of listeners) if (l.symbols.has(t.symbol)) l.onTick(t);
  };
}

function schedule() {
  // Mounting a page registers several components at once; open one stream for all.
  if (!pending) {
    pending = true;
    queueMicrotask(reconcile);
  }
}

/** Latest streamed tick per symbol. Updates are batched to one render per frame. */
export function useLive(symbols: string[]): Record<string, Tick> {
  const key = [...new Set(symbols.map((s) => s.toUpperCase()))].sort().join(",");
  const [ticks, setTicks] = useState<Record<string, Tick>>({});

  useEffect(() => {
    if (!key) return;
    const wanted = new Set(key.split(","));
    let buffer: Record<string, Tick> = {};
    for (const s of wanted) {
      const t = latest.get(s);
      if (t) buffer[s] = t;
    }
    let frame = 0;
    const flush = () => {
      frame = 0;
      const batch = buffer;
      buffer = {};
      setTicks((prev) => ({ ...prev, ...batch }));
    };
    if (Object.keys(buffer).length) frame = requestAnimationFrame(flush);

    const listener: Listener = {
      symbols: wanted,
      onTick: (t) => {
        buffer[t.symbol] = t;
        if (!frame) frame = requestAnimationFrame(flush);
      },
    };
    listeners.add(listener);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      listeners.delete(listener);
      schedule();
    };
  }, [key]);

  return ticks;
}

/** Overlay streamed prices onto fetched rows; fields the stream lacks stay as fetched. */
export function withLive<T extends { symbol: string; price: number | null; change_percent: number | null }>(
  rows: T[],
  ticks: Record<string, Tick>,
): T[] {
  return rows.map((r) => {
    const t = ticks[r.symbol];
    return t ? { ...r, price: t.price, change_percent: t.change_percent ?? r.change_percent } : r;
  });
}
