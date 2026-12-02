// =============================================================
//  NEON STRIKE — main game file
// =============================================================
//  menu → playing ⇄ paused → over (results) → menu
//  The match simulation runs at a fixed 60 steps/second; the
//  picture is drawn every frame, blending between steps.
// =============================================================

import { WebGLRenderer, PerspectiveCamera, Vector3, Vector2, ACESFilmicToneMapping, PlaneGeometry, AdditiveBlending, WebGLRenderTarget, FloatType } from 'three';
import { createMap } from './map.js';
import { createSim, DT, MODES } from './sim.js';
import { createAI, PERSONAS } from './ai.js';
import { WEAPONS, LOADOUTS, currentId } from './weapons.js';
import { eyeHeight, STYLES } from './movement.js';
import { buildWorld } from './render/world.js';
import { createCharacters } from './render/characters.js';
import { createViewmodel } from './render/viewmodel.js';
import { createEffects } from './render/effects.js';
import { createNeonEnv } from './render/materials.js';
import { MUZZLE } from './render/gunmodels.js';
import { createInput } from './input.js';
import { createHud, fmtClock } from './hud.js';
import { createAudio } from './audio.js';
import { loadSettings, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test'); // automated screenshot tests (no mouse lock)

const settings = loadSettings();
const map = createMap();

// ---------------- renderer ----------------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: devicePixelRatio <= 1, powerPreference: 'high-performance' });
renderer.info.autoReset = false; // we count draw calls for the whole frame (world + gun)
renderer.toneMapping = ACESFilmicToneMapping; // film-like colours: bright neon rolls off smoothly
renderer.toneMappingExposure = 1.2;
const envMap = createNeonEnv(renderer); // what shiny metal reflects
const camera = new PerspectiveCamera(settings.fov, 1, 0.05, 400);
camera.rotation.order = 'YXZ';
const viewmodel = createViewmodel('#22e5ff', envMap);
let composer = null;
let renderPass = null;
let reflector = null; // High graphics: real reflections on the wet ground
let sanitizePass = null;
const SANITIZE_SHADER = {
  name: 'Sanitize',
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = clamp(c, 0.0, 64.0);
    }`,
};

// adds only the bright (neon) parts of the mirror image, with a ripple, fading into the fog
const WET_SHADER = {
  name: 'WetReflector',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, strength: { value: 0.3 } },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUv; varying vec3 vWorld; varying float vDist;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      vec4 mv = viewMatrix * w;
      vDist = length(mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform float strength;
    varying vec4 vUv; varying vec3 vWorld; varying float vDist;
    void main() {
      vec4 uv = vUv;
      float r = sin(vWorld.x * 3.1 + time * 1.3) * sin(vWorld.z * 2.7 - time * 1.1);
      uv.xy += r * 0.012 * uv.w;
      vec3 c = clamp(texture2DProj(tDiffuse, uv).rgb, 0.0, 4.0);
      if (any(isnan(c))) c = vec3(0.0);
      c = max(c - 0.05, 0.0);
      float fd = 0.0105 * vDist;
      gl_FragColor = vec4(c * strength * exp(-fd * fd), 1.0);
      #include <colorspace_fragment>
    }`,
};

function pixelRatio() {
  if (settings.quality === 'low') return Math.min(devicePixelRatio, 1) * 0.75;
  if (settings.quality === 'high') return Math.min(devicePixelRatio, 1.5);
  return Math.min(devicePixelRatio, 1.25);
}
function resize() {
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  viewmodel.resize(innerWidth / innerHeight);
  composer?.setSize(innerWidth, innerHeight);
  reflector?.getRenderTarget().setSize(Math.round((innerWidth * pixelRatio()) / 2), Math.round((innerHeight * pixelRatio()) / 2));
}
addEventListener('resize', resize);

// High graphics: a glow pass, loaded only if someone picks High
async function applyQuality() {
  resize();
  world?.setDetail(settings.quality !== 'low');
  effects?.setQuality(settings.quality);
  viewmodel.setFx(settings.quality !== 'low');
  if (settings.quality === 'high' && !reflector) {
    const { Reflector } = await import('three/addons/objects/Reflector.js');
    if (settings.quality === 'high' && !reflector) {
      reflector = new Reflector(new PlaneGeometry(map.W, map.D), {
        shader: WET_SHADER, clipBias: 0.003, multisample: 0,
        textureWidth: Math.round((innerWidth * pixelRatio()) / 2), textureHeight: Math.round((innerHeight * pixelRatio()) / 2),
      });
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(map.W / 2, 0.012, map.D / 2);
      Object.assign(reflector.material, { transparent: true, depthWrite: false, blending: AdditiveBlending });
      world.scene.add(reflector);
    }
  } else if (settings.quality !== 'high' && reflector) {
    reflector.removeFromParent();
    reflector.dispose();
    reflector = null;
  }
  if (settings.quality === 'high' && !composer) {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'),
      import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/UnrealBloomPass.js'),
      import('three/addons/postprocessing/OutputPass.js'),
      import('three/addons/postprocessing/ShaderPass.js'),
    ]);
    composer = new EffectComposer(renderer);
    renderPass = new RenderPass(world.scene, camera);
    composer.addPass(renderPass);
    // safety net: replace any broken (NaN / infinite) pixel before the glow pass can smear it into a black box
    sanitizePass = new ShaderPass(SANITIZE_SHADER);
    composer.addPass(sanitizePass);
    composer.addPass(new UnrealBloomPass(new Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.45, 0.78));
    composer.addPass(new OutputPass());
    composer.setSize(innerWidth, innerHeight);
  } else if (settings.quality !== 'high' && composer) {
    composer.dispose();
    composer = null;
    sanitizePass = null;
  }
}

// ---------------- world (rebuilt if the movement style changes: pads glow in Arena) ----------------
let world = null;
let worldStyle = null;
let characters = null;
let effects = null;
function ensureWorld(style) {
  if (world && worldStyle === style) return;
  if (world) {
    characters?.dispose();
    world.scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) for (const m of [].concat(o.material)) m.dispose();
    });
  }
  world = buildWorld(map, { arena: style === 'arena' });
  world.scene.environment = envMap;
  worldStyle = style;
  world.setDetail(settings.quality !== 'low');
  effects = createEffects(world.scene, map);
  effects.setQuality(settings.quality);
  characters = createCharacters(world.scene, map, effects);
  if (renderPass) renderPass.scene = world.scene;
  if (reflector) world.scene.add(reflector);
}

// ---------------- game objects ----------------
const hud = createHud(map);
const audio = createAudio();
const input = createInput(canvas, { onUnlock: () => onUnlock() });

const NAMES = ['Volt', 'Hex', 'Nyx', 'Rook', 'Glitch', 'Cipher', 'Spark', 'Blaze', 'Echo', 'Vex', 'Pixel', 'Static', 'Jinx', 'Orbit', 'Byte', 'Flux', 'Zero', 'Neon'];
const FFA_COLORS = ['#ff3d71', '#ffd23f', '#3dff9a', '#a35bff', '#ff8a2b', '#5aa0ff', '#ff5ac8', '#b0ff5a', '#ffffff'];
const PERSONA_KEYS = Object.keys(PERSONAS);

let sim = null;
let player = null;
let state = 'menu';
let paused = false;
let acc = 0;
const prev = new Map(); // actor id -> previous position (for smooth drawing)
const visual = new Map(); // actor id -> {x,y,z,yaw,pitch} drawn this frame
let camY = 0;
let hurt = 0;
let shake = 0;
let deathAt = 0;
let overAt = 0;
let myKillTimes = [];
let lastKiller = null;
let firstBlood = false;
let heartbeatAt = 0;
let stepAcc = 0;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------- match setup ----------------
function startMatch() {
  saveSettings(settings);
  ensureWorld(settings.style);
  characters.dispose();
  characters = createCharacters(world.scene, map, effects);
  const mode = settings.mode;
  sim = createSim({ map, style: settings.style, mode, seed: (Math.random() * 1e9) | 0 });
  const teams = MODES[mode].teams;
  player = sim.addActor({ name: 'You', team: 'A', isBot: false, color: teams ? '#22e5ff' : '#ffffff', loadout: settings.loadout });
  const names = shuffle([...NAMES]);
  const addBot = (team, color) => {
    const persona = PERSONA_KEYS[(Math.random() * PERSONA_KEYS.length) | 0];
    const pw = PERSONAS[persona].weapon;
    sim.addActor({ name: names.pop(), team, color, loadout: pw[(Math.random() * pw.length) | 0], personality: persona });
  };
  if (mode === '1v1') addBot('B', '#ff3d71');
  else if (mode === '2v2') {
    addBot('A', '#3dffd0');
    addBot('B', '#ff3d71');
    addBot('B', '#ff5ac8');
  } else {
    for (let i = 0; i < settings.bots; i++) addBot(null, FFA_COLORS[i % FFA_COLORS.length]);
  }
  sim.ai = createAI(sim, { difficulty: settings.difficulty });
  prev.clear();
  visual.clear();
  acc = 0;
  myKillTimes = [];
  lastKiller = null;
  firstBlood = false;
  overAt = 0;
  // spawn everyone right away
  sim.step();
  sim.events.length = 0;
  camY = player.m.pos.y + eyeHeight(player.m);
  hud.reset();
  hud.show(true);
  hud.death(false);
  for (const s of ['menu', 'settings', 'pause', 'results']) $(s).hidden = true;
  document.body.classList.toggle('tactical', settings.style === 'tactical');
  state = 'playing';
  input.enabled = true;
  audio.start();
  audio.setVolume(settings.volume);
  hud.medal('FIGHT!', true);
  if (TEST) paused = false;
  else requestLock();
}

function requestLock() {
  paused = true;
  input.lock();
  // if the browser refuses (too soon after Esc), ask for a click
  setTimeout(() => {
    if (!input.locked && state === 'playing' && $('pause').hidden && $('settings').hidden) $('click-to-play').hidden = false;
  }, 250);
}

document.addEventListener('pointerlockchange', () => {
  if (input.locked && state === 'playing') {
    paused = false;
    $('click-to-play').hidden = true;
    $('pause').hidden = true;
    audio.resume();
  }
});
$('click-to-play').addEventListener('click', () => input.lock());

function onUnlock() {
  if (state === 'playing' && !TEST) {
    paused = true;
    $('pause').hidden = false;
    $('click-to-play').hidden = true;
  }
}

function toMenu() {
  state = 'menu';
  paused = false;
  input.enabled = false;
  input.unlock();
  hud.show(false);
  hud.death(false);
  hud.scoreboard(null, null, false);
  for (const s of ['pause', 'results', 'click-to-play']) $(s).hidden = true;
  $('menu').hidden = false;
}

// ---------------- events from the simulation ----------------
const tmpV = new Vector3();
const muzzleV = new Vector3();
function processEvents() {
  for (const e of sim.events) {
    const mine = e.actor === player;
    switch (e.type) {
      case 'shot': {
        const w = WEAPONS[e.weapon];
        let from;
        if (mine) {
          viewmodel.fired(e.weapon);
          shake = Math.max(shake, w.recoil * 2);
          // start tracers near the gun on screen
          from = tmpV.set(0.16 * (1 - player.ads), -0.13 * (1 - player.ads) - 0.03, -0.6).applyEuler(camera.rotation).add(camera.position);
        } else {
          characters.kick(e.actor.id);
          const c = characters.list.get(e.actor.id);
          from = c ? c.gun.localToWorld(muzzleV.set(0, 0.06, MUZZLE[e.weapon] ?? -0.8)) : tmpV.set(e.muzzle.x, e.muzzle.y, e.muzzle.z);
          // muzzle flash (and it briefly lights up the bot if it's near you)
          const bigGun = e.weapon === 'shotgun' || e.weapon === 'rail' || e.weapon === 'marksman' || e.weapon === 'nova';
          effects.muzzle(from, w.color, bigGun);
          if (from.distanceToSquared(camera.position) < 900) effects.flash(from, w.color, bigGun ? 14 : 7, 0.07, 6);
        }
        audio.sfx.shot(e.weapon, e.muzzle, mine);
        for (const end of e.ends) {
          if (e.weapon === 'rail') effects.rail(from, end);
          else if (e.weapon === 'shotgun') effects.tracer(from, end, '#ffd98a', 0.014, 0.09);
          else effects.tracer(from, end, mine ? '#9ff6ff' : '#ffb0c8', mine ? 0.016 : 0.024, 0.11);
          if (end.wall) effects.impact(end, { x: end.nx, y: end.ny, z: end.nz }, w.color, e.weapon === 'rail' || e.weapon === 'marksman');
          if (end.body) effects.bodyHit(end, w.color);
        }
        break;
      }
      case 'damage': {
        if (e.target === player) {
          hurt = Math.min(1, hurt + e.amount / 60);
          shake = Math.max(shake, 0.02);
          audio.sfx.hurt();
          if (e.from) {
            const ang = Math.atan2(e.from.x - player.m.pos.x, e.from.z - player.m.pos.z);
            // angle relative to where you're looking (0 = straight ahead)
            hud.damageFrom(-(ang - (player.m.yaw + Math.PI)));
          }
        } else if (e.attacker === player) {
          hud.hitmarker(e.head ? 'head' : '');
          audio.sfx.hit(e.head);
        }
        break;
      }
      case 'kill': {
        const kName = e.killer ? (e.killer === player ? 'You' : e.killer.name) : '?';
        const vName = e.victim === player ? 'You' : e.victim.name;
        const kc = e.killer?.color ?? '#fff';
        const icon = (e.head ? '🎯 ' : '') + (e.weapon ? e.weapon.toUpperCase() : '');
        hud.feed(
          e.killer === e.victim
            ? `<span style="color:${e.victim.color}">${vName}</span><span class="weapon">self-destructed</span>`
            : `<span style="color:${kc}">${kName}</span><span class="weapon">${icon}</span><span style="color:${e.victim.color}">${vName}</span>`,
          e.killer === player || e.victim === player,
        );
        if (e.killer === player && e.victim !== player) {
          hud.hitmarker('kill');
          audio.sfx.kill();
          myKillTimes.push(sim.time);
          myKillTimes = myKillTimes.filter((t) => sim.time - t < 4);
          const n = myKillTimes.length;
          hud.medal(`ELIMINATED ${e.victim.name.toUpperCase()}`);
          if (!firstBlood) hud.medal('FIRST BLOOD', true);
          if (n === 2) hud.medal('DOUBLE KILL', true);
          if (n === 3) hud.medal('TRIPLE KILL', true);
          if (n >= 4) hud.medal('MEGA KILL', true);
          if (e.head) hud.medal('HEADSHOT');
          if (e.victim === lastKiller) {
            hud.medal('REVENGE');
            lastKiller = null;
          }
          const s = player.stats.streak;
          if (s === 3) hud.medal('KILLING SPREE', true);
          if (s === 5) hud.medal('RAMPAGE', true);
          if (s === 8) hud.medal('UNSTOPPABLE', true);
        }
        if (e.killer && e.killer !== e.victim) firstBlood = true;
        if (e.victim === player) {
          deathAt = performance.now();
          lastKiller = e.killer && e.killer !== player ? e.killer : null;
          audio.sfx.die();
        }
        break;
      }
      case 'chat':
        hud.feed(`<span class="chat"><span style="color:${e.actor.color}">${e.actor.name}:</span> ${e.text}</span>`);
        break;
      case 'explosion':
        effects.explosion(e, e.radius, e.kind);
        audio.sfx.explosion(e);
        shake = Math.max(shake, Math.max(0, 0.25 - Math.hypot(e.x - player.m.pos.x, e.z - player.m.pos.z) * 0.012));
        break;
      case 'pickup':
        if (mine) {
          const t = e.pickup.type;
          const label = { health: '+50 HEALTH', armor: '+50 ARMOR', ammo: 'AMMO + GRENADE', rail: 'RAIL LANCE!', nova: 'NOVA LAUNCHER!' }[t];
          const color = { health: '#3dff9a', armor: '#8fb6ff', ammo: '#ffd23f', rail: '#22e5ff', nova: '#ff8a2b' }[t];
          hud.toast(label, color);
          audio.sfx.pickup(t === 'rail' || t === 'nova');
        }
        break;
      case 'reload':
        if (mine) audio.sfx.reload(e.weapon);
        break;
      case 'shell':
        if (mine) audio.sfx.shell();
        break;
      case 'switch':
        if (mine) audio.sfx.swap();
        break;
      case 'dry':
        if (mine) audio.sfx.dry();
        break;
      case 'jump':
      case 'jump2':
        audio.sfx.jump(mine, e.actor.m.pos);
        break;
      case 'dash':
        audio.sfx.dash(mine, e.actor.m.pos);
        break;
      case 'pad':
        audio.sfx.pad(e.actor.m.pos);
        break;
      case 'slide':
        if (mine) audio.sfx.slide();
        break;
      case 'land':
        audio.sfx.land(mine, e.actor.m.pos, Math.min(1.5, e.speed / 12));
        if (mine) shake = Math.max(shake, 0.015);
        break;
      case 'throw':
        audio.sfx.throwNade(e.actor.m.pos, mine);
        break;
      case 'bounce':
        audio.sfx.bounce(e);
        break;
      case 'melee':
        if (mine) audio.sfx.melee(e.hit);
        break;
      case 'over':
        overAt = performance.now();
        break;
    }
  }
  sim.events.length = 0;
}

// ---------------- results ----------------
function showResults() {
  state = 'over';
  input.enabled = false;
  input.unlock();
  hud.show(false);
  hud.death(false);
  hud.scoreboard(null, null, false);
  const w = sim.over.winner;
  let win;
  let title;
  if (w === 'draw') {
    title = 'DRAW';
    win = null;
  } else if (sim.rules.teams) {
    win = w === player.team;
    title = win ? 'VICTORY' : 'DEFEAT';
  } else {
    win = w === player;
    title = win ? 'VICTORY' : `${w.name.toUpperCase()} WINS`;
  }
  $('result-title').textContent = title;
  $('result-title').className = `result-title ${win === true ? 'win' : win === false ? 'lose' : ''}`;
  const s = player.stats;
  $('result-sub').textContent = `${MODES[sim.mode].label} · ${settings.difficulty} · ${settings.style} — you: ${s.kills} kills, ${s.deaths} deaths, ${s.shots ? Math.round((s.hits / s.shots) * 100) : 0}% accuracy, ${s.headshots} headshots, best streak ${s.best}`;
  const rows = [...sim.actors]
    .sort((a, b) => b.stats.kills - a.stats.kills)
    .map((a) => `<tr class="${a === player ? 'me' : ''}"><td><span class="swatch" style="background:${a.color}"></span>${a.name}</td><td class="num">${a.stats.kills}</td><td class="num">${a.stats.deaths}</td><td class="num">${a.stats.shots ? Math.round((a.stats.hits / a.stats.shots) * 100) : 0}%</td><td class="num">${a.stats.headshots}</td></tr>`)
    .join('');
  $('result-table').innerHTML = `<table><tr><th>Player</th><th class="num">K</th><th class="num">D</th><th class="num">ACC</th><th class="num">HS</th></tr>${rows}</table>`;
  $('results').hidden = false;
  if (win) audio.sfx.win();
  else audio.sfx.lose();
}

// ---------------- the loop ----------------
let last = performance.now();
let fpsFrames = 0;
let fpsTime = 0;
let fpsShown = null;
let menuT = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime > 0.5) {
    fpsShown = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0;
    fpsTime = 0;
  }
  if (!world) return;

  if (state === 'menu' || !sim) {
    // slow fly-around behind the menu
    menuT += dt * 0.06;
    camera.position.set(52 + Math.cos(menuT) * 30, 9 + Math.sin(menuT * 0.7) * 2, 52 + Math.sin(menuT) * 30);
    camera.lookAt(52, 2, 52);
    camera.fov = 70;
    camera.updateProjectionMatrix();
    render(dt, false);
    return;
  }

  if (!paused && state === 'playing') {
    if (player.alive) input.apply(player, settings, zoomNow());
    if (TEST && window.__ns.override) Object.assign(player.input, window.__ns.override);
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 8) {
      for (const a of sim.actors) {
        let p = prev.get(a.id);
        if (!p) prev.set(a.id, (p = { x: 0, y: 0, z: 0, alive: false }));
        p.x = a.m.pos.x;
        p.y = a.m.pos.y;
        p.z = a.m.pos.z;
        p.alive = a.alive;
      }
      sim.step();
      processEvents();
      acc -= DT;
      steps++;
      // footsteps for everyone nearby
      stepSounds();
    }
    if (steps >= 8) acc = 0;
    if (sim.over && overAt && now - overAt > 2600 && state === 'playing') showResults();
  }
  render(dt, true);
}

function stepSounds() {
  stepAcc += DT;
  if (stepAcc < 0.05) return;
  stepAcc = 0;
  for (const a of sim.actors) {
    if (!a.alive || !a.m.onGround || a.m.crouching) continue;
    const sp = Math.hypot(a.m.vel.x, a.m.vel.z);
    if (sp < 2.5) continue;
    a._step = (a._step || 0) + sp * 0.05;
    if (a._step > 2.2) {
      a._step = 0;
      const d = Math.hypot(a.m.pos.x - player.m.pos.x, a.m.pos.z - player.m.pos.z);
      if (a === player || d < 30) audio.sfx.step(a.m.pos, a === player);
    }
  }
}

function zoomNow() {
  const w = WEAPONS[currentId(player.arsenal)];
  return 1 + (w.zoom - 1) * player.ads;
}

const look = new Vector3();
const eyeV = { x: 0, y: 0, z: 0 };
const dirV = { x: 0, y: 0, z: 0 };
function render(dt, playing) {
  const alpha = paused ? 1 : Math.min(1, acc / DT);
  if (playing) {
    // interpolated positions for everyone
    for (const a of sim.actors) {
      const p = prev.get(a.id);
      let v = visual.get(a.id);
      if (!v) visual.set(a.id, (v = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }));
      const smooth = p && p.alive && a.alive;
      v.x = smooth ? p.x + (a.m.pos.x - p.x) * alpha : a.m.pos.x;
      v.y = smooth ? p.y + (a.m.pos.y - p.y) * alpha : a.m.pos.y;
      v.z = smooth ? p.z + (a.m.pos.z - p.z) * alpha : a.m.pos.z;
      v.yaw = a.m.yaw;
      v.pitch = a.m.pitch;
      // far-away bots (or Low graphics) use the cheaper model
      const far = settings.quality === 'low' || (v.x - camera.position.x) ** 2 + (v.z - camera.position.z) ** 2 > 18 * 18;
      characters.update(a, v, dt, a === player && a.alive, far);
    }
    characters.updateDebris(dt);

    // camera
    const me = visual.get(player.id);
    hurt = Math.max(0, hurt - dt * 1.2);
    shake = Math.max(0, shake - dt * 0.6);
    let baseFov = settings.fov;
    if (player.alive) {
      const targetY = me.y + eyeHeight(player.m);
      // smooth stepping up stairs; falling stays instant
      camY = targetY > camY && player.m.onGround ? camY + (targetY - camY) * Math.min(1, dt * 18) : targetY;
      // screen shake jolts the camera's POSITION (and tilts it a little) but never turns
      // it, so the crosshair always shows exactly where your shots go
      const sx = (Math.random() - 0.5) * shake;
      const sy = (Math.random() - 0.5) * shake;
      camera.position.set(me.x + sx * 0.5 * Math.cos(player.m.yaw), camY + sy * 0.5, me.z - sx * 0.5 * Math.sin(player.m.yaw));
      camera.rotation.set(player.m.pitch + player.recoil.p, player.m.yaw + player.recoil.y, sx * 0.6);
      const sprintFov = player.m.sprinting ? 5 : 0;
      camera.fov = (baseFov + sprintFov) / zoomNow();
      hud.death(false);
    } else {
      // killcam: look at whoever got you
      const k = player.killer && player.killer !== player && player.killer.alive ? visual.get(player.killer.id) : null;
      const t = (performance.now() - deathAt) / 1000;
      camera.position.set(me.x, me.y + 2.2 + Math.min(1.5, t * 0.8), me.z);
      if (k) camera.lookAt(look.set(k.x, k.y + 1.2, k.z));
      else camera.rotation.set(-0.5, player.m.yaw + t * 0.3, 0);
      camera.fov = baseFov;
      const by = player.killer && player.killer !== player ? `by ${player.killer.name} (${player.killer.hp > 0 ? Math.ceil(player.killer.hp) + ' HP left' : 'traded'})` : 'Oops!';
      hud.death(!sim.over, by, `Respawning in ${Math.max(0, player.respawnIn).toFixed(1)}`);
    }
    camera.updateProjectionMatrix();
    audio.listener(camera.position.x, camera.position.y, camera.position.z, player.m.yaw);

    // which enemies can I see? (name tags + radar) and is my crosshair on one?
    sim.eye(player, eyeV);
    for (const a of sim.actors) {
      a._seenByMe = false;
      if (a === player || !a.alive || !sim.enemies(player, a)) continue;
      const v = visual.get(a.id);
      const dx = v.x - camera.position.x;
      const dz = v.z - camera.position.z;
      const fwd = -dx * Math.sin(player.m.yaw) - dz * Math.cos(player.m.yaw);
      if (fwd < 0 || Math.hypot(dx, dz) > 60) continue;
      a._seenByMe = map.los(camera.position.x, camera.position.y, camera.position.z, v.x, v.y + 1.5, v.z);
    }
    let onEnemy = false;
    if (player.alive) {
      sim.aimDir(player, dirV);
      onEnemy = sim.trace(player, eyeV.x, eyeV.y, eyeV.z, dirV.x, dirV.y, dirV.z, 120, false).hits.length > 0;
    }

    // first-person gun
    const w = WEAPONS[currentId(player.arsenal)];
    const scoped = !!w.scope && player.ads > 0.85 && player.alive;
    viewmodel.setWeapon(currentId(player.arsenal));
    const ars = player.arsenal;
    viewmodel.update({
      dt,
      speed: Math.hypot(player.m.vel.x, player.m.vel.z),
      onGround: player.m.onGround,
      sprinting: player.m.sprinting && ars.reloading <= 0,
      ads: player.ads,
      reloadFrac: ars.reloading > 0 ? 1 - ars.reloading / (w.reload || 1) : -1,
      switching: Math.max(0, ars.switching / 0.32),
      lookDX: input.lookDX,
      lookDY: input.lookDY,
      landed: player.m.landed,
      melee: ars.meleeAnim > 0 ? 1 - ars.meleeAnim / 0.35 : 0,
      scoped: scoped || !player.alive,
    });

    // HUD
    const m = player.m;
    const moving = Math.hypot(m.vel.x, m.vel.z) > 2.2;
    let spread = w.hip + (w.ads - w.hip) * player.ads + ars.bloom + (w.pelletSpread || 0) * 0.6;
    if (moving) spread += (1 - player.ads) * 0.012 + 0.002;
    if (!m.onGround) spread += 0.02;
    hud.frame(sim, player, camera, dt, { spread, scoped, onEnemy, hurt, visual, fps: settings.showFps ? fpsShown : null });
    hud.scoreboard(sim, player, input.scoreboard && state === 'playing');

    // low health heartbeat
    if (player.alive && player.hp < 30 && performance.now() > heartbeatAt) {
      heartbeatAt = performance.now() + 900;
      audio.sfx.heartbeat();
    }
    effects.update(paused ? 0 : dt, camera, sim);
  }
  world.sky.position.copy(camera.position);
  world.update(paused ? 0 : dt, camera);
  if (reflector) reflector.material.uniforms.time.value += paused ? 0 : dt;

  renderer.info.reset();
  renderer.autoClear = true;
  if (composer) composer.render();
  else renderer.render(world.scene, camera);
  if (playing && player.alive && !(TEST && window.__ns.hideVM)) {
    renderer.autoClear = false;
    viewmodel.render(renderer);
  }
}

// ---------------- menu wiring ----------------
function pick(groupId, value, attr = 'v') {
  for (const b of $(groupId).querySelectorAll('button')) b.classList.toggle('on', b.dataset[attr] === value);
}
function refreshMenu() {
  for (const b of $('modes').querySelectorAll('.card')) b.classList.toggle('on', b.dataset.mode === settings.mode);
  pick('difficulty', settings.difficulty);
  pick('style', settings.style);
  for (const b of $('loadouts').querySelectorAll('.card')) b.classList.toggle('on', b.dataset.w === settings.loadout);
  $('botcount-row').hidden = settings.mode !== 'chaos';
  $('botcount').value = settings.bots;
  $('botcount-val').textContent = settings.bots;
  $('style-hint').textContent =
    settings.style === 'arena'
      ? 'Fast: sprint, slide, double-jump, dash (E) and jump pads. Bots move the same way!'
      : 'Grounded: walk, sprint, crouch and jump. More about aim and cover. Bots too!';
  document.body.classList.toggle('tactical', settings.style === 'tactical');
}

// loadout cards with stat bars
{
  const stat = (label, v) => `<div class="stat">${label}<i><b style="width:${Math.round(v * 100)}%"></b></i></div>`;
  for (const id of LOADOUTS) {
    const w = WEAPONS[id];
    // Power = how fast it can knock out a full-health robot (every shot on the body, up close)
    const perShot = w.damage * (w.pellets || 1);
    const knockout = (Math.ceil(100 / perShot - 1e-9) - 1) * w.interval;
    const power = Math.min(1, 0.9 / (knockout + 0.1));
    const b = document.createElement('button');
    b.className = 'card';
    b.type = 'button';
    b.dataset.w = id;
    b.innerHTML = `<b style="color:${w.color}">${w.name}</b><small>${w.desc}</small>${stat('Damage', Math.min(1, perShot / 100))}${stat('Fire rate', Math.min(1, 0.066 / w.interval))}${stat('Range', Math.min(1, w.falloff[1] / 140))}${stat('Power', power)}`;
    $('loadouts').append(b);
  }
}
$('modes').addEventListener('click', (e) => {
  const b = e.target.closest('.card');
  if (!b) return;
  settings.mode = b.dataset.mode;
  refreshMenu();
});
$('loadouts').addEventListener('click', (e) => {
  const b = e.target.closest('.card');
  if (!b) return;
  settings.loadout = b.dataset.w;
  refreshMenu();
});
for (const g of ['difficulty', 'style']) {
  $(g).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    settings[g] = b.dataset.v;
    refreshMenu();
  });
}
$('botcount').addEventListener('input', (e) => {
  settings.bots = Number(e.target.value);
  refreshMenu();
});
$('play-btn').addEventListener('click', startMatch);

// settings screen
let settingsFrom = 'menu';
function openSettings(from) {
  settingsFrom = from;
  $(from).hidden = true;
  $('settings').hidden = false;
  $('sens').value = settings.sensitivity;
  $('fov').value = settings.fov;
  $('vol').value = settings.volume;
  $('invert').checked = settings.invertY;
  $('showfps').checked = settings.showFps;
  pick('quality', settings.quality);
  updateSettingLabels();
}
function updateSettingLabels() {
  $('sens-val').textContent = Number(settings.sensitivity).toFixed(2);
  $('fov-val').textContent = `${settings.fov}°`;
  $('vol-val').textContent = `${Math.round(settings.volume * 100)}%`;
}
$('settings-btn').addEventListener('click', () => openSettings('menu'));
$('pause-settings').addEventListener('click', () => openSettings('pause'));
$('sens').addEventListener('input', (e) => {
  settings.sensitivity = Number(e.target.value);
  updateSettingLabels();
});
$('fov').addEventListener('input', (e) => {
  settings.fov = Number(e.target.value);
  updateSettingLabels();
});
$('vol').addEventListener('input', (e) => {
  settings.volume = Number(e.target.value);
  audio.setVolume(settings.volume);
  updateSettingLabels();
});
$('invert').addEventListener('change', (e) => (settings.invertY = e.target.checked));
$('showfps').addEventListener('change', (e) => (settings.showFps = e.target.checked));
$('quality').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.quality = b.dataset.v;
  pick('quality', settings.quality);
  applyQuality();
});
$('settings-done').addEventListener('click', () => {
  saveSettings(settings);
  $('settings').hidden = true;
  $(settingsFrom).hidden = false;
});

// pause + results buttons
$('resume-btn').addEventListener('click', () => {
  $('pause').hidden = true;
  requestLock();
});
$('restart-btn').addEventListener('click', startMatch);
$('quit-btn').addEventListener('click', toMenu);
$('again-btn').addEventListener('click', startMatch);
$('menu-btn').addEventListener('click', toMenu);

// buttons shouldn't keep keyboard focus (Space would click them again)
document.addEventListener('click', (e) => e.target.closest?.('button')?.blur());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing' && !paused && !TEST) {
    input.unlock();
    onUnlock();
  }
});

// ---------------- boot ----------------
ensureWorld(settings.style);
applyQuality();
refreshMenu();
$('loading').hidden = true;
requestAnimationFrame(frame);

// hooks for the automated tests
window.__ns = {
  ready: true,
  get sim() { return sim; },
  get player() { return player; },
  get state() { return state; },
  settings,
  start: (opts = {}) => {
    Object.assign(settings, opts);
    if (opts.quality) applyQuality();
    startMatch();
  },
  look: (yaw, pitch) => {
    player.m.yaw = yaw;
    player.m.pitch = pitch;
  },
  draw: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
  renderer,
  setPaused: (v) => (paused = v),
  get fx() { return effects; },
  get scene() { return world.scene; },
  get world() { return world; },
  sanitize: (on) => sanitizePass && (sanitizePass.enabled = on),

  // test: render the 3D scene into a float image (like High's glow pass sees it) and look for broken pixels
  probeHDR: () => {
    const w = 320;
    const h = 180;
    const rt = new WebGLRenderTarget(w, h, { type: FloatType });
    renderer.setRenderTarget(rt);
    renderer.render(world.scene, camera);
    const buf = new Float32Array(w * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    renderer.setRenderTarget(null);
    rt.dispose();
    let nan = 0;
    let inf = 0;
    let over = 0;
    let max = 0;
    for (const v of buf) {
      if (Number.isNaN(v)) nan++;
      else if (!Number.isFinite(v)) inf++;
      else {
        if (v > 65000) over++;
        if (v > max) max = v;
      }
    }
    return { nan, inf, over, max: Math.round(max) };
  },
  get chars() { return characters; },
  vm: viewmodel,
};
