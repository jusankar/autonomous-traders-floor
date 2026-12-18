import { AgentModal } from './agentModal';
import {
  getFloorStatus,
  getMarket,
  getMarketPrices,
  runAgentAI,
  type TraderInfo,
} from './api';
import {
  auth,
  checkRedirectSignIn,
  formatAuthError,
  logOut,
  onAuthStateChanged,
  signInWithGoogle,
  type User,
} from './firebase';
import {
  buildSimulatedActions,
  commitTradeActions,
  createTraderAgent,
  deleteTraderAgent,
  ensureUserWorkspace,
  loadTraderHistory,
  loadTraders,
  resetTraderAccount,
  seedStarterAgents,
  updateTraderConfig,
  type AgentConfigInput,
} from './firestoreStore';
import { TraderPanel } from './panel';
import { TraderState } from './state';
import { initTheme } from './theme';
import { initVisualAssets } from './visuals';

const PRICE_POLL_MS = 6000;

initTheme(document.getElementById('btn-theme') as HTMLButtonElement);
initVisualAssets();

const panelHost = document.getElementById('panels')!;
const viewTabsHost = document.getElementById('view-tabs')!;
const authGate = document.getElementById('auth-gate')!;
const emptyFloor = document.getElementById('empty-floor')!;
const authUserBox = document.getElementById('auth-user-box')!;
const authUserName = document.getElementById('auth-user-name')!;
const authUserEmail = document.getElementById('auth-user-email')!;
const authErrorEl = document.getElementById('auth-error')!;

const googleSignInBtn = document.getElementById('btn-google-signin') as HTMLButtonElement;
const signOutBtn = document.getElementById('btn-sign-out') as HTMLButtonElement;
const seedStartersBtn = document.getElementById('btn-seed-starters') as HTMLButtonElement;
const emptyAddBtn = document.getElementById('btn-empty-add') as HTMLButtonElement;
const addAgentBtn = document.getElementById('btn-add-agent') as HTMLButtonElement;
const runAiBtn = document.getElementById('btn-run-ai') as HTMLButtonElement;
const simBtn = document.getElementById('btn-sim-round') as HTMLButtonElement;
const resetBtn = document.getElementById('btn-reset-floor') as HTMLButtonElement;
const floorNote = document.getElementById('floor-note')!;

const states = new Map<string, TraderState>();
const panels = new Map<string, TraderPanel>();

let currentUser: User | null = null;
let selectedTraderId: string | null = null;
let latestPrices: Record<string, number> = {};
let priceTimer: number | null = null;
let aiConfigured = false;
let isBusy = false;

function setNote(text: string, isError = false): void {
  floorNote.textContent = text;
  if (isError) {
    floorNote.dataset.error = 'true';
  } else {
    delete floorNote.dataset.error;
  }
}

function syncActionButtons(): void {
  const signedIn = currentUser !== null;
  const hasAgents = states.size > 0;
  addAgentBtn.disabled = isBusy || !signedIn;
  runAiBtn.disabled = isBusy || !signedIn || !hasAgents;
  simBtn.disabled = isBusy || !signedIn || !hasAgents;
  resetBtn.disabled = isBusy || !signedIn || !hasAgents;
}

function setBusy(busy: boolean): void {
  isBusy = busy;
  syncActionButtons();
}

function collectAllSymbols(): string[] {
  const syms = new Set<string>();
  for (const state of states.values()) {
    for (const s of state.info.watchlist) syms.add(s);
    for (const s of Object.keys(state.info.holdings)) syms.add(s);
  }
  return [...syms];
}

let isHydrating = false;

function syncStageVisibility(): void {
  if (!currentUser) {
    authGate.hidden = false;
    emptyFloor.hidden = true;
    panelHost.hidden = true;
    return;
  }
  authGate.hidden = true;
  if (isHydrating) {
    emptyFloor.hidden = true;
    panelHost.hidden = true;
    return;
  }
  if (states.size === 0) {
    emptyFloor.hidden = false;
    panelHost.hidden = true;
  } else {
    emptyFloor.hidden = true;
    panelHost.hidden = false;
  }
}

function rebuildViewTabs(): void {
  viewTabsHost.innerHTML = '';

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'view-tab';
  allBtn.dataset.view = 'all';
  allBtn.textContent = 'All Traders';
  allBtn.addEventListener('click', () => setView(null));
  viewTabsHost.append(allBtn);

  for (const state of states.values()) {
    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = 'view-tab';
    tabBtn.dataset.view = state.info.id;
    tabBtn.textContent = state.info.name;
    tabBtn.addEventListener('click', () => setView(state.info.id));
    viewTabsHost.append(tabBtn);
  }

  for (const btn of viewTabsHost.querySelectorAll<HTMLButtonElement>('.view-tab')) {
    const view = btn.dataset.view ?? 'all';
    const active = selectedTraderId === null ? view === 'all' : view === selectedTraderId;
    btn.classList.toggle('is-active', active);
  }
}

function setView(traderId: string | null): void {
  selectedTraderId = traderId && states.has(traderId) ? traderId : null;

  if (selectedTraderId) {
    panelHost.dataset.focus = 'single';
  } else {
    delete panelHost.dataset.focus;
  }

  for (const [id, panel] of panels) {
    panel.setFocused(selectedTraderId === id);
  }

  rebuildViewTabs();
  renderReturns();
  window.dispatchEvent(new Event('resize'));
}

function toggleFocus(id: string): void {
  setView(selectedTraderId === id ? null : id);
}

function addTraderToUI(state: TraderState): void {
  const panel = new TraderPanel(
    state,
    toggleFocus,
    (trader) => agentModal.openEdit(trader)
  );
  states.set(state.info.id, state);
  panels.set(state.info.id, panel);
  panelHost.append(panel.root);
  panel.mount();
}

function clearFloorUI(): void {
  if (priceTimer !== null) {
    window.clearInterval(priceTimer);
    priceTimer = null;
  }
  states.clear();
  panels.clear();
  panelHost.innerHTML = '';
  selectedTraderId = null;
  delete panelHost.dataset.focus;
  rebuildViewTabs();
  renderReturns();
  syncStageVisibility();
  syncActionButtons();
}

function markLeader(): void {
  const values = [...states.values()]
    .map((s) => s.detail?.portfolio_value)
    .filter((v): v is number => v !== undefined);
  if (values.length === 0) return;
  const best = Math.max(...values);
  const unique = values.filter((v) => v === best).length === 1;
  for (const [id, state] of states) {
    panels.get(id)?.setLeader(unique && state.detail?.portfolio_value === best);
  }
}

function renderReturns(): void {
  const list = document.getElementById('returns-list')!;
  const rows = [...states.values()]
    .map((s) => s.detail)
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .map((d) => {
      const initial = d.initialBalance;
      return { id: d.id, name: d.name, pct: initial > 0 ? (d.pnl / initial) * 100 : 0 };
    })
    .sort((a, b) => b.pct - a.pct);

  list.innerHTML = '';
  for (const r of rows) {
    const li = document.createElement('li');
    li.className = 'returns-row';
    if (selectedTraderId === r.id) {
      li.dataset.selected = 'true';
    }
    li.addEventListener('click', () => toggleFocus(r.id));

    const name = document.createElement('span');
    name.className = 'returns-name';
    name.textContent = r.name;
    const pct = document.createElement('span');
    pct.className = 'returns-pct';
    pct.dataset.trend = r.pct >= 0 ? 'up' : 'down';
    pct.textContent = `${r.pct >= 0 ? '+' : ''}${r.pct.toFixed(1)}%`;
    li.append(name, pct);
    list.append(li);
  }
}

let isPollingPrices = false;

async function refreshMarketPrices(appendChartPoint = true): Promise<void> {
  if (!currentUser || states.size === 0 || isPollingPrices) return;
  const symbols = collectAllSymbols();
  if (symbols.length === 0) return;

  isPollingPrices = true;
  try {
    const res = await getMarketPrices(symbols);
    latestPrices = { ...latestPrices, ...res.prices };
    for (const [id, state] of states) {
      state.applyMarketPrices(latestPrices, appendChartPoint);
      panels.get(id)?.update();
    }
    markLeader();
    renderReturns();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/failed: 50[234]|Failed to fetch|NetworkError/i.test(message)) {
      console.warn('Market price poll skipped while server reconnects:', message);
    } else {
      console.error('market price poll failed', err);
    }
  } finally {
    isPollingPrices = false;
  }
}

async function hydrateAgents(uid: string, traders: TraderInfo[]): Promise<void> {
  const histories = await Promise.all(traders.map((t) => loadTraderHistory(uid, t.id)));
  traders.forEach((trader, i) => {
    const state = new TraderState(trader, histories[i]);
    addTraderToUI(state);
  });

  rebuildViewTabs();
  syncStageVisibility();
  syncActionButtons();

  await refreshMarketPrices(false);
  if (selectedTraderId && !states.has(selectedTraderId)) {
    setView(null);
  }
  window.dispatchEvent(new Event('resize'));
}

const agentModal = new AgentModal({
  onSave: async (input: AgentConfigInput, editingId: string | null) => {
    if (!currentUser) return;
    if (editingId) {
      const updates = await updateTraderConfig(currentUser.uid, editingId, input);
      const state = states.get(editingId);
      if (state) {
        const nextInfo: TraderInfo = { ...state.info, ...updates };
        const newSymbols = nextInfo.watchlist.filter((s) => latestPrices[s] === undefined);
        if (newSymbols.length > 0) {
          const quote = await getMarketPrices(newSymbols);
          latestPrices = { ...latestPrices, ...quote.prices };
        }
        state.updateInfo(nextInfo, latestPrices);
        panels.get(editingId)?.update();
        rebuildViewTabs();
        markLeader();
        renderReturns();
      }
      setNote(`Updated ${input.name}.`);
    } else {
      const created = await createTraderAgent(currentUser.uid, input);
      const history = await loadTraderHistory(currentUser.uid, created.id);
      const state = new TraderState(created, history);
      addTraderToUI(state);
      rebuildViewTabs();
      syncStageVisibility();
      syncActionButtons();
      await refreshMarketPrices(true);
      setNote(`Added agent ${created.name}.`);
    }
  },
  onDelete: async (traderId: string) => {
    if (!currentUser) return;
    const removedName = states.get(traderId)?.info.name ?? traderId;
    await deleteTraderAgent(currentUser.uid, traderId);
    panels.get(traderId)?.root.remove();
    panels.delete(traderId);
    states.delete(traderId);
    if (selectedTraderId === traderId) {
      setView(null);
    } else {
      rebuildViewTabs();
    }
    markLeader();
    renderReturns();
    syncStageVisibility();
    syncActionButtons();
    setNote(`Deleted agent ${removedName}.`);
  },
});

async function loadMarket(): Promise<void> {
  try {
    const market = await getMarket();
    const badge = document.getElementById('market-badge')!;
    badge.dataset.source = market.source;
    document.getElementById('market-source')!.textContent =
      market.source === 'massive' ? 'Live market' : 'Simulated';
    document.getElementById('market-status')!.textContent = market.is_market_open
      ? 'Market open'
      : 'Market closed';
  } catch (err) {
    console.warn('market status fetch skipped:', err);
  }
}

async function loadFloorStatus(): Promise<void> {
  try {
    const status = await getFloorStatus();
    aiConfigured = status.ai_configured;
    if (!aiConfigured) {
      setNote('AI cycle needs OPENAI_API_KEY or GEMINI_API_KEY. Simulate Round works out of the box.');
    } else {
      setNote('AI agents ready.');
    }
  } catch {
    // ignore
  }
}

async function runSimulatedRound(targetStates: TraderState[]): Promise<void> {
  if (!currentUser || targetStates.length === 0) return;
  const symbols = collectAllSymbols();
  const quote = await getMarketPrices(symbols, 10);
  latestPrices = { ...latestPrices, ...quote.prices };
  const prevPrices = quote.prevPrices ?? quote.prices;

  for (const state of targetStates) {
    const { actions, logs } = buildSimulatedActions(state.info, latestPrices, prevPrices);
    const committed = await commitTradeActions(
      currentUser.uid,
      state.info,
      actions,
      logs,
      latestPrices
    );
    state.appendCommit(
      committed.updatedTrader,
      committed.newTransactions,
      committed.newLogs,
      committed.newSnapshot,
      latestPrices
    );
    panels.get(state.info.id)?.update();
  }

  markLeader();
  renderReturns();
}

async function runOpeningRoundIfFresh(): Promise<boolean> {
  const activeStates = [...states.values()].filter((s) => s.info.enabled);
  if (activeStates.length === 0) return false;

  const allTraders = [...states.values()];
  const hasAnyTrades = allTraders.some(
    (s) =>
      s.info.tradeCount > 0 ||
      Object.keys(s.info.holdings).length > 0 ||
      s.history.transactions.length > 0
  );
  const wasReset = allTraders.some((s) =>
    s.history.logs.some((l) => l.message.startsWith('Account reset'))
  );
  if (hasAnyTrades || wasReset) return false;

  await runSimulatedRound(activeStates);
  return true;
}

async function initializeStarterRoster(): Promise<void> {
  if (!currentUser) return;
  setBusy(true);
  setNote('Initializing starter agents...');
  try {
    const seeded = await seedStarterAgents(currentUser.uid);
    await hydrateAgents(currentUser.uid, seeded);
    await runOpeningRoundIfFresh();
    setNote(aiConfigured ? 'AI agents ready with opening positions.' : '4 starter agents initialized with opening positions.');
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'Failed to initialize starter agents.', true);
  } finally {
    setBusy(false);
  }
}

googleSignInBtn.addEventListener('click', async () => {
  authErrorEl.textContent = '';
  googleSignInBtn.disabled = true;
  googleSignInBtn.textContent = 'Signing in...';
  try {
    await signInWithGoogle();
  } catch (err) {
    console.error('Google sign-in error:', err);
    authErrorEl.textContent = formatAuthError(err);
  } finally {
    googleSignInBtn.disabled = false;
    googleSignInBtn.textContent = 'Sign in with Google';
  }
});

signOutBtn.addEventListener('click', async () => {
  await logOut();
});

addAgentBtn.addEventListener('click', () => agentModal.openCreate());
emptyAddBtn.addEventListener('click', () => agentModal.openCreate());
seedStartersBtn.addEventListener('click', () => void initializeStarterRoster());

runAiBtn.addEventListener('click', async () => {
  if (!currentUser) return;
  const activeStates = [...states.values()].filter((s) => s.info.enabled);
  if (activeStates.length === 0) {
    setNote('Enable at least one agent to run a cycle.', true);
    return;
  }

  setBusy(true);
  setNote(`Running AI cycle for ${activeStates.length} agent${activeStates.length > 1 ? 's' : ''}...`);
  try {
    const symbols = collectAllSymbols();
    const quote = await getMarketPrices(symbols);
    latestPrices = { ...latestPrices, ...quote.prices };

    for (const state of activeStates) {
      const result = await runAgentAI(state.info);
      const tradeSyms = result.actions.map((a) => a.symbol).filter((s) => latestPrices[s] === undefined);
      if (tradeSyms.length > 0) {
        const extra = await getMarketPrices(tradeSyms);
        latestPrices = { ...latestPrices, ...extra.prices };
      }
      const committed = await commitTradeActions(
        currentUser.uid,
        state.info,
        result.actions,
        result.logs,
        latestPrices,
        result.updatedStrategy
      );
      state.appendCommit(
        committed.updatedTrader,
        committed.newTransactions,
        committed.newLogs,
        committed.newSnapshot,
        latestPrices
      );
      panels.get(state.info.id)?.update();
    }

    markLeader();
    renderReturns();
    setNote('AI trading round complete.');
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'AI trading cycle failed.', true);
  } finally {
    setBusy(false);
  }
});

simBtn.addEventListener('click', async () => {
  if (!currentUser) return;
  const activeStates = [...states.values()].filter((s) => s.info.enabled);
  if (activeStates.length === 0) {
    setNote('Enable at least one agent to simulate a round.', true);
    return;
  }

  setBusy(true);
  setNote(`Simulating round for ${activeStates.length} agent${activeStates.length > 1 ? 's' : ''}...`);
  try {
    await runSimulatedRound(activeStates);
    setNote('Simulated trading round complete.');
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'Simulation failed.', true);
  } finally {
    setBusy(false);
  }
});

resetBtn.addEventListener('click', async () => {
  if (!currentUser || states.size === 0) return;
  setBusy(true);
  setNote('Resetting trading floor...');
  try {
    await Promise.all(
      [...states.values()].map(async (state) => {
        const res = await resetTraderAccount(currentUser!.uid, state.info);
        state.resetAccountState(
          res.updatedTrader,
          res.initialLog,
          res.initialSnapshot,
          latestPrices
        );
        panels.get(state.info.id)?.update();
      })
    );
    markLeader();
    renderReturns();
    setNote('Accounts reset to opening capital.');
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'Reset failed.', true);
  } finally {
    setBusy(false);
  }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  isHydrating = Boolean(user);
  clearFloorUI();

  if (!user) {
    authUserBox.hidden = true;
    authUserName.textContent = '';
    authUserEmail.textContent = '';
    setNote('Sign in to manage agents and persist trades.');
    return;
  }

  authUserBox.hidden = false;
  authUserName.textContent = user.displayName || 'Trader';
  authUserEmail.textContent = user.email || '';

  setBusy(true);
  setNote('Loading Firestore workspace...');
  try {
    const workspace = await ensureUserWorkspace(user);
    let traders = await loadTraders(user.uid);
    if (traders.length === 0 && !workspace.seededDefaultTraders) {
      traders = await seedStarterAgents(user.uid);
    }
    isHydrating = false;
    await hydrateAgents(user.uid, traders);
    await loadFloorStatus();
    if (await runOpeningRoundIfFresh()) {
      setNote('Opened initial positions across active agents.');
    }
    priceTimer = window.setInterval(() => void refreshMarketPrices(true), PRICE_POLL_MS);
  } catch (err) {
    isHydrating = false;
    syncStageVisibility();
    setNote(err instanceof Error ? err.message : 'Failed to load workspace.', true);
  } finally {
    setBusy(false);
  }
});

checkRedirectSignIn().catch((err) => {
  console.error('Redirect sign-in error:', err);
  authErrorEl.textContent = formatAuthError(err);
});

void Promise.all([loadMarket(), loadFloorStatus()]);
