// =============================================================
//  SHEER — main: the loop, game modes, HUD, events
// =============================================================
//  Fixed 60 Hz simulation (core/ is DOM-free), drawn with
//  interpolation. ?test=1 exposes window.__sh for Playwright.
// =============================================================

import { createWorld } from './core/world.js';
import { createPlayer, stepPlayer, placeOn, knock, BODY } from './core/player.js';
import { stepHazards, touchLoose } from './core/hazards.js';
import { ROCK, glintsIn, CLOUDSEA } from './core/wall.js';
import { SPAWN, PLACES } from './core/places.js';
import { nearestLine } from './core/rope.js';
import { placePiton, pitonBlock, pitonSpot, pitonsLeft, unclip, pitonNear, clipTo, pickUpPiton, PITON } from './core/actions.js';
import { mulberry32 } from './core/noise.js';
import { createWallTiles } from './render/wallTiles.js';
import { createHeroAnim, updateHero } from './render/hero.js';
import { createNpcs, updateNpcs, npcNear } from './render/npc.js';
import { createFx } from './render/fx.js';
import { skyAt, clockText, createBirds, updateBirds } from './render/sky.js';
import { drawScene } from './render/scene.js';
import { createInput } from './input.js';

const TEST = new URLSearchParams(location.search).has('test');
const $ = (id) => document.getElementById(id);

// ---------- canvas + camera ----------
const canvas = $('game');
const ctx = canvas.getContext('2d', { alpha: false });
const view = { x: 0, y: 0, S: 40, W: 800, H: 600, dpr: 1 };

function resize() {
  view.W = innerWidth;
  view.H = innerHeight;
  view.dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(view.W * view.dpr);
  canvas.height = Math.round(view.H * view.dpr);
  // how many metres tall the screen is: closer on small screens
  const vis = Math.max(13, Math.min(22, view.H / 46));
  view.S = view.H / vis;
}
addEventListener('resize', resize);
resize();

// ---------- the game ----------
const W = createWorld();
const p = createPlayer(SPAWN.x, SPAWN.y);
placeOn(p, W, SPAWN.x, SPAWN.y);
const hero = createHeroAnim();
const npcs = createNpcs();
const fx = createFx();
const birds = createBirds();
const tiles = createWallTiles();
const rng = mulberry32(1234);

const G = {
  mode: 'loading', // loading | title | play | pause
  tod: 0.33, // time of day (0 midnight .. 0.5 noon)
  daySpeed: 1 / (18 * 60), // one day = 18 minutes
  glints: 0,
  picked: new Set(),
  found: new Set(),
  wanted: new Set(),
  lampLit: false,
  camp: null, // { x, y } the Portaledge
  home: { x: SPAWN.x, y: SPAWN.y },
  quality: 'high',
  holdE: 0,
  holdTarget: null,
  record: 0,
  respawnT: 0,
  ringA: 0,
};

const sky = skyAt(G.tod);

// ---------- HUD ----------
const hud = {
  glints: $('glints'),
  alt: $('alt'),
  clock: $('clock'),
  rope: $('rope-info'),
  prompt: $('prompt'),
  toasts: $('toasts'),
  banner: $('banner'),
  bannerSmall: $('banner-small'),
  bannerBig: $('banner-big'),
};
const last = { glints: -1, alt: '', clock: '', rope: '', prompt: '' };

function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  hud.toasts.appendChild(el);
  while (hud.toasts.children.length > 3) hud.toasts.firstChild.remove();
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3200);
}

let bannerT = 0;
function banner(small, big) {
  hud.bannerSmall.textContent = small;
  hud.bannerBig.textContent = big;
  hud.banner.classList.add('show');
  clearTimeout(bannerT);
  bannerT = setTimeout(() => hud.banner.classList.remove('show'), 3200);
}

const keyHint = (k, touchName) => (input.isTouch ? `<b>${touchName}</b>` : `<kbd>${k}</kbd>`);

function updateHud() {
  if (G.glints !== last.glints) {
    last.glints = G.glints;
    hud.glints.textContent = G.glints;
  }
  const alt = `${Math.round(p.y - BODY.FOOT)} m`;
  if (alt !== last.alt) hud.alt.textContent = last.alt = alt;
  const clock = `${sky.icon} ${clockText(G.tod)}`;
  if (clock !== last.clock) hud.clock.textContent = last.clock = clock;
  const left = pitonsLeft(p, W);
  let rope = `📌 ${left}/${p.st.rack} · 🪢 ${p.st.ropeMax} m`;
  if (p.clip) rope += ' · <b>clipped in</b>';
  else if (p.state === 'line') rope += ' · <b>on a rope</b>';
  if (rope !== last.rope) hud.rope.innerHTML = last.rope = rope;
  // what E would do right now
  let pr = '';
  const n = npcNear(p.x, p.y);
  const pt = pitonNear(p, W);
  if (n && (p.state === 'stand' || p.state === 'climb')) pr = `${keyHint('E', 'USE')} Talk to ${n.name}`;
  else if (pt && pt.owner === 'me' && pt.id !== p.clip) pr = `${keyHint('E', 'USE')} Clip in · hold: pick up`;
  else if (pt && pt.owner === 'me' && pt.id === p.clip && p.state !== 'hang') pr = `hold ${keyHint('E', 'USE')} Pick up piton`;
  else if (p.state !== 'line' && p.state !== 'hang' && nearestLine(W.R, p.x, p.y + BODY.HAND, 1.0)) pr = `${keyHint('E', 'USE')} Grab the rope`;
  else if (p.state === 'line') pr = `${keyHint('Space', 'JUMP')} Let go`;
  else if (p.state === 'hang') pr = `${keyHint('Space', 'JUMP')} Fling! · ${keyHint('W', '▲')} climb the rope`;
  if (G.holdE > 0.05 && G.holdTarget) pr = `Pulling the piton out… ${Math.round((G.holdE / PITON.hold) * 100)}%`;
  if (pr !== last.prompt) {
    last.prompt = pr;
    hud.prompt.innerHTML = pr;
    hud.prompt.hidden = !pr;
  }
  document.body.classList.toggle('clipped', !!p.clip);
}

// ---------- input ----------
const input = createInput({
  onPause() {
    if (G.mode === 'play') setPause(true);
    else if (G.mode === 'pause') setPause(false);
  },
});
const touchEl = $('touch');
function syncTouch() {
  document.body.classList.toggle('touch-mode', input.isTouch);
  touchEl.hidden = !(input.isTouch && G.mode === 'play');
}
input.onModeChange = syncTouch;
syncTouch();

function setPause(v) {
  G.mode = v ? 'pause' : 'play';
  $('pause').hidden = !v;
  input.reset();
  if (v) {
    const mine = W.R.lines.filter((l) => l.owner === 'me').length;
    $('pause-stats').innerHTML = `<div><small>Glints</small><b>${G.glints}</b></div><div><small>Highest</small><b>${Math.round(G.record)} m</b></div><div><small>Your ropes</small><b>${mine}</b></div>`;
  }
  syncTouch();
}
$('pause-btn').onclick = () => setPause(true);
$('resume-btn').onclick = () => setPause(false);
$('quality-btn').onclick = () => {
  G.quality = G.quality === 'high' ? 'low' : 'high';
  $('quality-btn').textContent = `✨ Graphics: ${G.quality === 'high' ? 'High' : 'Low'}`;
  fx.setQuality(G.quality);
};
$('home-btn').onclick = () => {
  setPause(false);
  respawn('home');
};
const showControls = () => ($('controls').hidden = false);
$('pause-controls').onclick = showControls;
$('title-controls').onclick = showControls;
$('controls-close').onclick = () => ($('controls').hidden = true);

// ---------- actions (F / R / E) ----------
const WHY = {
  empty: 'Out of pitons! Pull one back out (hold E next to it).',
  rock: 'A piton needs rock to bite into. Not here!',
  loose: 'Too crumbly for a piton.',
  ladder: 'Not on a ladder!',
  close: 'There’s a piton right there already.',
  busy: '',
};

function doActions(inp, dt) {
  if (inp.pitonP) {
    const r = placePiton(p, W);
    if (r.ok) {
      fx.pebbles(r.x, r.y, 3, '#9a9aa6');
      fx.chalk(r.x, r.y, 3);
      if (r.line) toast('Fixed rope tied! It stays on the wall.', 'good');
    } else if (WHY[r.why]) toast(WHY[r.why]);
  }
  if (inp.unclipP && unclip(p)) toast('Unclipped. Climbing free!');
  // E: tap = talk / clip / grab rope. Hold = pull a piton out.
  const pt = pitonNear(p, W);
  if (inp.use && pt && pt.owner === 'me' && p.state !== 'air') {
    if (G.holdTarget !== pt.id) {
      G.holdTarget = pt.id;
      G.holdE = 0;
    }
    G.holdE += dt;
    if (G.holdE >= PITON.hold) {
      pickUpPiton(p, W, pt.id);
      fx.pebbles(pt.x, pt.y, 4, '#9a9aa6');
      toast('Piton back on your rack.');
      G.holdE = 0;
      G.holdTarget = 'done';
    }
  } else {
    // let go before it came out = a tap: clip onto it
    if (G.holdTarget && G.holdTarget !== 'done' && G.holdE < PITON.hold && p.clip !== G.holdTarget) {
      if (clipTo(p, W, G.holdTarget)) toast('Clipped in.');
    }
    G.holdE = 0;
    G.holdTarget = null;
  }
  if (inp.useP && !(pt && pt.owner === 'me')) {
    const n = npcNear(p.x, p.y);
    if (n && (p.state === 'stand' || p.state === 'climb')) talkTo(n);
    else if (pt && pt.owner !== 'me' && clipTo(p, W, pt.id)) toast('Clipped in.');
  }
}

function talkTo(n) {
  // the full dialogue arrives in the next build
  toast(`${n.name}: “Morning, runner! Post's waiting at the office.”`);
}

// ---------- events → effects ----------
function handleEvents() {
  for (const e of p.events) {
    switch (e.type) {
      case 'grab':
        fx.chalk(p.x, p.y + BODY.HAND, 4);
        if (p.holdType === ROCK.LOOSE) touchLoose(W.H, p.x, p.y + BODY.HAND);
        break;
      case 'land':
        if (e.impact > 6) fx.dust(p.x, p.y - BODY.FOOT, 5);
        break;
      case 'stumble':
        fx.dust(p.x, p.y - BODY.FOOT, 10);
        toast('Oof!');
        break;
      case 'ko':
        fx.dust(p.x, p.y - BODY.FOOT, 16);
        fx.pebbles(p.x, p.y - BODY.FOOT, 6);
        toast('OUCH. That was a long way down…', 'bad');
        break;
      case 'tooFast':
        toast('Too fast to grab!', 'bad');
        break;
      case 'slip':
        fx.chalk(p.x, p.y + BODY.HAND, 6);
        toast(e.why === 'grip' ? 'Your grip gave out!' : 'Slipped!', 'bad');
        break;
      case 'ropeCatch':
      case 'fling':
        fx.chalk(p.x, p.y + 0.2, 4);
        break;
      case 'out':
        startMoths();
        break;
      default:
        break;
    }
  }
  p.events.length = 0;
  for (const e of W.H.events) {
    switch (e.type) {
      case 'shake':
        fx.pebbles(e.x, e.y, 2);
        break;
      case 'crumble':
        fx.pebbles(e.x, e.y, 7);
        fx.dust(e.x, e.y, 6);
        break;
      case 'rockWarn':
        toast('⚠ Rockfall!', 'bad');
        for (let i = 0; i < 4; i++) fx.trickle(e.x, Math.min(e.y, view.y + 8));
        break;
      case 'rockBounce':
        fx.dust(e.x, e.y, 4);
        break;
      case 'rockHit':
        if (p.state !== 'stand' && p.state !== 'down') knock(p, W, e.dir);
        fx.dust(e.x, e.y, 8);
        break;
      case 'gustWarn':
        toast(e.dir > 0 ? 'A gust is coming → hold on!' : '← A gust is coming, hold on!');
        break;
      case 'gust':
        for (let i = 0; i < 6; i++) fx.streak(p.x - e.dir * 8 + (Math.random() - 0.5) * 4, p.y + (Math.random() - 0.5) * 6, e.dir);
        break;
      default:
        break;
    }
  }
  W.H.events.length = 0;
}

// ---------- glints ----------
const glTmp = [];
function pickGlints() {
  for (const g of glintsIn(p.x - 1, p.y - 1, p.x + 1, p.y + 1.4, glTmp)) {
    if (G.picked.has(g.id)) continue;
    if (Math.hypot(g.x - p.x, g.y - (p.y + 0.15)) < 0.75) {
      G.picked.add(g.id);
      G.glints += g.v;
      fx.sparkle(g.x, g.y, 12);
      fx.text(g.x, g.y + 0.4, `+${g.v}`);
    }
  }
}

// ---------- falling into the Cloudsea: the updraft moths ----------
function startMoths() {
  if (G.respawnT > 0) return;
  G.respawnT = 2.2;
  p.state = 'frozen';
  toast('The updraft moths carry you home…', 'good');
}

function respawn(where) {
  const c = where === 'home' || !G.camp ? G.home : G.camp;
  placeOn(p, W, c.x, c.y);
  p.clip = null;
  hero.init = false;
  view.x = p.x;
  view.y = p.y + 1;
  for (let i = 0; i < 14; i++) fx.moth(p.x + (Math.random() - 0.5) * 2, p.y - 1 - Math.random());
}

// ---------- the fixed step ----------
const STEP = 1 / 60;
let acc = 0;
let lastT = performance.now();

function simStep(inp) {
  G.tod = (G.tod + G.daySpeed * STEP) % 1;
  if (G.respawnT > 0) {
    G.respawnT -= STEP;
    p.px = p.x;
    p.py = p.y;
    if (Math.random() < 0.5) fx.moth(p.x + (Math.random() - 0.5) * 3, p.y - 2);
    if (G.respawnT <= 0) respawn('camp');
    return;
  }
  doActions(inp, STEP);
  stepPlayer(p, inp, W, STEP);
  stepHazards(W.H, STEP, p, rng);
  handleEvents();
  pickGlints();
  if (p.y > G.record) G.record = p.y;
}

// ---------- the frame ----------
const scene = {
  p, W, hero, npcs, fx, birds, tiles, sky, t: 0, hx: 0, hy: 0,
  picked: G.picked, found: G.found, wanted: G.wanted, lampLit: false, camp: null, ghost: null, quality: 'high', hiLine: null,
};
const ghost = { x: 0, y: 0, ok: true };
const npcBox = { x0: 0, y0: 0, x1: 0, y1: 0 };

function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (G.mode === 'play') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 6) {
      simStep(input.take());
      acc -= STEP;
      n++;
    }
    if (n === 6) acc = 0;
  } else if (G.mode === 'title' || G.mode === 'loading') {
    G.tod = (G.tod + G.daySpeed * dt) % 1;
  }
  render(dt, now / 1000);
  requestAnimationFrame(frame);
}

function render(dt, t) {
  const a = G.mode === 'play' ? acc / STEP : 1;
  const hx = p.px + (p.x - p.px) * a + p.offX;
  const hy = p.py + (p.y - p.py) * a + p.offY;
  // camera: look ahead a little, and down when falling
  let tx = hx + p.vx * 0.25;
  let ty = hy + 1.2 + Math.max(-6, Math.min(2, p.vy * 0.25));
  if (G.mode === 'title' || G.mode === 'loading') {
    tx = SPAWN.x + 6 + Math.sin(t * 0.07) * 6;
    ty = SPAWN.y + 9 + Math.sin(t * 0.05) * 3;
  }
  const k = 1 - Math.exp(-dt * (G.mode === 'play' ? 5 : 1.5));
  view.x += (tx - view.x) * k;
  view.y += (ty - view.y) * k;

  skyAt(G.tod, sky);
  tiles.update(view, p.vx, p.vy);
  if (G.mode !== 'pause') {
    updateHero(hero, p, W, dt, hx, hy, W.H.gust.force);
    npcBox.x0 = view.x - view.W / view.S;
    npcBox.x1 = view.x + view.W / view.S;
    npcBox.y0 = view.y - view.H / view.S;
    npcBox.y1 = view.y + view.H / view.S;
    updateNpcs(npcs, dt, hx, hy, null, npcBox);
    updateBirds(birds, dt, view);
    fx.update(dt);
  }
  // where F would put a piton
  scene.ghost = null;
  if (G.mode === 'play' && (p.state === 'climb' || p.state === 'hang')) {
    const why = pitonBlock(p, W);
    if (why !== 'busy' && why !== 'empty') {
      pitonSpot(p, ghost);
      ghost.ok = !why;
      scene.ghost = ghost;
    }
  }
  scene.t = t;
  scene.hx = hx;
  scene.hy = hy;
  scene.quality = G.quality;
  scene.lampLit = G.lampLit;
  scene.camp = G.camp;
  drawScene(ctx, view, scene);
  drawGripRing(hx, hy);
  if (G.mode === 'play') updateHud();
}

// grip: a ring next to the climber that empties as your fingers tire
function drawGripRing(hx, hy) {
  const f = p.grip / p.st.gripMax;
  const show = (p.state === 'climb' || f < 0.99) && G.mode === 'play';
  G.ringA += ((show ? 1 : 0) - G.ringA) * 0.15;
  if (G.ringA < 0.02) return;
  const sx = (hx - view.x) * view.S + view.W / 2 + 0.75 * view.S;
  const sy = (view.y - hy) * view.S + view.H / 2 - 0.55 * view.S;
  const r = Math.max(11, view.S * 0.26);
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.globalAlpha = G.ringA;
  ctx.lineCap = 'round';
  ctx.lineWidth = r * 0.42;
  ctx.strokeStyle = 'rgba(20,16,30,0.55)';
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.stroke();
  const low = f < 0.3;
  const blink = low && Math.sin(performance.now() / 90) > 0;
  ctx.strokeStyle = low ? (blink ? '#ff6b5a' : '#ffb35a') : f < 0.6 ? '#ffd36a' : '#8ff0c0';
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  ctx.arc(sx, sy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, f));
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `${Math.round(r * 0.95)}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✋', sx, sy + 1);
  ctx.restore();
}

// ---------- loading → title → play ----------
const bootT = performance.now();
function loadingTick() {
  const prog = tiles.progress(view);
  $('load-fill').style.width = `${Math.round(prog * 100)}%`;
  if (prog >= 0.98 || performance.now() - bootT > 9000) {
    $('loading').hidden = true;
    if (G.mode === 'loading') {
      G.mode = 'title';
      $('title').hidden = false;
    }
    return;
  }
  setTimeout(loadingTick, 100);
}

function startGame() {
  $('title').hidden = true;
  $('loading').hidden = true;
  $('hud').hidden = false;
  G.mode = 'play';
  input.reset();
  acc = 0;
  syncTouch();
  hero.init = false;
  banner('Chapter 1 · First Post', PLACES[0].name);
}
$('play-btn').onclick = startGame;

view.x = SPAWN.x + 6;
view.y = SPAWN.y + 9;
requestAnimationFrame(frame);
loadingTick();

// ---------- test hooks ----------
if (TEST) {
  window.__sh = {
    p, W, G, view, tiles, hero, fx, npcs, input,
    start: startGame,
    tp(x, y) {
      placeOn(p, W, x, y);
      hero.init = false;
      view.x = p.x;
      view.y = p.y + 1;
    },
    advance(sec) {
      const n = Math.round(sec / STEP);
      for (let i = 0; i < n; i++) simStep(input.take());
    },
    setTime(tod) {
      G.tod = tod;
    },
    ready: () => tiles.ready(view),
    CLOUDSEA,
  };
}
