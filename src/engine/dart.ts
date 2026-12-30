/** Un dardo: número (0 = fallo, 1-20, 25 = bull) y multiplicador (1, 2, 3; 0 si falló). */
export interface Dart {
  n: number;
  m: 0 | 1 | 2 | 3;
}

export const MISS: Dart = { n: 0, m: 0 };

export const points = (d: Dart): number => d.n * d.m;

/** El bull de 50 cuenta como doble 25. */
export const isDouble = (d: Dart): boolean => d.m === 2;

export function isValidDart(d: Dart): boolean {
  if (d.n === 0) return d.m === 0;
  if (d.n === 25) return d.m === 1 || d.m === 2;
  return Number.isInteger(d.n) && d.n >= 1 && d.n <= 20 && [1, 2, 3].includes(d.m);
}

export function label(d: Dart): string {
  if (d.n === 0) return 'Fallo';
  if (d.n === 25) return d.m === 2 ? 'Bull' : '25';
  return ['', '', 'D', 'T'][d.m] + d.n;
}
