import type { AgentBias, LogType } from './starterAgents';

export interface TraderInfo {
  id: string;
  name: string;
  styleLabel: string;
  modelLabel: string;
  bias: AgentBias;
  strategy: string;
  watchlist: string[];
  enabled: boolean;
  initialBalance: number;
  balance: number;
  holdings: Record<string, number>;
  netInvested: number;
  tradeCount: number;
  doTradeNext: boolean;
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
  portfolio_value: number;
  pnl: number;
  holdings_list: Holding[];
  transactions: Transaction[];
  time_series: TimePoint[];
}

export interface LogRow {
  datetime: string;
  type: LogType;
  message: string;
  color: string;
}

export interface MarketInfo {
  source: 'massive' | 'simulator';
  is_market_open: boolean;
}

export interface FloorStatus {
  ai_configured: boolean;
}

export interface MarketPricesResponse {
  prices: Record<string, number>;
  prevPrices?: Record<string, number>;
  timestamp: string;
}

export interface ProposedAction {
  type: 'buy' | 'sell';
  symbol: string;
  quantity: number;
  price: number;
  rationale: string;
}

export interface RawLogMessage {
  type: LogType;
  message: string;
}

export interface AITradeResponse {
  actions: ProposedAction[];
  updatedStrategy?: string;
  logs: RawLogMessage[];
  appraisal: string;
}

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path} failed: ${r.status}`);
  return r.json() as Promise<T>;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) {
    throw new Error(data.error || `${path} failed: ${r.status}`);
  }
  return data;
}

export function getMarket(): Promise<MarketInfo> {
  return getJson('/api/market');
}

export function getFloorStatus(): Promise<FloorStatus> {
  return getJson('/api/floor/status');
}

export function getMarketPrices(
  symbols: string[],
  offsetMinutes = 0
): Promise<MarketPricesResponse> {
  return postJson('/api/market/prices', { symbols, offsetMinutes });
}

export function runAgentAI(trader: TraderInfo): Promise<AITradeResponse> {
  return postJson('/api/ai/trade', { trader });
}
