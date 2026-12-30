import type { DartCam } from '../vision/session';

/** Franja de la cámara dentro de la partida. */
export function updateEye(cam: DartCam | null, held: boolean, notice: string): void {
  const el = document.getElementById('eye');
  if (!el) return;
  el.hidden = !cam;
  if (!cam) return;
  const [text, act, name] = message(cam, held, notice);
  el.dataset.tone = act === 'recal' || act === 'retry' ? 'bad' : held ? 'wait' : cam.detector?.status === 'ready' ? 'ok' : '';
  el.querySelector('p')!.textContent = text;
  const b = el.querySelector<HTMLButtonElement>('.main')!;
  b.hidden = !act;
  b.dataset.act = act;
  b.textContent = name;
}

function message(cam: DartCam, held: boolean, notice: string): [string, string, string] {
  if (cam.phase === 'loading') return ['Preparando la cámara. La primera vez descarga 10 MB.', '', ''];
  if (cam.phase === 'error') return [cam.error, 'retry', 'Reintentar'];
  if (cam.phase === 'rotated') return ['El teléfono está girado respecto a la calibración.', 'recal', 'Recalibrar'];
  const s = cam.detector?.status;
  if (s === 'moved') return ['La cámara se movió o no se ve la diana.', 'recal', 'Recalibrar'];
  if (held) return ['Retira los dardos.', 'next', 'Siguiente'];
  if (notice) return [notice, '', ''];
  if (s === 'starting') return ['Deja la diana vacía un momento.', '', ''];
  if (s === 'blocked') return ['Algo tapa la diana.', '', ''];
  if (s === 'moving') return ['Movimiento…', '', ''];
  return ['Listo, lanza.', '', ''];
}

export function drawThumb(cam: DartCam): void {
  const c = document.querySelector<HTMLCanvasElement>('#eye canvas');
  if (!c || !cam.canvas.width) return;
  const h = 112;
  const w = Math.round((h * cam.canvas.width) / cam.canvas.height);
  if (c.width !== w) { c.width = w; c.height = h; }
  c.getContext('2d')!.drawImage(cam.canvas, 0, 0, w, h);
}
