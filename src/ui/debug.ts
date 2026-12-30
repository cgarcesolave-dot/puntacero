import { label } from '../engine/dart';
import { samples } from '../samples';
import { mapping } from '../vision/calibration';
import type { DartCam } from '../vision/session';
import { drawBoard } from './overlay';

/** Pantalla de depuración: diferencia de imágenes, eje y punta detectada. */
export function openDebug(cam: () => DartCam | null, onClose: () => void): { tick(): void; close(): void } {
  const root = document.createElement('div');
  root.className = 'debug';
  root.innerHTML = `<div class="bar"><h1>Depuración</h1><button class="quiet" data-dbg="close">Cerrar</button></div>
    <canvas></canvas><p class="read"></p><p class="live"></p>
    <div class="bar"><p class="count"></p><span><button class="quiet" data-dbg="export">Exportar</button><button class="quiet" data-dbg="wipe">Borrar</button></span></div>`;
  document.body.append(root);
  const $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  const canvas = $<HTMLCanvasElement>('canvas');
  let shown: unknown = null;
  let sure = false;

  const count = async () => {
    const n = await samples.count().catch(() => 0);
    $('.count').textContent = n === 1 ? '1 foto corregida' : `${n} fotos corregidas`;
    root.querySelectorAll<HTMLButtonElement>('[data-dbg=export],[data-dbg=wipe]').forEach((b) => { b.disabled = n === 0; });
    sure = false;
    $('[data-dbg=wipe]').textContent = 'Borrar';
  };

  function paint(c: DartCam): void {
    const ch = c.change;
    const det = c.detector;
    if (!ch || !det || !c.calibration) return;
    const { image, debug: d } = ch;
    const g = canvas.getContext('2d')!;
    canvas.width = image.width;
    canvas.height = image.height;
    const tinted = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
    for (let i = 0; i < d.mask.length; i++) if (d.mask[i]) { tinted.data[i * 4] = 255; tinted.data[i * 4 + 1] >>= 1; tinted.data[i * 4 + 2] = 255; }
    g.putImageData(tinted, 0, 0);
    const m = mapping(c.calibration);
    const k = det.roi.scale;
    if (m) { g.globalAlpha = 0.45; drawBoard(g, m.toImage, { k, dx: -det.roi.x * k, dy: -det.roi.y * k }); g.globalAlpha = 1; }
    const h = d.hit;
    if (h) {
      g.beginPath();
      g.moveTo(h.tail.x, h.tail.y); g.lineTo(h.tip.x, h.tip.y);
      g.moveTo(h.tip.x + 12, h.tip.y); g.arc(h.tip.x, h.tip.y, 12, 0, 7);
      g.strokeStyle = '#000'; g.lineWidth = 5; g.stroke();
      g.strokeStyle = '#ffd23d'; g.lineWidth = 2.5; g.stroke();
    }
    $('.read').innerHTML = `<b>${h ? label(h.dart) + (h.doubt ? ' (dudoso)' : '') : d.verdict}</b>
      Área ${Math.round(d.area)} mm². Cámara: ${d.shift.toFixed(1)} mm, parecido ${Math.round(d.match * 100)}%. Análisis ${Math.round(d.ms)} ms.
      ${h ? `Punta en ${h.mm.x.toFixed(0)}, ${h.mm.y.toFixed(0)} mm. Largo visible ${Math.round(h.ratio * 100)}%.` : ''}`;
  }

  root.addEventListener('click', async (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-dbg]')?.dataset.dbg;
    if (act === 'close') onClose();
    if (act === 'wipe') {
      if (sure) { await samples.clear(); await count(); }
      else { sure = true; $('[data-dbg=wipe]').textContent = '¿Seguro?'; }
    }
    if (act === 'export') {
      const file = await samples.zip();
      try {
        if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
      } catch (err) {
        if ((err as DOMException).name === 'AbortError') return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  });
  void count();

  return {
    tick() {
      const c = cam();
      if (!c) return;
      if (c.change !== shown) { shown = c.change; paint(c); void count(); }
      const d = c.detector;
      $('.live').textContent = d ? `Estado: ${d.status}. Movimiento ${(d.motion * 100).toFixed(2)}%. Dardos en la diana: ${d.darts}.` : 'Cámara detenida.';
    },
    close: () => root.remove(),
  };
}
