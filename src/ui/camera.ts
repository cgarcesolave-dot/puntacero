import { ANCHORS, type Pt, scoreAt } from '../engine/board';
import { label, points as value } from '../engine/dart';
import { store } from '../storage';
import { type Calibration, mapping, rescale } from '../vision/calibration';
import { boardRoi, pose, roiSize } from '../vision/pose';
import { cameraError, closeCamera, openCamera } from '../vision/camera';
import { project } from '../vision/homography';
import { anchorHint, drawBoard, drawHandle, drawLoupe, fit, toImage, toScreen } from './overlay';

type Mode = 'opening' | 'error' | 'live' | 'mark';

/** Monta la pantalla de cámara y devuelve la función que la cierra. */
export function mountCamera(root: HTMLElement, onExit: () => void): () => void {
  root.innerHTML = `<main class="cam">
    <div class="stage"><video playsinline muted autoplay></video><canvas class="still" hidden></canvas><canvas class="over"></canvas></div>
    <section class="tray"></section></main>`;
  const $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  const stage = $<HTMLElement>('.stage');
  const video = $<HTMLVideoElement>('video');
  const still = $<HTMLCanvasElement>('.still');
  const over = $<HTMLCanvasElement>('.over');
  const tray = $<HTMLElement>('.tray');
  const g = over.getContext('2d')!;

  let mode: Mode = 'opening';
  let error = '';
  let stream: MediaStream | null = null;
  let closed = false;
  let marks: Pt[] = [];
  let drag: { i: number; ox: number; oy: number } | null = null;
  let probe: Pt | null = null;

  const size = () => mode === 'mark' ? { w: still.width, h: still.height } : { w: video.videoWidth, h: video.videoHeight };
  const view = () => { const s = size(); return fit(s.w, s.h, stage.clientWidth, stage.clientHeight); };
  /** Calibración vigente para la imagen actual. */
  const current = (): Calibration | null => {
    const s = size();
    if (!s.w) return null;
    if (mode === 'mark') return { ...s, points: marks };
    const saved = store.calibration();
    return saved && rescale(saved, s.w, s.h);
  };

  function draw(): void {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const dpr = devicePixelRatio || 1;
    over.width = Math.round(W * dpr);
    over.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if ((mode !== 'live' && mode !== 'mark') || !size().w) return;
    const f = view();
    const cal = current();
    const map = cal && mapping(cal);
    if (map) drawBoard(g, map.toImage, f);
    if (mode === 'mark') {
      marks.forEach((p, i) => drawHandle(g, toScreen(f, p), drag?.i === i));
      if (drag) drawLoupe(g, still, marks[drag.i], toScreen(f, marks[drag.i]), f, W, H);
    } else if (probe && map) drawHandle(g, toScreen(f, probe), false);
  }

  function panel(): void {
    const btn = (act: string, text: string, cls = 'quiet', off = false) =>
      `<button class="${cls}" data-cam="${act}" ${off ? 'disabled' : ''}>${text}</button>`;
    const exit = btn('exit', 'Menú');
    if (mode === 'opening') tray.innerHTML = `<p role="status">Abriendo la cámara…</p><div class="row">${exit}</div>`;
    else if (mode === 'error') tray.innerHTML = `<p role="alert">${error}</p>${btn('retry', 'Volver a intentar', 'go')}<div class="row">${exit}</div>`;
    else if (mode === 'mark') {
      const n = marks.length;
      const ok = mapping({ ...size(), points: marks }) !== null;
      const a = ANCHORS[Math.min(n, 3)];
      tray.innerHTML = n < 4
        ? `<div class="step">${anchorHint(n)}<p role="status"><b>Punto ${n + 1} de 4: ${a.a} | ${a.b}</b>
            La unión de ${a.a} y ${a.b}, ${a.where}, en el borde exterior del anillo de dobles. Arrastra para afinar.</p></div>`
        : `<p role="status">${ok ? '<b>Revisa las líneas.</b> Deben caer sobre los alambres y los números deben coincidir. Arrastra un punto para afinar.' + angleNote({ ...size(), points: marks })
          : '<b>Los puntos no cuadran.</b> Deben ir en orden: arriba, derecha, abajo e izquierda. Borra y vuelve a marcar.'}</p>`;
      tray.innerHTML += `${n === 4 ? btn('save', 'Guardar calibración', 'go', !ok) : ''}
        <div class="row">${btn('back', 'Borrar último punto', 'quiet', n === 0)}${btn('cancel', 'Cancelar')}</div>`;
    } else {
      const cal = current();
      const map = cal && mapping(cal);
      const hit = probe && map ? scoreAt(project(map.toBoard, probe)) : null;
      const text = hit ? `<b class="hit">${label(hit)}</b> ${value(hit)} puntos`
        : map ? '<b>Cámara calibrada.</b> Toca cualquier zona de la diana para comprobar el puntaje.' + angleNote(cal!)
        : store.calibration() ? '<b>Hay que recalibrar.</b> La imagen cambió de orientación desde la última vez.'
        : '<b>Encuadra la diana completa y sin dardos</b> y deja el teléfono fijo, un poco a un lado y a la altura de la diana.';
      tray.innerHTML = `<p role="status">${text}</p>${btn('freeze', map ? 'Recalibrar' : 'Calibrar', map ? 'alt' : 'go')}<div class="row">${exit}</div>`;
    }
  }
  /** De frente, las plumas tapan la punta y el puntaje automático falla. */
  const angleNote = (c: Calibration): string => {
    const a = pose(c)?.angle ?? 90;
    if (a < 15) return ` <strong>La cámara está casi de frente (${Math.round(a)}°).</strong> Muévela más a un lado, entre 20° y 50°, para que se vean las puntas.`;
    if (a > 60) return ` <strong>La cámara está muy de lado (${Math.round(a)}°).</strong> Acércala al frente, entre 20° y 50°.`;
    return '';
  };
  function saveBase(c: Calibration): void {
    const roi = boardRoi(c, pose(c)!);
    const s = roiSize(roi);
    const cv = document.createElement('canvas');
    cv.width = s.w;
    cv.height = s.h;
    cv.getContext('2d')!.drawImage(still, roi.x, roi.y, roi.w, roi.h, 0, 0, s.w, s.h);
    store.saveBase(cv.toDataURL('image/jpeg', 0.8));
  }
  const refresh = () => { still.hidden = mode !== 'mark'; panel(); draw(); };

  async function start(): Promise<void> {
    closeCamera(stream);
    stream = null;
    mode = 'opening';
    refresh();
    try {
      const s = await openCamera(video);
      if (closed) return closeCamera(s);
      stream = s;
      mode = 'live';
    } catch (e) {
      if (closed) return;
      mode = 'error';
      error = cameraError(e);
    }
    refresh();
  }

  const acts: Record<string, () => void> = {
    exit: onExit,
    retry: () => void start(),
    freeze: () => {
      if (!video.videoWidth) return;
      still.width = video.videoWidth;
      still.height = video.videoHeight;
      still.getContext('2d')!.drawImage(video, 0, 0);
      marks = [];
      probe = null;
      mode = 'mark';
      refresh();
    },
    back: () => { marks.pop(); refresh(); },
    cancel: () => { mode = 'live'; refresh(); },
    save: () => {
      const c = { w: still.width, h: still.height, points: marks };
      store.saveCalibration(c);
      saveBase(c);
      mode = 'live';
      refresh();
    },
  };
  tray.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cam]');
    if (b) acts[b.dataset.cam!]();
  });

  const local = (e: PointerEvent): Pt => {
    const r = over.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const clamp = (p: Pt): Pt => {
    const s = size();
    return { x: Math.min(s.w, Math.max(0, p.x)), y: Math.min(s.h, Math.max(0, p.y)) };
  };
  over.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    const s = local(e);
    if (mode === 'live') {
      probe = clamp(toImage(view(), s));
      refresh();
    }
    if (mode !== 'mark') return;
    const f = view();
    let best = -1;
    let dist = 40;
    marks.forEach((m, i) => {
      const q = toScreen(f, m);
      const d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d < dist) { dist = d; best = i; }
    });
    if (best < 0) {
      if (marks.length === 4) return;
      best = marks.push(clamp(toImage(f, s))) - 1;
    }
    // Se arrastra en relativo: el punto no salta hacia el dedo.
    const q = toScreen(f, marks[best]);
    drag = { i: best, ox: q.x - s.x, oy: q.y - s.y };
    over.setPointerCapture(e.pointerId);
    draw();
  });
  over.addEventListener('pointermove', (e) => {
    if (!drag || !e.isPrimary) return;
    const s = local(e);
    marks[drag.i] = clamp(toImage(view(), { x: s.x + drag.ox, y: s.y + drag.oy }));
    draw();
  });
  const end = (e: PointerEvent) => { if (drag && e.isPrimary) { drag = null; refresh(); } };
  over.addEventListener('pointerup', end);
  over.addEventListener('pointercancel', end);

  // El video cambia de tamaño al girar el teléfono.
  video.addEventListener('resize', () => { probe = null; if (mode === 'live') refresh(); });
  const ro = new ResizeObserver(draw);
  ro.observe(stage);
  // Al volver de otra app, iOS puede haber cortado la cámara.
  const wake = () => {
    if (document.visibilityState !== 'visible' || mode !== 'live') return;
    if (stream?.getVideoTracks()[0]?.readyState !== 'live') void start();
    else void video.play().catch(() => {});
  };
  document.addEventListener('visibilitychange', wake);
  void start();

  return () => {
    closed = true;
    closeCamera(stream);
    ro.disconnect();
    document.removeEventListener('visibilitychange', wake);
    root.innerHTML = '';
  };
}
