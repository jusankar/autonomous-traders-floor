import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { Account } from './server/accounts.ts';
import { DEFAULT_LOG_COLOR, LOG_COLORS, readLog } from './server/database.ts';
import {
  getMarketSource,
  getRoster,
  hasAIConfigured,
  isCycleRunning,
  requireTraderProfile,
  runTradingCycle,
  seedTradingFloor,
} from './server/floor.ts';
import { getSharePrice, isMarketOpen } from './server/market.ts';

dotenv.config({ override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';

function averageCost(account: Account, symbol: string): number {
  let spend = 0;
  let bought = 0;
  for (const t of account.transactions) {
    if (t.symbol === symbol && t.quantity > 0) {
      spend += t.price * t.quantity;
      bought += t.quantity;
    }
  }
  return bought > 0 ? spend / bought : 0;
}

async function holdingsDetail(account: Account) {
  const entries = Object.entries(account.holdings);
  const prices = await Promise.all(entries.map(([symbol]) => getSharePrice(symbol)));
  return entries.map(([symbol, quantity], idx) => {
    const price = prices[idx];
    const cost = averageCost(account, symbol);
    return {
      symbol,
      quantity,
      price,
      avg_cost: cost,
      market_value: price * quantity,
      unrealized_pnl: (price - cost) * quantity,
    };
  });
}

async function startServer() {
  await seedTradingFloor();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/traders', (_req, res) => {
    res.json(getRoster());
  });

  app.get('/api/market', (_req, res) => {
    res.json({
      source: getMarketSource(),
      is_market_open: isMarketOpen(),
    });
  });

  app.get('/api/traders/:name', async (req, res) => {
    const profile = requireTraderProfile(req.params.name);
    if (!profile) {
      res.status(404).json({ error: `Unknown trader ${req.params.name}` });
      return;
    }

    const account = Account.get(profile.name);
    const holdings = await holdingsDetail(account);
    const portfolioValue =
      Math.round(
        (account.balance + holdings.reduce((sum, h) => sum + h.market_value, 0)) * 100
      ) / 100;

    res.json({
      name: profile.name,
      lastname: profile.lastname,
      model_name: profile.model_name,
      balance: account.balance,
      strategy: account.strategy,
      portfolio_value: portfolioValue,
      pnl: account.calculateProfitLoss(portfolioValue),
      holdings,
      transactions: account.transactions,
      time_series: account.portfolio_value_time_series.map(([datetime, value]) => ({
        datetime,
        value,
      })),
    });
  });

  app.get('/api/traders/:name/logs', (req, res) => {
    const profile = requireTraderProfile(req.params.name);
    if (!profile) {
      res.status(404).json({ error: `Unknown trader ${req.params.name}` });
      return;
    }
    const rawLastN = Number(req.query.last_n ?? 13);
    const lastN = Number.isFinite(rawLastN) && rawLastN > 0 ? Math.min(100, rawLastN) : 13;
    const rows = readLog(profile.name, lastN);
    res.json(
      rows.map((r) => ({
        datetime: r.datetime,
        type: r.type,
        message: r.message,
        color: LOG_COLORS[r.type] ?? DEFAULT_LOG_COLOR,
      }))
    );
  });

  app.get('/api/floor/status', (_req, res) => {
    res.json({
      ai_configured: hasAIConfigured(),
      running: isCycleRunning(),
    });
  });

  app.post('/api/floor/run', async (_req, res) => {
    try {
      await runTradingCycle('ai');
      res.json({ ok: true, mode: 'ai' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to run AI trading cycle.';
      const status = message.includes('No AI API key configured') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/floor/simulate', async (_req, res) => {
    try {
      await runTradingCycle('simulate');
      res.json({ ok: true, mode: 'simulate' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to simulate trading cycle.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/floor/reset', async (_req, res) => {
    await seedTradingFloor();
    res.json({ ok: true });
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
    console.log(`Trading Floor server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Trading Floor server:', err);
  process.exit(1);
});
