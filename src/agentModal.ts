import type { TraderInfo } from './api';
import { normalizeWatchlist, type AgentConfigInput } from './firestoreStore';
import type { AgentBias } from './starterAgents';

export interface AgentModalCallbacks {
  onSave: (input: AgentConfigInput, editingId: string | null) => Promise<void>;
  onDelete: (traderId: string) => Promise<void>;
}

export class AgentModal {
  private backdrop: HTMLElement;
  private titleEl: HTMLElement;
  private form: HTMLFormElement;
  private nameInput: HTMLInputElement;
  private styleInput: HTMLInputElement;
  private modelInput: HTMLInputElement;
  private biasSelect: HTMLSelectElement;
  private balanceInput: HTMLInputElement;
  private watchlistInput: HTMLInputElement;
  private strategyInput: HTMLTextAreaElement;
  private enabledInput: HTMLInputElement;
  private errorEl: HTMLElement;
  private saveBtn: HTMLButtonElement;
  private deleteBtn: HTMLButtonElement;
  private cancelBtn: HTMLButtonElement;
  private closeBtn: HTMLButtonElement;

  private editingId: string | null = null;
  private confirmDelete = false;
  private callbacks: AgentModalCallbacks;

  constructor(callbacks: AgentModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.getElementById('agent-modal-backdrop')!;
    this.titleEl = document.getElementById('agent-modal-title')!;
    this.form = document.getElementById('agent-modal-form') as HTMLFormElement;
    this.nameInput = document.getElementById('agent-field-name') as HTMLInputElement;
    this.styleInput = document.getElementById('agent-field-style') as HTMLInputElement;
    this.modelInput = document.getElementById('agent-field-model') as HTMLInputElement;
    this.biasSelect = document.getElementById('agent-field-bias') as HTMLSelectElement;
    this.balanceInput = document.getElementById('agent-field-balance') as HTMLInputElement;
    this.watchlistInput = document.getElementById('agent-field-watchlist') as HTMLInputElement;
    this.strategyInput = document.getElementById('agent-field-strategy') as HTMLTextAreaElement;
    this.enabledInput = document.getElementById('agent-field-enabled') as HTMLInputElement;
    this.errorEl = document.getElementById('agent-modal-error')!;
    this.saveBtn = document.getElementById('agent-modal-save') as HTMLButtonElement;
    this.deleteBtn = document.getElementById('agent-modal-delete') as HTMLButtonElement;
    this.cancelBtn = document.getElementById('agent-modal-cancel') as HTMLButtonElement;
    this.closeBtn = document.getElementById('agent-modal-close') as HTMLButtonElement;

    this.cancelBtn.addEventListener('click', () => this.close());
    this.closeBtn.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.deleteBtn.addEventListener('click', () => void this.handleDelete());
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSubmit();
    });
  }

  openCreate(): void {
    this.editingId = null;
    this.confirmDelete = false;
    this.titleEl.textContent = 'Add Trading Agent';
    this.nameInput.value = '';
    this.styleInput.value = 'Balanced';
    this.modelInput.value = 'Gemini 4 Hydrogen';
    this.biasSelect.value = 'value';
    this.balanceInput.value = '10000';
    this.watchlistInput.value = 'AAPL, MSFT, NVDA, SPY';
    this.strategyInput.value =
      'Allocate across liquid US equities with strong fundamentals and controlled risk.';
    this.enabledInput.checked = true;
    this.deleteBtn.hidden = true;
    this.deleteBtn.textContent = 'Delete Agent';
    this.errorEl.textContent = '';
    this.saveBtn.textContent = 'Create Agent';
    this.setBusy(false);
    this.backdrop.hidden = false;
    this.nameInput.focus();
  }

  openEdit(trader: TraderInfo): void {
    this.editingId = trader.id;
    this.confirmDelete = false;
    this.titleEl.textContent = `Configure ${trader.name}`;
    this.nameInput.value = trader.name;
    this.styleInput.value = trader.styleLabel;
    this.modelInput.value = trader.modelLabel;
    this.biasSelect.value = trader.bias;
    this.balanceInput.value = String(trader.initialBalance);
    this.watchlistInput.value = trader.watchlist.join(', ');
    this.strategyInput.value = trader.strategy;
    this.enabledInput.checked = trader.enabled;
    this.deleteBtn.hidden = false;
    this.deleteBtn.textContent = 'Delete Agent';
    this.errorEl.textContent = '';
    this.saveBtn.textContent = 'Save Changes';
    this.setBusy(false);
    this.backdrop.hidden = false;
    this.nameInput.focus();
  }

  close(): void {
    this.backdrop.hidden = true;
    this.confirmDelete = false;
  }

  private setBusy(busy: boolean): void {
    this.saveBtn.disabled = busy;
    this.deleteBtn.disabled = busy;
    this.cancelBtn.disabled = busy;
  }

  private async handleSubmit(): Promise<void> {
    const name = this.nameInput.value.trim();
    const styleLabel = this.styleInput.value.trim();
    const modelLabel = this.modelInput.value.trim();
    const strategy = this.strategyInput.value.trim();
    const initialBalance = Number(this.balanceInput.value);

    if (!name) {
      this.errorEl.textContent = 'Agent name is required.';
      return;
    }
    if (!styleLabel || !modelLabel || !strategy) {
      this.errorEl.textContent = 'Style, model label, and strategy are required.';
      return;
    }
    if (!Number.isFinite(initialBalance) || initialBalance < 100 || initialBalance > 10_000_000) {
      this.errorEl.textContent = 'Starting capital must be between ₹100 and ₹1,00,00,000.';
      return;
    }

    const input: AgentConfigInput = {
      name,
      styleLabel,
      modelLabel,
      bias: (this.biasSelect.value === 'momentum' ? 'momentum' : 'value') as AgentBias,
      strategy,
      watchlist: normalizeWatchlist(this.watchlistInput.value),
      enabled: this.enabledInput.checked,
      initialBalance,
    };

    this.errorEl.textContent = '';
    this.setBusy(true);
    try {
      await this.callbacks.onSave(input, this.editingId);
      this.close();
    } catch (err) {
      this.errorEl.textContent = err instanceof Error ? err.message : 'Failed to save agent.';
      this.setBusy(false);
    }
  }

  private async handleDelete(): Promise<void> {
    if (!this.editingId) return;
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      this.deleteBtn.textContent = 'Confirm Delete';
      return;
    }
    this.errorEl.textContent = '';
    this.setBusy(true);
    try {
      await this.callbacks.onDelete(this.editingId);
      this.close();
    } catch (err) {
      this.errorEl.textContent = err instanceof Error ? err.message : 'Failed to delete agent.';
      this.setBusy(false);
    }
  }
}
