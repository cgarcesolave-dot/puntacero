import { describe, expect, it } from 'vitest';
import { ANCHORS, type Pt, R, SECTORS, polar, scoreAt } from '../src/engine/board';
import { label } from '../src/engine/dart';
import { homography, project } from '../src/vision/homography';
import { type Calibration, mapping, rescale, validPoints } from '../src/vision/calibration';

const at = (angle: number, r: number) => label(scoreAt(polar(angle, r)));

describe('zonas de la diana', () => {
  it('los 20 sectores en sus tres anillos', () => SECTORS.forEach((n, i) => {
    for (const off of [-8.9, 0, 8.9]) {
      expect(at(i * 18 + off, 50)).toBe(`${n}`);
      expect(at(i * 18 + off, 103)).toBe(`T${n}`);
      expect(at(i * 18 + off, 130)).toBe(`${n}`);
      expect(at(i * 18 + off, 166)).toBe(`D${n}`);
    }
  }));
  it('radios', () => {
    const cases: [number, string][] = [[0, 'Bull'], [6.3, 'Bull'], [6.4, '25'], [15.8, '25'], [16, '20'], [98.9, '20'],
      [99.1, 'T20'], [106.9, 'T20'], [107.1, '20'], [161.9, '20'], [162.1, 'D20'], [169.9, 'D20'], [170.1, 'Fallo']];
    for (const [r, t] of cases) expect(at(0, r)).toBe(t);
  });
  it('cada unión de calibración separa los números indicados', () => {
    for (const a of ANCHORS) expect([at(a.angle - 1, 50), at(a.angle + 1, 50)]).toEqual([`${a.a}`, `${a.b}`]);
  });
});

describe('homografía y calibración', () => {
  // Cámara de lado: proyección con perspectiva real.
  const H = [2.1, 0.3, 960, -0.15, 2.6, 540, -0.0009, 0.0002, 1];
  const cal: Calibration = { w: 1920, h: 1080, points: ANCHORS.map((a) => project(H, polar(a.angle, R.doubleOut))) };

  it('recupera la proyección y puntúa bien desde la imagen', () => {
    const m = mapping(cal)!;
    m.toImage.forEach((v, i) => expect(v).toBeCloseTo(H[i], 6));
    SECTORS.forEach((n, i) => {
      for (const [r, p] of [[103, 'T'], [166, 'D'], [60, '']] as const) {
        const px = project(H, polar(i * 18 + 5, r));
        expect(label(scoreAt(project(m.toBoard, px)))).toBe(p + n);
      }
    });
  });
  it('rechaza puntos alineados, en desorden o diminutos', () => {
    const P = (...v: number[][]): Pt[] => v.map(([x, y]) => ({ x, y }));
    const ok = (points: Pt[]) => validPoints({ w: 1000, h: 1000, points });
    expect(ok(P([500, 100], [900, 500], [500, 900], [100, 500]))).toBe(true);
    expect(ok(P([500, 100], [100, 500], [500, 900], [900, 500]))).toBe(false);
    expect(ok(P([500, 100], [500, 900], [900, 500], [100, 500]))).toBe(false);
    expect(ok(P([100, 100], [200, 200], [300, 300], [400, 400]))).toBe(false);
    expect(ok(P([500, 490], [510, 500], [500, 510], [490, 500]))).toBe(false);
    expect(ok(P([500, 100], [900, 500], [500, 900]))).toBe(false);
    expect(homography(P([0, 0], [1, 1], [2, 2], [3, 3]), P([0, 0], [1, 0], [1, 1], [0, 1]))).toBeNull();
  });
  it('se adapta a otra resolución pero no a otra orientación', () => {
    expect(rescale(cal, 1280, 720)!.points[0].x).toBeCloseTo(cal.points[0].x * 2 / 3);
    expect(rescale(cal, 1080, 1920)).toBeNull();
  });
});
