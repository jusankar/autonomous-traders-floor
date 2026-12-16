# Autonomous Traders — Configurable Multi-Agent AI Trading Floor

Real-time configurable multi-agent equity trading floor dashboard powered by Firebase Authentication, Cloud Firestore persistence, live `uPlot` portfolio curves, holdings heatmaps, a deterministic market simulator, and AI-driven trading cycles via OpenAI or Gemini.

## Starter Traders

On first sign-in, your workspace initializes four starter agents (and you can add, edit, pause, or delete agents at any time):

| Trader | Style | Model Label | Focus |
| --- | --- | --- | --- |
| **Akshaya** | Patience | GPT 5.4 mini | Value-oriented equities with durable moats |
| **Navaneethan** | Bold | DeepSeek V4 | Aggressive macro & contrarian momentum |
| **Aishwarya** | Systematic | Gemini 4 Hydrogen | Principles-based risk-parity & diversification |
| **Kuberan** | Crypto | Grok 4.3 | Disruptive innovation & crypto ETFs |

## Features

- **Configurable Multi-Agent Roster**: Add custom agents or edit any agent's name, style label, model label, simulator bias (`value` or `momentum`), starting capital, watchlist tickers, investment strategy, and active/paused status.
- **Database Persistence (Firebase Firestore)**: Authenticated users store their agents, trades, activity logs, and portfolio snapshots in their owner-scoped Firestore workspace with runtime timestamps (no hardcoded dates).
- **All Traders & Individual Views**: Switch between the responsive trading floor grid and a focused single-trader deep-dive view (via the sidebar **View** tabs, **Returns** list, or card **Details** button).
- **Detailed Portfolio Breakdown**: Individual view expands to show full investment strategy, cash balance, invested value, total trades, a holdings table (shares, average cost, current price, market value, unrealized P&L), wrapped activity logs, and trade rationales.
- **Live Charts & Heatmaps**: Real-time `uPlot` portfolio curves and holdings heatmaps that flash on price ticks, plus dark/light theme support.
- **Flexible Execution**:
  - **Run AI Cycle**: Executes live autonomous trading & rebalancing decisions across active agents using `OPENAI_API_KEY` or `GEMINI_API_KEY`.
  - **Simulate Round**: Advances strategy-aligned trades out of the box using the built-in SHA-256 market simulator.
  - **Reset Accounts**: Resets all agent accounts to their configured opening capital.

## Tech Stack

- **Backend**: Node.js, Express, TypeScript (`tsx`)
- **Frontend**: Vite, TypeScript, `uPlot`
- **Auth & Persistence**: Firebase Authentication (Google Sign-In), Cloud Firestore
- **AI SDKs**: `openai`, `@google/genai`

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure optional environment variables (copy `.env.example` to `.env`):
   - `OPENAI_API_KEY` or `GEMINI_API_KEY` — enables **Run AI Cycle**
   - `MASSIVE_API_KEY` — enables live market data (defaults to the built-in deterministic market simulator when unset)

3. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start the Express + Vite development server on `0.0.0.0:3000`
- `npm run build` — Build the frontend bundle into `dist/`
- `npm run start` — Serve the production build via `server.ts`
- `npm run lint` — Run TypeScript type-checking (`tsc --noEmit`)
