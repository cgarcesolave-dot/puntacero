export type CV = typeof import('@techstark/opencv-js');

let loading: Promise<{ cv: CV }> | null = null;

/** Carga OpenCV.js solo cuando hace falta (pesa unos 10 MB). Ver opencv.ts sobre el envoltorio. */
export function loadCV(): Promise<{ cv: CV }> {
  loading ??= import('./opencv').then(async ({ box }) => {
    const raw = box.cv as unknown as { Mat?: unknown; onRuntimeInitialized?: () => void };
    if (!raw.Mat) await new Promise<void>((ok) => { raw.onRuntimeInitialized = ok; });
    return { cv: raw as unknown as CV };
  }).catch((e) => { loading = null; throw e; });
  return loading;
}
