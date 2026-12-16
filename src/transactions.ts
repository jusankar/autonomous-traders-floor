import type { Transaction } from './api';

const MAX_ROWS_ALL = 12;
const MAX_ROWS_SINGLE = 50;

export class TransactionsView {
  private host: HTMLElement;
  private detailed = false;

  constructor(host: HTMLElement) {
    this.host = host;
    host.classList.add('txns');
  }

  setDetailed(detailed: boolean): void {
    this.detailed = detailed;
  }

  render(transactions: Transaction[]): void {
    this.host.innerHTML = '';
    if (transactions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'txn-empty';
      empty.textContent = 'No trades yet';
      this.host.append(empty);
      return;
    }

    const limit = this.detailed ? MAX_ROWS_SINGLE : MAX_ROWS_ALL;
    for (const t of transactions.slice(-limit).reverse()) {
      const row = document.createElement('div');
      row.className = 'txn-row';

      const date = document.createElement('span');
      date.className = 'txn-date';
      date.textContent = this.detailed ? t.timestamp : dateOf(t.timestamp);

      const side = document.createElement('span');
      side.className = 'txn-side';
      side.dataset.side = t.quantity >= 0 ? 'buy' : 'sell';
      side.textContent = t.quantity >= 0 ? 'BUY' : 'SELL';

      const detail = document.createElement('span');
      detail.className = 'txn-detail';
      detail.textContent = `${Math.abs(t.quantity)} ${t.symbol} @ $${t.price.toFixed(2)}`;
      detail.title = t.rationale;

      row.append(date, side, detail);

      if (this.detailed && t.rationale) {
        const rationale = document.createElement('div');
        rationale.className = 'txn-rationale';
        rationale.textContent = t.rationale;
        const wrap = document.createElement('div');
        wrap.className = 'txn-entry';
        wrap.append(row, rationale);
        this.host.append(wrap);
      } else {
        this.host.append(row);
      }
    }
  }
}

function dateOf(stamp: string): string {
  const parts = stamp.split(' ')[0].split('-');
  return parts.length === 3 ? `${parts[1]}-${parts[2]}` : stamp;
}
