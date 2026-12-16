import type { Holding } from './api';

const FLASH_MS = 600;

export class Heatmap {
  private host: HTMLElement;
  private tiles = new Map<string, HTMLElement>();

  constructor(host: HTMLElement) {
    this.host = host;
    host.classList.add('heatmap');
  }

  render(holdings: Holding[], priceDirections: Record<string, 'up' | 'down' | 'same'>): void {
    const symbols = new Set(holdings.map((h) => h.symbol));

    for (const [symbol, el] of this.tiles) {
      if (!symbols.has(symbol)) {
        el.remove();
        this.tiles.delete(symbol);
      }
    }

    if (holdings.length === 0) {
      this.host.dataset.empty = 'true';
      return;
    }
    delete this.host.dataset.empty;

    const totalValue = holdings.reduce((s, h) => s + h.market_value, 0);

    for (const h of holdings) {
      const share = totalValue > 0 ? h.market_value / totalValue : 1 / holdings.length;
      let tile = this.tiles.get(h.symbol);
      if (!tile) {
        tile = this.createTile(h.symbol);
        this.host.append(tile);
        this.tiles.set(h.symbol, tile);
      }
      tile.style.flexGrow = String(Math.max(0.05, share));
      tile.dataset.pnl = h.unrealized_pnl >= 0 ? 'up' : 'down';
      const valEl = tile.querySelector('.heatmap-value');
      if (valEl) valEl.textContent = formatMoney(h.market_value);

      const dir = priceDirections[h.symbol];
      if (dir === 'up' || dir === 'down') flash(tile, dir);
    }
  }

  private createTile(symbol: string): HTMLElement {
    const tile = document.createElement('div');
    tile.className = 'heatmap-tile';

    const tickerEl = document.createElement('span');
    tickerEl.className = 'heatmap-ticker';
    tickerEl.textContent = symbol;

    const valueEl = document.createElement('span');
    valueEl.className = 'heatmap-value';

    tile.append(tickerEl, valueEl);
    return tile;
  }
}

function flash(tile: HTMLElement, dir: 'up' | 'down'): void {
  tile.classList.remove('flash-up', 'flash-down');
  void tile.offsetWidth;
  tile.classList.add(dir === 'up' ? 'flash-up' : 'flash-down');
  setTimeout(() => tile.classList.remove('flash-up', 'flash-down'), FLASH_MS);
}

function formatMoney(n: number): string {
  if (n >= 10_000_000) return `₹${(n / 10_000_000).toFixed(2)}Cr`;
  if (n >= 100_000) return `₹${(n / 100_000).toFixed(1)}L`;
  if (n >= 1_000) return `₹${(n / 1_000).toFixed(1)}k`;
  return `₹${n.toFixed(0)}`;
}
