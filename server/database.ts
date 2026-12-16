export interface TransactionData {
  symbol: string;
  quantity: number;
  price: number;
  timestamp: string;
  rationale: string;
}

export interface AccountData {
  name: string;
  balance: number;
  strategy: string;
  holdings: Record<string, number>;
  transactions: TransactionData[];
  portfolio_value_time_series: Array<[string, number]>;
}

export interface LogEntry {
  datetime: string;
  type: string;
  message: string;
}

export const LOG_COLORS: Record<string, string> = {
  trace: '#87CEEB',
  agent: '#00dddd',
  function: '#00dd00',
  generation: '#dddd00',
  response: '#aa00dd',
  account: '#dd0000',
};
export const DEFAULT_LOG_COLOR = '#87CEEB';

const accountsStore = new Map<string, AccountData>();
const logsStore = new Map<string, LogEntry[]>();

export function formatTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function writeAccount(name: string, account: AccountData): void {
  accountsStore.set(name.toLowerCase(), structuredClone(account));
}

export function readAccount(name: string): AccountData | null {
  const existing = accountsStore.get(name.toLowerCase());
  return existing ? structuredClone(existing) : null;
}

export function writeLog(name: string, type: string, message: string, atDate: Date = new Date()): void {
  const key = name.toLowerCase();
  const entries = logsStore.get(key) ?? [];
  entries.push({
    datetime: formatTimestamp(atDate),
    type,
    message,
  });
  if (entries.length > 500) {
    entries.splice(0, entries.length - 500);
  }
  logsStore.set(key, entries);
}

export function readLog(name: string, lastN = 10): LogEntry[] {
  const entries = logsStore.get(name.toLowerCase()) ?? [];
  return entries.slice(-lastN);
}

export function clearLogs(name: string): void {
  logsStore.set(name.toLowerCase(), []);
}
