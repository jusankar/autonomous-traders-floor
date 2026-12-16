import OpenAI from 'openai';
import { GoogleGenAI } from '@google/genai';
import { Account } from './accounts.ts';
import { formatTimestamp, writeLog } from './database.ts';
import { getMassiveApiKey, getSharePrice } from './market.ts';

export interface TraderProfile {
  name: string;
  lastname: string;
  model_name: string;
  strategy: string;
  watchlist: string[];
}

export const TRADERS: TraderProfile[] = [
  {
    name: 'Akshaya',
    lastname: 'Patience',
    model_name: 'GPT 5.4 mini',
    strategy:
      'You are Akshaya, a value-oriented investor who prioritizes long-term wealth creation, identifying high-quality companies with durable moats and steady cash flows.',
    watchlist: ['AAPL', 'MSFT', 'BRK.B', 'JNJ', 'PG', 'KO'],
  },
  {
    name: 'Navaneethan',
    lastname: 'Bold',
    model_name: 'DeepSeek V4',
    strategy:
      'You are Navaneethan, an aggressive macro trader who seeks large-scale market mispricings and takes decisive, contrarian positions on macro catalysts.',
    watchlist: ['SPY', 'QQQ', 'GLD', 'NVDA', 'TLT', 'XLE'],
  },
  {
    name: 'Aishwarya',
    lastname: 'Systematic',
    model_name: 'Gemini 4 Hydrogen',
    strategy:
      'You are Aishwarya, a systematic, principles-based risk-parity investor rooted in macroeconomic indicators and broad asset-class diversification.',
    watchlist: ['VTI', 'TLT', 'GLD', 'IEF', 'DBC', 'VEA'],
  },
  {
    name: 'Kuberan',
    lastname: 'Crypto',
    model_name: 'Grok 4.3',
    strategy:
      'You are Kuberan, an aggressive growth investor pursuing opportunities in disruptive innovation and Crypto ETFs, accepting higher volatility for outsized long-term growth.',
    watchlist: ['IBIT', 'COIN', 'ARKK', 'TSLA', 'ETHA', 'MSTR'],
  },
];

const traderByName = new Map(TRADERS.map((t) => [t.name.toLowerCase(), t]));

let doTradeToggle = true;
let cycleRunning = false;

export function isCycleRunning(): boolean {
  return cycleRunning;
}

export function hasAIConfigured(): boolean {
  return Boolean(
    process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  );
}

export function getRoster(): Array<{ name: string; lastname: string; model_name: string }> {
  return TRADERS.map(({ name, lastname, model_name }) => ({ name, lastname, model_name }));
}

export function requireTraderProfile(name: string): TraderProfile | undefined {
  return traderByName.get(name.toLowerCase());
}

export async function seedTradingFloor(): Promise<void> {
  const now = Date.now();

  for (const profile of TRADERS) {
    const account = Account.get(profile.name);
    account.reset(profile.strategy);

    const t0 = new Date(now - 35 * 60 * 1000);
    writeLog(profile.name, 'trace', `Started ${profile.name}-trading`, t0);
    writeLog(profile.name, 'agent', `Initialized ${profile.name} (${profile.lastname})`, t0);

    // Pick 3 core positions from watchlist at opening timestamps
    const openingTickers = profile.watchlist.slice(0, 3);
    for (let i = 0; i < openingTickers.length; i++) {
      const sym = openingTickers[i];
      const tradeTime = new Date(now - (30 - i * 5) * 60 * 1000);
      const price = await getSharePrice(sym, tradeTime);
      const budget = account.balance * 0.28;
      const qty = Math.max(1, Math.floor(budget / (price * 1.002)));
      if (qty * price * 1.002 <= account.balance) {
        writeLog(profile.name, 'function', `lookup_share_price(${sym}) -> $${price.toFixed(2)}`, tradeTime);
        await account.buyShares(
          sym,
          qty,
          `Initial ${profile.lastname.toLowerCase()} allocation in ${sym}`,
          tradeTime
        );
      }
    }

    // Build smooth historical valuation points from t-30m to now
    for (let m = 25; m >= 0; m -= 5) {
      const sampleTime = new Date(now - m * 60 * 1000);
      const val = await account.calculatePortfolioValue(sampleTime);
      account.portfolio_value_time_series.push([formatTimestamp(sampleTime), val]);
    }
    account.save();
    writeLog(
      profile.name,
      'response',
      `${profile.name} opening portfolio deployed across ${openingTickers.join(', ')}.`,
      new Date(now - 60 * 1000)
    );
  }
}

async function runSimulatedTrader(profile: TraderProfile): Promise<void> {
  const account = Account.get(profile.name);
  const now = new Date();
  const actionKind = doTradeToggle ? 'trading' : 'rebalancing';
  writeLog(profile.name, 'trace', `Started ${profile.name}-${actionKind}`, now);
  writeLog(profile.name, 'agent', `${profile.name} evaluating ${profile.watchlist.join(', ')}`, now);

  // Evaluate recent short-term momentum for watchlist tickers
  const past = new Date(now.getTime() - 10 * 60 * 1000);
  const scored: Array<{ sym: string; price: number; deltaPct: number }> = [];
  for (const sym of profile.watchlist) {
    const [cur, prev] = await Promise.all([getSharePrice(sym, now), getSharePrice(sym, past)]);
    const deltaPct = prev > 0 ? (cur - prev) / prev : 0;
    scored.push({ sym, price: cur, deltaPct });
  }

  // Strategy-specific selection: Akshaya/Aishwarya favor dips (value/rebalance), Navaneethan/Kuberan favor momentum
  const prefersMomentum = profile.name === 'Navaneethan' || profile.name === 'Kuberan';
  scored.sort((a, b) => (prefersMomentum ? b.deltaPct - a.deltaPct : a.deltaPct - b.deltaPct));

  const heldSymbols = Object.keys(account.holdings);
  let traded = false;

  // Optionally trim an existing position if cash is low or rebalancing
  if (heldSymbols.length > 0 && (account.balance < 1500 || !doTradeToggle)) {
    const candidateSym = heldSymbols[Math.floor(Math.random() * heldSymbols.length)];
    const heldQty = account.holdings[candidateSym] || 0;
    const sellQty = Math.max(1, Math.floor(heldQty * 0.4));
    if (sellQty > 0 && heldQty >= sellQty) {
      const price = await getSharePrice(candidateSym, now);
      writeLog(profile.name, 'function', `lookup_share_price(${candidateSym}) -> $${price.toFixed(2)}`, now);
      await account.sellShares(
        candidateSym,
        sellQty,
        `${profile.lastname} rebalance trim on ${candidateSym}`,
        now
      );
      traded = true;
    }
  }

  // Buy top-ranked ticker if cash allows
  for (const pick of scored) {
    const maxSpend = Math.min(account.balance * 0.45, 2200);
    const qty = Math.floor(maxSpend / (pick.price * 1.002));
    if (qty >= 1 && qty * pick.price * 1.002 <= account.balance) {
      writeLog(profile.name, 'function', `lookup_share_price(${pick.sym}) -> $${pick.price.toFixed(2)}`, now);
      await account.buyShares(
        pick.sym,
        qty,
        `${profile.lastname} entry in ${pick.sym} (${(pick.deltaPct * 100).toFixed(2)}% 10m move)`,
        now
      );
      traded = true;
      break;
    }
  }

  if (!traded) {
    await account.report(now);
  }

  const val = await account.calculatePortfolioValue(now);
  writeLog(
    profile.name,
    'response',
    `${profile.name} completed ${actionKind}; portfolio at $${val.toLocaleString('en-US', { maximumFractionDigits: 0 })}.`,
    now
  );
}

const traderToolSchemas = [
  {
    name: 'lookup_share_price',
    description: 'Get the current share price in USD for a stock or ETF ticker symbol.',
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ticker symbol, e.g. AAPL, SPY, IBIT' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'buy_shares',
    description: 'Buy shares of a stock or ETF using available cash balance.',
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ticker symbol' },
        quantity: { type: 'integer', description: 'Positive integer number of shares to buy' },
        rationale: { type: 'string', description: 'Brief rationale for this purchase' },
      },
      required: ['symbol', 'quantity', 'rationale'],
    },
  },
  {
    name: 'sell_shares',
    description: 'Sell shares currently held in your portfolio.',
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ticker symbol' },
        quantity: { type: 'integer', description: 'Positive integer number of shares to sell' },
        rationale: { type: 'string', description: 'Brief rationale for this sale' },
      },
      required: ['symbol', 'quantity', 'rationale'],
    },
  },
  {
    name: 'change_strategy',
    description: 'Update your saved investment strategy description.',
    parameters: {
      type: 'object',
      properties: {
        strategy: { type: 'string', description: 'Updated strategy text' },
      },
      required: ['strategy'],
    },
  },
];

async function executeTraderTool(
  profile: TraderProfile,
  toolName: string,
  args: Record<string, unknown>
): Promise<string> {
  const account = Account.get(profile.name);
  const now = new Date();
  writeLog(profile.name, 'function', `${toolName}(${JSON.stringify(args)})`, now);

  try {
    if (toolName === 'lookup_share_price') {
      const symbol = String(args.symbol ?? '').trim().toUpperCase();
      const price = await getSharePrice(symbol, now);
      return JSON.stringify({ symbol, price });
    }
    if (toolName === 'buy_shares') {
      return await account.buyShares(
        String(args.symbol ?? ''),
        Number(args.quantity ?? 0),
        String(args.rationale ?? 'AI trade'),
        now
      );
    }
    if (toolName === 'sell_shares') {
      return await account.sellShares(
        String(args.symbol ?? ''),
        Number(args.quantity ?? 0),
        String(args.rationale ?? 'AI rebalance'),
        now
      );
    }
    if (toolName === 'change_strategy') {
      return account.changeStrategy(String(args.strategy ?? ''), now);
    }
    return `Unknown tool: ${toolName}`;
  } catch (err) {
    return `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}

async function runAITrader(profile: TraderProfile): Promise<void> {
  const account = Account.get(profile.name);
  const now = new Date();
  const actionKind = doTradeToggle ? 'trading' : 'rebalancing';
  writeLog(profile.name, 'trace', `Started ${profile.name}-${actionKind}`, now);
  writeLog(profile.name, 'agent', `${profile.name} (${profile.model_name}) starting ${actionKind}`, now);

  const reportJson = await account.report(now, true);
  const systemPrompt = `You are ${profile.name} ${profile.lastname}, an autonomous equity trader.
Strategy: ${profile.strategy}
Preferred watchlist (you may also trade other major US equities/ETFs): ${profile.watchlist.join(', ')}.
Use lookup_share_price before buying so total cost stays within cash balance.
Execute 1 to 2 trades if appropriate, then reply with a concise 2-sentence portfolio appraisal.`;

  const userPrompt = doTradeToggle
    ? `Look for new opportunities aligned with your strategy and execute trades as needed.\nCurrent account: ${reportJson}`
    : `Review your existing holdings, rebalance if warranted, and reply with a brief appraisal.\nCurrent account: ${reportJson}`;

  if (process.env.OPENAI_API_KEY) {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const model = process.env.OPENAI_MODEL || 'gpt-5.4-mini';
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = traderToolSchemas.map((t) => ({
      type: 'function',
      function: t,
    }));

    writeLog(profile.name, 'generation', `Calling ${model}`, new Date());
    let response = await client.chat.completions.create({ model, messages, tools });
    let turns = 0;
    while (response.choices[0]?.finish_reason === 'tool_calls' && turns < 6) {
      turns += 1;
      const msg = response.choices[0].message;
      messages.push(msg);
      for (const tc of msg.tool_calls ?? []) {
        if (tc.type !== 'function') continue;
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(tc.function.arguments || '{}');
        } catch {
          parsed = {};
        }
        const out = await executeTraderTool(profile, tc.function.name, parsed);
        messages.push({ role: 'tool', tool_call_id: tc.id, content: out });
      }
      writeLog(profile.name, 'generation', `Calling ${model} (step ${turns + 1})`, new Date());
      response = await client.chat.completions.create({ model, messages, tools });
    }
    const appraisal = response.choices[0]?.message?.content?.trim() || 'Cycle complete.';
    writeLog(profile.name, 'response', appraisal, new Date());
    return;
  }

  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (geminiKey) {
    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const tools = traderToolSchemas.map((t) => ({ type: 'function' as const, ...t }));
    const turnInput: Array<Record<string, unknown>> = [
      { type: 'user_input', content: [{ type: 'text', text: userPrompt }] },
    ];

    writeLog(profile.name, 'generation', 'Calling gemini-4-hydrogen', new Date());
    let interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: turnInput as never,
      system_instruction: systemPrompt,
      tools,
      store: false,
    });

    let turns = 0;
    while (turns < 6) {
      const calls = (interaction.steps ?? []).filter(
        (step): step is Extract<typeof step, { type: 'function_call' }> =>
          step.type === 'function_call'
      );
      if (calls.length === 0) break;
      turns += 1;

      const results = await Promise.all(
        calls.map(async (call) => {
          const args =
            call.arguments && typeof call.arguments === 'object'
              ? (call.arguments as Record<string, unknown>)
              : {};
          const output = await executeTraderTool(profile, call.name, args);
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: output,
          };
        })
      );

      turnInput.push(...((interaction.steps ?? []) as Array<Record<string, unknown>>), ...results);
      writeLog(profile.name, 'generation', `Calling gemini-4-hydrogen (step ${turns + 1})`, new Date());
      interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: turnInput as never,
        system_instruction: systemPrompt,
        tools,
        store: false,
      });
    }

    const appraisal = interaction.output_text?.trim() || 'Cycle complete.';
    writeLog(profile.name, 'response', appraisal, new Date());
    return;
  }

  throw new Error('No LLM API key configured (OPENAI_API_KEY or GEMINI_API_KEY).');
}

export async function runTradingCycle(mode: 'ai' | 'simulate'): Promise<void> {
  if (cycleRunning) return;
  cycleRunning = true;
  try {
    if (mode === 'ai') {
      if (!hasAIConfigured()) {
        throw new Error(
          'No AI API key configured. Set OPENAI_API_KEY or GEMINI_API_KEY in Settings > Secrets, or use Simulate Round.'
        );
      }
      await Promise.all(
        TRADERS.map(async (profile) => {
          try {
            await runAITrader(profile);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            writeLog(profile.name, 'account', `AI cycle error: ${msg}`);
            throw err;
          }
        })
      );
    } else {
      await Promise.all(TRADERS.map((profile) => runSimulatedTrader(profile)));
    }
    doTradeToggle = !doTradeToggle;
  } finally {
    cycleRunning = false;
  }
}

export function getMarketSource(): 'massive' | 'simulator' {
  return getMassiveApiKey() ? 'massive' : 'simulator';
}
