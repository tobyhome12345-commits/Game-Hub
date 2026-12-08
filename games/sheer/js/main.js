// =============================================================
//  SHEER — main: the loop, game modes, HUD, mail, story, saving
// =============================================================
//  Fixed 60 Hz simulation (core/ is DOM-free), drawn with
//  interpolation. ?test=1 exposes window.__sh for Playwright.
// =============================================================

import { createWorld } from './core/world.js';
import { createPlayer, stepPlayer, placeOn, knock, BODY, TUNING } from './core/player.js';
import { stepHazards, touchLoose } from './core/hazards.js';
import { ROCK, glintsIn, CLOUDSEA } from './core/wall.js';
import { SPAWN, PLACES, CARVINGS, npcById } from './core/places.js';
import { nearestLine, saveRopes, loadRopes, fixPostLine } from './core/rope.js';
import { placePiton, pitonBlock, pitonSpot, pitonsLeft, unclip, pitonNear, clipTo, pickUpPiton, PITON } from './core/actions.js';
import { createStory, talk, onDeliver, goalOf, STEP, SPLICE_AT } from './core/story.js';
import { makeParcel, makeJobs, payOf, KINDS } from './core/mail.js';
import { statsFrom, shopItem } from './core/upgrades.js';
import { mulberry32 } from './core/noise.js';
import { createWallTiles } from './render/wallTiles.js';
import { createHeroAnim, updateHero } from './render/hero.js';
import { createNpcs, updateNpcs, npcNear } from './render/npc.js';
import { createFx } from './render/fx.js';
import { skyAt, clockText, createBirds, updateBirds } from './render/sky.js';
import { drawScene } from './render/scene.js';
import { dialog, letter, shop, board, openMap, closeMap, mapOpen, uiAdvance } from './ui.js';
import { createInput } from './input.js';
import { initAudio, sfx, updateWind, updateMusic, setSound, setMusic, audioPrefs } from './audio.js';

const TEST = new URLSearchParams(location.search).has('test');
const SAVE_KEY = 'sheer.save.v1';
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
  mode: 'loading', // loading | title | play | ui | pause
  tod: 0.33, // time of day (0 midnight .. 0.5 noon)
  daySpeed: 1 / (18 * 60), // one day = 18 minutes
  glints: 0,
  picked: new Set(),
  found: new Set(),
  wanted: new Set(),
  owned: new Set(),
  visited: new Set(['hookhollow']),
  satchel: [],
  story: createStory(),
  jobs: [],
  jobSeed: 1,
  lampLit: false,
  camp: null, // { x, y } the Portaledge
  home: { x: SPAWN.x, y: SPAWN.y },
  quality: 'high',
  holdE: 0,
  holdTarget: null,
  record: 0,
  respawnT: 0,
  ringA: 0,
  talking: null,
  delivered: 0,
  saveT: 0,
  where: '',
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
  satchel: $('satchel'),
  goal: $('goal'),
  unclip: $('btn-unclip'),
};
const last = { glints: -1, alt: '', clock: '', rope: '', prompt: '', satchel: '', goal: '' };

function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  hud.toasts.appendChild(el);
  while (hud.toasts.children.length > 3) hud.toasts.firstChild.remove();
  setTimeout(() => el.classList.add('leaving'), 2800);
  setTimeout(() => el.remove(), 3400);
}

let bannerT = 0;
function banner(small, big) {
  hud.bannerSmall.textContent = small;
  hud.bannerBig.textContent = big;
  hud.banner.classList.add('show');
  clearTimeout(bannerT);
  bannerT = setTimeout(() => hud.banner.classList.remove('show'), 3400);
}

const keyHint = (k, touchName) => (input.isTouch ? `<b>${touchName}</b>` : `<kbd>${k}</kbd>`);

let goal = goalOf(G.story, G.satchel);
function refreshGoal() {
  goal = goalOf(G.story, G.satchel);
  G.wanted.clear();
  for (const c of G.satchel) G.wanted.add(c.to);
  p.heavy = G.satchel.some((c) => c.kind === 'heavy');
}

// what E would do right now: { kind, label, ... }
function useTarget() {
  const n = npcNear(p.x, p.y);
  if (n && (p.state === 'stand' || p.state === 'climb')) return { kind: 'npc', n, label: `Talk to ${n.name}` };
  if (G.story.step === STEP.MILE && !G.story.flags.spliced && Math.hypot(p.x - SPLICE_AT.x, p.y - SPLICE_AT.y) < 2.2) {
    return { kind: 'splice', label: 'Splice the broken Post Line' };
  }
  const c = CARVINGS.find((k) => Math.hypot(p.x - k.x, p.y + 0.3 - k.y) < (k.id === 'watcher' ? 2.2 : 1.6));
  if (c && p.state !== 'air') return { kind: 'carving', c, label: G.found.has(c.id) ? `Read: ${c.title}` : 'Look closer…' };
  return null;
}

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
  // satchel slots
  let sat = '';
  const slots = Math.max(p.st.satchel, G.satchel.length);
  for (let i = 0; i < slots; i++) {
    const c = G.satchel[i];
    if (!c) {
      sat += '<div class="slot"></div>';
      continue;
    }
    const k = KINDS[c.kind];
    const tag = c.kind === 'urgent' ? `<span class="tag urgent">${Math.max(0, Math.ceil(c.time))}s</span>` : c.kind === 'heavy' ? '<span class="tag heavy">HEAVY</span>' : c.kind === 'fragile' ? '<span class="tag">FRAGILE</span>' : '';
    const to = npcById(c.to);
    sat += `<div class="slot full${c.story ? ' story' : ''}" title="${c.title} → ${to ? to.name : ''}">${k.icon}${tag}</div>`;
  }
  if (sat !== last.satchel) hud.satchel.innerHTML = last.satchel = sat;
  const gt = goal.text ? `<small>${G.story.step >= STEP.FREE ? 'FREE PLAY' : 'GOAL'}</small>${goal.text}` : '';
  if (gt !== last.goal) hud.goal.innerHTML = last.goal = gt;
  // prompt
  let pr = '';
  const use = useTarget();
  const pt = pitonNear(p, W);
  if (use) pr = `${keyHint('E', 'USE')} ${use.label}`;
  else if (pt && pt.owner === 'me' && pt.id !== p.clip) pr = `${keyHint('E', 'USE')} Clip in · hold: pick up`;
  else if (pt && pt.owner === 'me' && pt.id === p.clip && p.state !== 'hang') pr = `hold ${keyHint('E', 'USE')} Pick up piton`;
  else if (p.state !== 'line' && p.state !== 'hang' && nearestLine(W.R, p.x, p.y + BODY.HAND, 1.0)) pr = `${keyHint('E', 'USE')} Grab the rope`;
  else if (p.state === 'line') pr = `${keyHint('Space', 'JUMP')} Let go`;
  else if (p.state === 'hang') pr = `${keyHint('Space', 'JUMP')} Fling! · ${keyHint('W', '▲')} climb the rope`;
  else if (p.st.portaledge && canCamp()) pr = `hold ${keyHint('E', 'USE')} Pitch camp here`;
  if (G.holdE > 0.05 && G.holdTarget === 'camp') pr = `Pitching camp… ${Math.round((G.holdE / 0.9) * 100)}%`;
  else if (G.holdE > 0.05 && G.holdTarget) pr = `Pulling the piton out… ${Math.round((G.holdE / PITON.hold) * 100)}%`;
  if (pr !== last.prompt) {
    last.prompt = pr;
    hud.prompt.innerHTML = pr;
    hud.prompt.hidden = !pr;
  }
  hud.unclip.hidden = !p.clip;
}

// ---------- input ----------
const input = createInput({
  onPause() {
    if (mapOpen()) return closeMap();
    if (G.mode === 'play') setPause(true);
    else if (G.mode === 'pause') setPause(false);
  },
  onMap() {
    if (mapOpen()) closeMap();
    else if (G.mode === 'play') showMap();
  },
  onAdvance() {
    if (G.mode === 'ui') uiAdvance();
  },
  onUse() {
    if (G.mode === 'ui') uiAdvance();
  },
});
const touchEl = $('touch');
function syncTouch() {
  document.body.classList.toggle('touch-mode', input.isTouch);
  touchEl.hidden = !(input.isTouch && G.mode === 'play');
}
input.onModeChange = syncTouch;
syncTouch();

function setMode(m) {
  G.mode = m;
  input.reset();
  input.setEnabled(m === 'play');
  syncTouch();
}

function setPause(v) {
  setMode(v ? 'pause' : 'play');
  $('pause').hidden = !v;
  if (v) {
    const mine = W.R.lines.filter((l) => l.owner === 'me').length;
    $('pause-stats').innerHTML = `<div><small>Glints</small><b>${G.glints}</b></div><div><small>Delivered</small><b>${G.delivered}</b></div><div><small>Highest</small><b>${Math.round(G.record)} m</b></div><div><small>Your ropes</small><b>${mine}</b></div><div><small>Carvings</small><b>${G.found.size}/${CARVINGS.length}</b></div>`;
  }
}
$('pause-btn').onclick = () => setPause(true);
$('map-btn').onclick = () => showMap();
$('resume-btn').onclick = () => setPause(false);
$('quality-btn').onclick = () => {
  G.quality = G.quality === 'high' ? 'low' : 'high';
  $('quality-btn').textContent = `✨ Graphics: ${G.quality === 'high' ? 'High' : 'Low'}`;
  fx.setQuality(G.quality);
  save();
};
$('home-btn').onclick = () => {
  setPause(false);
  respawn(G.camp ? 'camp' : 'home');
};
const soundLabel = () => {
  $('sound-btn').textContent = `🔊 Sound: ${audioPrefs.sound ? 'on' : 'off'}`;
  $('music-btn').textContent = `🎵 Music: ${audioPrefs.music ? 'on' : 'off'}`;
};
soundLabel();
$('sound-btn').onclick = () => {
  setSound(!audioPrefs.sound);
  soundLabel();
};
$('music-btn').onclick = () => {
  setMusic(!audioPrefs.music);
  soundLabel();
};
const showControls = () => ($('controls').hidden = false);
$('pause-controls').onclick = showControls;
$('title-controls').onclick = showControls;
$('controls-close').onclick = () => ($('controls').hidden = true);

async function showMap() {
  if (G.mode !== 'play') return;
  setMode('ui');
  const mail = G.satchel.map((c) => npcById(c.to)).filter(Boolean).map((n) => ({ x: n.x, y: n.y }));
  await openMap({ you: { x: p.x, y: p.y }, goal: goal.at, lines: W.R.lines, fixed: W.R.fixed, visited: G.visited, found: G.found, camp: G.camp, mail });
  setMode('play');
}

// ---------- actions (F / R / E) ----------
const WHY = {
  empty: 'Out of pitons! Pull one back out (hold E next to it).',
  rock: 'A piton needs rock to bite into. Not here!',
  loose: 'Too crumbly for a piton.',
  ladder: 'Not on a ladder!',
  close: 'There’s a piton right there already.',
  busy: '',
};

function canCamp() {
  if (!p.st.portaledge) return false;
  if (p.state !== 'climb' && p.state !== 'hang') return false;
  return W.hold(p.x, p.y + 2.4) > 0;
}

function doActions(inp, dt) {
  if (inp.pitonP) {
    const r = placePiton(p, W);
    if (r.ok) {
      sfx.piton();
      fx.pebbles(r.x, r.y, 3, '#9a9aa6');
      fx.chalk(r.x, r.y, 3);
      if (r.line) toast('Fixed rope tied! It stays on the wall.', 'good');
    } else if (WHY[r.why]) toast(WHY[r.why]);
  }
  if (inp.unclipP && unclip(p)) {
    sfx.unclip();
    toast('Unclipped. Climbing free!');
  }
  // E: tap = talk / clip / read. Hold = pull a piton out / pitch camp.
  const pt = pitonNear(p, W);
  const use = useTarget();
  const holdPiton = !use && pt && pt.owner === 'me' && p.state !== 'air';
  const holdCamp = !use && !holdPiton && canCamp();
  if (inp.use && (holdPiton || holdCamp || G.holdTarget === 'camp')) {
    const tgt = holdPiton ? pt.id : 'camp';
    if (G.holdTarget !== tgt) {
      G.holdTarget = tgt;
      G.holdE = 0;
    }
    G.holdE += dt;
    if (tgt === 'camp' && G.holdE >= 0.9) {
      pitchCamp();
      G.holdE = 0;
      G.holdTarget = 'done';
    } else if (tgt !== 'camp' && G.holdE >= PITON.hold) {
      pickUpPiton(p, W, pt.id);
      sfx.unclip();
      fx.pebbles(pt.x, pt.y, 4, '#9a9aa6');
      toast('Piton back on your rack.');
      G.holdE = 0;
      G.holdTarget = 'done';
    }
  } else if (!inp.use) {
    // let go before it came out = a tap: clip onto it
    if (G.holdTarget && G.holdTarget !== 'done' && G.holdTarget !== 'camp' && G.holdE < PITON.hold && p.clip !== G.holdTarget) {
      if (clipTo(p, W, G.holdTarget)) {
        sfx.clip();
        toast('Clipped in.');
      }
    }
    G.holdE = 0;
    G.holdTarget = null;
  }
  if (inp.useP && use) {
    if (use.kind === 'npc') talkTo(use.n);
    else if (use.kind === 'carving') readCarving(use.c);
    else if (use.kind === 'splice') splice();
  } else if (inp.useP && pt && pt.owner !== 'me' && !holdPiton && clipTo(p, W, pt.id)) {
    sfx.clip();
    toast('Clipped in.');
  }
}

function pitchCamp() {
  const x = p.x;
  const y = p.y - BODY.FOOT;
  G.camp = { x, y };
  W.extra.length = 0;
  W.extra.push({ id: 'camp', x0: x - 1.15, x1: x + 1.15, y, kind: 'camp', seed: 1 });
  placeOn(p, W, x, y);
  p.clip = null;
  hero.init = false;
  fx.dust(x, y, 8);
  sfx.piton();
  toast('Camp pitched! The moths will bring you back here.', 'good');
  save();
}

// ---------- talking, delivering, shopping ----------
const storyApi = {
  room: () => p.st.satchel - G.satchel.length,
  carrying: (id) => G.satchel.some((c) => c.id === id),
  give(spec) {
    G.satchel.push(makeParcel(spec));
    const n = npcById(spec.to);
    toast(`${KINDS[spec.kind].icon} ${spec.title} → ${n ? n.name : spec.to}`, 'good');
  },
  fix(id) {
    if (fixPostLine(W.R, id)) toast('A Post Line has been mended!', 'good');
  },
  lamp() {
    G.lampLit = true;
    sfx.lamp();
    banner('Lampwick Perch', 'The lamp is lit!');
  },
  letter(o) {
    G.pendingLetter = o;
  },
  banner,
  visit(id) {
    G.visited.add(id);
  },
};

async function talkTo(n) {
  setMode('ui');
  G.talking = n.id;
  // hand over their post first
  const lines = [];
  for (const c of [...G.satchel]) {
    if (c.to !== n.id) continue;
    G.satchel.splice(G.satchel.indexOf(c), 1);
    const pay = payOf(c);
    G.glints += pay;
    G.delivered++;
    const story = onDeliver(G.story, c, storyApi);
    if (c.broken) lines.push(`Oh… it’s broken. Never mind, runner. Accidents happen on the Sheer.`);
    else if (!story.length) lines.push(thanks(c));
    lines.push(...story);
    sfx.deliver();
    toast(`Delivered! +${pay} glints${c.kind === 'urgent' && c.time > 0 ? ' (on time bonus!)' : ''}`, 'good');
    G.jobs = []; // a fresh board after every delivery
  }
  refreshGoal();
  storyApi.justDelivered = lines.length > 0;
  const t = talk(G.story, n.id, storyApi);
  refreshGoal();
  let choice = await dialog(n.id, [...lines, ...t.lines], t.choices);
  if (G.pendingLetter) {
    const o = G.pendingLetter;
    G.pendingLetter = null;
    sfx.page();
    await letter(o);
    if (G.story.flags.chapterDone && !G.story.flags.endShown) {
      G.story.flags.endShown = true;
      banner('End of Chapter 1', 'To be continued…');
    }
  }
  while (choice === 'shop' || choice === 'board') {
    if (choice === 'shop') await openShop(n.id === 'mira' ? 'mira' : 'tally');
    else await openBoard();
    choice = null;
  }
  G.talking = null;
  refreshGoal();
  save();
  setMode('play');
}

function thanks(c) {
  const list = [
    `“${c.title}”! I’ve been waiting for this. Thank you, runner!`,
    `For me? Oh, how lovely. The Ledgepost never lets us down.`,
    `Brilliant, thank you! You climbed all this way?`,
  ];
  return list[(c.title.length + c.pay) % list.length];
}

async function openShop(seller) {
  await shop(seller, { owned: G.owned, glints: () => G.glints, step: G.story.step }, (id) => {
    const item = shopItem(id);
    if (!item || G.owned.has(id) || G.glints < item.cost) return false;
    G.glints -= item.cost;
    G.owned.add(id);
    applyStats();
    sfx.buy();
    toast(`${item.icon} ${item.name}!`, 'good');
    if (id === 'portaledge') toast('Climbing? Hold E to pitch camp.', 'good');
    if (id === 'cloak') toast('Hold JUMP while falling to glide!', 'good');
    save();
    return true;
  });
}

async function openBoard() {
  if (!G.jobs.length) G.jobs = makeJobs(G.jobSeed++, 'hookhollow', G.visited);
  await board(G.jobs, { free: () => p.st.satchel - G.satchel.length, text: () => `${G.satchel.length}/${p.st.satchel}` }, (job) => {
    if (G.satchel.length >= p.st.satchel) return false;
    G.satchel.push({ ...job });
    refreshGoal();
    return true;
  });
}

function applyStats() {
  const grip = p.grip / p.st.gripMax;
  p.st = statsFrom(G.owned);
  p.grip = grip * p.st.gripMax;
}

async function readCarving(c) {
  setMode('ui');
  const first = !G.found.has(c.id);
  G.found.add(c.id);
  sfx.page();
  await letter({ kind: c.kind === 'marrow' ? 'Scratched into the rock' : 'An ancient carving', title: c.title, body: c.text, sign: '', stone: true });
  if (first) {
    G.glints += 5;
    toast(`Carving found! (${G.found.size}/${CARVINGS.length}) +5 glints`, 'good');
  }
  save();
  setMode('play');
}

function splice() {
  G.story.flags.spliced = true;
  fixPostLine(W.R, 'mileline');
  sfx.lamp();
  fx.sparkle(SPLICE_AT.x, SPLICE_AT.y, 16);
  banner('The Glass Mile', 'Line spliced!');
  refreshGoal();
  save();
}

// ---------- events → effects ----------
function breakFragile(why) {
  let any = false;
  for (const c of G.satchel) {
    if (c.kind === 'fragile' && !c.broken) {
      c.broken = true;
      any = true;
    }
  }
  if (!any) return;
  // story parcels: the sender makes another one
  for (let i = G.satchel.length - 1; i >= 0; i--) {
    const c = G.satchel[i];
    if (!c.broken || !c.story) continue;
    G.satchel.splice(i, 1);
    if (c.id === 'honey') G.story.flags.gotHoney = false;
    if (c.id === 'lens') G.story.flags.gotLens = false;
  }
  sfx.crash();
  toast(`💥 CRASH! Your fragile parcel broke (${why}).`, 'bad');
  refreshGoal();
}

function handleEvents() {
  for (const e of p.events) {
    switch (e.type) {
      case 'jump':
        sfx.jump();
        break;
      case 'lunge':
        sfx.lunge();
        fx.chalk(p.x, p.y + BODY.HAND, 3);
        break;
      case 'grabLine':
        sfx.line();
        break;
      case 'mantle':
        sfx.hand();
        break;
      case 'knocked':
        sfx.rock();
        toast('Hit by a rock!', 'bad');
        break;
      case 'grab':
        sfx.grab();
        fx.chalk(p.x, p.y + BODY.HAND, 4);
        if (p.holdType === ROCK.LOOSE) touchLoose(W.H, p.x, p.y + BODY.HAND);
        break;
      case 'land':
        if (e.impact > 6) fx.dust(p.x, p.y - BODY.FOOT, 5);
        sfx.land(Math.min(1, 0.3 + e.impact / 12));
        if (e.impact > TUNING.fragile) breakFragile('hard landing');
        break;
      case 'stumble':
        fx.dust(p.x, p.y - BODY.FOOT, 10);
        sfx.thud();
        toast('Oof!');
        breakFragile('hard landing');
        break;
      case 'ko':
        fx.dust(p.x, p.y - BODY.FOOT, 16);
        fx.pebbles(p.x, p.y - BODY.FOOT, 6);
        sfx.thud();
        toast('OUCH. That was a long way down…', 'bad');
        breakFragile('big fall');
        break;
      case 'tooFast':
        toast('Too fast to grab!', 'bad');
        break;
      case 'slip':
        fx.chalk(p.x, p.y + BODY.HAND, 6);
        sfx.slip();
        toast(e.why === 'grip' ? 'Your grip gave out!' : 'Slipped!', 'bad');
        break;
      case 'ropeCatch':
        fx.chalk(p.x, p.y + 0.2, 4);
        sfx.creak(Math.min(1.5, e.impact / 8));
        if (e.impact > TUNING.ropeFragile) breakFragile('the rope caught you hard');
        break;
      case 'fling':
        fx.chalk(p.x, p.y + 0.2, 4);
        sfx.fling();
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
        sfx.crumble();
        fx.pebbles(e.x, e.y, 7);
        fx.dust(e.x, e.y, 6);
        break;
      case 'rockWarn':
        toast('⚠ Rockfall!', 'bad');
        sfx.rumble();
        for (let i = 0; i < 4; i++) fx.trickle(e.x, Math.min(e.y, view.y + 8));
        break;
      case 'rockBounce':
        if (Math.abs(e.y - p.y) < 14) sfx.rock();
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
        sfx.gust();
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
      sfx.glint();
      fx.sparkle(g.x, g.y, 12);
      fx.text(g.x, g.y + 0.4, `+${g.v}`);
    }
  }
}

// ---------- places ----------
function checkPlace() {
  let here = '';
  for (const pl of PLACES) if (Math.hypot(p.x - pl.x, p.y - pl.y) < pl.r) here = pl.id;
  if (here && here !== G.where) {
    const pl = PLACES.find((q) => q.id === here);
    const first = !G.visited.has(here);
    G.visited.add(here);
    banner(first ? 'You found' : pl.blurb, pl.name);
    if (first) save();
  }
  G.where = here;
}

// ---------- falling into the Cloudsea: the updraft moths ----------
function startMoths() {
  if (G.respawnT > 0) return;
  G.respawnT = 2.2;
  p.state = 'frozen';
  sfx.moths();
  toast('The updraft moths carry you home…', 'good');
  breakFragile('a long, long fall');
}

function respawn(where) {
  const c = where === 'camp' && G.camp ? G.camp : G.home;
  placeOn(p, W, c.x, c.y);
  p.clip = null;
  hero.init = false;
  view.x = p.x;
  view.y = p.y + 1;
  for (let i = 0; i < 14; i++) fx.moth(p.x + (Math.random() - 0.5) * 2, p.y - 1 - Math.random());
}

// ---------- saving ----------
function save() {
  if (TEST && !G.testSave) return;
  try {
    const data = {
      v: 1,
      x: +p.x.toFixed(2),
      y: +(p.y - BODY.FOOT).toFixed(2),
      glints: G.glints,
      owned: [...G.owned],
      picked: [...G.picked],
      found: [...G.found],
      visited: [...G.visited],
      satchel: G.satchel,
      story: G.story,
      ropes: saveRopes(W.R),
      lampLit: G.lampLit,
      camp: G.camp,
      tod: +G.tod.toFixed(4),
      record: Math.round(G.record),
      delivered: G.delivered,
      jobSeed: G.jobSeed,
      quality: G.quality,
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // private mode / full: play on without saving
  }
}

function load() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  } catch {
    d = null;
  }
  if (!d || d.v !== 1 || TEST) return false;
  G.glints = d.glints || 0;
  for (const k of d.owned || []) G.owned.add(k);
  for (const k of d.picked || []) G.picked.add(k);
  for (const k of d.found || []) G.found.add(k);
  for (const k of d.visited || []) G.visited.add(k);
  G.satchel = d.satchel || [];
  G.story = d.story || createStory();
  loadRopes(W.R, d.ropes);
  G.lampLit = !!d.lampLit;
  G.camp = d.camp || null;
  if (G.camp) W.extra.push({ id: 'camp', x0: G.camp.x - 1.15, x1: G.camp.x + 1.15, y: G.camp.y, kind: 'camp', seed: 1 });
  G.tod = d.tod ?? G.tod;
  G.record = d.record || 0;
  G.delivered = d.delivered || 0;
  G.jobSeed = d.jobSeed || 1;
  G.quality = d.quality || 'high';
  $('quality-btn').textContent = `✨ Graphics: ${G.quality === 'high' ? 'High' : 'Low'}`;
  fx.setQuality(G.quality);
  applyStats();
  // start where you were if that was somewhere safe, else at camp / home
  const c = G.camp || G.home;
  placeOn(p, W, c.x, c.y);
  if (d.x !== undefined) {
    placeOn(p, W, d.x, d.y);
    if (p.state !== 'stand') placeOn(p, W, c.x, c.y);
  }
  refreshGoal();
  return true;
}
addEventListener('pagehide', () => G.mode !== 'loading' && G.mode !== 'title' && save());
addEventListener('visibilitychange', () => document.hidden && G.mode === 'play' && save());

// ---------- the fixed step ----------
const STEP_DT = 1 / 60;
let acc = 0;
let lastT = performance.now();

function simStep(inp) {
  G.tod = (G.tod + G.daySpeed * STEP_DT) % 1;
  if (G.respawnT > 0) {
    G.respawnT -= STEP_DT;
    p.px = p.x;
    p.py = p.y;
    if (Math.random() < 0.5) fx.moth(p.x + (Math.random() - 0.5) * 3, p.y - 2);
    if (G.respawnT <= 0) respawn('camp');
    return;
  }
  doActions(inp, STEP_DT);
  stepPlayer(p, inp, W, STEP_DT);
  stepHazards(W.H, STEP_DT, p, rng);
  handleEvents();
  pickGlints();
  for (const c of G.satchel) if (c.kind === 'urgent' && c.time > 0) c.time -= STEP_DT;
  if (p.y > G.record) G.record = p.y;
  G.saveT += STEP_DT;
  if (G.saveT > 20 && p.state === 'stand') {
    G.saveT = 0;
    save();
  }
}

// ---------- the frame ----------
const scene = {
  p, W, hero, npcs, fx, birds, tiles, sky, t: 0, hx: 0, hy: 0,
  picked: G.picked, found: G.found, wanted: G.wanted, lampLit: false, camp: null, ghost: null, quality: 'high', hiLine: null,
};
const ghost = { x: 0, y: 0, ok: true };
const npcBox = { x0: 0, y0: 0, x1: 0, y1: 0 };
let placeT = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (G.mode === 'play') {
    acc += dt;
    let n = 0;
    while (acc >= STEP_DT && n < 6) {
      simStep(input.take());
      acc -= STEP_DT;
      n++;
    }
    if (n === 6) acc = 0;
    placeT -= dt;
    if (placeT <= 0) {
      placeT = 0.5;
      checkPlace();
    }
  } else if (G.mode !== 'pause') {
    G.tod = (G.tod + G.daySpeed * dt) % 1;
  }
  render(dt, now / 1000);
  requestAnimationFrame(frame);
}

function render(dt, t) {
  const a = G.mode === 'play' ? acc / STEP_DT : 1;
  const hx = p.px + (p.x - p.px) * a + p.offX;
  const hy = p.py + (p.y - p.py) * a + p.offY;
  // camera: look ahead a little, and down when falling
  let tx = hx + p.vx * 0.25;
  let ty = hy + 1.2 + Math.max(-6, Math.min(2, p.vy * 0.25));
  if (G.mode === 'title' || G.mode === 'loading') {
    tx = SPAWN.x + 6 + Math.sin(t * 0.07) * 6;
    ty = SPAWN.y + 9 + Math.sin(t * 0.05) * 3;
  }
  const k = 1 - Math.exp(-dt * (G.mode === 'title' || G.mode === 'loading' ? 1.5 : 5));
  view.x += (tx - view.x) * k;
  view.y += (ty - view.y) * k;

  skyAt(G.tod, sky);
  tiles.update(view, p.vx, p.vy);
  if (G.mode !== 'pause') {
    updateHero(hero, p, W, dt, hx, hy, W.H.gust.force);
    for (const e of hero.events) {
      if (G.mode !== 'play') break;
      if (e.type === 'hand') sfx.hand();
      else if (e.type === 'foot') sfx.foot();
      else if (e.type === 'step') sfx.step();
    }
    hero.events.length = 0;
    npcBox.x0 = view.x - view.W / view.S;
    npcBox.x1 = view.x + view.W / view.S;
    npcBox.y0 = view.y - view.H / view.S;
    npcBox.y1 = view.y + view.H / view.S;
    updateNpcs(npcs, dt, hx, hy, G.talking, npcBox);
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
  if (G.mode === 'play' || G.mode === 'ui') {
    updateWind(p.y, Math.hypot(p.vx, p.vy), Math.abs(W.H.gust.force));
    updateMusic(dt, sky.night, p.state === 'hang' ? 1 : 0);
  }
  if (G.mode === 'play' || G.mode === 'pause') {
    drawGoalArrow(t);
    drawGripRing(hx, hy);
  }
  if (G.mode === 'play') updateHud();
}

// a marker over the goal, or an arrow at the screen edge pointing to it
function drawGoalArrow(t) {
  const at = goal.at;
  if (!at) return;
  const sx = (at.x - view.x) * view.S + view.W / 2;
  const sy = (view.y - at.y) * view.S + view.H / 2;
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  const m = 54;
  const inside = sx > m && sx < view.W - m && sy > m + 40 && sy < view.H - m;
  if (inside) {
    const by = sy - view.S * 1.9 + Math.sin(t * 4) * 5;
    ctx.fillStyle = '#ffd36a';
    ctx.strokeStyle = 'rgba(30,20,30,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx, by + 12);
    ctx.lineTo(sx - 10, by - 4);
    ctx.lineTo(sx + 10, by - 4);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  } else {
    const cx = view.W / 2;
    const cy = view.H / 2;
    const dx = sx - cx;
    const dy = sy - cy;
    // keep clear of the touch stick + buttons at the bottom
    const mb = input.isTouch ? Math.min(view.H * 0.42, 170) : m + 20;
    const kx = (view.W / 2 - m) / Math.max(1e-3, Math.abs(dx));
    const ky = ((dy > 0 ? view.H / 2 - mb : view.H / 2 - m - 20)) / Math.max(1e-3, Math.abs(dy));
    const k2 = Math.min(kx, ky);
    const ex = cx + dx * k2;
    const ey = cy + dy * k2;
    const ang = Math.atan2(dy, dx);
    const dist = Math.round(Math.hypot(at.x - p.x, at.y - p.y));
    ctx.translate(ex, ey);
    ctx.fillStyle = 'rgba(14,16,30,0.6)';
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(ang);
    ctx.fillStyle = '#ffd36a';
    ctx.beginPath();
    ctx.moveTo(20 + Math.sin(t * 5) * 2, 0);
    ctx.lineTo(6, -9);
    ctx.lineTo(6, 9);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(-ang);
    ctx.fillStyle = '#fff';
    ctx.font = '800 12px Outfit, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${dist}m`, -4 * Math.cos(ang), -4 * Math.sin(ang) + 1);
  }
  ctx.restore();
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
  ctx.strokeStyle = low ? (blink ? '#ff6b5a' : '#ffb35a') : f < 0.6 ? '#ffd36a' : p.heavy ? '#c9a8ff' : '#8ff0c0';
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
const hadSave = load();
if (hadSave) {
  $('play-btn').textContent = '▶ Continue';
  $('reset-btn').hidden = false;
}
$('reset-btn').onclick = () => {
  if (!confirm('Forget all your progress and start over?')) return;
  localStorage.removeItem(SAVE_KEY);
  location.reload();
};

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
  initAudio();
  $('title').hidden = true;
  $('loading').hidden = true;
  $('hud').hidden = false;
  setMode('play');
  acc = 0;
  hero.init = false;
  refreshGoal();
  const pl = PLACES.find((q) => Math.hypot(p.x - q.x, p.y - q.y) < q.r);
  banner(hadSave ? 'Welcome back, runner' : 'Chapter 1 · First Post', pl ? pl.name : 'The Sheer');
  G.where = pl ? pl.id : '';
  if (!hadSave) setTimeout(() => !G.story.flags.gotFirst && toast(input.isTouch ? 'Tip: push the stick up to climb the ladder to the Post Office.' : 'Tip: climb the ladder (W) to the Post Office.', 'good'), 3600);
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
      const n = Math.round(sec / STEP_DT);
      for (let i = 0; i < n; i++) simStep(input.take());
    },
    setTime(tod) {
      G.tod = tod;
    },
    give(ids) {
      for (const id of ids) G.owned.add(id);
      applyStats();
    },
    talk: (id) => talkTo(npcById(id)),
    goal: () => goal,
    ready: () => tiles.ready(view),
    refresh: refreshGoal,
    CLOUDSEA,
  };
}
