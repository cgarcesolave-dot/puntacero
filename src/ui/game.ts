import { type Dart, isValidDart, label } from '../engine/dart';
import { type GameConfig, type GameState, average } from '../engine/x01';
import { checkout } from '../engine/checkout';
import { dec, esc } from './html';

export type Mod = 1 | 2 | 3;

const NUMBERS = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];

/** Se monta una sola vez: el teclado no se recrea entre toques y así no pierde ninguno. */
export const gameShell = `<main class="game">
  <section class="panel" id="panel"></section>
  <ol class="rivals" id="rivals"></ol>
  <section class="eye" id="eye" aria-label="Cámara" hidden><canvas></canvas><p role="status"></p>
    <button class="main" hidden></button><button class="quiet" data-act="debug">Depurar</button></section>
  <section class="pad" id="pad" aria-label="Teclado">
    ${NUMBERS.slice(0, 20).map((n) => `<button data-act="dart" data-n="${n}"></button>`).join('')}
    <button class="mod dbl" data-act="mod" data-v="2">Doble</button>
    <button class="mod tpl" data-act="mod" data-v="3">Triple</button>
    <button data-act="dart" data-n="25"></button>
    <button class="util" data-act="dart" data-n="0">Fallo</button>
    <button class="util" data-act="undo">Deshacer</button>
  </section>
</main>`;

export interface GameView {
  mod: Mod;
  canUndo: boolean;
  /** El turno terminó pero los dardos siguen en la diana: se muestra hasta retirarlos. */
  held: boolean;
  /** Dardo del turno que se está corrigiendo. */
  fix: number | null;
  /** Lecturas dudosas de la cámara, por posición en el turno. */
  doubts: boolean[];
}

export function updateGame(c: GameConfig, s: GameState, { mod, canUndo, held, fix, doubts }: GameView): void {
  const who = held && s.last ? s.last.player : s.current;
  const visit = held && s.last ? s.last : s.visit;
  const p = s.players[who];
  const me = c.players[who];
  const thrown = visit.darts;
  const route = held || fix !== null ? null : checkout(p.remaining, 3 - thrown.length, c.doubleOut);

  const last = !held && s.last && thrown.length === 0 ? s.last : null;
  const lastName = last ? esc(c.players[last.player].name) : '';
  const note = fix !== null ? `<b>Corrige ${label(thrown[fix])}:</b> toca el valor real`
    : held ? visit.bust ? `<b>Bust.</b> Vuelve a ${visit.from}` : `Anotó <b>${visit.score}</b>`
    : last
    ? last.bust ? `<b>Bust.</b> ${lastName} vuelve a ${last.from}` : `${lastName} anotó <b>${last.score}</b>`
    : thrown.length ? `Turno: <b>${s.visit.score}</b>` : 'Primer dardo';

  const panel = document.getElementById('panel')!;
  panel.dataset.color = String(me.color);
  panel.innerHTML = `
    <div class="bar"><h1>${esc(me.name)}</h1><button class="quiet" data-act="home">Menú</button></div>
    <div class="score"><strong aria-label="Restan ${p.remaining}">${p.remaining}</strong></div>
    <div class="visit">
      <div class="slots">${[0, 1, 2].map((i) => `<button data-act="fix" data-i="${i}" class="${thrown[i] ? 'in' : ''}" aria-pressed="${fix === i}" ${thrown[i] ? '' : 'disabled'}
        aria-label="${thrown[i] ? `Corregir ${label(thrown[i])}` : `Dardo ${i + 1}`}">${thrown[i] ? label(thrown[i]) : ''}${doubts[i] ? '?' : ''}</button>`).join('')}</div>
      <p class="avg"><b>${dec(average(s, who))}</b> promedio</p>
    </div>
    <div class="foot">
      <p class="note ${last?.bust || (held && visit.bust) || fix !== null ? 'bust' : ''}" role="status">${note}</p>
      ${route ? `<div class="route"><span>Cierre</span>${route.map((d, i) => `<button data-act="route" data-n="${d.n}" data-m="${d.m}"
        ${i ? 'disabled' : ''} aria-label="${i ? '' : 'Anotar '}${label(d)}">${label(d)}</button>`).join('')}</div>` : ''}
    </div>`;

  const rivals = document.getElementById('rivals')!;
  const order = c.players.map((_, k) => (who + k) % c.players.length).slice(1);
  rivals.hidden = order.length === 0;
  rivals.innerHTML = order.map((i) => `<li data-color="${c.players[i].color}">
    <span>${esc(c.players[i].name)}</span><b>${s.players[i].remaining}</b><small>${dec(average(s, i))}</small></li>`).join('');

  const pad = document.getElementById('pad')!;
  pad.dataset.mod = String(mod);
  pad.querySelectorAll<HTMLButtonElement>('[data-act=dart]').forEach((b) => {
    const n = Number(b.dataset.n);
    if (n === 0) return;
    const d: Dart = { n, m: mod };
    b.disabled = !isValidDart(d);
    b.textContent = b.disabled ? '25' : label(d);
  });
  pad.querySelectorAll<HTMLButtonElement>('[data-act=mod]').forEach((b) =>
    b.setAttribute('aria-pressed', String(Number(b.dataset.v) === mod)));
  pad.querySelector<HTMLButtonElement>('[data-act=undo]')!.disabled = !canUndo;
}

export function winView(c: GameConfig, s: GameState): string {
  const w = s.winner!;
  const p = s.players[w];
  const rank = c.players.map((_, i) => i).sort((a, b) => s.players[a].remaining - s.players[b].remaining);
  return `<main class="win" data-color="${c.players[w].color}">
    <div class="bar"><h1>Ganó ${esc(c.players[w].name)}</h1></div>
    <div class="score"><strong>${dec(average(s, w))}</strong><p>promedio de 3 dardos</p></div>
    <p class="how">Cerró ${p.checkout} con ${label(s.visit.darts.at(-1)!)} en ${p.darts} dardos${p.count180 ? `, con ${p.count180} ${p.count180 === 1 ? 'turno' : 'turnos'} de 180` : ''}.</p>
    ${rank.length > 1 ? `<table><thead><tr><th>Jugador</th><th>Resta</th><th>Promedio</th><th>Mejor turno</th></tr></thead><tbody>
      ${rank.map((i) => `<tr><td>${esc(c.players[i].name)}</td><td>${s.players[i].remaining}</td><td>${dec(average(s, i))}</td><td>${s.players[i].best}</td></tr>`).join('')}
    </tbody></table>` : ''}
    <div class="acts"><button class="go" data-act="rematch">Revancha</button>
      <button class="quiet" data-act="undo">Deshacer último dardo</button>
      <button class="quiet" data-act="home">Menú</button></div>
  </main>`;
}
