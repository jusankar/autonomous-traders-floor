import type { LogRow } from './api';

export class LogView {
  private host: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    host.classList.add('log');
  }

  render(rows: LogRow[]): void {
    this.host.innerHTML = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'log-empty';
      empty.textContent = 'Waiting for activity';
      this.host.append(empty);
      return;
    }
    for (const row of rows) {
      const el = document.createElement('div');
      el.className = 'log-row';

      const time = document.createElement('span');
      time.className = 'log-time';
      time.textContent = timeOf(row.datetime);

      const type = document.createElement('span');
      type.className = 'log-type';
      type.style.color = row.color;
      type.textContent = row.type;

      const text = document.createElement('span');
      text.className = 'log-text';
      text.textContent = row.message;
      text.title = row.message;

      el.append(time, type, text);
      this.host.append(el);
    }
    this.host.scrollTop = this.host.scrollHeight;
  }
}

function timeOf(stamp: string): string {
  const dt = new Date(stamp);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  const parts = stamp.split(' ');
  return parts.length > 1 ? parts[1] : stamp;
}
