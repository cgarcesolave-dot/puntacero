import '@fontsource-variable/sofia-sans-condensed/wght.css';
import '@fontsource-variable/sofia-sans-extra-condensed/wght.css';
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { type Dart, MISS, label } from './engine/dart';
import { replaceDart, replay } from './engine/x01';
import { cleanNames, toRecord } from './engine/stats';
import { type SavedGame, store } from './storage';
import { setupView } from './ui/setup';
import { statsView } from './ui/stats';
import { type Mod, gameShell, updateGame, winView } from './ui/game';
import { mountCamera } from './ui/camera';
import { drawThumb, updateEye } from './ui/eye';
import { openDebug } from './ui/debug';
import type { Detection, Event } from './vision/detector';
import { DartCam } from './vision/session';
import { samples } from './samples';
import { keepAwake } from './wakelock';

const app = document.getElementById('app')!;
const setup = store.setup();
let game: SavedGame | null = store.game();
let history = store.history();
let mod: Mod = 1;
let confirming = false;
let back: 'setup' | 'game' = 'setup';
let view: 'setup' | 'game' | 'stats' | 'camera' = game ? 'game' : 'setup';

let cam: DartCam | null = null;
let held = false;
let fix: number | null = null;
let notice = '';
let debug: ReturnType<typeof openDebug> | null = null;
/** Lecturas de la cámara del turno visible, por posición en la lista de dardos. */
const shots = new Map<number, { hit: Detection; jpeg: Promise<ArrayBuffer | null> }>();
let closeCam: (() => void) | null = null;

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function render(): void {
  const state = view === 'game' && game ? replay(game.config, game.darts) : null;
  keepAwake(view === 'camera' || (state !== null && state.winner === null));

  if (view === 'camera') {
    syncCam();
    closeCam ??= mountCamera(app, () => { view = back; render(); });
    return;
  }
  closeCam?.();
  closeCam = null;
  syncCam();

  if (state && game) {
    if (state.winner !== null) {
      app.innerHTML = winView(game.config, state);
    } else {
      if (!app.querySelector('.game')) app.innerHTML = gameShell;
      const start = visitStart();
      const doubts = [0, 1, 2].map((i) => shots.get(start + i)?.hit.doubt ?? false);
      updateGame(game.config, state, { mod, canUndo: game.darts.length > 0, held, fix, doubts });
      updateEye(cam, held, notice);
      if (cam) drawThumb(cam);
    }
  } else if (view === 'stats') {
    app.innerHTML = statsView(history, confirming);
  } else {
    const open = game && replay(game.config, game.darts).winner === null ? game : null;
    app.innerHTML = setupView(setup, open, store.calibration() !== null);
  }
}

/** La cámara acompaña toda la partida, también en la pantalla de victoria. */
function syncCam(): void {
  const want = view === 'game' && game !== null && setup.auto !== false && store.calibration() !== null;
  if (want && !cam) {
    cam = new DartCam(onDart, () => { if (view === 'game') render(); }, () => { if (cam) drawThumb(cam); debug?.tick(); });
    void cam.start();
  } else if (!want && cam) {
    cam.close();
    cam = null;
    held = false;
    notice = '';
    shots.clear();
    closeDebug();
  }
}
function closeDebug(): void { debug?.close(); debug = null; }

/** Posición del primer dardo del turno que se ve en pantalla. */
function visitStart(): number {
  if (!game) return 0;
  const s = replay(game.config, game.darts);
  return game.darts.length - (held || s.winner !== null ? s.last!.darts.length : s.visit.darts.length);
}
const visitClosed = () => {
  const s = replay(game!.config, game!.darts);
  return s.winner === null && s.visit.darts.length === 0;
};

function onDart(e: Event): void {
  if (!game || view !== 'game') return;
  const s = replay(game.config, game.darts);
  if (s.winner !== null) return;
  notice = '';
  if (e.type === 'cleared') {
    fix = null;
    if (held) held = false;
    // Menos de tres dardos en la diana: los que faltan no puntuaron.
    else for (let n = s.visit.darts.length; n > 0 && n < 3; n++) setDarts([...game.darts, MISS]);
    shots.clear();
  } else if (!held) {
    if (e.type === 'dart') {
      shots.set(game.darts.length, { hit: e.hit, jpeg: cam!.snapshot() });
      setDarts([...game.darts, e.hit.dart]);
      held = visitClosed();
      if (e.hit.doubt) notice = `Lectura dudosa: ${label(e.hit.dart)}. Tócala para corregirla.`;
    } else notice = 'Hubo un cambio que no pude leer. Si fue un dardo, anótalo.';
  }
  render();
}

function correct(index: number, d: Dart): void {
  if (!game) return;
  const shot = shots.get(index);
  if (shot && cam?.detector && label(shot.hit.dart) !== label(d)) {
    const { roi } = cam.detector;
    const { hit } = shot;
    const meta = {
      fecha: new Date().toISOString(), detectado: label(hit.dart), correcto: label(d), dudoso: hit.doubt,
      punta: hit.tip, plumas: hit.tail, mm: hit.mm, recorte: roi, calibracion: cam.calibration,
    };
    void shot.jpeg.then((jpeg) => (jpeg ? samples.add({ jpeg, meta }) : undefined)).catch(() => {});
    shot.hit = { ...hit, dart: d, doubt: false };
  } else if (shot) shot.hit = { ...shot.hit, doubt: false };
  setDarts(replaceDart(game.config, game.darts, visitStart(), index, d));
  held = cam !== null && visitClosed();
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
  if (!game) return;
  mod = 1;
  notice = '';
  if (fix !== null) {
    const index = visitStart() + fix;
    fix = null;
    correct(index, d);
    return;
  }
  held = false;
  setDarts([...game.darts, d]);
  held = cam !== null && visitClosed();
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
    // Con algo armado (doble, triple o una corrección), deshacer primero lo desarma.
    if (mod !== 1 || fix !== null) { mod = 1; fix = null; }
    else if (game) {
      held = false;
      notice = '';
      setDarts(game.darts.slice(0, -1));
      shots.delete(game.darts.length);
    }
  },
  fix: (b) => { const i = Number(b.dataset.i); fix = fix === i ? null : i; mod = 1; },
  next: () => { held = false; fix = null; shots.clear(); },
  retry: () => void cam?.start(),
  recal: () => { back = 'game'; view = 'camera'; },
  debug: () => { debug ??= openDebug(() => cam, closeDebug); },
  home: () => { view = 'setup'; mod = 1; fix = null; confirming = false; },
  resume: () => { view = 'game'; },
  camera: () => { back = 'setup'; view = 'camera'; },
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
    held = false;
    shots.clear();
    view = 'game';
  },
  rematch: () => {
    if (!game) return;
    const c = game.config;
    game = { id: newId(), darts: [], config: { ...c, first: (c.first + 1) % c.players.length } };
    held = false;
    shots.clear();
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
  else if (t.id === 'auto') setup.auto = t.checked;
  else if (t.dataset.i) setup.players[Number(t.dataset.i)].name = t.value;
  store.saveSetup(setup);
});

registerSW({ immediate: true });
render();
