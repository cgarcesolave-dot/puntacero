import type { SavedGame, Setup } from '../storage';
import { esc } from './html';

export function setupView(s: Setup, saved: SavedGame | null, calibrated: boolean): string {
  const n = s.players.length;
  return `<main class="setup">
    <header class="hero">
      <div class="bar"><h1>Puntacero</h1><button class="quiet" data-act="stats">Estadísticas</button></div>
      <div class="modes" role="group" aria-label="Puntaje inicial">
        ${[501, 301].map((v) => `<button id="mode-${v}" data-act="mode" data-v="${v}" aria-pressed="${s.start === v}">${v}</button>`).join('')}
      </div>
    </header>
    <section class="form">
      ${saved ? `<button class="resume" data-act="resume"><b>Continuar partida</b><span>${esc(saved.config.players.map((p) => p.name).join(', '))}</span></button>` : ''}
      <label class="switch" for="dbl"><span><b>Doble salida</b><small>Hay que cerrar con doble o bull</small></span>
        <input id="dbl" type="checkbox" role="switch" ${s.doubleOut ? 'checked' : ''}></label>
      <h2>Jugadores</h2>
      <ul class="players">
        ${s.players.map((p, i) => `<li data-color="${p.color}">
          <i class="flight" aria-hidden="true"></i>
          <input id="name-${i}" data-i="${i}" value="${esc(p.name)}" placeholder="Jugador ${i + 1}" maxlength="14"
            aria-label="Nombre del jugador ${i + 1}" autocomplete="off" autocapitalize="words" enterkeyhint="done">
          ${n > 1 ? `<button class="quiet" data-act="remove" data-i="${i}" aria-label="Quitar jugador ${i + 1}">Quitar</button>` : ''}
        </li>`).join('')}
      </ul>
      ${n < 4 ? '<button class="add" data-act="add">Agregar jugador</button>' : ''}
      ${calibrated ? `<label class="switch" for="auto"><span><b>Puntaje automático</b><small>La cámara anota los dardos</small></span>
        <input id="auto" type="checkbox" role="switch" ${s.auto !== false ? 'checked' : ''}></label>` : ''}
      <button class="camrow" data-act="camera"><b>Cámara</b><span>${calibrated ? 'Calibrada' : 'Sin calibrar'}</span></button>
      <button class="go" data-act="start">Empezar</button>
    </section>
  </main>`;
}
