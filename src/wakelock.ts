/** Mantiene la pantalla encendida mientras se juega, si el navegador lo permite. */
let wanted = false;
let lock: WakeLockSentinel | null = null;

async function acquire(): Promise<void> {
  if (!wanted || lock || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!wanted) return void l.release();
    lock = l;
    l.addEventListener('release', () => { lock = null; });
  } catch { /* batería baja o permiso denegado */ }
}
document.addEventListener('visibilitychange', () => void acquire());

export function keepAwake(on: boolean): void {
  wanted = on;
  if (on) void acquire();
  else void lock?.release();
}
