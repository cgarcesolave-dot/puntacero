import { expect, it } from 'vitest';
import { polar, scoreAt } from '../src/engine/board';
import { label } from '../src/engine/dart';
import { loadCV } from '../src/vision/cv';
import { Detector, type Event } from '../src/vision/detector';
import { type Scene, type SimDart, calibrationFor, crop, render, rng } from './support/scene';

const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]?.toFixed(1);
it('precisión simulada', { timeout: 120000 }, async () => {
  const { cv } = await loadCV();
  for (const [yaw, pitch, W, H] of [[35, 0, 1280, 720], [-30, 5, 1280, 720], [20, -5, 1280, 720], [50, 0, 1280, 720], [-35, 0, 720, 1280], [8, 0, 1280, 720]].filter((_, i) => !process.env.SC || i === Number(process.env.SC))) {
    const land = W > H;
    const sc: Scene = { w: W, h: H, f: land ? 1000 : 1000, yaw, pitch, roll: 2, dist: land ? 720 : 760 };
    const r = rng(Math.abs(yaw) + 3);
    const errs: number[] = []; const vec: number[][] = []; let ok = 0, n = 0, un = 0, dis = 0, flagged = 0, clr = 0; const ms: number[] = []; const al: number[][] = []; const rat: number[] = []; const bad: string[] = [];
    const cal = calibrationFor(sc, () => (r() - 0.5) * 1.5);
    const det = new Detector(cv, cal);
    const see = (f: ReturnType<typeof render>) => { const g = crop(f, det.roi, det.size.w, det.size.h); let e: Event | null = null; for (let i = 0; i < 5; i++) e = det.push(g) ?? e; return e; };
    see(render(sc, [], 1));
    for (let turn = 0; turn < 12; turn++) {
      const darts: SimDart[] = [];
      for (let k = 0; k < 3; k++) {
        const tip = polar(r() * 360, Math.sqrt(r()) * 168);
        const pal: [number, number, number][] = [[30, 30, 32], [170, 170, 175], [150, 120, 60], [200, 30, 30], [30, 60, 170], [235, 235, 235]];
        darts.push({ tip, side: (r() - 0.5) * 24, up: r() * 22 - 4, body: pal[Math.floor(r() * 3)], flight: pal[Math.floor(r() * 6)] });
        const e = see(render({ ...sc, light: 0.95 + r() * 0.1 }, darts, 10 + n)); n++;
        ms.push(det.debug!.ms);
        if (e?.type !== 'dart') { un++; bad.push(`${e?.type ?? det.debug!.verdict}`); continue; }
        const err = Math.hypot(e.hit.mm.x - tip.x, e.hit.mm.y - tip.y); errs.push(err); if (process.env.DUMP && err > 4) { const g = crop(render(sc, darts, 5), det.roi, det.size.w, det.size.h); const o = Buffer.from(g.data); det.debug!.mask.forEach((v, i) => { if (v) o[i * 4 + 1] = 255; }); const fs = await import('node:fs'); fs.writeFileSync(`${process.env.DUMP}/f${n}.json`, JSON.stringify({ w: g.width, h: g.height, tip: e.hit.tip, tail: e.hit.tail, t: [label(scoreAt(tip)), label(e.hit.dart)], real: det.at(tip.x, tip.y, 0) })); fs.writeFileSync(`${process.env.DUMP}/f${n}.rgba`, o); } vec.push([e.hit.mm.x - tip.x, e.hit.mm.y - tip.y]);
        const good = label(e.hit.dart) === label(scoreAt(tip)); { const T = det.at(tip.x, tip.y, 0); const h = e.hit; const L = Math.hypot(h.tip.x - h.tail.x, h.tip.y - h.tail.y); const ux = (h.tip.x - h.tail.x) / L, uy = (h.tip.y - h.tail.y) / L; if (err < 6) al.push([(h.tip.x - T.x) * ux + (h.tip.y - T.y) * uy, (h.tip.x - T.x) * uy - (h.tip.y - T.y) * ux]); rat.push(h.ratio); } if (e.hit.doubt) dis++; if (!good && e.hit.doubt) flagged++;
        if (label(e.hit.dart) === label(scoreAt(tip))) ok++; else bad.push(`${label(scoreAt(tip))}->${label(e.hit.dart)} ${err.toFixed(1)}${e.hit.doubt ? '?' : ''}`);
      }
      if (see(render(sc, [], 99 + turn))?.type === 'cleared') clr++; else bad.push('NOCLR ' + det.debug!.verdict);
    }
    errs.sort((a, b) => a - b); const m = (i: number) => (vec.reduce((a, v) => a + v[i], 0) / vec.length).toFixed(1);
    process.stderr.write(`yaw ${yaw} ${W}x${H} px/mm ${(det as any).s.toFixed(2)} ok ${ok}/${n} sin ${un} clr ${clr}/12 med ${errs[errs.length >> 1]?.toFixed(2)} p90 ${errs[Math.floor(errs.length * .9)]?.toFixed(2)} max ${errs.at(-1)?.toFixed(1)} bias ${m(0)},${m(1)} dudas ${dis} (acertadas ${flagged}) eje ${med(al.map((a) => a[0]))}px lado ${med(al.map((a) => a[1]))}px ratio ${[...rat].sort((a, b) => a - b).filter((_, i) => i % 5 === 0).map((v) => v.toFixed(2)).join(',')} ms ${Math.max(...ms).toFixed(0)}\n  ${bad.join(' · ')}\n`);
    det.dispose();
  }
  expect(1).toBe(1);
});
