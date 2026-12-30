import { type GameRecord, totals } from '../engine/stats';
import { dec, esc } from './html';

export function statsView(h: readonly GameRecord[], confirming: boolean): string {
  const day = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<main class="stats">
    <div class="bar"><h1>Estadísticas</h1><button class="quiet" data-act="home">Volver</button></div>
    ${h.length === 0 ? '<p class="empty">Aún no hay partidas terminadas. Al ganar una, aparecerá aquí.</p>' : `
    <ul class="totals">${totals(h).map((t) => `<li>
      <h2>${esc(t.name)}</h2><p class="big">${dec(t.average)}<small>promedio de 3 dardos</small></p>
      <dl><div><dt>Ganadas</dt><dd>${t.wins} de ${t.games}</dd></div><div><dt>Mejor turno</dt><dd>${t.best}</dd></div>
      <div><dt>180</dt><dd>${t.count180}</dd></div><div><dt>Mejor cierre</dt><dd>${t.checkout || '–'}</dd></div></dl></li>`).join('')}</ul>
    <h2>Últimas partidas</h2>
    <ul class="games">${h.slice(-20).reverse().map((g) => `<li><b>${esc(g.players.find((p) => p.won)?.name ?? '')}</b> ganó a ${g.start}
      <small>${esc(day.format(g.date))}${g.players.length > 1 ? `, contra ${esc(g.players.filter((p) => !p.won).map((p) => p.name).join(', '))}` : ''}</small></li>`).join('')}</ul>
    <button class="quiet wipe" data-act="wipe">${confirming ? 'Toca otra vez para borrar todo' : 'Borrar historial'}</button>`}
  </main>`;
}
