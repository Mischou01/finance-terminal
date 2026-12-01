import { useMemo, useState, type ReactNode } from "react";

export type Column<T> = {
  key: string;
  header: string;
  align?: "left" | "right";
  width?: number;
  /** Providing this makes the column sortable. */
  sort?: (row: T) => number | string | null | undefined;
  render: (row: T) => ReactNode;
};

type Dir = "asc" | "desc";

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  initialSort,
  empty = "Nothing to show here.",
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  initialSort?: { key: string; dir: Dir };
  empty?: string;
}) {
  const [sort, setSort] = useState<{ key: string; dir: Dir } | null>(initialSort ?? null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = col.sort!(a);
      const y = col.sort!(b);
      // Missing values sink to the bottom in both directions rather than
      // masquerading as the smallest value.
      if (x === null || x === undefined) return y === null || y === undefined ? 0 : 1;
      if (y === null || y === undefined) return -1;
      if (typeof x === "string" || typeof y === "string")
        return String(x).localeCompare(String(y)) * factor;
      return (x - y) * factor;
    });
  }, [rows, columns, sort]);

  if (rows.length === 0)
    return <p className="px-4 py-6 text-[12px] text-[var(--color-ink-3)]">{empty}</p>;

  const toggle = (col: Column<T>) => {
    if (!col.sort) return;
    setSort((s) =>
      s?.key === col.key
        ? { key: col.key, dir: s.dir === "asc" ? "desc" : "asc" }
        : { key: col.key, dir: "desc" },
    );
  };

  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          {columns.map((c) => {
            const active = sort?.key === c.key;
            return (
              <th
                key={c.key}
                onClick={() => toggle(c)}
                aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                className={`sticky top-0 z-10 border-b border-[var(--color-rule)] bg-[var(--color-panel)] px-3 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                  c.sort ? "cursor-pointer select-none hover:text-[var(--color-ink)]" : ""
                }`}
                style={{
                  textAlign: c.align === "right" ? "right" : "left",
                  width: c.width,
                  color: active ? "var(--color-ink)" : "var(--color-ink-3)",
                }}
              >
                {c.header}
                {c.sort && (
                  <span
                    className="ml-1 inline-block text-[9px]"
                    style={{ color: active ? "var(--color-brass)" : "var(--color-ink-3)" }}
                  >
                    {active ? (sort!.dir === "asc" ? "▲" : "▼") : "⇅"}
                  </span>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => (
          <tr
            key={rowKey(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            tabIndex={onRowClick ? 0 : undefined}
            onKeyDown={
              onRowClick
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onRowClick(row);
                    }
                  }
                : undefined
            }
            className={`group border-b border-[var(--color-rule)]/45 ${
              onRowClick
                ? "cursor-pointer hover:bg-[var(--color-panel-2)] focus-visible:bg-[var(--color-panel-2)]"
                : ""
            }`}
          >
            {columns.map((c, i) => (
              <td
                key={c.key}
                className="px-3 py-[5px] text-[12px]"
                style={{
                  textAlign: c.align === "right" ? "right" : "left",
                  maxWidth: c.width ?? 260,
                  // a brass edge on the first cell marks the whole row as actionable
                  boxShadow:
                    i === 0 && onRowClick ? "inset 2px 0 0 0 transparent" : undefined,
                }}
              >
                <div className="truncate">{c.render(row)}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
