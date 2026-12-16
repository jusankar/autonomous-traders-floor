export type LogType = 'trace' | 'agent' | 'function' | 'generation' | 'response' | 'account';
export type AgentBias = 'value' | 'momentum';

export const LOG_COLORS: Record<LogType, string> = {
  trace: '#c6cdd8',
  agent: '#209dd7',
  function: '#ecad0a',
  generation: '#753991',
  response: '#3fbf7f',
  account: '#5bb8ff',
};

export const DEFAULT_LOG_COLOR = '#8a93a1';

export interface StarterAgentSeed {
  id: string;
  name: string;
  styleLabel: string;
  modelLabel: string;
  bias: AgentBias;
  watchlist: string[];
  initialBalance: number;
  strategy: string;
}

export const STARTER_AGENTS: StarterAgentSeed[] = [
  {
    id: 'akshaya',
    name: 'Akshaya',
    styleLabel: 'Patience',
    modelLabel: 'GPT 5.4 mini',
    bias: 'value',
    watchlist: ['BRK.B', 'JNJ', 'PG', 'KO', 'AAPL', 'MSFT'],
    initialBalance: 10000,
    strategy:
      'Seek durable-moat businesses trading below intrinsic value. Prefer steady compounding, strong free cash flow, and patient position sizing.',
  },
  {
    id: 'navaneethan',
    name: 'Navaneethan',
    styleLabel: 'Bold',
    modelLabel: 'DeepSeek V4',
    bias: 'momentum',
    watchlist: ['NVDA', 'TSLA', 'PLTR', 'AMD', 'META', 'QQQ'],
    initialBalance: 10000,
    strategy:
      'Pursue high-conviction macro and momentum breakouts in market leaders. Press winners decisively while rotating out of lagging themes.',
  },
  {
    id: 'aishwarya',
    name: 'Aishwarya',
    styleLabel: 'Systematic',
    modelLabel: 'Gemini 4 Hydrogen',
    bias: 'value',
    watchlist: ['SPY', 'VTI', 'QQQ', 'XLV', 'XLF', 'GLD'],
    initialBalance: 10000,
    strategy:
      'Apply principles-based risk parity and cross-sector diversification. Rebalance systematically toward resilient multi-asset exposure.',
  },
  {
    id: 'kuberan',
    name: 'Kuberan',
    styleLabel: 'Crypto',
    modelLabel: 'Grok 4.3',
    bias: 'momentum',
    watchlist: ['IBIT', 'ETHA', 'COIN', 'MSTR', 'NVDA', 'SQ'],
    initialBalance: 10000,
    strategy:
      'Target disruptive fintech, digital asset ETFs, and high-beta innovation leaders with active momentum entries and tactical profit-taking.',
  },
];
