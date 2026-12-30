import { type Dart, MISS } from './dart';

/** Milímetros sobre la diana: origen en el centro, x a la derecha, y hacia abajo. */
export interface Pt { x: number; y: number }

export const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export const R = { bull: 6.35, outerBull: 15.9, tripleIn: 99, tripleOut: 107, doubleIn: 162, doubleOut: 170 };

/** Ángulo en grados, horario desde arriba. */
export function polar(angle: number, r: number): Pt {
  const a = (angle * Math.PI) / 180;
  return { x: r * Math.sin(a), y: -r * Math.cos(a) };
}

/** Uniones que toca el usuario, en orden, sobre el borde exterior de los dobles. */
export const ANCHORS = [
  { angle: -9, a: 5, b: 20, where: 'arriba' },
  { angle: 81, a: 13, b: 6, where: 'a la derecha' },
  { angle: 171, a: 17, b: 3, where: 'abajo' },
  { angle: 261, a: 8, b: 11, where: 'a la izquierda' },
];

export function scoreAt(p: Pt): Dart {
  const r = Math.hypot(p.x, p.y);
  if (r <= R.bull) return { n: 25, m: 2 };
  if (r <= R.outerBull) return { n: 25, m: 1 };
  if (r > R.doubleOut) return MISS;
  const angle = (Math.atan2(p.x, -p.y) * 180) / Math.PI;
  const n = SECTORS[Math.floor(((angle + 9 + 360) % 360) / 18)];
  if (r >= R.doubleIn) return { n, m: 2 };
  if (r >= R.tripleIn && r <= R.tripleOut) return { n, m: 3 };
  return { n, m: 1 };
}
