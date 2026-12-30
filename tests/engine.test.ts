import { describe, expect, it } from 'vitest';
import { type Dart, MISS, isValidDart, label, points } from '../src/engine/dart';
import { type GameConfig, average, replaceDart, replay } from '../src/engine/x01';
import { checkout } from '../src/engine/checkout';
import { cleanNames, toRecord, totals } from '../src/engine/stats';

/** "T20 D16 5 25 BULL 0" -> dardos */
const D = (s: string): Dart[] => s.split(/\s+/).filter(Boolean).map((t) => {
  if (t === '0') return MISS;
  if (t === 'BULL') return { n: 25, m: 2 };
  const m = t[0] === 'T' ? 3 : t[0] === 'D' ? 2 : 1;
  return { n: Number(t.replace(/\D/, '')), m };
});
const game = (over: Partial<GameConfig> = {}, players = 1): GameConfig => ({
  start: 501, doubleOut: true, first: 0,
  players: Array.from({ length: players }, (_, i) => ({ name: `J${i + 1}`, color: i })), ...over,
});

describe('puntaje de un dardo', () => {
  it.each([['20', 20], ['D20', 40], ['T20', 60], ['25', 25], ['BULL', 50], ['0', 0], ['T1', 3]])(
    '%s vale %i', (t, v) => expect(points(D(t)[0])).toBe(v));
  it('no existe el triple 25 ni el 21', () => {
    expect(isValidDart({ n: 25, m: 3 })).toBe(false);
    expect(isValidDart({ n: 21, m: 1 })).toBe(false);
    expect(() => replay(game(), [{ n: 25, m: 3 }])).toThrow();
  });
  it('etiquetas', () => expect(D('T20 D8 5 25 BULL 0').map(label)).toEqual(['T20', 'D8', '5', '25', 'Bull', 'Fallo']));
});

describe('turnos', () => {
  it('resta y cambia de jugador cada 3 dardos', () => {
    const s = replay(game({}, 3), D('T20 T20 T20  20 5 1  0 0'));
    expect(s.players.map((p) => p.remaining)).toEqual([321, 475, 501]);
    expect(s.current).toBe(2);
    expect(s.visit.darts).toHaveLength(2);
    expect(s.players[0].count180).toBe(1);
  });
  it('vuelve al primero tras el último y respeta quién abre', () => {
    expect(replay(game({ first: 1 }, 2), D('1 1 1')).current).toBe(0);
    expect(replay(game({ first: 1 }, 2), D('1 1 1 1 1 1')).current).toBe(1);
  });
  it('deshacer cruza el cambio de turno', () => {
    const darts = D('T20 T20 T20');
    const s = replay(game({}, 2), darts.slice(0, -1));
    expect([s.current, s.players[0].remaining, s.visit.darts.length]).toEqual([0, 381, 2]);
  });
});

describe('bust y cierre', () => {
  const to40 = 'T20 T20 T20 T20 T20 T20 T20 1 20'; // 501-441 = 60; luego 20
  it('cierra con doble', () => {
    const s = replay(game(), D(`${to40} 20 D20`));
    expect(s.winner).toBe(0);
    expect(s.players[0].checkout).toBe(60);
    expect(s.players[0].remaining).toBe(0);
  });
  it('cierra con bull', () => {
    expect(replay(game({ start: 301 }), D('T20 T20 T20 T17 20 BULL')).winner).toBe(0);
  });
  it.each([
    ['llegar a 0 sin doble', '20 20 20'],
    ['dejar 1', 'T19 2'],
    ['pasarse', '20 T20'],
  ])('bust: %s', (_n, end) => {
    const s = replay(game({}, 1), D(`${to40} ${end}`));
    expect(s.winner).toBeNull();
    expect(s.players[0].remaining).toBe(60);
    expect(s.last?.bust).toBe(true);
    expect(s.last?.score).toBe(0);
  });
  it('el bust corta el turno y descarta también los dardos previos', () => {
    // 301: ambos bajan a 61; el primero suma 20 y se pasa con T20.
    const s = replay(game({ start: 301 }, 2), D('T20 T20 T20 T20 T20 T20 20 20 20 20 20 20 20 T20'));
    expect(s.players[0].remaining).toBe(61);
    expect(s.current).toBe(1);
  });
  it('salida simple: vale cerrar con cualquiera y quedarse en 1', () => {
    const c = game({ start: 301, doubleOut: false });
    expect(replay(c, D('T20 T20 T20 T20 T20 1')).winner).toBe(0);
    const one = replay(c, D('T20 T20 T20 T20 T20 0'));
    expect(one.players[0].remaining).toBe(1);
    expect(replay(c, D('T20 T20 T20 T20 T20 0 1')).winner).toBe(0);
    expect(replay(c, D('T20 T20 T20 T20 T20 0 2')).last?.bust).toBe(true);
  });
  it('ignora dardos después de ganar', () => {
    expect(replay(game(), D(`${to40} 20 D20 T20`)).players[0].darts).toBe(11);
  });
});

describe('corregir un dardo', () => {
  it('cambia el puntaje sin mover el turno', () => {
    const d = replaceDart(game({}, 2), D('20 20 20'), 0, 1, D('T20')[0]);
    expect(replay(game({}, 2), d).players[0].remaining).toBe(401);
  });
  it('si ahora hay bust antes, el dardo sobrante no pasa al rival', () => {
    const c = game({ start: 301 }, 2);
    const before = D('T20 T20 T20 0 0 0 T20 20 1 0 0 0'); // J1 queda en 40
    const out = replaceDart(c, [...before, ...D('1 1 1')], 12, 12, D('T20')[0]);
    expect(out).toHaveLength(13);
    const s = replay(c, out);
    expect([s.last?.bust, s.players[0].remaining, s.current, s.players[1].darts]).toEqual([true, 40, 1, 6]);
  });
  it('corregir un bust reabre el turno', () => {
    const c = game({ start: 301 }, 2);
    const before = D('T20 T20 T20 0 0 0 T20 20 1 0 0 0');
    const s = replay(c, replaceDart(c, [...before, ...D('T20')], 12, 12, D('20')[0]));
    expect([s.current, s.players[0].remaining, s.visit.darts.length]).toEqual([0, 20, 1]);
  });
});

describe('promedio de 3 dardos', () => {
  it('sin dardos es 0 e incluye el turno en curso', () => {
    expect(average(replay(game(), []), 0)).toBe(0);
    expect(average(replay(game(), D('T20')), 0)).toBe(180);
    expect(average(replay(game(), D('20 20 20 T20')), 0)).toBe(90);
  });
  it('un bust suma dardos pero no puntos', () => {
    const s = replay(game({ start: 301 }), D('T20 T20 T20 T20 0 0 T20 T20'));
    expect(s.last?.bust).toBe(true);
    expect(average(s, 0)).toBeCloseTo((240 / 8) * 3);
  });
});

describe('sugerencia de cierre', () => {
  const r = (n: number, left = 3, dbl = true) => checkout(n, left, dbl)?.map(label).join(' ') ?? null;
  it.each([[170, 'T20 T20 Bull'], [167, 'T20 T19 Bull'], [160, 'T20 T20 D20'], [100, 'T20 D20'],
    [60, '20 D20'], [40, 'D20'], [32, 'D16'], [2, 'D1']])('%i -> %s', (n, route) => expect(r(n)).toBe(route));
  it('sin cierre posible', () => {
    for (const n of [1, 159, 162, 163, 165, 166, 168, 169, 171, 501]) expect(r(n)).toBeNull();
    expect(r(100, 1)).toBeNull();
    expect(r(41, 1)).toBeNull();
    expect(r(0)).toBeNull();
  });
  it('toda ruta es válida: cuadra, cabe en los dardos y termina la partida', () => {
    for (const dbl of [true, false]) for (const left of [1, 2, 3]) for (let n = 1; n <= 180; n++) {
      const route = checkout(n, left, dbl);
      if (!route) continue;
      expect(route.length).toBeLessThanOrEqual(left);
      expect(route.reduce((a, d) => a + points(d), 0)).toBe(n);
      if (dbl) expect(route.at(-1)!.m).toBe(2);
    }
  });
  it('salida simple', () => expect([r(20, 3, false), r(60, 1, false), r(180, 3, false)]).toEqual(['20', 'T20', 'T20 T20 T20']));
});

describe('estadísticas', () => {
  it('nombres vacíos y repetidos', () =>
    expect(cleanNames(['', ' Ana ', 'ana', ''])).toEqual(['Jugador 1', 'Ana', 'ana (2)', 'Jugador 4']));
  it('acumula por nombre sin distinguir mayúsculas', () => {
    const c = game({ start: 301, players: [{ name: 'Ana', color: 0 }, { name: 'Leo', color: 1 }] });
    const s = replay(c, D('T20 T20 T20 1 1 1 T20 T7 D20'));
    const t = totals([toRecord('a', 1, c, s), toRecord('b', 2, { ...c, players: [{ name: 'ANA', color: 0 }, { name: 'Leo', color: 1 }] }, s)]);
    expect(t[0]).toMatchObject({ name: 'Ana', games: 2, wins: 2, count180: 2, checkout: 121 });
    expect(t[0].average).toBeCloseTo(301 / 6 * 3);
    expect(t[1]).toMatchObject({ name: 'Leo', wins: 0 });
  });
});
