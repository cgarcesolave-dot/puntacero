import '@fontsource-variable/sofia-sans-condensed/wght.css';
import '@fontsource-variable/sofia-sans-extra-condensed/wght.css';
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import type { Dart } from './engine/dart';
import { replay } from './engine/x01';
import { cleanNames, toRecord } from './engine/stats';
import { type SavedGame, store } from './storage';
import { setupView } from './ui/setup';
import { statsView } from './ui/stats';
import { type Mod, gameShell, updateGame, winView } from './ui/game';
import { mountCamera } from './ui/camera';
import { keepAwake } from './wakelock';

const app = document.getElementById('app')!;
const setup = store.setup();
let game: SavedGame | null = store.game();
let history = store.history();
let mod: Mod = 1;
let confirming = false;
let view: 'setup' | 'game' | 'stats' | 'camera' = game ? 'game' : 'setup';

let closeCam: (() => void) | null = null;

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function render(): void {
  const state = view === 'game' && game ? replay(game.config, game.darts) : null;
  keepAwake(view === 'camera' || (state !== null && state.winner === null));

  if (view === 'camera') {
    closeCam ??= mountCamera(app, () => { view = 'setup'; render(); });
    return;
  }
  closeCam?.();
  closeCam = null;

  if (state && game) {
    if (state.winner !== null) {
      app.innerHTML = winView(game.config, state);
    } else {
      if (!app.querySelector('.game')) app.innerHTML = gameShell;
      updateGame(game.config, state, mod, game.darts.length > 0);
    }
  } else if (view === 'stats') {
    app.innerHTML = statsView(history, confirming);
  } else {
    const open = game && replay(game.config, game.darts).winner === null ? game : null;
    app.innerHTML = setupView(setup, open, store.calibration() !== null);
  }
}

/** Cambia la lista de dardos y mantiene guardados la partida y el historial. */
function setDarts(darts: Dart[]): void {
  if (!game) return;
  game = { ...game, darts };
  store.saveGame(game);
  const { id, config } = game;
  const state = replay(config, darts);
  const known = history.some((r) => r.id === id);
  if (state.winner !== null || known) {
    history = history.filter((r) => r.id !== id);
    if (state.winner !== null) history.push(toRecord(id, Date.now(), config, state));
    store.saveHistory(history);
  }
}

function throwDart(d: Dart): void {
  if (game) setDarts([...game.darts, d]);
  mod = 1;
}

const actions: Record<string, (b: HTMLElement) => void> = {
  dart: (b) => {
    const n = Number(b.dataset.n);
    throwDart({ n, m: n === 0 ? 0 : mod });
  },
  route: (b) => throwDart({ n: Number(b.dataset.n), m: Number(b.dataset.m) as Dart['m'] }),
  mod: (b) => {
    const v = Number(b.dataset.v) as Mod;
    mod = mod === v ? 1 : v;
  },
  undo: () => {
    // Con doble o triple armado, deshacer primero lo desarma.
    if (mod !== 1) mod = 1;
    else if (game) setDarts(game.darts.slice(0, -1));
  },
  home: () => { view = 'setup'; mod = 1; confirming = false; },
  resume: () => { view = 'game'; },
  camera: () => { view = 'camera'; },
  stats: () => { view = 'stats'; },
  mode: (b) => { setup.start = Number(b.dataset.v) as 501 | 301; store.saveSetup(setup); },
  add: () => {
    const color = [0, 1, 2, 3].find((c) => !setup.players.some((p) => p.color === c)) ?? 0;
    setup.players.push({ name: '', color });
    store.saveSetup(setup);
  },
  remove: (b) => { setup.players.splice(Number(b.dataset.i), 1); store.saveSetup(setup); },
  start: () => {
    const names = cleanNames(setup.players.map((p) => p.name));
    game = {
      id: newId(), darts: [],
      config: {
        start: setup.start, doubleOut: setup.doubleOut, first: 0,
        players: setup.players.map((p, i) => ({ name: names[i], color: p.color })),
      },
    };
    store.saveGame(game);
    view = 'game';
  },
  rematch: () => {
    if (!game) return;
    const c = game.config;
    game = { id: newId(), darts: [], config: { ...c, first: (c.first + 1) % c.players.length } };
    store.saveGame(game);
  },
  wipe: () => {
    if (confirming) { history = []; store.saveHistory(history); }
    confirming = !confirming;
  },
};

app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!b) return;
  const act = b.dataset.act!;
  const id = b.id;
  actions[act](b);
  render();
  if (id) document.getElementById(id)?.focus();
  if (act === 'start' || act === 'home' || act === 'stats') scrollTo(0, 0);
});

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'dbl') setup.doubleOut = t.checked;
  else if (t.dataset.i) setup.players[Number(t.dataset.i)].name = t.value;
  store.saveSetup(setup);
});

registerSW({ immediate: true });
render();
