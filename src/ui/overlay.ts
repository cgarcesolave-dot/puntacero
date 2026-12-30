import { ANCHORS, type Pt, R, SECTORS, polar } from '../engine/board';
import { type Mat3, project } from '../vision/homography';

/** Encaje de la imagen dentro del escenario (como object-fit: contain). */
export interface Fit { k: number; dx: number; dy: number }

export function fit(w: number, h: number, W: number, H: number): Fit {
  const k = Math.min(W / w, H / h);
  return { k, dx: (W - w * k) / 2, dy: (H - h * k) / 2 };
}
export const toScreen = (f: Fit, p: Pt): Pt => ({ x: p.x * f.k + f.dx, y: p.y * f.k + f.dy });
export const toImage = (f: Fit, p: Pt): Pt => ({ x: (p.x - f.dx) / f.k, y: (p.y - f.dy) / f.k });

/** Dibuja la diana virtual; `at` lleva milímetros a coordenadas del lienzo. */
export function drawBoard(g: CanvasRenderingContext2D, h: Mat3, f: Fit): void {
  const at = (p: Pt) => toScreen(f, project(h, p));
  g.beginPath();
  for (const r of Object.values(R)) {
    for (let a = 0; a <= 360; a += 4) {
      const p = at(polar(a, r));
      if (a) g.lineTo(p.x, p.y);
      else g.moveTo(p.x, p.y);
    }
  }
  for (let i = 0; i < 20; i++) {
    const p = at(polar(i * 18 - 9, R.outerBull));
    const q = at(polar(i * 18 - 9, R.doubleOut));
    g.moveTo(p.x, p.y);
    g.lineTo(q.x, q.y);
  }
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,0,0,.55)';
  g.lineWidth = 3.5;
  g.stroke();
  g.strokeStyle = '#4dfff0';
  g.lineWidth = 1.5;
  g.stroke();

  const c = at({ x: 0, y: 0 });
  const e = at(polar(0, R.doubleOut));
  const size = Math.max(12, Math.min(26, Math.hypot(e.x - c.x, e.y - c.y) * 0.13));
  g.font = `800 ${size}px 'Sofia Sans Extra Condensed Variable', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 4;
  SECTORS.forEach((n, i) => {
    const p = at(polar(i * 18, 190));
    g.strokeStyle = '#000';
    g.strokeText(String(n), p.x, p.y);
    g.fillStyle = '#4dfff0';
    g.fillText(String(n), p.x, p.y);
  });
}

export function drawHandle(g: CanvasRenderingContext2D, p: Pt, active: boolean): void {
  g.beginPath();
  g.arc(p.x, p.y, active ? 20 : 13, 0, Math.PI * 2);
  g.moveTo(p.x - 5, p.y); g.lineTo(p.x + 5, p.y);
  g.moveTo(p.x, p.y - 5); g.lineTo(p.x, p.y + 5);
  g.strokeStyle = '#000'; g.lineWidth = 5; g.stroke();
  g.strokeStyle = '#ffd23d'; g.lineWidth = 2; g.stroke();
}

/** Lupa: el dedo tapa la unión, así que se muestra ampliada a un lado. */
export function drawLoupe(g: CanvasRenderingContext2D, src: CanvasImageSource, p: Pt, s: Pt, f: Fit, W: number, H: number): void {
  const rad = Math.min(72, H / 4);
  const zoom = Math.max(3 * f.k, 1.5);
  const x = Math.min(W - rad - 6, Math.max(rad + 6, s.x));
  let y = s.y - rad - 56;
  let cx = x;
  if (y < rad + 6) {
    y = rad + 6;
    cx = s.x > W / 2 ? Math.max(rad + 6, s.x - rad - 60) : Math.min(W - rad - 6, s.x + rad + 60);
  }
  const half = rad / zoom;
  g.save();
  g.beginPath();
  g.arc(cx, y, rad, 0, Math.PI * 2);
  g.fillStyle = '#000';
  g.fill();
  g.clip();
  g.drawImage(src, p.x - half, p.y - half, half * 2, half * 2, cx - rad, y - rad, rad * 2, rad * 2);
  g.beginPath();
  g.moveTo(cx - rad, y); g.lineTo(cx - 5, y); g.moveTo(cx + 5, y); g.lineTo(cx + rad, y);
  g.moveTo(cx, y - rad); g.lineTo(cx, y - 5); g.moveTo(cx, y + 5); g.lineTo(cx, y + rad);
  g.strokeStyle = '#ffd23d';
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();
  g.beginPath();
  g.arc(cx, y, rad, 0, Math.PI * 2);
  g.strokeStyle = '#ffd23d';
  g.lineWidth = 3;
  g.stroke();
}

/** Mini diana que señala cuál unión toca ahora. */
export function anchorHint(i: number): string {
  const { angle, a, b } = ANCHORS[i];
  const dot = polar(angle, 34);
  const text = (n: number, ang: number) => {
    const p = polar(ang, 43);
    return `<text x="${p.x}" y="${p.y}">${n}</text>`;
  };
  const wires = SECTORS.map((_, k) => {
    const p = polar(k * 18 - 9, 4);
    const q = polar(k * 18 - 9, 34);
    return `M${p.x} ${p.y}L${q.x} ${q.y}`;
  }).join('');
  return `<svg class="hint" viewBox="-52 -52 104 104" aria-hidden="true"><circle r="34"/><circle r="30"/><circle r="4"/>
    <path d="${wires}"/>${text(a, angle - 9)}${text(b, angle + 9)}<circle class="dot" cx="${dot.x}" cy="${dot.y}" r="6"/></svg>`;
}
