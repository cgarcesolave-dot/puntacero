import { type Pt, R, polar } from '../engine/board';
import type { Calibration } from './calibration';
import { mapping } from './calibration';

type V3 = [number, number, number];

/** Cámara completa deducida de la homografía: permite proyectar puntos que sobresalen de la diana. */
export interface Pose {
  /** z = milímetros por delante de la diana, hacia el jugador. */
  project(x: number, y: number, z: number): Pt;
  /** Grados entre la cámara y la vista de frente. */
  angle: number;
}

export function pose(c: Calibration): Pose | null {
  const m = mapping(c);
  if (!m) return null;
  const h = m.toImage;
  const cx = c.w / 2;
  const cy = c.h / 2;
  const col = (i: number): V3 => [h[i] - cx * h[6 + i], h[3 + i] - cy * h[6 + i], h[6 + i]];
  const [a, b, t] = [col(0), col(1), col(2)];

  // Las columnas 1 y 2 son ortogonales y de igual longitud: de ahí sale la distancia focal.
  const eqs = [
    [a[0] * b[0] + a[1] * b[1], a[2] * b[2]],
    [(a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2) / 2, (a[2] ** 2 - b[2] ** 2) / 2],
  ];
  const g = -(eqs[0][0] * eqs[0][1] + eqs[1][0] * eqs[1][1]) / (eqs[0][0] ** 2 + eqs[1][0] ** 2);
  const long = Math.max(c.w, c.h);
  let f = g > 0 ? 1 / Math.sqrt(g) : 0;
  if (!(f > 0.55 * long && f < 2.2 * long)) f = 0.8 * long;

  const inv = (v: V3): V3 => [v[0] / f, v[1] / f, v[2]];
  const [r1, r2, tt] = [inv(a), inv(b), inv(t)];
  const s = 2 / (Math.hypot(...r1) + Math.hypot(...r2));
  const [p, q, o] = [r1, r2, tt].map((v) => v.map((x) => x * s) as V3);
  const n: V3 = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const facing = Math.abs(n[0] * o[0] + n[1] * o[1] + n[2] * o[2]) / (Math.hypot(...n) * Math.hypot(...o));
  return {
    angle: (Math.acos(Math.min(1, facing)) * 180) / Math.PI,
    project(x, y, z) {
      const v = [0, 1, 2].map((i) => p[i] * x + q[i] * y - n[i] * z + o[i]);
      return { x: (f * v[0]) / v[2] + cx, y: (f * v[1]) / v[2] + cy };
    },
  };
}

/** Recorte de la imagen que se analiza: la diana y lo que sobresalen los dardos. */
export interface Roi { x: number; y: number; w: number; h: number; scale: number }

export function boardRoi(c: Calibration, p: Pose, maxSide = 900): Roi {
  const pts: Pt[] = [];
  for (let a = 0; a < 360; a += 15) {
    const e = polar(a, R.doubleOut);
    pts.push(p.project(e.x * 1.15, e.y * 1.15, 0), p.project(e.x, e.y, 140));
  }
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q.y))));
  const x1 = Math.min(c.w, Math.ceil(Math.max(...pts.map((q) => q.x))));
  const y1 = Math.min(c.h, Math.ceil(Math.max(...pts.map((q) => q.y))));
  const w = x1 - x0;
  const h = y1 - y0;
  return { x: x0, y: y0, w, h, scale: Math.min(1, maxSide / Math.max(w, h)) };
}
export const roiSize = (r: Roi) => ({ w: Math.round(r.w * r.scale), h: Math.round(r.h * r.scale) });
