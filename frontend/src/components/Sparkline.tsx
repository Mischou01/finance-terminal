import { useMemo } from "react";

/**
 * A bare trend line: no axes, no labels, no interaction. It exists to give a row a
 * shape, and the numeric columns beside it carry the precision.
 */
export function Sparkline({
  values,
  baseline,
  width = 68,
  height = 20,
}: {
  values: number[] | undefined;
  baseline?: number | null;
  width?: number;
  height?: number;
}) {
  const path = useMemo(() => {
    if (!values || values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const pad = 2;
    const h = height - pad * 2;
    const step = width / (values.length - 1);
    return values
      .map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)},${(pad + h - ((v - min) / span) * h).toFixed(2)}`)
      .join(" ");
  }, [values, width, height]);

  if (!path || !values) return <div style={{ width, height }} />;

  const base = baseline ?? values[0];
  const up = values[values.length - 1] >= base;
  const colour = up ? "var(--color-up)" : "var(--color-down)";

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <path d={path} fill="none" stroke={colour} strokeWidth={1.25} strokeLinejoin="round" />
    </svg>
  );
}
