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
      date.textContent = this.detailed ? fullStamp(t.timestamp) : shortDate(t.timestamp);

      const side = document.createElement('span');
      side.className = 'txn-side';
      side.dataset.side = t.quantity >= 0 ? 'buy' : 'sell';
      side.textContent = t.quantity >= 0 ? 'BUY' : 'SELL';

      const detail = document.createElement('span');
      detail.className = 'txn-detail';
      detail.textContent = `${Math.abs(t.quantity)} ${t.symbol} @ ₹${t.price.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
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

function shortDate(stamp: string): string {
  const dt = new Date(stamp);
  if (!Number.isNaN(dt.getTime())) {
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${mm}-${dd}`;
  }
  return stamp;
}

function fullStamp(stamp: string): string {
  const dt = new Date(stamp);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  }
  return stamp;
}
