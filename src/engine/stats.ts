import type { GameConfig, GameState } from './x01';

export interface GameRecord {
  id: string;
  date: number;
  start: number;
  doubleOut: boolean;
  players: {
    name: string; won: boolean; darts: number; scored: number;
    best: number; count180: number; checkout: number;
  }[];
}

export function toRecord(id: string, date: number, c: GameConfig, s: GameState): GameRecord {
  return {
    id, date, start: c.start, doubleOut: c.doubleOut,
    players: s.players.map((p, i) => ({
      name: c.players[i].name, won: s.winner === i, darts: p.darts, scored: p.scored,
      best: p.best, count180: p.count180, checkout: p.checkout,
    })),
  };
}

export interface PlayerTotals {
  name: string; games: number; wins: number; average: number;
  best: number; count180: number; checkout: number;
}

export function totals(records: readonly GameRecord[]): PlayerTotals[] {
  const map = new Map<string, PlayerTotals & { darts: number; scored: number }>();
  for (const r of records) for (const p of r.players) {
    const k = p.name.toLocaleLowerCase('es');
    const t = map.get(k) ?? {
      name: p.name, games: 0, wins: 0, average: 0, best: 0, count180: 0, checkout: 0, darts: 0, scored: 0,
    };
    t.games++;
    t.wins += p.won ? 1 : 0;
    t.darts += p.darts;
    t.scored += p.scored;
    t.average = t.darts ? (t.scored / t.darts) * 3 : 0;
    t.best = Math.max(t.best, p.best);
    t.count180 += p.count180;
    t.checkout = Math.max(t.checkout, p.checkout);
    map.set(k, t);
  }
  return [...map.values()]
    .map(({ darts: _d, scored: _s, ...t }) => t)
    .sort((a, b) => b.wins - a.wins || b.average - a.average);
}

/** Rellena nombres vacíos y evita repetidos, porque las estadísticas van por nombre. */
export function cleanNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    const base = raw.trim().replace(/\s+/g, ' ') || `Jugador ${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name.toLocaleLowerCase('es')); k++) name = `${base} (${k})`;
    used.add(name.toLocaleLowerCase('es'));
    return name;
  });
}
