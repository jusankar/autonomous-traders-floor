import avatarAishwaryaUrl from './assets/images/avatar_aishwarya_1797401796041.jpg';
import avatarAkshayaUrl from './assets/images/avatar_akshaya_1797401794806.jpg';
import avatarKuberanUrl from './assets/images/avatar_kuberan_1797401794797.jpg';
import avatarNavaneethanUrl from './assets/images/avatar_navaneethan_1797401794949.jpg';
import bullBearCrestUrl from './assets/images/bull_bear_crest_1797404807583.jpg';
import mumbaiBullBearHeroUrl from './assets/images/mumbai_bull_bear_hero_1797404809169.jpg';
import mumbaiTradeBackdropUrl from './assets/images/mumbai_trade_backdrop_1797404808303.jpg';
import type { TraderInfo } from './api';

export interface AgentPalette {
  start: string;
  end: string;
  glow: string;
  tint: string;
}

export interface AgentVisual {
  avatarUrl: string | null;
  initials: string;
  palette: AgentPalette;
}

const STARTER_AVATARS: Record<string, string> = {
  akshaya: avatarAkshayaUrl,
  navaneethan: avatarNavaneethanUrl,
  aishwarya: avatarAishwaryaUrl,
  kuberan: avatarKuberanUrl,
};

const PALETTES: AgentPalette[] = [
  {
    start: '#f59e0b',
    end: '#ea580c',
    glow: 'rgba(245, 158, 11, 0.24)',
    tint: 'rgba(245, 158, 11, 0.08)',
  },
  {
    start: '#0ea5e9',
    end: '#2563eb',
    glow: 'rgba(14, 165, 233, 0.24)',
    tint: 'rgba(14, 165, 233, 0.08)',
  },
  {
    start: '#10b981',
    end: '#0d9488',
    glow: 'rgba(16, 185, 129, 0.24)',
    tint: 'rgba(16, 185, 129, 0.08)',
  },
  {
    start: '#8b5cf6',
    end: '#ec4899',
    glow: 'rgba(139, 92, 246, 0.24)',
    tint: 'rgba(139, 92, 246, 0.08)',
  },
  {
    start: '#f43f5e',
    end: '#fb923c',
    glow: 'rgba(244, 63, 94, 0.24)',
    tint: 'rgba(244, 63, 94, 0.08)',
  },
  {
    start: '#6366f1',
    end: '#06b6d4',
    glow: 'rgba(99, 102, 241, 0.24)',
    tint: 'rgba(99, 102, 241, 0.08)',
  },
];

const STARTER_PALETTE_INDEX: Record<string, number> = {
  akshaya: 0,
  navaneethan: 1,
  aishwarya: 2,
  kuberan: 3,
};

function hashIndex(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) {
    h = (h * 31 + text.charCodeAt(i)) >>> 0;
  }
  return h % PALETTES.length;
}

export function getAgentVisual(trader: Pick<TraderInfo, 'id' | 'name'>): AgentVisual {
  const idKey = trader.id.toLowerCase();
  const nameKey = trader.name.trim().toLowerCase();
  const avatarUrl = STARTER_AVATARS[idKey] ?? STARTER_AVATARS[nameKey] ?? null;

  const paletteIdx =
    STARTER_PALETTE_INDEX[idKey] ??
    STARTER_PALETTE_INDEX[nameKey] ??
    hashIndex(`${idKey}:${nameKey}`);

  const words = trader.name.trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : trader.name.trim().slice(0, 2).toUpperCase() || 'AG';

  return {
    avatarUrl,
    initials,
    palette: PALETTES[paletteIdx],
  };
}

export function initVisualAssets(): void {
  document.documentElement.style.setProperty(
    '--floor-backdrop-url',
    `url("${mumbaiTradeBackdropUrl}")`
  );
  document.documentElement.style.setProperty(
    '--auth-hero-url',
    `url("${mumbaiBullBearHeroUrl}")`
  );

  const heroIds = ['auth-hero-img', 'empty-hero-img'];
  for (const id of heroIds) {
    const img = document.getElementById(id) as HTMLImageElement | null;
    if (!img) continue;
    img.src = mumbaiBullBearHeroUrl;
    img.addEventListener('error', () => {
      img.hidden = true;
    });
  }

  const crestImg = document.getElementById('brand-crest-img') as HTMLImageElement | null;
  if (crestImg) {
    crestImg.src = bullBearCrestUrl;
    crestImg.addEventListener('error', () => {
      crestImg.hidden = true;
    });
  }
}
