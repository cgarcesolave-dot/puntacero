import { type Dart, isDouble, isValidDart, points } from './dart';

export interface Player {
  name: string;
  /** Índice del color de pluma. */
  color: number;
}

export interface GameConfig {
  start: 501 | 301;
  doubleOut: boolean;
  players: Player[];
  /** Índice del jugador que abre la partida. */
  first: number;
}

export interface Visit {
  player: number;
  darts: Dart[];
  /** Puntos que cuentan: 0 si hubo bust. */
  score: number;
  bust: boolean;
  /** Restante al empezar el turno. */
  from: number;
}

export interface PlayerState {
  remaining: number;
  darts: number;
  scored: number;
  best: number;
  count180: number;
  checkout: number;
}

export interface GameState {
  players: PlayerState[];
  current: number;
  /** Turno en curso. */
  visit: Visit;
  /** Último turno terminado. */
  last: Visit | null;
  winner: number | null;
}

/**
 * La partida es solo su configuración más la lista de dardos; el estado siempre
 * se recalcula. Así deshacer es quitar el último y corregir es cambiar uno.
 */
export function replay(config: GameConfig, darts: readonly Dart[]): GameState {
  const newVisit = (player: number, from: number): Visit =>
    ({ player, darts: [], score: 0, bust: false, from });

  const s: GameState = {
    players: config.players.map(() => ({
      remaining: config.start, darts: 0, scored: 0, best: 0, count180: 0, checkout: 0,
    })),
    current: config.first,
    visit: newVisit(config.first, config.start),
    last: null,
    winner: null,
  };

  for (const d of darts) {
    if (s.winner !== null) break;
    if (!isValidDart(d)) throw new Error(`Dardo inválido: ${JSON.stringify(d)}`);

    const p = s.players[s.current];
    const v = s.visit;
    v.darts.push(d);
    p.darts++;
    const left = p.remaining - points(d);

    if (left < 0 || (config.doubleOut && (left === 1 || (left === 0 && !isDouble(d))))) {
      v.bust = true;
      v.score = 0;
      p.remaining = v.from;
    } else {
      p.remaining = left;
      v.score += points(d);
    }

    const won = !v.bust && left === 0;
    if (!won && !v.bust && v.darts.length < 3) continue;

    p.scored += v.score;
    p.best = Math.max(p.best, v.score);
    if (v.score === 180) p.count180++;
    s.last = v;
    if (won) {
      p.checkout = v.from;
      s.winner = s.current;
    } else {
      s.current = (s.current + 1) % s.players.length;
      s.visit = newVisit(s.current, s.players[s.current].remaining);
    }
  }
  return s;
}

/**
 * Cambia un dardo del turno que empieza en `start`. Los dardos del mismo turno que
 * sobren (p. ej. si ahora hay bust antes) se descartan en vez de pasar al siguiente jugador.
 */
export function replaceDart(
  config: GameConfig, darts: readonly Dart[], start: number, index: number, dart: Dart,
): Dart[] {
  const out = darts.slice(0, start);
  for (let i = start; i < darts.length; i++) {
    out.push(i === index ? dart : darts[i]);
    const s = replay(config, out);
    if (s.winner !== null || s.visit.darts.length === 0) break;
  }
  return out;
}

/** Promedio de 3 dardos, contando los dardos realmente lanzados (los de un bust suman 0). */
export function average(s: GameState, i: number): number {
  const p = s.players[i];
  const open = s.winner === null && s.current === i ? s.visit.score : 0;
  return p.darts ? ((p.scored + open) / p.darts) * 3 : 0;
}
