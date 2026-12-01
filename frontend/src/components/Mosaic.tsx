import { useEffect, useRef, useState } from "react";
import type { CompanyRow, SectorSummary } from "../api";
import { compact, pct, pctPoints } from "../format";
import { useOpenSymbol } from "../symbol-context";
import { Logo } from "./Logo";
import { type Cell, perfFill, squarify } from "./treemap";

type Props = {
  sectors: SectorSummary[];
  selected: string | null;
  onSelect: (key: string) => void;
  /** Widens both colour bands for moves over longer periods than a day. */
  scale?: number;
  /** Names the period in tooltips, e.g. "over 1M"; empty for the day. */
  suffix?: string;
  /** What a sector band's tooltip says about its size; defaults to market terms. */
  describe?: (s: SectorSummary) => string;
};

type Shade = { scale: number; suffix: string; describe: (s: SectorSummary) => string };

const marketTerms = (s: SectorSummary) =>
  `${compact(s.market_cap)} market cap, ${s.companies_count} companies`;

/** The band that names the sector and selects it. The rest of the tile belongs to the
 *  companies, so this is as thin as a 10px label will sit in. */
const HEADER_H = 19;

/** The smallest company tile that can still carry a ticker. Both dimensions matter and
 *  a minimum area does not bound either one -- a squarified row can end in an 11x45
 *  sliver whose area looks fine and whose label is unreadable. */
const MIN_CHILD_W = 34;
const MIN_CHILD_H = 16;

/** A day move of this many points fills a company tile completely. Wider than the
 *  sector band: 2% is a large day for a whole sector but a routine one for one name.
 *  Longer periods multiply both bands by their own scale. */
const COMPANY_SATURATION = 4;

export function Mosaic({ sectors, selected, onSelect, scale = 1, suffix = "", describe = marketTerms }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cells =
    size.w > 0 ? squarify(sectors, (s) => s.market_weight ?? 0, size.w, size.h) : [];

  return (
    <div ref={ref} className="relative h-full w-full">
      {cells.map((cell) => (
        <SectorTile
          key={cell.item.key}
          cell={cell}
          active={cell.item.key === selected}
          onSelect={onSelect}
          shade={{ scale, suffix, describe }}
        />
      ))}
    </div>
  );
}

function SectorTile({
  cell,
  active,
  onSelect,
  shade,
}: {
  cell: Cell<SectorSummary>;
  active: boolean;
  onSelect: (key: string) => void;
  shade: Shade;
}) {
  const { item, x, y } = cell;
  const w = Math.max(cell.w - 2, 0);
  const h = Math.max(cell.h - 2, 0);
  const bodyH = h - HEADER_H;
  const companies = fitCompanies(item.top_companies, w, bodyH);
  const roomy = w > 108;

  return (
    <div
      className="absolute flex flex-col overflow-hidden border"
      style={{
        left: x,
        top: y,
        width: w,
        height: h,
        background: perfFill(item.change_percent, 2 * shade.scale),
        borderColor: active ? "var(--color-brass)" : "rgba(0,0,0,.35)",
        borderWidth: active ? 2 : 1,
      }}
    >
      <button
        onClick={() => onSelect(item.key)}
        aria-pressed={active}
        title={`${item.name} — ${shade.describe(item)} · ${pctPoints(item.change_percent)}${shade.suffix}`}
        className="flex shrink-0 items-center gap-2 px-1.5 text-left hover:brightness-125"
        style={{ height: HEADER_H }}
      >
        {/* Never abbreviate to the first word: "Consumer Cyclical" and "Consumer
            Defensive" would both read as "Consumer". */}
        <span
          className="truncate font-semibold text-[var(--color-ink)]"
          style={{ fontSize: roomy ? 12 : 10.5 }}
        >
          {item.name}
        </span>
        {/* A narrow band cannot hold both, and the name is the half that identifies the
            tile -- keeping the number here truncated "Utilities" to "U.". The band's own
            fill still carries the sector's direction, and the tooltip the exact figure. */}
        {w >= 92 && (
          <span className="num ml-auto shrink-0 text-[10px] text-[var(--color-ink)]">
            {pctPoints(item.change_percent, 1)}
          </span>
        )}
      </button>

      <div className="relative min-h-0 flex-1">
        {companies.length > 0 ? (
          <CompanyTiles cells={companies} sector={item.name} shade={shade} />
        ) : (
          <div className="num flex h-full items-center justify-center text-[11px] text-[var(--color-ink-2)]">
            {compact(item.market_cap)}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The most of a sector's companies its tile can lay out and still label every one.
 *
 * Dropping the smallest name redistributes the area over the rest, so whether a count
 * fits is only answerable by laying it out: take the largest count whose every cell
 * clears the floor. At a dozen candidates over a pure function this is far cheaper than
 * the geometry it avoids getting wrong. A sector with room for fewer than two keeps its
 * own fill rather than pretending to break down -- unless it only has one, as a
 * portfolio's sectors often do, and then that one is the whole tile.
 */
function fitCompanies(companies: CompanyRow[], w: number, h: number): Cell<CompanyRow>[] {
  const rows = [...companies]
    .filter((c) => (c.market_weight ?? 0) > 0)
    .sort((a, b) => b.market_weight! - a.market_weight!);

  for (let n = rows.length; n >= Math.min(2, rows.length) && n > 0; n--) {
    const cells = squarify(rows.slice(0, n), (c) => c.market_weight ?? 0, w, h);
    if (
      cells.length === n &&
      cells.every((c) => c.w >= MIN_CHILD_W && c.h >= MIN_CHILD_H)
    )
      return cells;
  }
  return [];
}

/** The companies inside one sector, each sized by its weight in that sector, each
 *  coloured by its own day and each opening its own ticker. */
function CompanyTiles({ cells, sector, shade }: { cells: Cell<CompanyRow>[]; sector: string; shade: Shade }) {
  const open = useOpenSymbol();

  return (
    <>
      {cells.map(({ item: c, x, y, w: cw, h: ch }) => {
        const wide = cw >= 54;
        return (
          <button
            key={c.symbol}
            onClick={() => open(c.symbol)}
            title={`${c.symbol}${c.name ? ` — ${c.name}` : ""} · ${pct(c.market_weight, 1)} of ${sector} · ${pctPoints(c.change_percent)}${shade.suffix}`}
            className="absolute flex flex-col items-center justify-center gap-[3px] overflow-hidden px-0.5 leading-none hover:brightness-125"
            style={{
              left: x,
              top: y,
              width: Math.max(cw - 1, 0),
              height: Math.max(ch - 1, 0),
              background: perfFill(c.change_percent, COMPANY_SATURATION * shade.scale),
            }}
          >
            {wide && ch >= 48 && <Logo symbol={c.symbol} size={16} />}
            <span
              className="num max-w-full truncate font-semibold text-[var(--color-ink)]"
              style={{ fontSize: wide ? 11 : 9.5 }}
            >
              {c.symbol}
            </span>
            {ch >= 31 && cw >= 40 && (
              <span className="num text-[9.5px] text-[var(--color-ink-2)]">
                {pctPoints(c.change_percent, 1)}
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}
