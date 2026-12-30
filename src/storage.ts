import type { Dart } from './engine/dart';
import type { GameConfig } from './engine/x01';
import type { GameRecord } from './engine/stats';
import type { Calibration } from './vision/calibration';

export interface Setup {
  start: 501 | 301;
  doubleOut: boolean;
  players: { name: string; color: number }[];
  /** Puntaje automático con la cámara, si está calibrada. */
  auto?: boolean;
}
export interface SavedGame { id: string; config: GameConfig; darts: Dart[] }

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('puntacero.v1.' + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem('puntacero.v1.' + key, JSON.stringify(value));
  } catch { /* modo privado o sin espacio: se sigue jugando en memoria */ }
}

export const store = {
  setup: () => read<Setup>('setup', {
    start: 501, doubleOut: true, players: [{ name: '', color: 0 }, { name: '', color: 1 }],
  }),
  saveSetup: (s: Setup) => write('setup', s),
  game: () => read<SavedGame | null>('game', null),
  saveGame: (g: SavedGame | null) => write('game', g),
  calibration: () => read<Calibration | null>('calibration', null),
  saveCalibration: (c: Calibration) => write('calibration', c),
  /** Recorte de la diana al calibrar (JPEG), para saber si la cámara se movió. */
  base: () => read<string | null>('base', null),
  saveBase: (url: string) => write('base', url),
  history: () => read<GameRecord[]>('history', []),
  saveHistory: (h: GameRecord[]) => write('history', h),
};
