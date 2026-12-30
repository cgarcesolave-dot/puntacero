import { store } from '../storage';
import { type Calibration, rescale } from './calibration';
import { cameraError, closeCamera, openCamera } from './camera';
import { loadCV } from './cv';
import { type Debug, Detector, type Event, type Status } from './detector';

export type Phase = 'loading' | 'error' | 'rotated' | 'running';

/** Una captura con cambios: lo que muestra el modo depuración. */
export interface Change { image: ImageData; debug: Debug }

const TICK_MS = 120;

/** Cámara + detector mientras dura la partida. Tras crearla hay que llamar a start(). */
export class DartCam {
  phase: Phase = 'loading';
  error = '';
  detector: Detector | null = null;
  calibration: Calibration | null = null;
  change: Change | null = null;
  /** Último recorte de la cámara. */
  readonly canvas = document.createElement('canvas');

  private readonly g = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private readonly video = document.createElement('video');
  private stream: MediaStream | null = null;
  private timer = 0;
  private closed = false;
  private seen: Debug | null = null;
  private status: Status | null = null;
  /** Identifica cada arranque: uno nuevo invalida los anteriores. */
  private run = 0;

  constructor(private readonly onEvent: (e: Event) => void, private readonly onChange: () => void, private readonly onTick: () => void) {
    Object.assign(this.video, { playsInline: true, muted: true, className: 'eye-video' });
    this.video.setAttribute('playsinline', '');
    // iOS solo entrega imágenes si el video está en la página.
    document.body.append(this.video);
    this.video.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisible);
  }

  async start(): Promise<void> {
    const run = ++this.run;
    this.halt();
    this.set('loading');
    try {
      const [{ cv }, stream] = await Promise.all([loadCV(), openCamera(this.video)]);
      if (this.closed || run !== this.run) return closeCamera(stream);
      this.stream = stream;
      await this.setup(cv, run);
    } catch (e) {
      if (this.closed || run !== this.run) return;
      this.error = e instanceof DOMException ? cameraError(e) : 'No se pudo cargar la visión. Revisa la conexión y vuelve a intentar.';
      this.set('error');
    }
  }

  private async setup(cv: Awaited<ReturnType<typeof loadCV>>['cv'], run: number): Promise<void> {
    const saved = store.calibration();
    const cal = saved && rescale(saved, this.video.videoWidth, this.video.videoHeight);
    if (!cal) return this.set('rotated');
    const det = new Detector(cv, cal);
    this.canvas.width = det.size.w;
    this.canvas.height = det.size.h;
    const url = store.base();
    if (url) {
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
        this.g.drawImage(img, 0, 0, det.size.w, det.size.h);
        det.setBase(this.g.getImageData(0, 0, det.size.w, det.size.h));
      } catch { /* sin foto base: se usa la primera imagen estable */ }
    }
    if (this.closed || run !== this.run) return det.dispose();
    this.detector = det;
    this.calibration = cal;
    this.set('running');
    this.tick();
  }

  private tick = (): void => {
    const det = this.detector;
    if (this.closed || !det) return;
    const t0 = performance.now();
    if (this.video.readyState >= 2 && document.visibilityState === 'visible') {
      const r = det.roi;
      const { w, h } = det.size;
      this.g.drawImage(this.video, r.x, r.y, r.w, r.h, 0, 0, w, h);
      const image = this.g.getImageData(0, 0, w, h);
      const e = det.push(image);
      if (det.debug && det.debug !== this.seen) {
        this.seen = det.debug;
        if (det.debug.verdict !== 'sin cambios') this.change = { image, debug: det.debug };
      }
      if (e) this.onEvent(e);
      if (this.closed || this.detector !== det) return;
      if (det.status !== this.status) { this.status = det.status; this.onChange(); }
      this.onTick();
    }
    this.timer = window.setTimeout(this.tick, Math.max(30, TICK_MS - (performance.now() - t0)));
  };

  private set(p: Phase): void {
    this.phase = p;
    this.onChange();
  }
  private halt(): void {
    clearTimeout(this.timer);
    this.detector?.dispose();
    this.detector = null;
    this.status = null;
    closeCamera(this.stream);
    this.stream = null;
  }
  /** Al girar el teléfono cambia la imagen: hay que comprobar si la calibración sirve. */
  private onResize = (): void => {
    const c = this.calibration;
    const rotated = c && (c.w !== this.video.videoWidth || c.h !== this.video.videoHeight);
    if ((this.phase === 'running' && rotated) || (this.phase === 'rotated' && this.video.videoWidth)) void this.start();
  };
  private onVisible = (): void => {
    if (document.visibilityState !== 'visible' || this.phase !== 'running') return;
    if (this.stream?.getVideoTracks()[0]?.readyState !== 'live') void this.start();
    else void this.video.play().catch(() => {});
  };

  /** Foto actual en JPEG. */
  snapshot(): Promise<ArrayBuffer | null> {
    return new Promise((ok) => this.canvas.toBlob((b) => (b ? b.arrayBuffer().then(ok, () => ok(null)) : ok(null)), 'image/jpeg', 0.9));
  }

  close(): void {
    this.closed = true;
    this.halt();
    document.removeEventListener('visibilitychange', this.onVisible);
    this.video.remove();
  }
}
