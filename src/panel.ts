import type { Holding, LogRow } from './api';
import { PortfolioChart } from './chart';
import { Heatmap } from './heatmap';
import { LogView } from './log';
import type { TraderState } from './state';
import { TransactionsView } from './transactions';

export class TraderPanel {
  readonly root: HTMLElement;
  private state: TraderState;
  private chart: PortfolioChart | null = null;
  private heatmap: Heatmap;
  private log: LogView;
  private transactions: TransactionsView;
  private valueEl: HTMLElement;
  private pnlEl: HTMLElement;
  private strategyEl: HTMLElement;
  private focusBtn: HTMLButtonElement;
  private cashEl: HTMLElement;
  private investedEl: HTMLElement;
  private tradesCountEl: HTMLElement;
  private holdingsBodyEl: HTMLElement;

  constructor(state: TraderState, onToggleFocus: (name: string) => void) {
    this.state = state;
    const { name, model_name, lastname } = state.info;
    this.root = document.createElement('section');
    this.root.className = 'panel';
    this.root.dataset.trader = name;
    this.root.innerHTML = `
      <header class="panel-head">
        <button class="panel-focus-btn" type="button">Details</button>
        <span class="panel-name"></span>
        <span class="panel-sub"></span>
        <span class="panel-value" data-trend="flat">$0</span>
        <span class="panel-pnl"></span>
        <span class="panel-strategy"></span>
      </header>
      <div class="panel-metrics">
        <div class="metric-item">
          <span class="metric-label">Cash Balance</span>
          <span class="metric-val" data-metric="cash">$0</span>
        </div>
        <div class="metric-item">
          <span class="metric-label">Invested</span>
          <span class="metric-val" data-metric="invested">$0</span>
        </div>
        <div class="metric-item">
          <span class="metric-label">Total Trades</span>
          <span class="metric-val" data-metric="trades">0</span>
        </div>
      </div>
      <div class="panel-chart"></div>
      <div class="panel-heatmap"></div>
      <div class="panel-holdings-wrap">
        <span class="panel-col-label">Holdings Breakdown</span>
        <div class="holdings-table-scroll">
          <table class="holdings-table">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Shares</th>
                <th>Avg Cost</th>
                <th>Price</th>
                <th>Market Value</th>
                <th>Unrealized P&amp;L</th>
              </tr>
            </thead>
            <tbody class="holdings-tbody"></tbody>
          </table>
        </div>
      </div>
      <div class="panel-bottom">
        <div class="panel-col">
          <span class="panel-col-label">Activity</span>
          <div class="panel-log"></div>
        </div>
        <div class="panel-col">
          <span class="panel-col-label">Recent trades</span>
          <div class="panel-transactions"></div>
        </div>
      </div>
    `;
    this.root.querySelector('.panel-name')!.textContent = name;
    this.root.querySelector('.panel-sub')!.textContent = `${model_name} · ${lastname}`;
    this.valueEl = this.root.querySelector('.panel-value')!;
    this.pnlEl = this.root.querySelector('.panel-pnl')!;
    this.strategyEl = this.root.querySelector('.panel-strategy')!;
    this.focusBtn = this.root.querySelector('.panel-focus-btn') as HTMLButtonElement;
    this.cashEl = this.root.querySelector('[data-metric="cash"]')!;
    this.investedEl = this.root.querySelector('[data-metric="invested"]')!;
    this.tradesCountEl = this.root.querySelector('[data-metric="trades"]')!;
    this.holdingsBodyEl = this.root.querySelector('.holdings-tbody')!;

    this.focusBtn.addEventListener('click', () => onToggleFocus(name));

    this.heatmap = new Heatmap(this.root.querySelector('.panel-heatmap')!);
    this.log = new LogView(this.root.querySelector('.panel-log')!);
    this.transactions = new TransactionsView(this.root.querySelector('.panel-transactions')!);
  }

  mount(): void {
    if (this.chart) return;
    this.chart = new PortfolioChart(this.root.querySelector('.panel-chart') as HTMLElement);
  }

  setFocused(focused: boolean): void {
    if (focused) {
      this.root.dataset.active = 'true';
      this.focusBtn.textContent = 'All Traders';
    } else {
      delete this.root.dataset.active;
      this.focusBtn.textContent = 'Details';
    }
    this.transactions.setDetailed(focused);
    if (this.state.detail) {
      this.transactions.render(this.state.detail.transactions);
    }
  }

  update(): void {
    const detail = this.state.detail;
    if (detail) {
      const trend = detail.pnl >= 0 ? 'up' : 'down';
      this.valueEl.textContent = formatMoney(detail.portfolio_value);
      this.valueEl.dataset.trend = trend;
      this.pnlEl.dataset.trend = trend;
      this.pnlEl.textContent = formatPnl(detail.pnl);

      const invested = detail.holdings.reduce((sum, h) => sum + h.market_value, 0);
      this.cashEl.textContent = formatMoneyPrecise(detail.balance);
      this.investedEl.textContent = formatMoneyPrecise(invested);
      this.tradesCountEl.textContent = String(detail.transactions.length);

      this.heatmap.render(detail.holdings, this.state.priceDirections());
      this.renderHoldingsTable(detail.holdings);
      this.state.rememberPrices();

      const strategy = detail.strategy.trim();
      this.strategyEl.textContent = strategy || 'No strategy set yet';
      this.strategyEl.title = strategy;
      this.strategyEl.classList.toggle('empty', !strategy);
      this.transactions.render(detail.transactions);
    }
    this.chart?.update(this.state.chart);
  }

  private renderHoldingsTable(holdings: Holding[]): void {
    this.holdingsBodyEl.innerHTML = '';
    if (holdings.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'holdings-empty';
      td.textContent = 'No open positions';
      tr.append(td);
      this.holdingsBodyEl.append(tr);
      return;
    }

    const sorted = [...holdings].sort((a, b) => b.market_value - a.market_value);
    for (const h of sorted) {
      const tr = document.createElement('tr');

      const sym = document.createElement('td');
      sym.className = 'holdings-sym';
      sym.textContent = h.symbol;

      const qty = document.createElement('td');
      qty.textContent = String(h.quantity);

      const avg = document.createElement('td');
      avg.textContent = `$${h.avg_cost.toFixed(2)}`;

      const price = document.createElement('td');
      price.textContent = `$${h.price.toFixed(2)}`;

      const mv = document.createElement('td');
      mv.textContent = formatMoneyPrecise(h.market_value);

      const pnl = document.createElement('td');
      pnl.className = 'holdings-pnl';
      pnl.dataset.trend = h.unrealized_pnl >= 0 ? 'up' : 'down';
      const sign = h.unrealized_pnl >= 0 ? '+' : '-';
      pnl.textContent = `${sign}$${Math.abs(h.unrealized_pnl).toFixed(2)}`;

      tr.append(sym, qty, avg, price, mv, pnl);
      this.holdingsBodyEl.append(tr);
    }
  }

  renderLogs(rows: LogRow[]): void {
    this.log.render(rows);
  }

  setLeader(isLeader: boolean): void {
    if (isLeader) this.root.dataset.leader = 'true';
    else delete this.root.dataset.leader;
  }
}

function formatMoney(n: number): string {
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });
}

function formatMoneyPrecise(n: number): string {
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPnl(n: number): string {
  const sign = n >= 0 ? '+' : '-';
  return `${sign}${Math.abs(n).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  })}`;
}
