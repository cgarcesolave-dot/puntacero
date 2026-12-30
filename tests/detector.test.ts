import { beforeAll, describe, expect, it } from 'vitest';
import { polar, scoreAt } from '../src/engine/board';
import { label } from '../src/engine/dart';
import { type CV, loadCV } from '../src/vision/cv';
import { Detector, type Event, type Frame } from '../src/vision/detector';
import { pose } from '../src/vision/pose';
import { type Scene, type SimDart, calibrationFor, camera, crop, render } from './support/scene';

const scene: Scene = { w: 1280, h: 720, f: 1000, yaw: 35, pitch: 0, roll: 2, dist: 720 };
const dart = (angle: number, r: number, over: Partial<SimDart> = {}): SimDart =>
  ({ tip: polar(angle, r), side: 3, up: 8, body: [170, 170, 175], flight: [200, 30, 30], ...over });
const A = dart(0, 103);
const B = dart(150, 130, { side: -6, up: 14, flight: [30, 60, 170] });
const C = dart(260, 60, { body: [30, 30, 32], flight: [235, 235, 235] });

let cv: CV;
beforeAll(async () => { ({ cv } = await loadCV()); });

function rig(s = scene) {
  const det = new Detector(cv, calibrationFor(scene));
  const shot = (sc: Scene, darts: SimDart[], seed: number) => crop(render(sc, darts, seed), det.roi, det.size.w, det.size.h);
  const push = (f: Frame, times = 5) => {
    const out: Event[] = [];
    for (let i = 0; i < times; i++) { const e = det.push(f); if (e) out.push(e); }
    return out;
  };
  push(shot(s, [], 1));
  return { det, shot, push, see: (darts: SimDart[], sc = s, seed = 2 + darts.length) => push(shot(sc, darts, seed)) };
}

describe('pose de la cámara', () => {
  it('ubica puntos por delante de la diana y mide el ángulo', () => {
    const p = pose(calibrationFor(scene))!;
    const c = camera(scene);
    for (const [x, y, z] of [[0, 0, 0], [80, -60, 120], [-120, 40, 150]]) {
      const [a, b] = [p.project(x, y, z), c.project(x, y, z)];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1.5);
    }
    expect(p.angle).toBeCloseTo(35, 0);
  });
});

describe('detector', () => {
  it('lee un turno de tres dardos y avisa al retirarlos', () => {
    const { det, see } = rig();
    const thrown: SimDart[] = [];
    for (const d of [A, B, C]) {
      thrown.push(d);
      const [e, ...rest] = see(thrown);
      expect(rest).toHaveLength(0);
      if (e?.type !== 'dart') throw new Error(`se esperaba un dardo: ${det.debug?.verdict}`);
      expect(Math.hypot(e.hit.mm.x - d.tip.x, e.hit.mm.y - d.tip.y)).toBeLessThan(2.5);
      expect(label(e.hit.dart)).toBe(label(scoreAt(d.tip)));
    }
    expect(see([A, C])).toEqual([]); // se retira uno
    expect(see([C])).toEqual([]);
    expect(see([])).toEqual([{ type: 'cleared' }]);
    const [again] = see([B]); // el siguiente jugador
    expect(again?.type).toBe('dart');
    det.dispose();
  });

  it('ignora el ruido y los cambios suaves de luz', () => {
    const { det, shot, push } = rig();
    for (let i = 0; i < 12; i++) expect(push(shot({ ...scene, light: 1 - i * 0.02 }, [], 50 + i), 4)).toEqual([]);
    expect(det.status).toBe('ready');
    det.dispose();
  });

  it('espera mientras una mano tapa la diana y no la anota', () => {
    const { det, shot, push, see } = rig();
    see([A]);
    const f = shot(scene, [A], 9);
    for (let y = 150; y < 560; y++) for (let x = 250; x < 560; x++) f.data.set([196, 150, 122], (y * f.width + x) * 4);
    expect(push(f, 9)).toEqual([]);
    expect(det.status).toBe('blocked');
    expect(see([])).toEqual([{ type: 'cleared' }]);
    det.dispose();
  });

  it('pide recalibrar si la cámara se mueve, y se recupera si vuelve', () => {
    const { det, see } = rig();
    const off = { ...scene, shiftX: 7 };
    for (let i = 0; i < 8; i++) expect(see([], off, 20 + i)).toEqual([]);
    expect(det.status).toBe('moved');
    see([], scene, 60);
    expect(det.status).toBe('ready');
    det.dispose();
  });

  it('nota un movimiento ocurrido desde la calibración', () => {
    const det = new Detector(cv, calibrationFor(scene));
    const shot = (s: Scene) => crop(render(s, [], 3), det.roi, det.size.w, det.size.h);
    det.setBase(shot(scene));
    const f = shot({ ...scene, yaw: 38 });
    for (let i = 0; i < 40; i++) det.push(f);
    expect(det.status).toBe('moved');
    det.dispose();
  });
});
