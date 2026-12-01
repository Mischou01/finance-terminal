import { describe, expect, test } from "bun:test";
import { perfFill, squarify } from "./treemap";

type S = { key: string; w: number };
const sectors: S[] = [
  { key: "technology", w: 0.325 },
  { key: "financial-services", w: 0.1379 },
  { key: "consumer-cyclical", w: 0.0918 },
  { key: "healthcare", w: 0.0931 },
  { key: "industrials", w: 0.1042 },
  { key: "communication-services", w: 0.0894 },
  { key: "consumer-defensive", w: 0.0424 },
  { key: "energy", w: 0.0493 },
  { key: "basic-materials", w: 0.0277 },
  { key: "real-estate", w: 0.0201 },
  { key: "utilities", w: 0.019 },
];

const W = 1000;
const H = 500;
const lay = () => squarify(sectors, (s) => s.w, W, H);

describe("squarify", () => {
  test("places every positive-weight item exactly once", () => {
    const cells = lay();
    expect(cells).toHaveLength(sectors.length);
    expect(new Set(cells.map((c) => c.item.key)).size).toBe(sectors.length);
  });

  test("area is proportional to weight", () => {
    const cells = lay();
    const total = sectors.reduce((s, i) => s + i.w, 0);
    for (const c of cells) {
      const expected = (c.item.w / total) * W * H;
      expect(c.w * c.h).toBeCloseTo(expected, 1);
    }
  });

  test("tiles stay inside the bounding box", () => {
    for (const c of lay()) {
      expect(c.x).toBeGreaterThanOrEqual(-1e-6);
      expect(c.y).toBeGreaterThanOrEqual(-1e-6);
      expect(c.x + c.w).toBeLessThanOrEqual(W + 1e-6);
      expect(c.y + c.h).toBeLessThanOrEqual(H + 1e-6);
    }
  });

  test("tiles do not overlap", () => {
    const cells = lay();
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i];
        const b = cells[j];
        const disjoint =
          a.x + a.w <= b.x + 1e-6 ||
          b.x + b.w <= a.x + 1e-6 ||
          a.y + a.h <= b.y + 1e-6 ||
          b.y + b.h <= a.y + 1e-6;
        expect(disjoint).toBe(true);
      }
    }
  });

  test("tiles tile the whole box", () => {
    const covered = lay().reduce((s, c) => s + c.w * c.h, 0);
    expect(covered).toBeCloseTo(W * H, 0);
  });

  test("the largest weight gets the largest tile", () => {
    const cells = lay();
    const biggest = cells.reduce((a, b) => (a.w * a.h > b.w * b.h ? a : b));
    expect(biggest.item.key).toBe("technology");
  });

  test("aspect ratios stay readable rather than becoming slivers", () => {
    for (const c of lay()) {
      expect(Math.max(c.w / c.h, c.h / c.w)).toBeLessThan(6);
    }
  });

  test("ignores zero and negative weights instead of emitting bad rects", () => {
    const cells = squarify(
      [{ key: "a", w: 1 }, { key: "b", w: 0 }, { key: "c", w: -1 }],
      (s) => s.w,
      100,
      100,
    );
    expect(cells.map((c) => c.item.key)).toEqual(["a"]);
  });

  test("empty input yields no cells", () => {
    expect(squarify([], (s: S) => s.w, 100, 100)).toEqual([]);
  });
});

describe("perfFill", () => {
  test("null reads as neutral, not as flat", () => {
    expect(perfFill(null)).toBe("var(--color-panel-2)");
  });

  test("direction picks the diverging end", () => {
    expect(perfFill(1.2)).toContain("--color-up");
    expect(perfFill(-1.2)).toContain("--color-down");
  });

  test("intensity saturates so extreme moves stay legible", () => {
    const a = perfFill(2);
    const b = perfFill(50);
    expect(a).toBe(b);
    expect(a).toContain("70.0%");
  });
});
