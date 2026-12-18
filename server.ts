import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import OpenAI from 'openai';
import { GoogleGenAI } from '@google/genai';
import {
  getMassiveApiKey,
  getSharePrice,
  getSharePrices,
  isMarketOpen,
} from './server/market.ts';

dotenv.config({ override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';
const SPREAD = 0.002;

interface TraderPayload {
  id: string;
  name: string;
  styleLabel: string;
  modelLabel: string;
  bias: 'value' | 'momentum';
  strategy: string;
  watchlist: string[];
  balance: number;
  holdings: Record<string, number>;
  netInvested: number;
  doTradeNext: boolean;
}

interface ProposedAction {
  type: 'buy' | 'sell';
  symbol: string;
  quantity: number;
  price: number;
  rationale: string;
}

interface LogMessage {
  type: 'trace' | 'agent' | 'function' | 'generation' | 'response' | 'account';
  message: string;
}

function hasAIConfigured(): boolean {
  return Boolean(
    process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  );
}

const traderToolSchemas = [
  {
    name: 'lookup_share_price',
    description: 'Get the current share price in INR for a stock or ETF ticker symbol.',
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

async function executeAITradeCycle(trader: TraderPayload): Promise<{
  actions: ProposedAction[];
  updatedStrategy?: string;
  logs: LogMessage[];
  appraisal: string;
}> {
  const logs: LogMessage[] = [];
  const actions: ProposedAction[] = [];
  let updatedStrategy: string | undefined;

  let simBalance = trader.balance;
  const simHoldings: Record<string, number> = { ...trader.holdings };

  const actionKind = trader.doTradeNext ? 'trading' : 'rebalancing';
  logs.push({ type: 'trace', message: `Started ${trader.name}-${actionKind}` });
  logs.push({
    type: 'agent',
    message: `${trader.name} (${trader.modelLabel}) starting ${actionKind}`,
  });

  const handleTool = async (name: string, args: Record<string, unknown>): Promise<string> => {
    logs.push({ type: 'function', message: `${name}(${JSON.stringify(args)})` });
    if (name === 'lookup_share_price') {
      const symbol = String(args.symbol ?? '').trim().toUpperCase();
      const price = await getSharePrice(symbol);
      return JSON.stringify({ symbol, price });
    }
    if (name === 'buy_shares') {
      const symbol = String(args.symbol ?? '').trim().toUpperCase();
      const quantity = Math.floor(Number(args.quantity ?? 0));
      const rationale = String(args.rationale ?? 'AI trade').slice(0, 500);
      if (!symbol || !Number.isFinite(quantity) || quantity <= 0) {
        return JSON.stringify({ error: 'Invalid symbol or quantity' });
      }
      const marketPrice = await getSharePrice(symbol);
      const buyPrice = Math.round(marketPrice * (1 + SPREAD) * 100) / 100;
      const cost = buyPrice * quantity;
      if (cost > simBalance) {
        return JSON.stringify({
          error: `Insufficient funds (₹${simBalance.toFixed(2)} available, need ₹${cost.toFixed(2)})`,
        });
      }
      simBalance = Math.round((simBalance - cost) * 100) / 100;
      simHoldings[symbol] = (simHoldings[symbol] || 0) + quantity;
      actions.push({ type: 'buy', symbol, quantity, price: buyPrice, rationale });
      logs.push({
        type: 'account',
        message: `Bought ${quantity} of ${symbol} @ ₹${buyPrice.toFixed(2)}`,
      });
      return JSON.stringify({ ok: true, balance: simBalance, holdings: simHoldings });
    }
    if (name === 'sell_shares') {
      const symbol = String(args.symbol ?? '').trim().toUpperCase();
      const quantity = Math.floor(Number(args.quantity ?? 0));
      const rationale = String(args.rationale ?? 'AI rebalance').slice(0, 500);
      const held = simHoldings[symbol] || 0;
      if (!symbol || !Number.isFinite(quantity) || quantity <= 0 || held < quantity) {
        return JSON.stringify({ error: `Cannot sell ${quantity} of ${symbol} (held: ${held})` });
      }
      const marketPrice = await getSharePrice(symbol);
      const sellPrice = Math.round(marketPrice * (1 - SPREAD) * 100) / 100;
      const proceeds = sellPrice * quantity;
      simBalance = Math.round((simBalance + proceeds) * 100) / 100;
      simHoldings[symbol] = held - quantity;
      if (simHoldings[symbol] === 0) delete simHoldings[symbol];
      actions.push({ type: 'sell', symbol, quantity, price: sellPrice, rationale });
      logs.push({
        type: 'account',
        message: `Sold ${quantity} of ${symbol} @ ₹${sellPrice.toFixed(2)}`,
      });
      return JSON.stringify({ ok: true, balance: simBalance, holdings: simHoldings });
    }
    if (name === 'change_strategy') {
      const next = String(args.strategy ?? '').trim().slice(0, 2000);
      if (next) {
        updatedStrategy = next;
        logs.push({ type: 'account', message: 'Updated investment strategy' });
        return JSON.stringify({ ok: true });
      }
      return JSON.stringify({ error: 'Strategy cannot be empty' });
    }
    return JSON.stringify({ error: `Unknown tool: ${name}` });
  };

  const systemPrompt = `You are ${trader.name} (${trader.styleLabel}), an autonomous equity trader.
Strategy: ${trader.strategy}
All balances and share prices are denominated in Indian Rupees (INR, ₹).
Watchlist (you may also trade other listed equities/ETFs): ${trader.watchlist.join(', ')}.
Use lookup_share_price before buying so total cost stays within your available cash balance.
Execute 1 to 2 trades if appropriate, then reply with a concise 2-sentence portfolio appraisal.`;

  const accountSummary = JSON.stringify({
    name: trader.name,
    balance: trader.balance,
    holdings: trader.holdings,
    watchlist: trader.watchlist,
    timestamp: new Date().toISOString(),
  });

  const userPrompt = trader.doTradeNext
    ? `Look for new opportunities aligned with your strategy and execute trades as needed.\nCurrent account: ${accountSummary}`
    : `Review your existing holdings, rebalance if warranted, and reply with a brief appraisal.\nCurrent account: ${accountSummary}`;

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

    logs.push({ type: 'generation', message: `Calling ${model}` });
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
        const out = await handleTool(tc.function.name, parsed);
        messages.push({ role: 'tool', tool_call_id: tc.id, content: out });
      }
      logs.push({ type: 'generation', message: `Calling ${model} (step ${turns + 1})` });
      response = await client.chat.completions.create({ model, messages, tools });
    }
    const appraisal = response.choices[0]?.message?.content?.trim() || 'Cycle complete.';
    logs.push({ type: 'response', message: appraisal });
    return { actions, updatedStrategy, logs, appraisal };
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

    logs.push({ type: 'generation', message: 'Calling gemini-4-hydrogen' });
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

      const results: Array<{
        type: 'function_result';
        call_id: string;
        name: string;
        result: string;
      }> = [];
      for (const call of calls) {
        const args =
          call.arguments && typeof call.arguments === 'object'
            ? (call.arguments as Record<string, unknown>)
            : {};
        const output = await handleTool(call.name, args);
        results.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: output,
        });
      }

      turnInput.push(...((interaction.steps ?? []) as Array<Record<string, unknown>>), ...results);
      logs.push({ type: 'generation', message: `Calling gemini-4-hydrogen (step ${turns + 1})` });
      interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: turnInput as never,
        system_instruction: systemPrompt,
        tools,
        store: false,
      });
    }

    const appraisal = interaction.output_text?.trim() || 'Cycle complete.';
    logs.push({ type: 'response', message: appraisal });
    return { actions, updatedStrategy, logs, appraisal };
  }

  throw new Error(
    'No AI API key configured. Set OPENAI_API_KEY or GEMINI_API_KEY in Settings > Secrets, or use Simulate Round.'
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/market', (_req, res) => {
    res.json({
      source: getMassiveApiKey() ? 'massive' : 'simulator',
      is_market_open: isMarketOpen(),
    });
  });

  app.post('/api/market/prices', async (req, res) => {
    try {
      const symbols = Array.isArray(req.body?.symbols)
        ? req.body.symbols.filter((s: unknown): s is string => typeof s === 'string').slice(0, 100)
        : [];
      const offsetMinutes =
        typeof req.body?.offsetMinutes === 'number' && Number.isFinite(req.body.offsetMinutes)
          ? Math.max(0, Math.min(1440, req.body.offsetMinutes))
          : 0;

      const now = new Date();
      const prices = await getSharePrices(symbols, now);
      const prevPrices =
        offsetMinutes > 0
          ? await getSharePrices(symbols, new Date(now.getTime() - offsetMinutes * 60_000))
          : undefined;

      res.json({
        prices,
        prevPrices,
        timestamp: now.toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch market prices.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/floor/status', (_req, res) => {
    res.json({ ai_configured: hasAIConfigured() });
  });

  app.post('/api/ai/trade', async (req, res) => {
    const trader = req.body?.trader as TraderPayload | undefined;
    if (!trader || typeof trader.name !== 'string' || !Array.isArray(trader.watchlist)) {
      res.status(400).json({ error: 'Invalid trader payload.' });
      return;
    }
    try {
      const result = await executeAITradeCycle(trader);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI trade failed.';
      const status = message.includes('No AI API key configured') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Trading Floor server listening on http://localhost:${PORT} (bound to ${HOST}:${PORT})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Trading Floor server:', err);
  process.exit(1);
});
