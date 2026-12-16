import {
  type AccountData,
  type TransactionData,
  clearLogs,
  formatTimestamp,
  readAccount,
  writeAccount,
  writeLog,
} from './database.ts';
import { getSharePrice } from './market.ts';

export const INITIAL_BALANCE = 10_000.0;
export const SPREAD = 0.002;

export class Account {
  name: string;
  balance: number;
  strategy: string;
  holdings: Record<string, number>;
  transactions: TransactionData[];
  portfolio_value_time_series: Array<[string, number]>;

  constructor(data: AccountData) {
    this.name = data.name;
    this.balance = data.balance;
    this.strategy = data.strategy;
    this.holdings = { ...data.holdings };
    this.transactions = [...data.transactions];
    this.portfolio_value_time_series = [...data.portfolio_value_time_series];
  }

  static get(name: string): Account {
    const key = name.toLowerCase();
    let fields = readAccount(key);
    if (!fields) {
      fields = {
        name: key,
        balance: INITIAL_BALANCE,
        strategy: '',
        holdings: {},
        transactions: [],
        portfolio_value_time_series: [],
      };
      writeAccount(key, fields);
    }
    return new Account(fields);
  }

  save(): void {
    writeAccount(this.name.toLowerCase(), {
      name: this.name,
      balance: this.balance,
      strategy: this.strategy,
      holdings: this.holdings,
      transactions: this.transactions,
      portfolio_value_time_series: this.portfolio_value_time_series,
    });
  }

  reset(strategy = ''): void {
    this.balance = INITIAL_BALANCE;
    this.strategy = strategy;
    this.holdings = {};
    this.transactions = [];
    this.portfolio_value_time_series = [];
    clearLogs(this.name);
    this.save();
  }

  async buyShares(
    symbol: string,
    quantity: number,
    rationale: string,
    atDate: Date = new Date(),
    silentLog = false
  ): Promise<string> {
    const cleanSymbol = symbol.trim().toUpperCase();
    const qty = Math.floor(quantity);
    if (!cleanSymbol) throw new Error('Ticker symbol is required.');
    if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be a positive integer.');

    const price = await getSharePrice(cleanSymbol, atDate);
    if (price <= 0) throw new Error(`Unrecognized symbol ${cleanSymbol}`);

    const buyPrice = Math.round(price * (1 + SPREAD) * 100) / 100;
    const totalCost = buyPrice * qty;
    if (totalCost > this.balance) {
      throw new Error(`Insufficient funds to buy ${qty} shares of ${cleanSymbol} (cost $${totalCost.toFixed(2)}, cash $${this.balance.toFixed(2)}).`);
    }

    this.holdings[cleanSymbol] = (this.holdings[cleanSymbol] || 0) + qty;
    this.transactions.push({
      symbol: cleanSymbol,
      quantity: qty,
      price: buyPrice,
      timestamp: formatTimestamp(atDate),
      rationale,
    });
    this.balance = Math.round((this.balance - totalCost) * 100) / 100;
    this.save();

    if (!silentLog) {
      writeLog(this.name, 'account', `Bought ${qty} of ${cleanSymbol} @ $${buyPrice.toFixed(2)}`, atDate);
    }
    return 'Completed. Latest details:\n' + (await this.report(atDate, silentLog));
  }

  async sellShares(
    symbol: string,
    quantity: number,
    rationale: string,
    atDate: Date = new Date(),
    silentLog = false
  ): Promise<string> {
    const cleanSymbol = symbol.trim().toUpperCase();
    const qty = Math.floor(quantity);
    if (!cleanSymbol) throw new Error('Ticker symbol is required.');
    if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be a positive integer.');

    const held = this.holdings[cleanSymbol] || 0;
    if (held < qty) {
      throw new Error(`Cannot sell ${qty} shares of ${cleanSymbol}. Only ${held} held.`);
    }

    const price = await getSharePrice(cleanSymbol, atDate);
    const sellPrice = Math.round(price * (1 - SPREAD) * 100) / 100;
    const totalProceeds = sellPrice * qty;

    this.holdings[cleanSymbol] = held - qty;
    if (this.holdings[cleanSymbol] === 0) {
      delete this.holdings[cleanSymbol];
    }

    this.transactions.push({
      symbol: cleanSymbol,
      quantity: -qty,
      price: sellPrice,
      timestamp: formatTimestamp(atDate),
      rationale,
    });
    this.balance = Math.round((this.balance + totalProceeds) * 100) / 100;
    this.save();

    if (!silentLog) {
      writeLog(this.name, 'account', `Sold ${qty} of ${cleanSymbol} @ $${sellPrice.toFixed(2)}`, atDate);
    }
    return 'Completed. Latest details:\n' + (await this.report(atDate, silentLog));
  }

  async calculatePortfolioValue(atDate?: Date): Promise<number> {
    let total = this.balance;
    const entries = Object.entries(this.holdings);
    const prices = await Promise.all(entries.map(([sym]) => getSharePrice(sym, atDate)));
    entries.forEach(([, qty], i) => {
      total += prices[i] * qty;
    });
    return Math.round(total * 100) / 100;
  }

  calculateProfitLoss(portfolioValue: number): number {
    const initialSpend = this.transactions.reduce((sum, t) => sum + t.price * t.quantity, 0);
    return Math.round((portfolioValue - initialSpend - this.balance) * 100) / 100;
  }

  async report(atDate: Date = new Date(), silentLog = false): Promise<string> {
    const portfolioValue = await this.calculatePortfolioValue(atDate);
    this.portfolio_value_time_series.push([formatTimestamp(atDate), portfolioValue]);
    if (this.portfolio_value_time_series.length > 5000) {
      this.portfolio_value_time_series.shift();
    }
    this.save();
    const pnl = this.calculateProfitLoss(portfolioValue);
    if (!silentLog) {
      writeLog(this.name, 'account', 'Retrieved account details', atDate);
    }
    return JSON.stringify({
      name: this.name,
      balance: this.balance,
      strategy: this.strategy,
      holdings: this.holdings,
      transactions: this.transactions,
      total_portfolio_value: portfolioValue,
      total_profit_loss: pnl,
    });
  }

  changeStrategy(strategy: string, atDate: Date = new Date()): string {
    this.strategy = strategy.trim();
    this.save();
    writeLog(this.name, 'account', 'Changed strategy', atDate);
    return 'Changed strategy';
  }
}
