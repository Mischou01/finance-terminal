import type {
  IChartApiBase,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";

/**
 * Marks the regular session on a one-day chart: a vertical line where it opens and
 * where it closes, with the pre-market and after-hours stretches shaded. Times must be
 * those of real bars, since the time scale only places bars.
 */
export class SessionMarks implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private open: number | null;
  private close: number | null;
  private color: string;
  private tint: string;

  constructor(open: number | null, close: number | null, color: string, tint: string) {
    this.open = open;
    this.close = close;
    this.color = color;
    this.tint = tint;
  }

  attached({ chart }: SeriesAttachedParameter<Time>) {
    this.chart = chart;
  }

  detached() {
    this.chart = null;
  }

  paneViews() {
    const x = (t: number | null) =>
      t === null || !this.chart ? null : this.chart.timeScale().timeToCoordinate(t as Time);
    return [
      {
        zOrder: () => "bottom" as const,
        renderer: () => ({
          draw: (target: any) =>
            target.useBitmapCoordinateSpace(
              ({ context: c, bitmapSize, horizontalPixelRatio: r }: any) => {
                // Resolved at draw time: the scale has its final width by then.
                const open = x(this.open);
                const close = x(this.close);
                c.fillStyle = this.tint;
                if (open !== null) c.fillRect(0, 0, open * r, bitmapSize.height);
                if (close !== null)
                  c.fillRect(close * r, 0, bitmapSize.width - close * r, bitmapSize.height);
                c.strokeStyle = this.color;
                c.lineWidth = Math.max(1, Math.round(r));
                c.setLineDash([4 * r, 4 * r]);
                for (const v of [open, close]) {
                  if (v === null) continue;
                  c.beginPath();
                  c.moveTo(Math.round(v * r) + 0.5, 0);
                  c.lineTo(Math.round(v * r) + 0.5, bitmapSize.height);
                  c.stroke();
                }
              },
            ),
        }),
      },
    ];
  }

  updateAllViews() {}
}
