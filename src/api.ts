export interface TraderInfo {
  name: string;
  lastname: string;
  model_name: string;
}

export interface Holding {
  symbol: string;
  quantity: number;
  price: number;
  avg_cost: number;
  market_value: number;
  unrealized_pnl: number;
}

export interface Transaction {
  symbol: string;
  quantity: number;
  price: number;
  timestamp: string;
  rationale: string;
}

export interface TimePoint {
  datetime: string;
  value: number;
}

export interface TraderDetail extends TraderInfo {
  balance: number;
  strategy: string;
  portfolio_value: number;
  pnl: number;
  holdings: Holding[];
  transactions: Transaction[];
  time_series: TimePoint[];
}

export interface LogRow {
  datetime: string;
  type: string;
  message: string;
  color: string;
}

export interface MarketInfo {
  source: 'massive' | 'simulator';
  is_market_open: boolean;
}

export interface FloorStatus {
  ai_configured: boolean;
  running: boolean;
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path} failed: ${r.status}`);
  return r.json() as Promise<T>;
}

async function post<T>(path: string): Promise<T> {
  const r = await fetch(path, { method: 'POST' });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) {
    throw new Error(data.error || `${path} failed: ${r.status}`);
  }
  return data;
}

export function getTraders(): Promise<TraderInfo[]> {
  return get('/api/traders');
}

export function getTrader(name: string): Promise<TraderDetail> {
  return get(`/api/traders/${encodeURIComponent(name)}`);
}

export function getTraderLogs(name: string, lastN = 13): Promise<LogRow[]> {
  return get(`/api/traders/${encodeURIComponent(name)}/logs?last_n=${lastN}`);
}

export function getMarket(): Promise<MarketInfo> {
  return get('/api/market');
}

export function getFloorStatus(): Promise<FloorStatus> {
  return get('/api/floor/status');
}

export function runAICycle(): Promise<{ ok: boolean; mode: string }> {
  return post('/api/floor/run');
}

export function simulateRound(): Promise<{ ok: boolean; mode: string }> {
  return post('/api/floor/simulate');
}

export function resetFloor(): Promise<{ ok: boolean }> {
  return post('/api/floor/reset');
}
