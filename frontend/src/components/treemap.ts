export type Cell<T> = { item: T; x: number; y: number; w: number; h: number };

/** Worst aspect ratio in a candidate row -- the squarified treemap cost function. */
function worst(areas: number[], side: number): number {
  const sum = areas.reduce((a, b) => a + b, 0);
  if (sum === 0) return Infinity;
  const max = Math.max(...areas);
  const min = Math.min(...areas);
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

/**
 * Squarified treemap (Bruls, Huizing & van Wijk). Area is proportional to `value`,
 * which is the point: sectors differ by an order of magnitude in market weight and
 * equal-sized tiles would misrepresent the market.
 */
export function squarify<T>(
  items: T[],
  value: (t: T) => number,
  width: number,
  height: number,
): Cell<T>[] {
  const sorted = [...items].filter((i) => value(i) > 0).sort((a, b) => value(b) - value(a));
  const out: Cell<T>[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let rest = sorted;

  while (rest.length > 0 && w > 0.5 && h > 0.5) {
    const remaining = rest.reduce((s, i) => s + value(i), 0);
    const scale = (w * h) / remaining;
    const side = Math.min(w, h);

    let row: T[] = [];
    let rowAreas: number[] = [];
    let best = Infinity;
    for (const candidate of rest) {
      const areas = [...rowAreas, value(candidate) * scale];
      const cost = worst(areas, side);
      if (row.length > 0 && cost > best) break;
      best = cost;
      row = [...row, candidate];
      rowAreas = areas;
    }

    const rowValue = row.reduce((s, i) => s + value(i), 0);
    const fraction = rowValue / remaining;

    if (w >= h) {
      const rowW = w * fraction;
      let oy = y;
      for (const item of row) {
        const cellH = h * (value(item) / rowValue);
        out.push({ item, x, y: oy, w: rowW, h: cellH });
        oy += cellH;
      }
      x += rowW;
      w -= rowW;
    } else {
      const rowH = h * fraction;
      let ox = x;
      for (const item of row) {
        const cellW = w * (value(item) / rowValue);
        out.push({ item, x: ox, y, w: cellW, h: rowH });
        ox += cellW;
      }
      y += rowH;
      h -= rowH;
    }
    rest = rest.slice(row.length);
  }
  return out;
}

/**
 * Diverging fill for a day move in percent points, mixed toward the panel colour so
 * labels stay legible at every intensity. `saturateAt` is where the tile goes fully
 * coloured: 2 points is a large day for a whole sector, but an ordinary one for a
 * single name, so company tiles pass a wider band or they all read as extremes.
 */
export function perfFill(points: number | null | undefined, saturateAt = 2): string {
  if (points === null || points === undefined) return "var(--color-panel-2)";
  const t = Math.min(Math.abs(points) / saturateAt, 1);
  const strength = (12 + t * 58).toFixed(1);
  const end = points >= 0 ? "var(--color-up)" : "var(--color-down)";
  return `color-mix(in oklab, ${end} ${strength}%, var(--color-panel-2))`;
}
