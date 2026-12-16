import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import type {
  Holding,
  LogRow,
  ProposedAction,
  RawLogMessage,
  TimePoint,
  TraderDetail,
  TraderInfo,
  Transaction,
} from './api';
import { OperationType, db, handleFirestoreError } from './firebase';
import {
  DEFAULT_LOG_COLOR,
  LOG_COLORS,
  STARTER_AGENTS,
  type AgentBias,
  type LogType,
} from './starterAgents';

const SUBCOLLECTION_FETCH_LIMIT = 150;
const SIM_SPREAD = 0.002;

export interface UserWorkspace {
  ownerId: string;
  email: string;
  displayName: string;
  seededDefaultTraders: boolean;
}

export interface AgentConfigInput {
  name: string;
  styleLabel: string;
  modelLabel: string;
  bias: AgentBias;
  strategy: string;
  watchlist: string[];
  enabled: boolean;
  initialBalance: number;
}

export interface TraderHistory {
  transactions: Transaction[];
  logs: LogRow[];
  snapshots: TimePoint[];
}

function makeDocId(prefix: string, index = 0): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'doc';
  const seq = String(index).padStart(3, '0');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${safePrefix}_${Date.now()}_${seq}_${rand}`.slice(0, 64);
}

export function slugifyAgentId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${base || 'agent'}-${rand}`;
}

export function normalizeWatchlist(raw: string[] | string): string[] {
  const items = Array.isArray(raw) ? raw : raw.split(/[\s,;]+/);
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const sym = item.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12);
    if (sym && !seen.has(sym)) {
      seen.add(sym);
      cleaned.push(sym);
    }
    if (cleaned.length >= 20) break;
  }
  return cleaned.length > 0 ? cleaned : ['SPY'];
}

function sanitizeHoldings(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const qty = Math.trunc(Number(v));
    if (k && Number.isFinite(qty) && qty > 0) {
      out[k] = qty;
    }
  }
  return out;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

function toTraderInfo(id: string, data: Record<string, unknown>): TraderInfo {
  const bias: AgentBias = data.bias === 'momentum' ? 'momentum' : 'value';
  return {
    id,
    name: String(data.name ?? id),
    styleLabel: String(data.styleLabel ?? 'Custom'),
    modelLabel: String(data.modelLabel ?? 'Autonomous'),
    bias,
    strategy: String(data.strategy ?? ''),
    watchlist: Array.isArray(data.watchlist)
      ? data.watchlist.map((s) => String(s)).filter(Boolean)
      : ['SPY'],
    enabled: data.enabled !== false,
    initialBalance: Number(data.initialBalance ?? 10000),
    balance: Number(data.balance ?? 10000),
    holdings: sanitizeHoldings(data.holdings),
    netInvested: Number(data.netInvested ?? 0),
    tradeCount: Math.trunc(Number(data.tradeCount ?? 0)),
    doTradeNext: data.doTradeNext !== false,
  };
}

export async function ensureUserWorkspace(user: User): Promise<UserWorkspace> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const workspace: UserWorkspace = {
        ownerId: user.uid,
        email: (user.email ?? '').slice(0, 320),
        displayName: (user.displayName ?? user.email ?? 'Trader').slice(0, 120),
        seededDefaultTraders: false,
      };
      await setDoc(ref, {
        ...workspace,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return workspace;
    }
    const d = snap.data();
    const nextDisplayName = (user.displayName ?? user.email ?? String(d.displayName ?? 'Trader')).slice(
      0,
      120
    );
    if (nextDisplayName !== d.displayName) {
      await updateDoc(ref, {
        displayName: nextDisplayName,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ownerId: String(d.ownerId ?? user.uid),
      email: String(d.email ?? user.email ?? ''),
      displayName: nextDisplayName,
      seededDefaultTraders: Boolean(d.seededDefaultTraders),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadTraders(uid: string): Promise<TraderInfo[]> {
  const path = `users/${uid}/traders`;
  try {
    const q = query(collection(db, 'users', uid, 'traders'), orderBy('createdAt', 'asc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => toTraderInfo(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadTraderHistory(uid: string, traderId: string): Promise<TraderHistory> {
  const basePath = `users/${uid}/traders/${traderId}`;
  try {
    const [txSnap, logSnap, snapSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'users', uid, 'traders', traderId, 'transactions'),
          orderBy('createdAt', 'desc'),
          limit(60)
        )
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'traders', traderId, 'logs'),
          orderBy('createdAt', 'desc'),
          limit(60)
        )
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'traders', traderId, 'snapshots'),
          orderBy('createdAt', 'desc'),
          limit(SUBCOLLECTION_FETCH_LIMIT)
        )
      ),
    ]);

    const transactions: Transaction[] = txSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          symbol: String(x.symbol),
          quantity: Math.trunc(Number(x.quantity)),
          price: Number(x.price),
          timestamp: String(x.recordedAt),
          rationale: String(x.rationale ?? ''),
        };
      })
      .reverse();

    const logs: LogRow[] = logSnap.docs
      .map((d) => {
        const x = d.data();
        const type = String(x.type ?? 'trace') as LogType;
        return {
          datetime: String(x.recordedAt),
          type,
          message: String(x.message ?? ''),
          color: LOG_COLORS[type] ?? DEFAULT_LOG_COLOR,
        };
      })
      .reverse();

    const snapshots: TimePoint[] = snapSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          datetime: String(x.recordedAt),
          value: Number(x.value),
        };
      })
      .reverse();

    return { transactions, logs, snapshots };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, basePath);
  }
}

export async function seedStarterAgents(uid: string): Promise<TraderInfo[]> {
  const userPath = `users/${uid}`;
  const nowIso = new Date().toISOString();
  const created: TraderInfo[] = [];

  try {
    const traderBatch = writeBatch(db);
    for (const seed of STARTER_AGENTS) {
      const traderRef = doc(db, 'users', uid, 'traders', seed.id);
      const info: TraderInfo = {
        id: seed.id,
        name: seed.name,
        styleLabel: seed.styleLabel,
        modelLabel: seed.modelLabel,
        bias: seed.bias,
        strategy: seed.strategy,
        watchlist: [...seed.watchlist],
        enabled: true,
        initialBalance: seed.initialBalance,
        balance: seed.initialBalance,
        holdings: {},
        netInvested: 0,
        tradeCount: 0,
        doTradeNext: true,
      };
      created.push(info);
      traderBatch.set(traderRef, {
        ...info,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    traderBatch.update(doc(db, 'users', uid), {
      seededDefaultTraders: true,
      updatedAt: serverTimestamp(),
    });
    await traderBatch.commit();

    // Subcollections require parent trader doc to exist prior to write (firestore.rules exists check)
    const initBatch = writeBatch(db);
    STARTER_AGENTS.forEach((seed, idx) => {
      const snapRef = doc(
        db,
        'users',
        uid,
        'traders',
        seed.id,
        'snapshots',
        makeDocId('snap', idx)
      );
      initBatch.set(snapRef, {
        ownerId: uid,
        traderId: seed.id,
        value: seed.initialBalance,
        recordedAt: nowIso,
        createdAt: serverTimestamp(),
      });

      const logRef = doc(db, 'users', uid, 'traders', seed.id, 'logs', makeDocId('log', idx));
      initBatch.set(logRef, {
        ownerId: uid,
        traderId: seed.id,
        type: 'account',
        message: `Initialized ${seed.name} with ₹${seed.initialBalance.toLocaleString('en-IN')}`,
        recordedAt: nowIso,
        createdAt: serverTimestamp(),
      });
    });
    await initBatch.commit();

    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function createTraderAgent(uid: string, input: AgentConfigInput): Promise<TraderInfo> {
  const id = slugifyAgentId(input.name);
  const path = `users/${uid}/traders/${id}`;
  const nowIso = new Date().toISOString();
  const initialBalance = Math.max(100, Math.min(10_000_000, roundMoney(input.initialBalance)));
  const info: TraderInfo = {
    id,
    name: input.name.trim().slice(0, 50) || 'Agent',
    styleLabel: input.styleLabel.trim().slice(0, 40) || 'Custom',
    modelLabel: input.modelLabel.trim().slice(0, 60) || 'Autonomous',
    bias: input.bias === 'momentum' ? 'momentum' : 'value',
    strategy: input.strategy.trim().slice(0, 2000) || 'Trade disciplined equities.',
    watchlist: normalizeWatchlist(input.watchlist),
    enabled: Boolean(input.enabled),
    initialBalance,
    balance: initialBalance,
    holdings: {},
    netInvested: 0,
    tradeCount: 0,
    doTradeNext: true,
  };

  try {
    await setDoc(doc(db, 'users', uid, 'traders', id), {
      ...info,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'traders', id, 'snapshots', makeDocId('snap')), {
      ownerId: uid,
      traderId: id,
      value: initialBalance,
      recordedAt: nowIso,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid, 'traders', id, 'logs', makeDocId('log')), {
      ownerId: uid,
      traderId: id,
      type: 'account',
      message: `Created ${info.name} with ₹${initialBalance.toLocaleString('en-IN')}`,
      recordedAt: nowIso,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    return info;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTraderConfig(
  uid: string,
  traderId: string,
  input: AgentConfigInput
): Promise<Partial<TraderInfo>> {
  const path = `users/${uid}/traders/${traderId}`;
  const initialBalance = Math.max(100, Math.min(10_000_000, roundMoney(input.initialBalance)));
  const updates = {
    name: input.name.trim().slice(0, 50) || 'Agent',
    styleLabel: input.styleLabel.trim().slice(0, 40) || 'Custom',
    modelLabel: input.modelLabel.trim().slice(0, 60) || 'Autonomous',
    bias: (input.bias === 'momentum' ? 'momentum' : 'value') as AgentBias,
    strategy: input.strategy.trim().slice(0, 2000) || 'Trade disciplined equities.',
    watchlist: normalizeWatchlist(input.watchlist),
    enabled: Boolean(input.enabled),
    initialBalance,
  };

  try {
    await updateDoc(doc(db, 'users', uid, 'traders', traderId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    return updates;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function deleteSubcollectionDocs(
  uid: string,
  traderId: string,
  subcollection: 'transactions' | 'logs' | 'snapshots'
): Promise<void> {
  const colRef = collection(db, 'users', uid, 'traders', traderId, subcollection);
  let snap = await getDocs(query(colRef, limit(400)));
  while (!snap.empty) {
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
    if (snap.size < 400) break;
    snap = await getDocs(query(colRef, limit(400)));
  }
}

export async function deleteTraderAgent(uid: string, traderId: string): Promise<void> {
  const path = `users/${uid}/traders/${traderId}`;
  try {
    await Promise.all([
      deleteSubcollectionDocs(uid, traderId, 'transactions'),
      deleteSubcollectionDocs(uid, traderId, 'logs'),
      deleteSubcollectionDocs(uid, traderId, 'snapshots'),
    ]);
    await deleteDoc(doc(db, 'users', uid, 'traders', traderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function commitTradeActions(
  uid: string,
  trader: TraderInfo,
  actions: ProposedAction[],
  logs: RawLogMessage[],
  currentPrices: Record<string, number>,
  updatedStrategy?: string
): Promise<{
  updatedTrader: TraderInfo;
  newTransactions: Transaction[];
  newLogs: LogRow[];
  newSnapshot: TimePoint;
}> {
  const path = `users/${uid}/traders/${trader.id}`;
  const nowIso = new Date().toISOString();

  let balance = trader.balance;
  const holdings: Record<string, number> = { ...trader.holdings };
  let netInvested = trader.netInvested;
  let tradeCount = trader.tradeCount;

  const newTransactions: Transaction[] = [];
  const batch = writeBatch(db);

  actions.forEach((act, idx) => {
    const qty = Math.floor(act.quantity);
    const price = Math.max(0.01, roundMoney(act.price));
    if (!act.symbol || !Number.isFinite(qty) || qty <= 0) return;

    if (act.type === 'buy') {
      const cost = roundMoney(price * qty);
      if (cost > balance) return;
      balance = roundMoney(balance - cost);
      holdings[act.symbol] = (holdings[act.symbol] || 0) + qty;
      netInvested = roundMoney(netInvested + cost);
      tradeCount += 1;

      const tx: Transaction = {
        symbol: act.symbol,
        quantity: qty,
        price,
        timestamp: nowIso,
        rationale: act.rationale.slice(0, 500),
      };
      newTransactions.push(tx);

      const txRef = doc(db, 'users', uid, 'traders', trader.id, 'transactions', makeDocId('tx', idx));
      batch.set(txRef, {
        ownerId: uid,
        traderId: trader.id,
        symbol: tx.symbol,
        quantity: tx.quantity,
        price: tx.price,
        rationale: tx.rationale,
        recordedAt: nowIso,
        createdAt: serverTimestamp(),
      });
    } else {
      const held = holdings[act.symbol] || 0;
      if (held < qty) return;
      const proceeds = roundMoney(price * qty);
      balance = roundMoney(balance + proceeds);
      holdings[act.symbol] = held - qty;
      if (holdings[act.symbol] === 0) delete holdings[act.symbol];
      netInvested = roundMoney(netInvested - proceeds);
      tradeCount += 1;

      const tx: Transaction = {
        symbol: act.symbol,
        quantity: -qty,
        price,
        timestamp: nowIso,
        rationale: act.rationale.slice(0, 500),
      };
      newTransactions.push(tx);

      const txRef = doc(db, 'users', uid, 'traders', trader.id, 'transactions', makeDocId('tx', idx));
      batch.set(txRef, {
        ownerId: uid,
        traderId: trader.id,
        symbol: tx.symbol,
        quantity: tx.quantity,
        price: tx.price,
        rationale: tx.rationale,
        recordedAt: nowIso,
        createdAt: serverTimestamp(),
      });
    }
  });

  const nextStrategy = updatedStrategy?.trim()
    ? updatedStrategy.trim().slice(0, 2000)
    : trader.strategy;
  const nextDoTrade = !trader.doTradeNext;

  const traderUpdate: Record<string, unknown> = {
    balance,
    holdings,
    netInvested,
    tradeCount,
    doTradeNext: nextDoTrade,
    updatedAt: serverTimestamp(),
  };
  if (updatedStrategy?.trim()) {
    traderUpdate.strategy = nextStrategy;
  }

  batch.update(doc(db, 'users', uid, 'traders', trader.id), traderUpdate);

  const newLogs: LogRow[] = [];
  logs.forEach((entry, idx) => {
    const message = (entry.message || 'Event').trim().slice(0, 1000);
    if (!message) return;
    const logRef = doc(db, 'users', uid, 'traders', trader.id, 'logs', makeDocId('log', idx));
    batch.set(logRef, {
      ownerId: uid,
      traderId: trader.id,
      type: entry.type,
      message,
      recordedAt: nowIso,
      createdAt: serverTimestamp(),
    });
    newLogs.push({
      datetime: nowIso,
      type: entry.type,
      message,
      color: LOG_COLORS[entry.type] ?? DEFAULT_LOG_COLOR,
    });
  });

  let holdingsValue = 0;
  for (const [sym, qty] of Object.entries(holdings)) {
    const px = currentPrices[sym] ?? 0;
    holdingsValue += px * qty;
  }
  const portfolioValue = Math.max(0, roundMoney(balance + holdingsValue));
  const newSnapshot: TimePoint = { datetime: nowIso, value: portfolioValue };

  const snapRef: DocumentReference = doc(
    db,
    'users',
    uid,
    'traders',
    trader.id,
    'snapshots',
    makeDocId('snap')
  );
  batch.set(snapRef, {
    ownerId: uid,
    traderId: trader.id,
    value: portfolioValue,
    recordedAt: nowIso,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      updatedTrader: {
        ...trader,
        strategy: nextStrategy,
        balance,
        holdings,
        netInvested,
        tradeCount,
        doTradeNext: nextDoTrade,
      },
      newTransactions,
      newLogs,
      newSnapshot,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function resetTraderAccount(uid: string, trader: TraderInfo): Promise<{
  updatedTrader: TraderInfo;
  initialLog: LogRow;
  initialSnapshot: TimePoint;
}> {
  const path = `users/${uid}/traders/${trader.id}`;
  const nowIso = new Date().toISOString();

  try {
    await Promise.all([
      deleteSubcollectionDocs(uid, trader.id, 'transactions'),
      deleteSubcollectionDocs(uid, trader.id, 'logs'),
      deleteSubcollectionDocs(uid, trader.id, 'snapshots'),
    ]);

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'traders', trader.id), {
      initialBalance: trader.initialBalance,
      balance: trader.initialBalance,
      holdings: {},
      netInvested: 0,
      tradeCount: 0,
      doTradeNext: true,
      updatedAt: serverTimestamp(),
    });

    const snapRef = doc(db, 'users', uid, 'traders', trader.id, 'snapshots', makeDocId('snap'));
    batch.set(snapRef, {
      ownerId: uid,
      traderId: trader.id,
      value: trader.initialBalance,
      recordedAt: nowIso,
      createdAt: serverTimestamp(),
    });

    const logMessage = `Account reset to ₹${trader.initialBalance.toLocaleString('en-IN')}`;
    const logRef = doc(db, 'users', uid, 'traders', trader.id, 'logs', makeDocId('log'));
    batch.set(logRef, {
      ownerId: uid,
      traderId: trader.id,
      type: 'account',
      message: logMessage,
      recordedAt: nowIso,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      updatedTrader: {
        ...trader,
        balance: trader.initialBalance,
        holdings: {},
        netInvested: 0,
        tradeCount: 0,
        doTradeNext: true,
      },
      initialLog: {
        datetime: nowIso,
        type: 'account',
        message: logMessage,
        color: LOG_COLORS.account,
      },
      initialSnapshot: {
        datetime: nowIso,
        value: trader.initialBalance,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function buildSimulatedActions(
  trader: TraderInfo,
  prices: Record<string, number>,
  prevPrices: Record<string, number>
): { actions: ProposedAction[]; logs: RawLogMessage[] } {
  const modeLabel = trader.doTradeNext ? 'trading' : 'rebalancing';
  const logs: RawLogMessage[] = [
    { type: 'trace', message: `Started ${trader.name}-${modeLabel} (simulator)` },
    { type: 'agent', message: `${trader.name} (${trader.modelLabel}) scanning ${trader.watchlist.join(', ')}` },
  ];
  const actions: ProposedAction[] = [];

  const quotes = trader.watchlist
    .map((symbol) => {
      const price = prices[symbol] ?? 0;
      const prev = prevPrices[symbol] || price;
      const deltaPct = prev > 0 ? (price - prev) / prev : 0;
      return { symbol, price, deltaPct };
    })
    .filter((q) => q.price > 0)
    .sort((a, b) => (trader.bias === 'value' ? a.deltaPct - b.deltaPct : b.deltaPct - a.deltaPct));

  let simBalance = trader.balance;
  const simHoldings = { ...trader.holdings };

  const buyOneFromQuotes = (
    candidates: typeof quotes,
    budgetFraction: number,
    rationalePrefix: string
  ): boolean => {
    const targetBudget = simBalance * budgetFraction;
    const affordable = candidates.find((q) => {
      const px = roundMoney(q.price * (1 + SIM_SPREAD));
      return px <= simBalance * 0.55;
    });
    const pick = candidates.find((q) => roundMoney(q.price * (1 + SIM_SPREAD)) <= targetBudget) ?? affordable;
    if (!pick) return false;

    const execPrice = roundMoney(pick.price * (1 + SIM_SPREAD));
    let qty = Math.floor(targetBudget / execPrice);
    if (qty === 0 && execPrice <= simBalance * 0.55) {
      qty = 1;
    }
    if (qty <= 0 || execPrice * qty > simBalance) return false;

    simBalance = roundMoney(simBalance - execPrice * qty);
    simHoldings[pick.symbol] = (simHoldings[pick.symbol] || 0) + qty;
    const rationale = `${rationalePrefix} after ${(pick.deltaPct * 100).toFixed(2)}% move under ${trader.styleLabel} mandate`;
    actions.push({ type: 'buy', symbol: pick.symbol, quantity: qty, price: execPrice, rationale });
    logs.push({ type: 'function', message: `buy_shares(${pick.symbol}, ${qty})` });
    logs.push({ type: 'account', message: `Bought ${qty} ${pick.symbol} @ ₹${execPrice.toFixed(2)}` });
    return true;
  };

  if (quotes.length > 0 && Object.keys(simHoldings).length === 0) {
    const firstOpened = buyOneFromQuotes(
      quotes,
      0.24,
      trader.bias === 'value' ? 'Opening value entry' : 'Opening momentum entry'
    );
    if (firstOpened && quotes.length > 1) {
      const remainingQuotes = quotes.filter((q) => !simHoldings[q.symbol]);
      buyOneFromQuotes(
        remainingQuotes,
        0.24,
        trader.bias === 'value' ? 'Diversified value entry' : 'Secondary momentum entry'
      );
    }
  } else if (quotes.length > 0 && trader.doTradeNext) {
    buyOneFromQuotes(
      quotes,
      0.24,
      trader.bias === 'value' ? 'Value entry' : 'Momentum entry'
    );
  } else {
    const heldEntries = Object.entries(simHoldings).filter(([, qty]) => qty > 0);
    if (heldEntries.length > 0) {
      const [sym, heldQty] = heldEntries[heldEntries.length - 1];
      const marketPx = prices[sym] ?? 0;
      const sellQty = Math.max(1, Math.floor(heldQty / 2));
      if (marketPx > 0 && heldQty >= sellQty) {
        const execPrice = roundMoney(marketPx * (1 - SIM_SPREAD));
        actions.push({
          type: 'sell',
          symbol: sym,
          quantity: sellQty,
          price: execPrice,
          rationale: `Rebalance trim of ${sym} to free liquidity under ${trader.styleLabel} strategy`,
        });
        logs.push({ type: 'function', message: `sell_shares(${sym}, ${sellQty})` });
        logs.push({ type: 'account', message: `Sold ${sellQty} ${sym} @ ₹${execPrice.toFixed(2)}` });
      }
    }
  }

  if (actions.length === 0) {
    logs.push({ type: 'response', message: `${trader.name} held cash and existing allocations.` });
  } else {
    logs.push({
      type: 'response',
      message: `${trader.name} completed ${actions.length} trade${actions.length > 1 ? 's' : ''}.`,
    });
  }

  return { actions, logs };
}

export function computeTraderDetail(
  trader: TraderInfo,
  prices: Record<string, number>,
  history: TraderHistory
): TraderDetail {
  const costSums: Record<string, number> = {};
  const qtySums: Record<string, number> = {};

  for (const tx of history.transactions) {
    if (tx.quantity > 0) {
      costSums[tx.symbol] = (costSums[tx.symbol] || 0) + tx.price * tx.quantity;
      qtySums[tx.symbol] = (qtySums[tx.symbol] || 0) + tx.quantity;
    }
  }

  const holdingsList: Holding[] = Object.entries(trader.holdings)
    .filter(([, qty]) => qty > 0)
    .map(([symbol, quantity]) => {
      const price = prices[symbol] ?? 0;
      const avgCost = qtySums[symbol] > 0 ? costSums[symbol] / qtySums[symbol] : price;
      const marketValue = roundMoney(price * quantity);
      const unrealizedPnl = roundMoney((price - avgCost) * quantity);
      return {
        symbol,
        quantity,
        price,
        avg_cost: roundMoney(avgCost),
        market_value: marketValue,
        unrealized_pnl: unrealizedPnl,
      };
    });

  const invested = holdingsList.reduce((sum, h) => sum + h.market_value, 0);
  const portfolioValue = roundMoney(trader.balance + invested);
  const pnl = roundMoney(portfolioValue - trader.initialBalance);

  return {
    ...trader,
    portfolio_value: portfolioValue,
    pnl,
    holdings_list: holdingsList,
    transactions: history.transactions,
    time_series: history.snapshots,
  };
}
