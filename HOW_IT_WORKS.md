# How Autonomous Traders Works — Complete Project Guide

This document explains the end-to-end architecture, data flow, backend APIs, market pricing engine, AI tool-calling loop, Firestore persistence model, security rules, and frontend rendering pipeline of **Autonomous Traders**.

---

## 1. High-Level Architecture

Autonomous Traders runs as a single Node.js + TypeScript web application (`server.ts`) listening on `0.0.0.0:3000`:

- **Development mode**: Express handles `/api/*` routes and mounts Vite (`middlewareMode: true`) to serve `index.html` and TypeScript modules under `src/`.
- **Production mode**: Express handles `/api/*` routes and serves the compiled static bundle from `dist/`.
- **Client State & Persistence**: Users authenticate directly with **Firebase Authentication** (Google Sign-In) and persist all workspace data, agents, trades, logs, and portfolio snapshots in their private **Cloud Firestore** database (`/users/{uid}/...`).
- **Server Stateless Services**: The Express server does not store user accounts or trades on disk; it serves market quotes (`/api/market/prices`), market/AI readiness status, and stateless AI trade decision cycles (`/api/ai/trade`) so API keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `MASSIVE_API_KEY`) stay safely on the server.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Browser (Vite + TypeScript + uPlot)                                      │
│                                                                          │
│  src/main.ts ──► src/firebase.ts ──► Firebase Auth & Cloud Firestore     │
│      │                               (users/{uid}/traders/{id}/...)      │
│      ├──► src/firestoreStore.ts (batch commits, simulator, accounting)   │
│      ├──► src/state.ts          (in-memory TraderState + chart buffer)   │
│      ├──► src/panel.ts          (cards, metrics, holdings breakdown)     │
│      └──► src/api.ts ───────┐                                            │
└─────────────────────────────┼────────────────────────────────────────────┘
                              │ HTTP JSON (/api/*)
                              ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Express Server (server.ts, port 3000)                                    │
│                                                                          │
│  ├── /api/market & /api/market/prices ──► server/market.ts               │
│  │     (Massive/Polygon API if configured, else SHA-256 wave simulator)  │
│  ├── /api/floor/status ──► checks OPENAI_API_KEY / GEMINI_API_KEY        │
│  └── /api/ai/trade     ──► OpenAI or Gemini tool-calling loop            │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Project File Map

### Server & Configuration
- `server.ts` — Express server, Vite middleware integration, `/api/*` endpoints, and AI tool-calling engine (`executeAITradeCycle`).
- `server/market.ts` — Deterministic SHA-256 multi-octave wave price simulator and optional Polygon/Massive live close price integration.
- `firebase-applet-config.json` — Public Firebase project & named Firestore database configuration.
- `firebase-blueprint.json` — Canonical JSON schema defining every Firestore entity and collection path.
- `firestore.rules` — Owner-scoped Cloud Firestore security rules validated with `@firebase/eslint-plugin-security-rules`.

### Frontend (`src/`)
- `index.html` — Layout shell (sidebar, auth gate, empty floor state, trading floor stage, and agent configuration modal).
- `src/main.ts` — Application orchestrator: auth lifecycle, workspace hydration, opening round execution, 6-second price polling, view switching, and sidebar controls.
- `src/firebase.ts` — Firebase app initialization, Google Auth popup + redirect fallback, error formatting, and Firestore error wrapper.
- `src/firestoreStore.ts` — All Firestore reads/writes (`ensureUserWorkspace`, `loadTraders`, `loadTraderHistory`, `seedStarterAgents`, `createTraderAgent`, `updateTraderConfig`, `deleteTraderAgent`, `commitTradeActions`, `resetTraderAccount`), `buildSimulatedActions`, and `computeTraderDetail`.
- `src/starterAgents.ts` — Starter agent definitions (`Akshaya`, `Navaneethan`, `Aishwarya`, `Kuberan`) and log type color palette.
- `src/state.ts` — `TraderState` class managing live `TraderDetail`, rolling `uPlot` time-series buffer (up to 5,000 points), and price-change direction tracking.
- `src/panel.ts` — `TraderPanel` UI component rendering card headers, avatars, metrics, charts, heatmaps, holdings breakdown tables, activity logs, and recent trades.
- `src/chart.ts` — `PortfolioChart` powered by `uPlot` with dynamic up/down trend coloring, gradient area fills, and `en-IN` compact rupee axis labels (`L` / `Cr`).
- `src/heatmap.ts` — `Heatmap` proportional tile renderer with 600ms green/red flash animations on price changes.
- `src/log.ts` — `LogView` chronological event/trace viewer.
- `src/transactions.ts` — `TransactionsView` trade feed (`BUY`/`SELL`, price, and expandable AI/simulator rationales in active Details view).
- `src/agentModal.ts` — `AgentModal` form controller for adding, configuring, pausing, and deleting trading agents.
- `src/visuals.ts` — Asset loader mapping Mumbai skyline backdrop, Bull & Bear hero imagery, starter portraits, and gradient color palettes.
- `src/theme.ts` — Dark/light theme persistence in `localStorage`.
- `src/styles.css` — Theme variables, frosted glass overview cards, solid opaque active card styling, responsive grids, and modals.

---

## 3. Startup & Authentication Lifecycle

1. **Initial Boot (`src/main.ts`)**:
   - Initializes theme (`dark` default) and binds visual assets (`mumbai_trade_backdrop` and `mumbai_bull_bear_hero`).
   - Polls `/api/market` and `/api/floor/status` to show whether market data is live or simulated and whether an AI key is configured.
   - Calls `checkRedirectSignIn()` to finish any OAuth redirect flow if popup sign-in fell back to redirect.

2. **Google Sign-In (`src/firebase.ts`)**:
   - Clicking **Sign in with Google** tries `signInWithPopup(auth, googleProvider)`.
   - If running top-level (not embedded in an iframe) and the browser blocks popups (`auth/popup-blocked`), it automatically falls back to `signInWithRedirect`.
   - `formatAuthError()` surfaces actionable guidance if `auth/unauthorized-domain` occurs (for example, reminding to use `http://localhost:3000` or add the host to Firebase Console Authorized Domains).

3. **Workspace Hydration (`onAuthStateChanged` in `src/main.ts`)**:
   - Calls `ensureUserWorkspace(user)` to fetch or create `users/{uid}` in Firestore.
   - Loads existing agents via `loadTraders(uid)` ordered by `createdAt`.
   - If the user has zero traders and `seededDefaultTraders === false`, `seedStarterAgents(uid)` batch-creates the 4 starter agents (`Akshaya`, `Navaneethan`, `Aishwarya`, `Kuberan`) with `₹10,000` capital each plus initial snapshots and account logs.
   - `hydrateAgents(uid, traders)` fetches each agent's `transactions`, `logs`, and `snapshots` in parallel, builds `TraderState` + `TraderPanel`, updates the sidebar **View** tabs and **Returns** leaderboard, and fetches current market prices (`refreshMarketPrices(false)`).
   - **Automatic Opening Round (`runOpeningRoundIfFresh`)**: If an account's agents have `tradeCount === 0`, zero holdings, zero transactions, and were not explicitly reset (`Account reset...`), the app runs an initial simulated round right away so **Activity**, **Open Positions & Holdings**, **Recent trades**, and **Holdings Breakdown** are populated immediately with runtime timestamps.
   - Starts a 6-second interval (`PRICE_POLL_MS = 6000`) calling `refreshMarketPrices(true)` (protected by an `isPollingPrices` overlap lock) to tick live prices, append chart points, flash heatmap tiles, and recalculate P&L and the current floor leader. Transient `502`/`503`/`504` responses or temporary network hiccups are retried automatically in `src/api.ts` (`fetchWithRetry`) and skipped cleanly if the server is restarting.

---

## 4. Cloud Firestore Data Model & Security Rules

All persistent user data lives under the authenticated user's UID:

```
users/{userId}
  ├── ownerId, email, displayName, seededDefaultTraders, createdAt, updatedAt
  └── traders/{traderId}
        ├── id, ownerId, name, styleLabel, modelLabel, bias ('value' | 'momentum'),
        │   strategy, watchlist[], enabled, initialBalance, balance, holdings{},
        │   netInvested, tradeCount, doTradeNext, createdAt, updatedAt
        ├── transactions/{transactionId}
        │     └── ownerId, traderId, symbol, quantity (+buy / -sell), price,
        │         rationale, recordedAt (ISO string), createdAt (serverTimestamp)
        ├── logs/{logId}
        │     └── ownerId, traderId, type ('trace'|'agent'|'function'|'generation'|'response'|'account'),
        │         message, recordedAt (ISO string), createdAt (serverTimestamp)
        └── snapshots/{snapshotId}
              └── ownerId, traderId, value, recordedAt (ISO string), createdAt (serverTimestamp)
```

### Key Guarantees in `firestore.rules`
- **Deny by default**: Top-level catch-all denies all reads/writes unless explicitly matched.
- **Verified owner isolation**: Every read requires `request.auth.uid == userId`, and every write additionally requires `request.auth.token.email_verified == true`.
- **Immutable identity & server timestamps**: `createdAt == request.time` on creation, `updatedAt == request.time` on updates, and `ownerId`/`id`/`createdAt` cannot be altered.
- **Strict key whitelists (`hasOnly`)**: Prevents unexpected fields; `traders` updates are restricted to explicit field sets for config edits, trade commits, or account resets.
- **Immutable audit trail**: `transactions`, `logs`, and `snapshots` disallow `update`, only allowing validated `create` (when parent trader exists) and owner `delete` (used during trader deletion or account reset).

---

## 5. Market Pricing Engine (`server/market.ts`)

Every price lookup goes through `getSharePrice(symbol, when)`:

1. **Live Mode (`MASSIVE_API_KEY` set and no historical offset)**:
   - Queries Polygon/Massive `/v2/aggs/ticker/{symbol}/prev?adjusted=true` with a 3-second abort timeout (`AbortSignal.timeout(3000)`) for the previous adjusted close price.
   - If the request times out, fails, or returns no close price, it cleanly falls back to the deterministic simulator so `/api/market/prices` never hangs.
2. **Deterministic Simulator Mode (default)**:
   - Derives a stable 64-bit hash seed from the uppercase ticker via SHA-256 (`seedForTicker`).
   - Computes a base price between `₹20` and `₹499` (`20 + (seed % 480)`).
   - Evaluates a 5-octave smoothed lattice noise curve (`wander(seed, days)`) using `when.getTime() / 86_400_000` with a `±40%` (`SWING = 0.4`) range.
   - Because the noise is time-continuous and deterministic per ticker, calling `getSharePrices(symbols, offsetMinutes=10)` returns both the current price and the price 10 minutes earlier so simulated agents can measure short-term price momentum or dips.

---

## 6. How Trading Rounds Work

### A. Simulate Round (`buildSimulatedActions` + `commitTradeActions`)
Works with zero external API keys:
1. Fetches current prices and 10-minute lookback prices (`prevPrices`) for all symbols across watchlists and holdings.
2. Computes each watchlist symbol's percentage move `deltaPct = (price - prev) / prev`.
3. Sorts candidates according to each agent's simulator `bias`:
   - `value`: sorts ascending (`a.deltaPct - b.deltaPct`) to buy dips.
   - `momentum`: sorts descending (`b.deltaPct - a.deltaPct`) to follow leaders.
4. Applies a `0.2%` execution spread (`SIM_SPREAD = 0.002`):
   - **Opening round (`holdings` empty)**: Buys up to 2 distinct watchlist positions (~24% cash allocation each, falling back to affordable watchlist tickers if needed).
   - **Alternating trade cycle (`doTradeNext`)**: Buys 1 position on `buy` turns, or trims half (`Math.floor(heldQty / 2)`) of an existing holding on rebalance turns.
5. **Atomic Commit (`commitTradeActions`)**:
   - Executes a single Firestore `writeBatch`:
     - Creates immutable `transactions` documents (`BUY` positive quantity, `SELL` negative quantity).
     - Updates the parent `traders/{id}` doc (`balance`, `holdings`, `netInvested`, `tradeCount`, flipped `doTradeNext`).
     - Writes chronological `logs` entries (`trace`, `agent`, `function`, `account`, `response`).
     - Writes a new `snapshots` point computed from `balance + sum(holdingQty * currentPrice)`.

### B. Run AI Cycle (`POST /api/ai/trade` + `commitTradeActions`)
Requires `OPENAI_API_KEY` or `GEMINI_API_KEY` / `GOOGLE_API_KEY`:
1. The client sends each enabled agent's current state (`name`, `styleLabel`, `strategy`, `watchlist`, `balance`, `holdings`, `doTradeNext`) to `POST /api/ai/trade`.
2. `executeAITradeCycle()` on `server.ts` builds a prompt specifying INR (`₹`) denomination, current UTC ISO timestamp, and 4 tools:
   - `lookup_share_price(symbol)`
   - `buy_shares(symbol, quantity, rationale)`
   - `sell_shares(symbol, quantity, rationale)`
   - `change_strategy(strategy)`
3. Runs up to 6 tool-calling turns against either OpenAI (`gpt-5.4-mini` or `OPENAI_MODEL`) or Google GenAI Interactions API (`gemini-4-hydrogen`).
4. Server validates every simulated tool execution against available cash / held shares using live `getSharePrice()` with `0.2%` spread, accumulates `actions` and `logs`, and returns the resulting appraisal and proposed actions.
5. The browser validates and commits the returned `actions`, `logs`, `updatedStrategy`, and portfolio snapshot to Cloud Firestore via `commitTradeActions()`.

### C. Reset Accounts & Agent Management
- **Reset Accounts**: Deletes `transactions`, `logs`, and `snapshots` subcollections, resets `balance` back to `initialBalance`, clears `holdings`, sets `tradeCount = 0`, and records an `"Account reset to ₹..."` log + opening snapshot.
- **+ Add Agent / Config**: Opens `AgentModal` to create a custom agent (generating a slugified ID, initial snapshot, and creation log), update strategy/watchlist/capital/enabled toggle, or delete an agent along with all of its Firestore subcollections.

---

## 7. Portfolio Accounting & UI Views

- **Real-time Valuation (`computeTraderDetail` in `src/firestoreStore.ts`)**:
  - Calculates weighted average cost per symbol from `transactions` buys (`costSums[sym] / qtySums[sym]`).
  - Computes each holding's live `market_value = price * quantity` and `unrealized_pnl = (price - avg_cost) * quantity`.
  - Computes `portfolio_value = balance + sum(market_value)` and total `pnl = portfolio_value - initialBalance`.
  - Updates leaderboard percentages `(pnl / initialBalance) * 100` and marks the sole highest-value portfolio with a gold leader border (`data-leader="true"`).
- **Currency Formatting**: All values use `en-IN` Indian Rupee formatting (`₹10,000`, `₹2.4k`, `₹1.5L`, `₹1.20Cr`).
- **View Modes**:
  - **All Traders**: Responsive multi-column grid of translucent glass cards over the Mumbai skyline backdrop, showing live chart, **Open Positions & Holdings** heatmap, **Activity** log, and **Recent trades**.
  - **Active Details View**: Clicking **Details**, a sidebar **View** tab, or a row in **Returns** switches `.panels` to `data-focus="single"` and marks the chosen card `data-active="true"`, expanding it with a solid opaque background (no backdrop transparency), 3 top KPI cards (**Cash Balance**, **Invested**, **Total Trades**), a full **Holdings Breakdown** table, and multi-line wrapped logs and trade rationales.

---

## 8. HTTP API Reference (`server.ts`)

| Endpoint | Method | Request Body | Response |
| --- | --- | --- | --- |
| `/api/health` | `GET` | — | `{ status: "ok" }` |
| `/api/market` | `GET` | — | `{ source: "massive" \| "simulator", is_market_open: boolean }` |
| `/api/market/prices` | `POST` | `{ symbols: string[], offsetMinutes?: number }` | `{ prices: Record<string, number>, prevPrices?: Record<string, number>, timestamp: string }` |
| `/api/floor/status` | `GET` | — | `{ ai_configured: boolean }` |
| `/api/ai/trade` | `POST` | `{ trader: TraderPayload }` | `{ actions: ProposedAction[], updatedStrategy?: string, logs: LogMessage[], appraisal: string }` |
