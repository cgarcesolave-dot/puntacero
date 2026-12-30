import { ANCHORS, type Pt, R, polar } from '../engine/board';
import { type Mat3, homography } from './homography';

/** Puntos tocados, en píxeles de una imagen de w x h. */
export interface Calibration { w: number; h: number; points: Pt[] }

export interface Mapping {
  /** De milímetros de la diana a píxeles de la imagen. */
  toImage: Mat3;
  toBoard: Mat3;
}

const ANCHOR_MM = ANCHORS.map((a) => polar(a.angle, R.doubleOut));

/** Los puntos deben formar un cuadrilátero convexo recorrido en sentido horario y no diminuto. */
export function validPoints(c: Calibration): boolean {
  if (c.points.length !== 4) return false;
  const side = Math.min(c.w, c.h) * 0.08;
  return c.points.every((p, i) => {
    const q = c.points[(i + 1) % 4];
    const r = c.points[(i + 2) % 4];
    const cross = (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
    return cross > side * side * 0.2 && Math.hypot(q.x - p.x, q.y - p.y) > side;
  });
}

export function mapping(c: Calibration): Mapping | null {
  if (!validPoints(c)) return null;
  const toImage = homography(ANCHOR_MM, c.points);
  const toBoard = homography(c.points, ANCHOR_MM);
  return toImage && toBoard ? { toImage, toBoard } : null;
}

/** Adapta la calibración a otra resolución; null si cambió la proporción (p. ej. se giró el teléfono). */
export function rescale(c: Calibration, w: number, h: number): Calibration | null {
  if (Math.abs(w / h - c.w / c.h) > 0.01) return null;
  const k = w / c.w;
  return { w, h, points: c.points.map((p) => ({ x: p.x * k, y: p.y * k })) };
}
