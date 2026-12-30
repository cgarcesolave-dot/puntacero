import { ANCHORS, type Pt, R, polar } from '../../src/engine/board';
import type { Calibration } from '../../src/vision/calibration';
import type { Frame } from '../../src/vision/detector';

/** Simulador independiente del detector: cámara estenopeica con giro propio y dardos en 3D. */
export interface Scene {
  w: number; h: number; f: number;
  /** Giro lateral y vertical de la cámara respecto a la diana, en grados. */
  yaw: number; pitch: number; roll: number; dist: number;
  light?: number; noise?: number; shiftX?: number;
}
export interface SimDart {
  tip: Pt;
  /** Inclinación del dardo en grados: lateral y vertical (cola arriba > 0). */
  side: number; up: number;
  body: [number, number, number]; flight: [number, number, number];
}
type V = [number, number, number];

export function camera(s: Scene) {
  const [a, b, c] = [s.yaw, s.pitch, s.roll].map((d) => (d * Math.PI) / 180);
  // Mundo: x derecha, y abajo, z hacia el jugador. La cámara orbita y mira al centro.
  const eye: V = [Math.sin(a) * Math.cos(b) * s.dist, -Math.sin(b) * s.dist, Math.cos(a) * Math.cos(b) * s.dist];
  const n = (v: V): V => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  const x = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const dot = (p: V, q: V) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const fw = n([-eye[0], -eye[1], -eye[2]]);
  // Con y hacia abajo y z hacia el jugador el sistema es levógiro: derecha = abajo x frente, invertida.
  let right = n(x([0, 1, 0], fw));
  if (right[0] < 0) right = [-right[0], -right[1], -right[2]];
  let down = n(x(fw, right));
  if (down[1] < 0) down = [-down[0], -down[1], -down[2]];
  const r2: V = [0, 1, 2].map((i) => right[i] * Math.cos(c) + down[i] * Math.sin(c)) as V;
  const d2: V = [0, 1, 2].map((i) => down[i] * Math.cos(c) - right[i] * Math.sin(c)) as V;
  const cx = s.w / 2 + (s.shiftX ?? 0);
  const project = (px: number, py: number, pz: number) => {
    const v: V = [px - eye[0], py - eye[1], pz - eye[2]];
    const z = dot(v, fw);
    return { x: cx + (s.f * dot(v, r2)) / z, y: s.h / 2 + (s.f * dot(v, d2)) / z, k: s.f / z };
  };
  const ray = (u: number, v: number): Pt => {
    const dir = [0, 1, 2].map((i) => fw[i] * s.f + r2[i] * (u - cx) + d2[i] * (v - s.h / 2)) as V;
    const t = -eye[2] / dir[2];
    return { x: eye[0] + dir[0] * t, y: eye[1] + dir[1] * t };
  };
  return { project, ray };
}

export function calibrationFor(s: Scene, jitter: (i: number) => number = () => 0): Calibration {
  const cam = camera(s);
  return {
    w: s.w, h: s.h,
    points: ANCHORS.map((a, i) => {
      const p = polar(a.angle, R.doubleOut);
      const q = cam.project(p.x, p.y, 0);
      return { x: q.x + jitter(2 * i), y: q.y + jitter(2 * i + 1) };
    }),
  };
}

function boardColor(p: Pt): V {
  const r = Math.hypot(p.x, p.y);
  if (r > 226) return [122, 104, 88];
  if (r > R.doubleOut) {
    // Números: manchas claras en el aro.
    const a = (Math.atan2(p.x, -p.y) * 180) / Math.PI;
    return Math.abs(r - 195) < 8 && Math.abs(((a + 369) % 18) - 9) < 2 ? [205, 205, 200] : [24, 24, 26];
  }
  const a = ((Math.atan2(p.x, -p.y) * 180) / Math.PI + 369) % 360;
  const dark = Math.floor(a / 18) % 2 === 0;
  const wireA = Math.min(a % 18, 18 - (a % 18)) * (Math.PI / 180) * r;
  if (r > R.outerBull && wireA < 0.7) return [150, 150, 150];
  for (const w of Object.values(R)) if (Math.abs(r - w) < 0.7) return [150, 150, 150];
  if (r < R.bull) return [190, 40, 36];
  if (r < R.outerBull) return [24, 110, 66];
  const ring = (r > R.tripleIn && r < R.tripleOut) || r > R.doubleIn;
  if (ring) return dark ? [190, 40, 36] : [24, 110, 66];
  return dark ? [32, 30, 30] : [214, 196, 158];
}

export function rng(seed: number): () => number {
  let x = seed * 7919 + 1;
  return () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
}
const clean = new Map<string, Float32Array>();

export function render(s: Scene, darts: readonly SimDart[], seed = 1): Frame {
  const cam = camera(s);
  const key = JSON.stringify([s.w, s.h, s.f, s.yaw, s.pitch, s.roll, s.dist, s.shiftX]);
  let bg = clean.get(key);
  if (!bg) {
    bg = new Float32Array(s.w * s.h * 3);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const c: V = [0, 0, 0];
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const v = boardColor(cam.ray(x + ox, y + oy));
        for (let i = 0; i < 3; i++) c[i] += v[i] / 4;
      }
      bg.set(c, (y * s.w + x) * 3);
    }
    clean.set(key, bg);
  }
  const img = Float32Array.from(bg);
  const blend = (x: number, y: number, a: number, fn: (v: number, i: number) => number) => {
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) return;
    const k = (y * s.w + x) * 3;
    for (let i = 0; i < 3; i++) img[k + i] += a * (fn(img[k + i], i) - img[k + i]);
  };
  /** Segmento con grosor variable en píxeles y borde suavizado. */
  const stroke = (p: { x: number; y: number }, q: { x: number; y: number }, r0: number, r1: number, fn: (v: number, i: number, e: number) => number) => {
    const m = Math.max(r0, r1) + 2;
    const len2 = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 || 1;
    for (let y = Math.floor(Math.min(p.y, q.y) - m); y <= Math.max(p.y, q.y) + m; y++) {
      for (let x = Math.floor(Math.min(p.x, q.x) - m); x <= Math.max(p.x, q.x) + m; x++) {
        const t = Math.min(1, Math.max(0, ((x + 0.5 - p.x) * (q.x - p.x) + (y + 0.5 - p.y) * (q.y - p.y)) / len2));
        const d = Math.hypot(x + 0.5 - p.x - t * (q.x - p.x), y + 0.5 - p.y - t * (q.y - p.y));
        const r = r0 + (r1 - r0) * t;
        const a = Math.min(1, Math.max(0, r - d + 0.5));
        if (a > 0) blend(x, y, a, (v, i) => fn(v, i, d / (r + 0.01)));
      }
    }
  };
  const along = (d: SimDart, z: number): V => {
    const sx = Math.tan((d.side * Math.PI) / 180);
    const sy = Math.tan((d.up * Math.PI) / 180);
    return [d.tip.x + sx * z, d.tip.y - sy * z, z];
  };
  for (const d of darts) {
    const parts: [number, number, number, number][] = [[0, 32, 0.8, 1.2], [32, 82, 3.4, 3.4], [82, 112, 2.2, 2.2], [112, 122, 3, 17], [122, 146, 17, 15]];
    // Sombra: luz de arriba a la izquierda.
    for (const [z0, z1, r0, r1] of parts) {
      const [a, b] = [along(d, z0), along(d, z1)].map((p) => cam.project(p[0] + p[2] * 0.35, p[1] + p[2] * 0.55, 0));
      stroke(a, b, r0 * a.k, r1 * b.k, (v) => v * 0.72);
    }
    for (const [z0, z1, r0, r1] of parts) {
      const [a, b] = [along(d, z0), along(d, z1)].map((p) => cam.project(...p));
      const col = z0 === 0 ? [135, 135, 140] : z0 >= 112 ? d.flight : d.body;
      stroke(a, b, r0 * a.k, r1 * b.k, (_v, i, e) => col[i] * (1.15 - 0.5 * e * e));
    }
  }
  const out = new Uint8ClampedArray(s.w * s.h * 4);
  const rnd = rng(seed);
  const noise = s.noise ?? 3;
  for (let k = 0, j = 0; k < img.length; k += 3, j += 4) {
    const g = (rnd() + rnd() + rnd() - 1.5) * 2 * noise;
    for (let i = 0; i < 3; i++) out[j + i] = img[k + i] * (s.light ?? 1) + g + (rnd() - 0.5) * noise;
    out[j + 3] = 255;
  }
  return { width: s.w, height: s.h, data: out };
}

/** Recorta y escala igual que el lienzo de la app. */
export function crop(f: Frame, r: { x: number; y: number; w: number; h: number; scale: number }, w: number, h: number): Frame {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = Math.min(f.width - 2, Math.max(0, r.x + (x + 0.5) / r.scale - 0.5));
    const v = Math.min(f.height - 2, Math.max(0, r.y + (y + 0.5) / r.scale - 0.5));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const k = (j * f.width + i) * 4;
    for (let c = 0; c < 4; c++) {
      data[(y * w + x) * 4 + c] = (f.data[k + c] * (1 - a) + f.data[k + 4 + c] * a) * (1 - b)
        + (f.data[k + f.width * 4 + c] * (1 - a) + f.data[k + f.width * 4 + 4 + c] * a) * b;
    }
  }
  return { width: w, height: h, data };
}
