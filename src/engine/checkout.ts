import { type Dart, points } from './dart';

// Coste = dificultad aproximada para un aficionado; se elige la ruta más barata.
const TRIPLES: Record<number, number> = { 20: 0, 19: 0.03, 18: 0.06, 17: 0.09, 16: 0.2, 15: 0.25 };
const DOUBLES: Record<number, number> = {
  20: 0, 16: 0.02, 18: 0.08, 12: 0.1, 8: 0.1, 10: 0.12, 4: 0.2, 14: 0.2, 6: 0.25, 2: 0.3,
};

function cost(d: Dart): number {
  if (d.n === 25) return d.m === 2 ? 2.6 : 1.3;
  if (d.m === 3) return 1.9 + (TRIPLES[d.n] ?? 0.4);
  if (d.m === 2) return 1.6 + (DOUBLES[d.n] ?? 0.45);
  return 0.3 + (20 - d.n) * 0.004;
}

const ALL: Dart[] = [];
for (const m of [3, 2, 1] as const) {
  if (m !== 3) ALL.push({ n: 25, m });
  for (let n = 20; n >= 1; n--) ALL.push({ n, m });
}

const PER_DART = 0.3;
const cache = new Map<string, Dart[] | null>();

/** Ruta sugerida para cerrar con los dardos que quedan, o null si no se puede. */
export function checkout(remaining: number, dartsLeft: number, doubleOut: boolean): Dart[] | null {
  const key = `${remaining}/${dartsLeft}/${doubleOut}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  let best: Dart[] | null = null;
  let bestCost = Infinity;
  const walk = (left: number, n: number, route: Dart[], acc: number) => {
    for (const d of ALL) {
      const rest = left - points(d);
      const c = acc + cost(d) + PER_DART;
      if (rest < 0 || c >= bestCost - 1e-9) continue;
      if (rest === 0) {
        if (!doubleOut || d.m === 2) {
          best = [...route, d];
          bestCost = c;
        }
      } else if (n > 1 && rest <= (n - 1) * 60) {
        walk(rest, n - 1, [...route, d], c);
      }
    }
  };
  if (remaining > 0 && remaining <= dartsLeft * 60) walk(remaining, dartsLeft, [], 0);
  cache.set(key, best);
  return best;
}
