const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => MAP[c]);
export const dec = (n: number): string => n.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
