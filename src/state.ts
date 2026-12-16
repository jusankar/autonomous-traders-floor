import type {
  Holding,
  LogRow,
  TimePoint,
  TraderDetail,
  TraderInfo,
  Transaction,
} from './api';
import { computeTraderDetail, type TraderHistory } from './firestoreStore';

export const CHART_MAX_POINTS = 5000;
const MAX_HISTORY_ITEMS = 60;

export interface ChartPoint {
  t: number; // unix seconds
  value: number;
}

function toUnixSeconds(stamp: string): number {
  const ms = new Date(stamp).getTime();
  return Number.isFinite(ms) ? ms / 1000 : Date.now() / 1000;
}

export class TraderState {
  info: TraderInfo;
  history: TraderHistory;
  detail: TraderDetail | null = null;
  chart: ChartPoint[] = [];
  previousPrices: Record<string, number> = {};
  private seeded = false;

  constructor(info: TraderInfo, history: TraderHistory) {
    this.info = info;
    this.history = history;
  }

  resetChart(): void {
    this.seeded = false;
    this.chart = [];
    this.previousPrices = {};
  }

  updateInfo(nextInfo: TraderInfo, prices: Record<string, number>): void {
    this.info = nextInfo;
    this.applyMarketPrices(prices, false);
  }

  applyMarketPrices(prices: Record<string, number>, appendPoint = true): void {
    this.detail = computeTraderDetail(this.info, prices, this.history);

    if (!this.seeded) {
      this.chart = this.history.snapshots.map((p) => ({
        t: toUnixSeconds(p.datetime),
        value: p.value,
      }));
      this.seeded = true;
    }

    if (appendPoint || this.chart.length === 0) {
      this.chart.push({ t: Date.now() / 1000, value: this.detail.portfolio_value });
      if (this.chart.length > CHART_MAX_POINTS) {
        this.chart.splice(0, this.chart.length - CHART_MAX_POINTS);
      }
    }
  }

  appendCommit(
    updatedInfo: TraderInfo,
    newTransactions: Transaction[],
    newLogs: LogRow[],
    newSnapshot: TimePoint,
    prices: Record<string, number>
  ): void {
    this.info = updatedInfo;
    if (newTransactions.length > 0) {
      this.history.transactions = [...this.history.transactions, ...newTransactions].slice(
        -MAX_HISTORY_ITEMS
      );
    }
    if (newLogs.length > 0) {
      this.history.logs = [...this.history.logs, ...newLogs].slice(-MAX_HISTORY_ITEMS);
    }
    this.history.snapshots = [...this.history.snapshots, newSnapshot].slice(-CHART_MAX_POINTS);

    if (!this.seeded) {
      this.chart = this.history.snapshots.map((p) => ({
        t: toUnixSeconds(p.datetime),
        value: p.value,
      }));
      this.seeded = true;
    } else {
      this.chart.push({
        t: toUnixSeconds(newSnapshot.datetime),
        value: newSnapshot.value,
      });
      if (this.chart.length > CHART_MAX_POINTS) {
        this.chart.splice(0, this.chart.length - CHART_MAX_POINTS);
      }
    }

    this.detail = computeTraderDetail(this.info, prices, this.history);
  }

  resetAccountState(
    updatedInfo: TraderInfo,
    initialLog: LogRow,
    initialSnapshot: TimePoint,
    prices: Record<string, number>
  ): void {
    this.info = updatedInfo;
    this.history = {
      transactions: [],
      logs: [initialLog],
      snapshots: [initialSnapshot],
    };
    this.previousPrices = {};
    this.chart = [
      {
        t: toUnixSeconds(initialSnapshot.datetime),
        value: initialSnapshot.value,
      },
    ];
    this.seeded = true;
    this.detail = computeTraderDetail(this.info, prices, this.history);
  }

  priceDirections(): Record<string, 'up' | 'down' | 'same'> {
    const out: Record<string, 'up' | 'down' | 'same'> = {};
    if (!this.detail) return out;
    for (const h of this.detail.holdings_list) {
      const prev = this.previousPrices[h.symbol];
      out[h.symbol] =
        prev === undefined || prev === h.price ? 'same' : h.price > prev ? 'up' : 'down';
    }
    return out;
  }

  rememberPrices(): void {
    if (!this.detail) return;
    this.previousPrices = Object.fromEntries(
      this.detail.holdings_list.map((h: Holding) => [h.symbol, h.price])
    );
  }
}
