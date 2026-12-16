import {
  getFloorStatus,
  getMarket,
  getTrader,
  getTraderLogs,
  getTraders,
  resetFloor,
  runAICycle,
  simulateRound,
} from './api';
import { TraderPanel } from './panel';
import { TraderState } from './state';
import { initTheme } from './theme';

const DATA_POLL_MS = 6000;
const LOG_POLL_MS = 2000;

initTheme(document.getElementById('btn-theme') as HTMLButtonElement);

const panelHost = document.getElementById('panels')!;
const viewTabsHost = document.getElementById('view-tabs')!;
const states = new Map<string, TraderState>();
const panels = new Map<string, TraderPanel>();

let selectedTrader: string | null = null;

const runAiBtn = document.getElementById('btn-run-ai') as HTMLButtonElement;
const simBtn = document.getElementById('btn-sim-round') as HTMLButtonElement;
const resetBtn = document.getElementById('btn-reset-floor') as HTMLButtonElement;
const floorNote = document.getElementById('floor-note')!;

function setNote(text: string, isError = false): void {
  floorNote.textContent = text;
  if (isError) {
    floorNote.dataset.error = 'true';
  } else {
    delete floorNote.dataset.error;
  }
}

function setBusy(busy: boolean): void {
  runAiBtn.disabled = busy;
  simBtn.disabled = busy;
  resetBtn.disabled = busy;
}

function setView(traderName: string | null): void {
  selectedTrader = traderName;

  if (selectedTrader) {
    panelHost.dataset.focus = 'single';
  } else {
    delete panelHost.dataset.focus;
  }

  for (const [name, panel] of panels) {
    panel.setFocused(selectedTrader === name);
  }

  for (const btn of viewTabsHost.querySelectorAll<HTMLButtonElement>('.view-tab')) {
    const view = btn.dataset.view ?? 'all';
    const active = selectedTrader === null ? view === 'all' : view === selectedTrader;
    btn.classList.toggle('is-active', active);
  }

  renderReturns();
  void pollLogs();
  window.dispatchEvent(new Event('resize'));
}

function toggleFocus(name: string): void {
  setView(selectedTrader === name ? null : name);
}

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
    console.error('market fetch failed', err);
  }
}

async function loadFloorStatus(): Promise<void> {
  try {
    const status = await getFloorStatus();
    if (!status.ai_configured) {
      setNote('AI cycle needs OPENAI_API_KEY or GEMINI_API_KEY. Simulate Round works out of the box.');
    } else {
      setNote('AI agents ready.');
    }
  } catch {
    // ignore
  }
}

async function buildPanels(): Promise<void> {
  const allBtn = viewTabsHost.querySelector<HTMLButtonElement>('[data-view="all"]');
  allBtn?.addEventListener('click', () => setView(null));

  const traders = await getTraders();
  for (const info of traders) {
    const state = new TraderState(info);
    const panel = new TraderPanel(state, toggleFocus);
    states.set(info.name, state);
    panels.set(info.name, panel);
    panelHost.append(panel.root);
    panel.mount();

    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = 'view-tab';
    tabBtn.dataset.view = info.name;
    tabBtn.textContent = info.name;
    tabBtn.addEventListener('click', () => setView(info.name));
    viewTabsHost.append(tabBtn);
  }
}

async function pollData(): Promise<void> {
  await Promise.all(
    [...states].map(async ([name, state]) => {
      try {
        state.recordDetail(await getTrader(name));
        panels.get(name)!.update();
      } catch (err) {
        console.error(`data fetch failed for ${name}`, err);
      }
    })
  );
  markLeader();
  renderReturns();
}

function renderReturns(): void {
  const list = document.getElementById('returns-list')!;
  const rows = [...states.values()]
    .map((s) => s.detail)
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .map((d) => {
      const initial = d.portfolio_value - d.pnl;
      return { name: d.name, pct: initial > 0 ? (d.pnl / initial) * 100 : 0 };
    })
    .sort((a, b) => b.pct - a.pct);
  list.innerHTML = '';
  for (const r of rows) {
    const li = document.createElement('li');
    li.className = 'returns-row';
    if (selectedTrader === r.name) {
      li.dataset.selected = 'true';
    }
    li.addEventListener('click', () => toggleFocus(r.name));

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

async function pollLogs(): Promise<void> {
  await Promise.all(
    [...panels].map(async ([name, panel]) => {
      try {
        const lastN = selectedTrader === name ? 50 : 13;
        panel.renderLogs(await getTraderLogs(name, lastN));
      } catch (err) {
        console.error(`log fetch failed for ${name}`, err);
      }
    })
  );
}

function markLeader(): void {
  const values = [...states.values()]
    .map((s) => s.detail?.portfolio_value)
    .filter((v): v is number => v !== undefined);
  const best = Math.max(...values);
  const unique = values.filter((v) => v === best).length === 1;
  for (const [name, state] of states) {
    panels.get(name)!.setLeader(unique && state.detail?.portfolio_value === best);
  }
}

runAiBtn.addEventListener('click', async () => {
  setBusy(true);
  setNote('Running AI traders...');
  try {
    await runAICycle();
    setNote('AI trading round complete.');
    await Promise.all([pollData(), pollLogs()]);
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'AI trading cycle failed.', true);
    await pollLogs();
  } finally {
    setBusy(false);
  }
});

simBtn.addEventListener('click', async () => {
  setBusy(true);
  setNote('Simulating trading round...');
  try {
    await simulateRound();
    setNote('Simulated trading round complete.');
    await Promise.all([pollData(), pollLogs()]);
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'Simulation failed.', true);
  } finally {
    setBusy(false);
  }
});

resetBtn.addEventListener('click', async () => {
  setBusy(true);
  setNote('Resetting trading floor...');
  try {
    await resetFloor();
    for (const state of states.values()) {
      state.resetChart();
    }
    await Promise.all([pollData(), pollLogs()]);
    setNote('Accounts reset to $10,000 opening session.');
  } catch (err) {
    setNote(err instanceof Error ? err.message : 'Reset failed.', true);
  } finally {
    setBusy(false);
  }
});

async function main(): Promise<void> {
  await Promise.all([loadMarket(), loadFloorStatus()]);
  await buildPanels();
  await Promise.all([pollData(), pollLogs()]);
  setInterval(pollData, DATA_POLL_MS);
  setInterval(pollLogs, LOG_POLL_MS);
}

main().catch((err) => console.error('startup failed', err));
