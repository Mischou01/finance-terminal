import { BASE } from "../api";

/**
 * A company's mark, keyed by ticker.
 *
 * The API proxies and caches it and answers with a monogram when the source has no
 * logo, so the page makes no third-party request of its own and there is normally no
 * broken-image state; the `onError` guard is only for the API itself being unreachable.
 */
export function Logo({ symbol, size = 16 }: { symbol: string; size?: number }) {
  return (
    <img
      src={`${BASE}/api/logos/${encodeURIComponent(symbol)}`}
      alt=""
      loading="lazy"
      decoding="async"
      onError={(e) => (e.currentTarget.hidden = true)}
      style={{ width: size, height: size }}
      className="shrink-0 rounded-[2px] bg-[var(--color-panel-2)] object-contain"
    />
  );
}
