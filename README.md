# Autonomous Traders — Configurable Multi-Agent AI Trading Floor

Real-time configurable multi-agent equity trading floor dashboard denominated in Indian Rupees (`INR` / `₹`), powered by Firebase Authentication, Cloud Firestore persistence, live `uPlot` portfolio curves, holdings heatmaps, a deterministic market simulator, and AI-driven trading cycles via OpenAI or Gemini.

## Starter Traders

On first sign-in, your workspace seeds four starter agents (with `₹10,000` opening capital each and automatically opens diversified initial positions) — and you can add, edit, pause, or delete agents at any time:

| Trader | Style | Model Label | Focus |
| --- | --- | --- | --- |
| **Akshaya** | Patience | GPT 5.4 mini | Value-oriented equities with durable moats |
| **Navaneethan** | Bold | DeepSeek V4 | Aggressive macro & contrarian momentum |
| **Aishwarya** | Systematic | Gemini 4 Hydrogen | Principles-based risk-parity & diversification |
| **Kuberan** | Crypto | Grok 4.3 | Disruptive innovation & crypto ETFs |

## Features

- **Configurable Multi-Agent Roster**: Add custom agents or configure any agent's name, style label, model label, simulator bias (`value` or `momentum`), starting capital (`₹`), watchlist tickers, investment strategy, and active/paused status.
- **Indian Rupee (`INR` / `₹`) Accounting**: All balances, share quotes, trades, heatmaps (`k` / `L` / `Cr`), charts, and P&L metrics are formatted in `en-IN` Indian Rupees.
- **Cloud Firestore Persistence**: Authenticated users store their workspace, agents, trades, activity logs, and portfolio snapshots in owner-scoped Cloud Firestore collections (`users/{userId}/traders/{traderId}` with `transactions`, `logs`, and `snapshots` subcollections) using dynamic runtime timestamps (no hardcoded dates).
- **All Traders & Active Details Views**:
  - **All Traders**: Translucent frosted-glass grid cards over a Mumbai financial-district backdrop, showing portfolio value, P&L, `uPlot` curve, **Open Positions & Holdings** heatmap, **Activity** logs, and **Recent trades**.
  - **Details (Active View)**: Solid, opaque full-stage view (accessed via **Details**, sidebar **View** tabs, or the **Returns** leaderboard) with cash balance, invested capital, total trades, a full **Holdings Breakdown** table (shares, avg cost, live price, market value, unrealized P&L), expanded activity logs, and full trade rationales.
- **Live Charts, Heatmaps & Themes**: Real-time `uPlot` portfolio curves, price-flash holdings tiles, bespoke Bull & Bear hero artwork, and dark/light theme support.
- **Execution Modes**:
  - **Run AI Cycle**: Executes autonomous tool-calling (`lookup_share_price`, `buy_shares`, `sell_shares`, `change_strategy`) across active agents using `OPENAI_API_KEY` or `GEMINI_API_KEY`.
  - **Simulate Round**: Advances strategy-aligned trades out of the box using the built-in deterministic SHA-256 market simulator.
  - **Reset Accounts**: Resets agent accounts back to configured opening capital while preserving agent definitions.

## Tech Stack

- **Backend**: Node.js, Express, TypeScript (`tsx`)
- **Frontend**: Vite, TypeScript, `uPlot`
- **Auth & Database**: Firebase Authentication (Google Sign-In with popup + redirect fallback), Cloud Firestore + strict `firestore.rules`
- **AI SDKs**: `openai`, `@google/genai`

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure optional environment variables (copy `.env.example` to `.env`):
   - `OPENAI_API_KEY` (and optional `OPENAI_MODEL`) or `GEMINI_API_KEY` / `GOOGLE_API_KEY` — enables **Run AI Cycle**
   - `MASSIVE_API_KEY` — enables live Polygon/Massive previous-close market quotes (defaults to the built-in deterministic market simulator when unset)

3. Firebase Authentication (for local `localhost:3000` or custom domains):
   - Ensure `firebase-applet-config.json` points to your Firebase project and Firestore database.
   - In **Firebase Console → Authentication → Settings → Authorized domains**, ensure `localhost` (and any deployed hostname) is listed so Google Sign-In succeeds.

4. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start the Express + Vite development server on `0.0.0.0:3000`
- `npm run build` — Build the production frontend bundle into `dist/`
- `npm run start` — Serve the production build via `server.ts`
- `npm run lint` — Run TypeScript type-checking (`tsc --noEmit`)
- `npx eslint firestore.rules` — Validate Firestore security rules against `@firebase/eslint-plugin-security-rules`

## Architecture & Disclaimer

- See [HOW_IT_WORKS.md](./HOW_IT_WORKS.md) for a complete module-by-module walkthrough of the system architecture, Firestore schema, market simulator, AI tool-calling loop, and UI rendering pipeline.
- **Not for Production**: This is an experimental paper-trading sandbox—do not use it for live markets, real-money trading, or financial advice.
