import crypto from 'crypto';

const SWING = 0.4;
const OCTAVES = 5;

function seedForTicker(ticker: string): bigint {
  const digest = crypto.createHash('sha256').update(ticker.toUpperCase()).digest();
  return digest.readBigUInt64BE(0);
}

function lattice(seed: bigint, n: number): number {
  const digest = crypto.createHash('sha256').update(`${seed.toString()}:${n}`).digest();
  const val = digest.readUInt32BE(0);
  return (val / 0xffffffff) * 2 - 1;
}

function noise(seed: bigint, x: number): number {
  const low = Math.floor(x);
  const t = x - low;
  const smooth = t * t * (3 - 2 * t);
  return lattice(seed, low) * (1 - smooth) + lattice(seed, low + 1) * smooth;
}

function wander(seed: bigint, x: number): number {
  let total = 0;
  let normaliser = 0;
  let amplitude = 1;
  let frequency = 1;
  for (let i = 0; i < OCTAVES; i++) {
    total += amplitude * noise(seed, x * frequency);
    normaliser += amplitude;
    amplitude /= 2;
    frequency *= 2;
  }
  return total / normaliser;
}

export function simulatedPrice(ticker: string, when: Date = new Date()): number {
  const seed = seedForTicker(ticker);
  const base = 20 + Number(seed % 480n);
  const days = when.getTime() / 86_400_000;
  const price = base * (1 + SWING * wander(seed, days));
  return Math.round(price * 100) / 100;
}

export function getMassiveApiKey(): string | undefined {
  return process.env.MASSIVE_API_KEY || undefined;
}

export async function getSharePrice(symbol: string, when?: Date): Promise<number> {
  const clean = symbol.trim().toUpperCase();
  if (!clean) return 0;

  const massiveKey = getMassiveApiKey();
  if (massiveKey && !when) {
    try {
      const url = `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(clean)}/prev?adjusted=true&apiKey=${encodeURIComponent(massiveKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = (await res.json()) as { results?: Array<{ c?: number }> };
        const close = data.results?.[0]?.c;
        if (typeof close === 'number' && close > 0) {
          return Math.round(close * 100) / 100;
        }
      }
    } catch {
      // Fallback to simulator cleanly
    }
  }

  return simulatedPrice(clean, when);
}

export async function getSharePrices(
  symbols: string[],
  when?: Date
): Promise<Record<string, number>> {
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  const values = await Promise.all(unique.map((sym) => getSharePrice(sym, when)));
  const out: Record<string, number> = {};
  unique.forEach((sym, i) => {
    out[sym] = values[i];
  });
  return out;
}

export function isMarketOpen(): boolean {
  if (!getMassiveApiKey()) return true;
  const now = new Date();
  const etString = now.toLocaleString('en-US', { timeZone: 'America/New_York' });
  const et = new Date(etString);
  const day = et.getDay();
  if (day === 0 || day === 6) return false;
  const mins = et.getHours() * 60 + et.getMinutes();
  return mins >= 9 * 60 + 30 && mins < 16 * 60;
}
