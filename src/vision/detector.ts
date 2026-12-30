import { ANCHORS, type Pt, R, polar, scoreAt } from '../engine/board';
import type { Dart } from '../engine/dart';
import { type Calibration, mapping } from './calibration';
import type { CV } from './cv';
import { project } from './homography';
import { type Pose, type Roi, boardRoi, pose, roiSize } from './pose';

type Mat = InstanceType<CV['Mat']>;

/** Imagen RGBA del recorte de la diana. */
export interface Frame { width: number; height: number; data: Uint8ClampedArray }

export interface Detection {
  dart: Dart;
  /** Punta en milímetros sobre la diana. */
  mm: Pt;
  /** Punta y extremo de las plumas, en píxeles del recorte. */
  tip: Pt;
  tail: Pt;
  /** Largo visible frente al esperado para un dardo en esa posición (1 = completo). */
  ratio: number;
  /** La lectura puede estar mal: silueta incompleta o punta ambigua. */
  doubt: boolean;
}

export type Status = 'starting' | 'ready' | 'moving' | 'blocked' | 'moved';
export type Event =
  | { type: 'dart'; hit: Detection }
  | { type: 'unknown' }
  | { type: 'cleared' };

export interface Debug {
  mask: Uint8Array;
  width: number;
  height: number;
  area: number;
  shift: number;
  match: number;
  motion: number;
  ms: number;
  verdict: string;
  hit: Detection | null;
}

const QUIET_TICKS = 4;
const RECHECK_TICKS = 30;
const PATIENCE = 8;
/** Áreas en mm² sobre la diana. */
const MIN_AREA = 160;
const MAX_AREA = 14000;
/** Largo típico de un dardo, de la punta al final de las plumas. */
const DART_MM = 148;
/** Desplazamiento de la cámara tolerado, en mm. */
const MAX_SHIFT = 2.5;

export class Detector {
  readonly roi: Roi;
  readonly size: { w: number; h: number };
  status: Status = 'starting';
  debug: Debug | null = null;
  motion = 0;
  /** Dardos que hay ahora en la diana según la cámara. */
  darts = 0;

  private readonly pose: Pose;
  private readonly toBoard: (p: Pt) => Pt;
  /** Píxeles del recorte por milímetro, en el centro. */
  private readonly s: number;
  private prev: Uint8Array | null = null;
  private quiet = 0;
  private dirty = true;
  private bad = 0;
  private gain = 1;
  private ref: Mat | null = null;
  private empty: Mat | null = null;
  private patches: { mat: Mat; x: number; y: number }[] = [];

  constructor(private readonly cv: CV, cal: Calibration) {
    const p = pose(cal);
    const m = mapping(cal);
    if (!p || !m) throw new Error('Calibración inválida');
    this.pose = p;
    this.roi = boardRoi(cal, p);
    this.size = roiSize(this.roi);
    this.toBoard = (q) => project(m.toBoard, this.toFull(q));
    const c = this.at(0, 0, 0);
    const d = [this.at(50, 0, 0), this.at(0, 50, 0)].map((q) => Math.hypot(q.x - c.x, q.y - c.y) / 50);
    this.s = Math.sqrt(d[0] * d[1]);
  }

  private toFull(q: Pt): Pt {
    return { x: q.x / this.roi.scale + this.roi.x, y: q.y / this.roi.scale + this.roi.y };
  }
  /** Proyecta un punto de la diana (mm) al recorte. */
  at(x: number, y: number, z: number): Pt {
    const q = this.pose.project(x, y, z);
    return { x: (q.x - this.roi.x) * this.roi.scale, y: (q.y - this.roi.y) * this.roi.scale };
  }

  dispose(): void {
    for (const m of [this.ref, this.empty, ...this.patches.map((p) => p.mat)]) m?.delete();
    this.ref = this.empty = null;
    this.patches = [];
  }

  /** Imagen tomada al calibrar: contra ella se comprueba que la cámara no se movió. */
  setBase(f: Frame): void {
    const g = this.gray(f);
    this.takePatches(g);
    g.delete();
  }

  /** Procesa una imagen. Llamar unas 8 veces por segundo. */
  push(f: Frame): Event | null {
    this.motion = this.measureMotion(f);
    if (this.motion > 0.002) {
      this.quiet = 0;
      this.dirty = true;
      if (this.status === 'ready') this.status = 'moving';
      return null;
    }
    this.quiet++;
    if (this.quiet < QUIET_TICKS || (!this.dirty && this.quiet % RECHECK_TICKS)) return null;
    return this.analyze(f);
  }

  private measureMotion(f: Frame): number {
    const step = 6;
    const cols = Math.floor((f.width - 1) / step);
    const rows = Math.floor((f.height - 1) / step);
    const cur = new Uint8Array(cols * rows);
    const row = f.width * 4;
    for (let y = 0, k = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, k++) {
        const i = y * step * row + x * step * 4 + 1;
        cur[k] = (f.data[i] + f.data[i + 4] + f.data[i + row] + f.data[i + row + 4]) >> 2;
      }
    }
    const old = this.prev;
    this.prev = cur;
    if (!old) return 1;
    let n = 0;
    for (let k = 0; k < cur.length; k++) if (Math.abs(cur[k] - old[k]) > 18) n++;
    return n / cur.length;
  }

  private rgb(f: Frame): Mat {
    const { cv } = this;
    const rgba = cv.matFromImageData(f as ImageData);
    const out = new cv.Mat();
    cv.cvtColor(rgba, out, cv.COLOR_RGBA2RGB);
    cv.GaussianBlur(out, out, new cv.Size(3, 3), 0);
    rgba.delete();
    return out;
  }
  private gray(f: Frame): Mat {
    const { cv } = this;
    const m = cv.matFromImageData(f as ImageData);
    cv.cvtColor(m, m, cv.COLOR_RGBA2GRAY);
    return m;
  }

  // ---------- ¿Se movió la cámara? ----------

  private takePatches(g: Mat): void {
    const { cv } = this;
    this.patches.forEach((p) => p.mat.delete());
    this.patches = [];
    const half = Math.max(8, Math.round(11 * this.s));
    for (let i = 0; i < 20; i++) {
      const e = polar(ANCHORS[0].angle + i * 18, (R.doubleIn + R.doubleOut) / 2);
      const p = this.at(e.x, e.y, 0);
      const x = Math.round(p.x) - half;
      const y = Math.round(p.y) - half;
      if (x < 0 || y < 0 || x + 2 * half > g.cols || y + 2 * half > g.rows) continue;
      const r = g.roi(new cv.Rect(x, y, 2 * half, 2 * half));
      this.patches.push({ mat: r.clone(), x, y });
      r.delete();
    }
  }

  /** Mediana del desplazamiento (mm) y del parecido de 20 uniones de alambres. */
  private cameraShift(g: Mat): { shift: number; match: number } {
    const { cv } = this;
    const pad = Math.max(6, Math.round(9 * this.s));
    const dx: number[] = [];
    const dy: number[] = [];
    const sc: number[] = [];
    const out = new cv.Mat();
    for (const p of this.patches) {
      const x = Math.max(0, p.x - pad);
      const y = Math.max(0, p.y - pad);
      const w = Math.min(g.cols, p.x + p.mat.cols + pad) - x;
      const h = Math.min(g.rows, p.y + p.mat.rows + pad) - y;
      const win = g.roi(new cv.Rect(x, y, w, h));
      cv.matchTemplate(win, p.mat, out, cv.TM_CCOEFF_NORMED);
      const r = (cv as unknown as { minMaxLoc(m: Mat): { maxVal: number; maxLoc: Pt } }).minMaxLoc(out);
      win.delete();
      sc.push(r.maxVal);
      dx.push(x + r.maxLoc.x - p.x);
      dy.push(y + r.maxLoc.y - p.y);
    }
    out.delete();
    if (sc.length < 6) return { shift: 0, match: 1 };
    // Un giro o un zoom no mueve la mediana, pero sí la distancia típica.
    const shift = median(dx.map((v, i) => Math.hypot(v, dy[i])));
    return { shift: shift / this.s, match: median(sc) };
  }

  // ---------- Análisis de una imagen estable ----------

  private analyze(f: Frame): Event | null {
    const t0 = performance.now();
    const g = this.gray(f);
    const cur = this.rgb(f);
    let keep = false;
    const dbg: Debug = {
      mask: new Uint8Array(0), width: f.width, height: f.height, area: 0, shift: 0, match: 1,
      motion: this.motion, ms: 0, verdict: '', hit: null,
    };
    const accept = () => {
      this.ref?.delete();
      this.ref = cur;
      keep = true;
      this.dirty = false;
      this.bad = 0;
      this.status = 'ready';
    };
    const emptyNow = () => { this.empty?.delete(); this.empty = cur.clone(); this.darts = 0; };
    try {
      if (!this.patches.length) this.takePatches(g);
      const { shift, match } = this.cameraShift(g);
      dbg.shift = shift;
      dbg.match = match;
      if (match < 0.55 || shift > MAX_SHIFT) {
        // Puede ser una persona delante: solo se da por movida si persiste.
        dbg.verdict = match < 0.55 ? 'no se reconoce la diana' : 'cámara desplazada';
        this.quiet = 0;
        this.dirty = true;
        this.status = ++this.bad >= PATIENCE ? 'moved' : 'blocked';
        return null;
      }
      if (!this.ref || !this.empty) {
        accept();
        emptyNow();
        dbg.verdict = 'diana vacía registrada';
        return null;
      }

      const d = this.diff(this.ref, cur);
      const solid = this.solid(d);
      const px = this.cv.countNonZero(solid);
      const area = px / (this.s * this.s);
      dbg.mask = new Uint8Array(solid.data);
      dbg.area = area;
      try {
        if (area < MIN_AREA) {
          accept();
          if (this.darts === 0) emptyNow();
          dbg.verdict = 'sin cambios';
          return null;
        }
        // Al retirar dardos, lo que cambió vuelve a parecerse a la diana vacía.
        if (this.darts > 0) {
          const gain = this.gain;
          const e = this.diff(this.empty, cur);
          this.gain = gain;
          const es = this.solid(e);
          const left = this.cv.countNonZero(es) / (this.s * this.s);
          const both = new this.cv.Mat();
          this.cv.bitwise_and(es, solid, both);
          const still = this.cv.countNonZero(both) / px;
          [e, es, both].forEach((m) => m.delete());
          if (left < MIN_AREA) {
            accept();
            emptyNow();
            dbg.verdict = 'dardos retirados';
            return { type: 'cleared' };
          }
          if (still < 0.35) {
            accept();
            dbg.verdict = 'retirando dardos';
            return null;
          }
        }
        if (area > MAX_AREA) {
          dbg.verdict = 'algo tapa la diana';
          this.status = 'blocked';
          this.quiet = 0;
          this.dirty = true;
          if (++this.bad < PATIENCE) return null;
          accept(); // cambió la luz: se adopta la imagen nueva
          if (this.darts === 0) emptyNow();
          dbg.verdict = 'cambio de luz';
          return null;
        }
        this.dropShadows(d, this.ref, cur);
        const body = this.solid(d, 20);
        const hit = this.locate(d, body);
        dbg.mask = new Uint8Array(body.data);
        body.delete();
        accept();
        this.darts++;
        dbg.hit = hit;
        dbg.verdict = hit ? 'dardo' : 'cambio sin forma de dardo';
        return hit ? { type: 'dart', hit } : { type: 'unknown' };
      } finally {
        d.delete();
        solid.delete();
      }
    } finally {
      g.delete();
      if (!keep) cur.delete();
      dbg.ms = performance.now() - t0;
      this.debug = dbg;
    }
  }

  /** Diferencia máxima entre canales, compensando cambios globales de luz. */
  private diff(a: Mat, b: Mat): Mat {
    const { cv } = this;
    const ma = cv.mean(a);
    const mb = cv.mean(b);
    const gain = Math.min(1.6, Math.max(0.6, (ma[0] + ma[1] + ma[2]) / Math.max(1, mb[0] + mb[1] + mb[2])));
    this.gain = gain;
    const c = new cv.Mat();
    b.convertTo(c, -1, gain, 0);
    cv.absdiff(a, c, c);
    const ch = new cv.MatVector();
    cv.split(c, ch);
    const [x, y, z] = [ch.get(0), ch.get(1), ch.get(2)];
    const out = new cv.Mat();
    cv.max(x, y, out);
    cv.max(out, z, out);
    [x, y, z, c, ch].forEach((m) => m.delete());
    return out;
  }

  /** Máscara limpia: sin ruido suelto ni bordes finos por vibración. */
  private solid(d: Mat, level = 28): Mat {
    const { cv } = this;
    const m = new cv.Mat();
    cv.threshold(d, m, level, 255, cv.THRESH_BINARY);
    const k3 = cv.Mat.ones(3, 3, cv.CV_8U);
    const n = Math.max(3, Math.round(4 * this.s) | 1);
    const kn = cv.Mat.ones(n, n, cv.CV_8U);
    cv.morphologyEx(m, m, cv.MORPH_OPEN, k3);
    cv.morphologyEx(m, m, cv.MORPH_CLOSE, kn);
    k3.delete();
    kn.delete();
    return m;
  }

  // ---------- Eje y punta del dardo ----------

  /**
   * Una sombra es la misma diana más oscura: se busca el oscurecimiento que mejor
   * explica cada píxel y se conserva solo lo que ese oscurecimiento no explica.
   */
  private dropShadows(d: Mat, ref: Mat, cur: Mat): void {
    const [D, a, b] = [d.data as Uint8Array, ref.data as Uint8Array, cur.data as Uint8Array];
    const g = this.gain;
    for (let i = 0, k = 0; i < D.length; i++, k += 3) {
      if (D[i] < 6) continue;
      const [r0, r1, r2] = [a[k], a[k + 1], a[k + 2]];
      const [c0, c1, c2] = [b[k] * g, b[k + 1] * g, b[k + 2] * g];
      const m = Math.min(1, Math.max(0.45, (c0 * r0 + c1 * r1 + c2 * r2) / (r0 * r0 + r1 * r1 + r2 * r2 + 1)));
      D[i] = Math.min(255, Math.max(Math.abs(c0 - m * r0), Math.abs(c1 - m * r1), Math.abs(c2 - m * r2)));
    }
  }

  /** Direcciones en la imagen (de punta a plumas) que puede tener un dardo clavado aquí, con lo raras que son. */
  private leanings(mid: Pt): Lean[] {
    const o = this.at(mid.x, mid.y, 0);
    const out: Lean[] = [];
    for (let side = -0.3; side <= 0.301; side += 0.1) {
      for (let up = -0.15; up <= 0.501; up += 0.08) {
        const z = DART_MM / Math.hypot(1, side, up);
        const q = this.at(mid.x + side * z, mid.y - up * z, z);
        const len = Math.hypot(q.x - o.x, q.y - o.y);
        if (len < 5 * this.s) continue;
        out.push({
          x: (q.x - o.x) / len, y: (q.y - o.y) / len,
          reach: len, cost: (side / 0.15) ** 2 + ((up - 0.12) / 0.17) ** 2,
        });
      }
    }
    return out;
  }

  private locate(d: Mat, solid: Mat): Detection | null {
    const { s } = this;
    const W = d.cols;
    const H = d.rows;
    const D = d.data;
    const M = solid.data;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (M[y * W + x]) { xs.push(x); ys.push(y); }
    const n = xs.length;
    if (n < 20) return null;

    const mid = this.toBoard({ x: median(xs), y: median(ys) });
    const lean = this.leanings(mid);

    // RANSAC: la recta con más píxeles cambiados. Sombras y dardos rozados quedan fuera.
    const rnd = seeded(n);
    const pick = () => Math.floor(rnd() * n);
    const stride = Math.max(1, Math.floor(n / 900));
    const band = 4.5 * s;
    let best = -1;
    let line = { x: 0, y: 0, ux: 1, uy: 0 };
    for (let k = 0; k < 500; k++) {
      const i = pick();
      const j = pick();
      const len = Math.hypot(xs[j] - xs[i], ys[j] - ys[i]);
      if (len < 12 * s) continue;
      const ux = (xs[j] - xs[i]) / len;
      const uy = (ys[j] - ys[i]) / len;
      if (Math.min(leanCost(lean, ux, uy), leanCost(lean, -ux, -uy)) > 8) continue;
      let sum = 0;
      for (let p = 0; p < n; p += stride) {
        const e = Math.abs((xs[p] - xs[i]) * uy - (ys[p] - ys[i]) * ux);
        if (e < band) sum += (1 - (e / band) ** 2) * Math.min(120, D[ys[p] * W + xs[p]]);
      }
      if (sum > best) { best = sum; line = { x: xs[i], y: ys[i], ux, uy }; }
    }
    if (best < 0) return null;

    const along = (x: number, y: number) => (x - line.x) * line.ux + (y - line.y) * line.uy;
    const across = (x: number, y: number) => (x - line.x) * line.uy - (y - line.y) * line.ux;
    /** Tramo continuo más largo de píxeles junto a la recta. */
    const run = (): [number, number] => {
      const ts: number[] = [];
      for (let p = 0; p < n; p++) if (Math.abs(across(xs[p], ys[p])) < band) ts.push(along(xs[p], ys[p]));
      ts.sort((a, b) => a - b);
      let r: [number, number] = [0, 0];
      for (let a = 0, b = 1; b <= ts.length; b++) {
        if (b === ts.length || ts[b] - ts[b - 1] > 14 * s) {
          if (ts[b - 1] - ts[a] > r[1] - r[0]) r = [ts[a], ts[b - 1]];
          a = b;
        }
      }
      return r;
    };
    for (const w of [4.5 * s, 3.5 * s, 3.5 * s]) {
      const [a, b] = run();
      let sw = 0, sx = 0, sy = 0, xx = 0, xy = 0, yy = 0;
      for (let p = 0; p < n; p++) {
        const t = along(xs[p], ys[p]);
        if (t < a || t > b || Math.abs(across(xs[p], ys[p])) > w) continue;
        const v = Math.min(120, D[ys[p] * W + xs[p]]);
        sw += v; sx += v * xs[p]; sy += v * ys[p];
        xx += v * xs[p] ** 2; xy += v * xs[p] * ys[p]; yy += v * ys[p] ** 2;
      }
      if (!sw) return null;
      const mx = sx / sw;
      const my = sy / sw;
      const th = 0.5 * Math.atan2(2 * (xy / sw - mx * my), xx / sw - mx * mx - (yy / sw - my * my));
      line = { x: mx, y: my, ux: Math.cos(th), uy: Math.sin(th) };
    }

    // La punta está en el extremo pegado a la diana; las plumas son el extremo ancho.
    let [a, b] = run();
    const mass = (from: number, to: number) => {
      let c = 0;
      for (let p = 0; p < n; p++) {
        const t = along(xs[p], ys[p]);
        if (t >= from && t <= to && Math.abs(across(xs[p], ys[p])) < 20 * s) c++;
      }
      return c;
    };
    const third = (b - a) / 3;
    const width = Math.log((mass(b - third, b) + 5) / (mass(a, a + third) + 5));
    const tilt = leanCost(lean, -line.ux, -line.uy) - leanCost(lean, line.ux, line.uy);
    const sense = 2.5 * width + 0.5 * Math.max(-8, Math.min(8, tilt));
    const tailAtB = sense > 0;
    if (tailAtB) {
      line = { ...line, ux: -line.ux, uy: -line.uy };
      [a, b] = [-b, -a];
    }

    const guess = this.toBoard({ x: line.x + line.ux * b, y: line.y + line.uy * b });
    const reach = expectedReach(this.leanings(guess), -line.ux, -line.uy);
    for (let k = 0; k < 2; k++) {
      const tail = { x: line.x + line.ux * a, y: line.y + line.uy * a };
      const old = line;
      line = this.refineAxis(D, W, H, line, a + 0.32 * reach, a + 1.3 * reach);
      b += (old.x - line.x) * line.ux + (old.y - line.y) * line.uy;
      a = along(tail.x, tail.y);
    }
    const end = this.followTip(D, W, H, line, a, b, reach);
    const pt = (t: number): Pt => ({ x: line.x + line.ux * t, y: line.y + line.uy * t });
    const tip = pt(end);
    const mm = this.toBoard(tip);
    if (end - a < 18 * s) return null;
    const ratio = (end - a) / expectedReach(this.leanings(mm), -line.ux, -line.uy);
    const doubt = Math.abs(sense) < 1 || ratio < 0.7 || ratio > 1.55 || reach < 45 * s;
    return { dart: scoreAt(mm), mm, tip, tail: pt(a), ratio, doubt };
  }

  /** Las plumas son anchas y asimétricas y desvían el eje: se reajusta con el cuerpo y la aguja. */
  private refineAxis(D: Uint8Array, W: number, H: number, l: Axis, from: number, to: number): Axis {
    const { s } = this;
    const reach = Math.round(6 * s);
    const side = Math.max(4, Math.round(5.5 * s));
    const ts: number[] = [];
    const cs: number[] = [];
    const line: number[] = [];
    for (let t = from; t < to; t += 1.5) {
      line.length = 0;
      for (let c = -reach - side; c <= reach + side; c++) {
        let v = 0;
        for (let k = -2; k <= 2; k++) v += sample(D, W, H, l, t + k, c);
        line.push(v / 5);
      }
      const at = (c: number) => line[c + reach + side];
      let top = 0;
      let peak = 0;
      const ridge = (c: number) => at(c) - Math.max(at(c - side), at(c + side));
      for (let c = -reach; c <= reach; c++) if (ridge(c) > top) { top = ridge(c); peak = c; }
      if (top < 9) continue;
      let w = 0;
      let m = 0;
      for (let c = Math.max(-reach, peak - side); c <= Math.min(reach, peak + side); c++) {
        const v = ridge(c);
        if (v > top / 2) { w += v; m += v * c; }
      }
      ts.push(t);
      cs.push(m / w);
    }
    if (ts.length < 10 * s) return l;
    // Theil-Sen: la mediana de pendientes aguanta sombras y dardos vecinos.
    const slopes: number[] = [];
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
      if (ts[j] - ts[i] > 12 * s) slopes.push((cs[j] - cs[i]) / (ts[j] - ts[i]));
    }
    if (!slopes.length) return l;
    const m = Math.max(-0.2, Math.min(0.2, median(slopes)));
    const c0 = median(cs.map((c, i) => c - m * ts[i]));
    const k = Math.hypot(1, m);
    return {
      x: l.x + l.uy * c0, y: l.y - l.ux * c0,
      ux: (l.ux + m * l.uy) / k, uy: (l.uy - m * l.ux) / k,
    };
  }

  /**
   * Busca el final de la aguja sobre el eje. Un cuerpo negro sobre fondo negro deja
   * huecos, así que se revisa todo el largo que puede tener un dardo, no solo la máscara.
   */
  private followTip(
    D: Uint8Array, W: number, H: number, l: Axis,
    tail: number, end: number, reach: number,
  ): number {
    const { s } = this;
    const px = (t: number, c: number) => sample(D, W, H, l, t, c);
    const mean = (t: number, c: number) => (px(t - 1, c) + px(t, c) + px(t + 1, c)) / 3;
    const signal = (t: number): number => {
      let core = 0;
      const half = Math.max(1, Math.round(1.6 * s));
      for (let c = -half; c <= half; c++) core = Math.max(core, mean(t, c));
      const side = Math.max(half + 2, Math.round(5.5 * s));
      const left = (mean(t, side) + mean(t, side + 1)) / 2;
      const right = (mean(t, -side) + mean(t, -side - 1)) / 2;
      return core - Math.min(left, right);
    };
    const limit = tail + Math.max(reach * 1.4, 40 * s);
    let last = end;
    let seen = 0;
    let gap = 0;
    for (let t = Math.min(end - 14 * s, limit); t < limit; t++) {
      if (signal(t) > 9) {
        seen++;
        gap = 0;
        if (seen >= 3 * s || t - last < 6 * s) last = t;
      } else if (++gap > 4 * s) seen = 0;
    }
    return last - 1;
  }
}

interface Axis { x: number; y: number; ux: number; uy: number }

/** Valor a distancia t sobre el eje y c hacia un lado. */
function sample(D: Uint8Array, W: number, H: number, l: Axis, t: number, c: number): number {
  const x = Math.round(l.x + l.ux * t + l.uy * c);
  const y = Math.round(l.y + l.uy * t - l.ux * c);
  return x < 0 || y < 0 || x >= W || y >= H ? 0 : D[y * W + x];
}

interface Lean { x: number; y: number; cost: number; reach: number }

function leanCost(l: readonly Lean[], ux: number, uy: number): number {
  let best = 20;
  for (const v of l) {
    const angle = Math.acos(Math.max(-1, Math.min(1, v.x * ux + v.y * uy)));
    best = Math.min(best, v.cost + (angle / 0.12) ** 2);
  }
  return best;
}

/** Largo en píxeles que debería verse de un dardo con esa dirección. */
function expectedReach(l: readonly Lean[], ux: number, uy: number): number {
  let sum = 0;
  let w = 0;
  for (const v of l) {
    const angle = Math.acos(Math.max(-1, Math.min(1, v.x * ux + v.y * uy)));
    const k = Math.exp(-(v.cost + (angle / 0.12) ** 2) / 2) + 1e-12;
    sum += k * v.reach;
    w += k;
  }
  return w ? sum / w : 0;
}

function median(v: readonly number[]): number {
  const a = [...v].sort((x, y) => x - y);
  return a.length ? a[a.length >> 1] : 0;
}
function seeded(seed: number): () => number {
  let x = (seed * 2654435761) >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}
