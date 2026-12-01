// Single entry point for backend calls. The base URL is injected so the same bundle
// can talk to a dev proxy, a localhost server, or a Tauri sidecar without edits.
export const BASE = import.meta.env.VITE_API_BASE ?? "";

async function get<T>(path: string): Promise<T> {
  return read<T>(await fetch(`${BASE}${path}`), path);
}

async function read<T>(res: Response, path: string): Promise<T> {
  if (!res.ok) {
    // FastAPI's own message ("Yahoo has no quote for 'APPL'") beats a status code.
    const detail = await res.json().then((j) => j?.detail, () => null);
    const message = typeof detail === "string" ? detail : detail?.message;
    throw new ApiError(typeof message === "string" ? message : `${res.status} ${res.statusText} on ${path}`, detail);
  }
  return res.json() as Promise<T>;
}

export type Quote = {
  symbol: string;
  name: string | null;
  price: number | null;
  change: number | null;
  change_percent: number | null;
  volume: number | null;
  market_cap: number | null;
  pe_ratio: number | null;
  net_assets: number | null;
  expense_ratio: number | null;
  ytd_return: number | null;
  exchange: string | null;
  market_time: number | null;
  market_state: string | null;
};

export type SectorSummary = {
  key: string;
  name: string;
  market_cap: number | null;
  market_weight: number | null;
  companies_count: number | null;
  industries_count: number | null;
  change_percent: number | null;
  /** Exchange timestamp behind the prices in this payload, in epoch seconds. */
  as_of: number | null;
  /** The sector's largest companies. A slice on a summary, the whole list on a detail. */
  top_companies: CompanyRow[];
};

export type CompanyRow = {
  symbol: string;
  name: string | null;
  price: number | null;
  change_percent: number | null;
  market_cap: number | null;
  market_weight: number | null;
  ytd_return: number | null;
  target_price: number | null;
  rating: string | null;
};

export type EtfRow = {
  symbol: string;
  name: string | null;
  price: number | null;
  change_percent: number | null;
  net_assets: number | null;
  expense_ratio: number | null;
  ytd_return: number | null;
};

export type IndustryRow = {
  key: string | null;
  name: string;
  change_percent: number | null;
  ytd_return: number | null;
  market_weight: number | null;
};

export type SectorDetail = SectorSummary & {
  description: string | null;
  top_etfs: EtfRow[];
  top_mutual_funds: EtfRow[];
  industries: IndustryRow[];
};

export type ScreenResult = {
  total: number;
  count: number;
  quotes: Quote[];
  as_of: number | null;
  /** How many rows a search actually looked at, when it could not look at all of them. */
  scanned: number | null;
};

export type BrowseKind = "stocks" | "etfs";
export type BrowseSort = "cap" | "assets" | "gainers" | "losers" | "volume" | "expense" | "ytd";

export const api = {
  sectors: () => get<SectorSummary[]>("/api/sectors"),
  sector: (key: string) => get<SectorDetail>(`/api/sectors/${key}`),
  browseSector: (
    key: string,
    opts: { kind: BrowseKind; q?: string; sort?: BrowseSort; size?: number },
  ) => {
    const p = new URLSearchParams({ kind: opts.kind, size: String(opts.size ?? 150) });
    if (opts.q) p.set("q", opts.q);
    if (opts.sort) p.set("sort", opts.sort);
    return get<ScreenResult>(`/api/sectors/${key}/browse?${p}`);
  },
  industry: (key: string) => get<SectorDetail>(`/api/industries/${key}`),
  trackers: () => get<Quote[]>("/api/trackers"),
  predefined: (name: string, size = 25) =>
    get<ScreenResult>(`/api/screen/predefined/${name}?size=${size}`),
  predefinedNames: () => get<{ names: string[] }>("/api/screen/predefined"),
  search: (q: string) => get<{ symbol: string; name: string; exchange: string; type: string }[]>(
    `/api/search?q=${encodeURIComponent(q)}`,
  ),
};

export type Candle = {
  t: number;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number;
  v: number | null;
};

export type Candles = {
  symbol: string;
  span: string;
  interval: string;
  currency: string | null;
  previous_close: number | null;
  /** Regular-session bounds (epoch seconds); only on the 1D span. */
  session?: { start: number; end: number } | null;
  points: Candle[];
};

export type TickerProfile = {
  symbol: string;
  name: string | null;
  exchange: string | null;
  currency: string | null;
  sector: string | null;
  industry: string | null;
  website: string | null;
  employees: number | null;
  summary: string | null;
  quote_type: string | null;
};

export type TickerStats = {
  price: number | null;
  change: number | null;
  change_percent: number | null;
  previous_close: number | null;
  open: number | null;
  day_low: number | null;
  day_high: number | null;
  week52_low: number | null;
  week52_high: number | null;
  volume: number | null;
  avg_volume: number | null;
  market_cap: number | null;
  trailing_pe: number | null;
  forward_pe: number | null;
  eps: number | null;
  beta: number | null;
  dividend_yield: number | null;
  profit_margin: number | null;
  revenue_growth: number | null;
  target_mean: number | null;
  target_low: number | null;
  target_high: number | null;
  recommendation: string | null;
  analyst_count: number | null;
  market_state: string | null;
};

export type Extended = {
  session: "pre" | "post";
  price: number;
  change: number | null;
  /** Percent points, versus the regular-session close. */
  change_percent: number | null;
  time: number | null;
};

export type Ratings = {
  strong_buy: number;
  buy: number;
  hold: number;
  sell: number;
  strong_sell: number;
};

export type EarningsQuarter = {
  quarter: string | null;
  period: string | null;
  eps_actual: number | null;
  eps_estimate: number | null;
  eps_difference: number | null;
  surprise: number | null;
};

export type EarningsEstimate = {
  period: string | null;
  end_date: string | null;
  eps_avg: number | null;
  eps_low: number | null;
  eps_high: number | null;
  eps_year_ago: number | null;
  analysts: number | null;
  revenue_avg: number | null;
  revenue_growth: number | null;
  growth: number | null;
};

export type NextEarnings = {
  date: string | null;
  is_estimate: boolean | null;
  eps_avg: number | null;
  eps_low: number | null;
  eps_high: number | null;
  revenue_avg: number | null;
};

export type TickerDetail = {
  profile: TickerProfile;
  stats: TickerStats;
  next_earnings: NextEarnings | null;
  earnings_history: EarningsQuarter[];
  estimates: EarningsEstimate[];
  extended: Extended | null;
  ratings: Ratings | null;
  ratings_prior: Ratings | null;
};

export type Watchlist = { id: number; name: string; symbols: string[] };

export const SPANS = ["1D", "5D", "1M", "6M", "YTD", "1Y", "5Y", "MAX"] as const;
export type Span = (typeof SPANS)[number];

/** A failed request that keeps the server's structured detail, e.g. suggestions. */
export class ApiError extends Error {
  readonly detail: unknown;
  constructor(message: string, detail: unknown) {
    super(message);
    this.detail = detail;
  }
}

export type Suggestion = { symbol: string; name: string | null; exchange: string | null };

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return read<T>(res, path);
}

export const tickerApi = {
  detail: (symbol: string) => get<TickerDetail>(`/api/tickers/${symbol}`),
  candles: (symbol: string, span: Span) =>
    get<Candles>(`/api/tickers/${symbol}/candles?span=${span}`),
  news: (symbol: string) =>
    get<{ title: string; publisher: string; link: string; published: number }[]>(
      `/api/tickers/${symbol}/news`,
    ),
};

export const watchlistApi = {
  all: () => get<Watchlist[]>("/api/watchlists"),
  quotes: (id: number) => get<Quote[]>(`/api/watchlists/${id}/quotes`),
  create: (name: string) => send<{ id: number }>("/api/watchlists", "POST", { name }),
  remove: (id: number) => send<unknown>(`/api/watchlists/${id}`, "DELETE"),
  add: (id: number, symbol: string) =>
    send<unknown>(`/api/watchlists/${id}/symbols`, "POST", { symbol }),
  drop: (id: number, symbol: string) =>
    send<unknown>(`/api/watchlists/${id}/symbols/${symbol}`, "DELETE"),
};

export type Spark = {
  close: number[];
  previous_close: number | null;
  change_percent: number | null;
};

export const sparkApi = {
  many: (symbols: string[], range = "1mo") =>
    get<Record<string, Spark>>(
      `/api/sparks?symbols=${encodeURIComponent(symbols.join(","))}&range=${range}`,
    ),
};

export type Lot = {
  id: number;
  symbol: string;
  shares: number;
  /** Total paid in the base currency, fees included. */
  cost: number;
  bought_on: string | null;
  note: string | null;
};

export type HoldingQuote = {
  symbol: string;
  shares: number;
  cost: number;
  name: string | null;
  currency: string | null;
  quote_type: string | null;
  sector: string | null;
  price: number | null;
  change: number | null;
  change_percent: number | null;
  /** Multiplies a quoted price into the base currency; null when no rate was found. */
  fx: number | null;
  market_time: number | null;
};

export type PortfolioSnapshot = { base: string; lots: Lot[]; holdings: HoldingQuote[] };

export const portfolioApi = {
  get: () => get<PortfolioSnapshot>("/api/portfolio"),
  add: (lot: { symbol: string; shares: number; cost: number; bought_on?: string }) =>
    send<{ id: number }>("/api/portfolio/lots", "POST", lot),
  remove: (id: number) => send<unknown>(`/api/portfolio/lots/${id}`, "DELETE"),
};

export type BenchmarkSnapshot = {
  base: string;
  benchmark: {
    symbol: string;
    name: string | null;
    currency: string | null;
    price: number | null;
    /** Today's multiplier from the benchmark's quoted price into the base currency. */
    fx: number | null;
  };
  /** Dated purchases only, summed per symbol, with the benchmark units the same money bought. */
  holdings: { symbol: string; shares: number; cost: number; bench_units: number }[];
  /** Daily from the first dated purchase: money in, its value, and the benchmark's. */
  series: { day: string; invested: number; mine: number; bench: number }[];
  undated: string[];
  unpriced: string[];
};

export const benchmarkApi = {
  get: (symbol: string) =>
    get<BenchmarkSnapshot>(`/api/portfolio/benchmark?symbol=${encodeURIComponent(symbol)}`),
};
