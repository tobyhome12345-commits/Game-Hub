// =============================================================
//  TURBO DRIFT — main game file
// =============================================================
//  States: loading → menu → drive (⇄ paused)
//  Physics runs at a fixed 120 steps a second (core/sim.js); the
//  picture is drawn as often as the screen refreshes, blending
//  between the last two steps so it always looks smooth.
// =============================================================

import {
  WebGLRenderer, PerspectiveCamera, Scene, Fog, HemisphereLight, DirectionalLight, PointLight, Color, NeutralToneMapping, ACESFilmicToneMapping, Vector2,
} from 'three';
import { createFx } from './render/fx.js';
import { createAudio } from './audio.js';
import { TRACK as CITY, heightAt, whereIs } from './core/track.js';
import { createSim, stepSim, resetCar, restart, setVehicle, STEP } from './core/sim.js';
import { wetness, ROAD } from './core/surface.js';
import { CARS, CAR_LIST, CLASSES, DEFAULT_CAR, carSpec, carT, measureCar } from './core/cars.js';
import { tuneFor, pickOf, isStock, tuneSteps, TUNE_PRESETS } from './core/tune.js';
import { makeHandling } from './core/handling.js';
import { createWorld } from './render/world.js';
import { createReflection } from './render/reflect.js';
import { createCarView, PAINTS, GLOWS } from './render/car.js';
import { KIT, LIVERIES, DECAL_COLORS, LOOK_PRESETS, cleanLook, randomLook, isStockLook } from './core/looks.js';
import { createMarker } from './render/marker.js';
import { createChaseCam, CAM } from './camera.js';
import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createCityEnv, createDayEnv } from './render/env.js';
import { createGarage } from './render/garage.js';
import { createSun, shadeAt, CASTERS } from './render/sun.js';
import { SUN_DIR } from './render/worldMat.js';
import { createDrift, stepDrift, resetDrift, bank, bankProgress } from './core/drift.js';
import { MODES, MODE_LIST } from './core/modes.js';
import { RACES, RACE_BY_ID, MEDALS, ZONES, raceRoute, medalFor, paceFor, createRace, stepRace, createRush, stepRush, createZones, stepZones } from './core/races.js';
import { PAR } from './core/par.js';
import { BATTLES, BATTLE_BY_ID, RIVALS, RIVAL_BY_ID, rivalOpen, createBattle, startRun, stepBattle, judgeScore, rivalScore } from './core/battle.js';
import { CHASE, COP_CAR, createChase, stepChase } from './core/chase.js';
import { placeCar } from './core/car.js';
import { wallGap } from './core/collide.js';
import { fmtPts, fmtTime, fmtDist } from './hud.js';
import { createMaps } from './ui/map.js';
import { loadSettings, change, buildPanel, HANDLING_SECTIONS, isHandling, TIMES } from './ui/settings.js';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');

// ---------- saved settings (never crash if storage is blocked) ----------
const store = {
  get(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem('turbo-drift:' + key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    if (TEST) return;
    try {
      localStorage.setItem('turbo-drift:' + key, JSON.stringify(value));
    } catch {
      /* private mode — fine */
    }
  },
};
// ---------- the map: Neon Bay (the city) or Mt. Hayate (the mountain pass, loaded only when picked) ----------
const MAPS = ['bay', 'touge'];
const QS = new URLSearchParams(location.search);
let mapId = (TEST && QS.get('map')) || store.get('map', 'bay');
if (!MAPS.includes(mapId)) mapId = 'bay';
const MOUNT = mapId === 'touge';
const mountRender = MOUNT ? import('./render/mountain.js') : null; // (starts loading straight away, alongside the core)
const TRACK = MOUNT ? (await import('./core/mountain.js')).buildMountain() : CITY;
const MOUNT_MODES = new Set(['free', 'score']); // (races, battles, chases + rush / zones are set in the city's streets)
// switching maps reloads the page (each map builds its whole world once)
function setMap(id) {
  if (id === mapId || !MAPS.includes(id)) return;
  store.set('map', id);
  if (TEST) QS.set('map', id), (location.search = QS.toString());
  else location.reload();
}
// graphics + display + game options (see ui/settings.js); paint + underglow are saved on their own
const savedGfx = store.get('gfx', null);
const settings = loadSettings(savedGfx, store.get('quality', null), matchMedia('(pointer: coarse)').matches);
if (!savedGfx) {
  change(settings, 'handling', store.get('handling', 'arcade'));
  settings.sound = store.get('sound', true);
}
const paint = { hex: store.get('paint', PAINTS[0].hex), glow: store.get('glow', GLOWS[0].hex) };
// the Drift Battle rival ladder: ladder[rivalId] = { won, played }. Beating a rival wins its car: until then
// that car is locked in the garage (test mode can drive anything). (Old saves: a win vs KAZE counts for KAZE.)
const ladder = store.get('ladder', null) || {};
{
  const old = store.get('battles', {});
  const oldWins = Object.values(old).reduce((a, r) => a + (r.won || 0), 0);
  if (oldWins && !ladder.kaze) (ladder.kaze = { won: oldWins, played: Object.values(old).reduce((a, r) => a + (r.played || 0), 0) }), store.set('ladder', ladder);
}
const CAR_RIVAL = Object.fromEntries(RIVALS.map((r) => [r.car, r]));
const chaseRec = store.get('chase', null) || { heat: 0, played: 0, escapes: 0 }; // Cop Chase: best heat reached (Heat 4 wins the Interceptor)
const COP_UNLOCK = 4;
const carLocked = (id) => !TEST && (id === COP_CAR ? (chaseRec.heat || 0) < COP_UNLOCK : !!CAR_RIVAL[id] && !ladder[CAR_RIVAL[id].id]?.won);
const lockText = (id) => (id === COP_CAR ? [`REACH HEAT ${COP_UNLOCK}`, `Reach Heat ${COP_UNLOCK} in Cop Chase to win this car`] : [`BEAT ${CAR_RIVAL[id].name}`, `Beat ${CAR_RIVAL[id].name} in Drift Battle to win this car`]);
const ladderOpen = (i) => rivalOpen(ladder, i) || !!ladder[RIVALS[i].id]?.won;
// Themed modes (switches on the main menu): each is ITS car in ITS town. Neither exists outside it: the car isn't
// in the normal garage and the town isn't a normal time of day. Races + battles stay in the normal city (their
// par times + rivals are for it). Only one theme at a time.
//  • Brainrot Mode (one switch + a picker; the pause screen / N key flips between them while driving):
//     – tung: the Tung Tung Sahur cart in Tung Tung Town (a wooden city, plank roads, sahur dawn)
//     – huss: the Huss Runner in Huss Valley (a party town at dusk, running-track roads, giant panting runners)
//  • Holiday Mode (same idea):
//     – xmas: the Jingle Ute in Christmas Town (snow, festive houses, twinkling lights, Christmas trees, snowy dusk)
//     – hall: the Jack-O-Rod in Pumpkin Hollow (a Halloween town under the moon, leafy roads, dead trees with jack-o'-lanterns)
const THEMES = {
  tung: {
    car: 'tung', road: 'wood', prefix: 'TUNG ', horn: 'tung', group: 'brainrot', name: '🪵 Tung Tung Town',
    tagline: 'TUNG TUNG TOWN · WOODEN ROADS · SAHUR DAWN', cruise: 'Cruise Tung Tung Town · chain drifts for TUNGs',
    roadText: '🪵 Wooden plank road (Tung Tung Town): polished boards, slick grip, long slides — tung tung tung!',
    hello: '🪵 TUNG TUNG TUNG SAHUR! Welcome to Tung Tung Town', always: '🪵 Tung Tung Town is always sahur dawn',
    calls: { 2: 'TUNG!', 3: 'TUNG TUNG!', 4: 'TUNG TUNG TUNG!', 5: 'TUNG TUNG TUNG SAHUR!' }, more: 'SAHUR', trans: 'TUNG-SITION!', close: 'BONK CLOSE!',
    sky: ['#ffc8a0', '#8a6040', '#ffc08a'], exposure: 0.92,
  },
  huss: {
    car: 'huss', road: 'track', prefix: 'HUSS ', horn: 'huss', group: 'brainrot', name: '🏃 Huss Valley',
    tagline: "HUSS VALLEY · EVERYBODY'S PARTYING · EXCEPT YOU", cruise: 'Cruise Huss Valley · everybody is partying except you · huss huss huss',
    roadText: '🏃 Rubber running track (Huss Valley): full grip — no party, only cardio',
    hello: '🏃 HUSS HUSS HUSS! In this town everybody goes out partying… except you', always: '🏃 Huss Valley is always party time',
    calls: { 2: 'HUSS!', 3: 'HUSS HUSS!', 4: 'HUSS HUSS HUSS!', 5: 'NO PARTY, ONLY HUSS!' }, more: 'HUSS', trans: 'HUSS-SITION!', close: 'NO DAYS OFF!',
    sky: ['#d0a8f0', '#6a3a70', '#ffb0d0'], exposure: 0.92,
  },
  xmas: {
    car: 'ute', road: 'snow', prefix: 'SNOWY ', horn: 'jingle', group: 'holiday', name: '🎄 Christmas Town',
    tagline: 'CHRISTMAS TOWN · SNOWY ROADS · CHRISTMAS EVE', cruise: 'Cruise Christmas Town · chain drifts for HO HO HOs',
    roadText: '❄ Packed snow (Christmas Town): very slippery — brake early, and the drifts last forever',
    hello: '🎄 HO HO HO! Welcome to Christmas Town', always: '🎄 Christmas Town is always Christmas Eve',
    calls: { 2: 'HO!', 3: 'HO HO!', 4: 'HO HO HO!', 5: 'MERRY DRIFTMAS!' }, more: 'JINGLE', trans: 'SLEIGH-SITION!', close: 'NICE LIST!',
    sky: ['#b8c8f0', '#c8d0e8', '#ffd0a8'], exposure: 0.9,
  },
  hall: {
    car: 'jack', road: 'leaves', prefix: 'SPOOKY ', horn: 'spooky', group: 'holiday', name: '🎃 Pumpkin Hollow',
    tagline: 'PUMPKIN HOLLOW · LEAFY ROADS · HALLOWEEN NIGHT', cruise: 'Cruise Pumpkin Hollow · chain drifts for BOOs',
    roadText: '🍂 Fallen leaves (Pumpkin Hollow): a little slick — the tail steps out easily and slides run long',
    hello: '🎃 BOO! Welcome to Pumpkin Hollow', always: '🎃 Pumpkin Hollow is always Halloween night',
    calls: { 2: 'BOO!', 3: 'BOO BOO!', 4: 'SPOOKY!', 5: 'HAPPY HALLOWEEN!' }, more: 'BOO', trans: 'SPOOK-SITION!', close: 'TOO CLOSE TO THE CRYPT!',
    sky: ['#9a8ad0', '#3a2a40', '#ffa060'], exposure: 0.95,
  },
};
// Brainrot + Holiday Mode on Mt. Hayate: the same themes (car, road, sky, calls), with mountain names
const MOUNT_THEMES = {
  tung: {
    name: '🪵 Tung Tung Peak', pick: ['🪵 TUNG TUNG PEAK', 'Tung Tung Sahur cart · plank pass · sahur dawn on the mountain'],
    tagline: 'TUNG TUNG PEAK · 12 KM PLANK PASS · SAHUR DAWN', cruise: 'Cruise the Tung Tung Peak pass · chain drifts for TUNGs',
    roadText: '🪵 Wooden plank pass (Tung Tung Peak): polished boards, slick grip, long slides down the hairpins — tung tung tung!',
    hello: '🪵 TUNG TUNG TUNG SAHUR! Welcome to Tung Tung Peak', always: '🪵 Tung Tung Peak is always sahur dawn',
  },
  huss: {
    name: '🏃 Huss Hill', pick: ['🏃 HUSS HILL', "Huss Runner · a 12 km running track up the mountain · everybody's partying except you"],
    tagline: "HUSS HILL · 12 KM OF CARDIO · EVERYBODY'S PARTYING EXCEPT YOU", cruise: 'Cruise Huss Hill · everybody is partying except you · huss huss huss',
    roadText: '🏃 Rubber running track (Huss Hill): full grip, all uphill — no party, only cardio',
    hello: '🏃 HUSS HUSS HUSS! Everybody went partying… you went up the mountain', always: '🏃 Huss Hill is always party time',
  },
  xmas: {
    name: '🎄 Christmas Peak', pick: ['🎄 CHRISTMAS PEAK', 'Jingle Ute · a 12 km snowy pass · frozen lake · fairy lights'],
    tagline: 'CHRISTMAS PEAK · 12 KM SNOWY PASS · CHRISTMAS EVE', cruise: 'Cruise the Christmas Peak pass · chain drifts for HO HO HOs',
    roadText: '❄ Packed snow (Christmas Peak): very slippery — brake early for the hairpins, and the drifts last forever',
    hello: '🎄 HO HO HO! Welcome to Christmas Peak', always: '🎄 Christmas Peak is always Christmas Eve',
  },
  hall: {
    name: '🎃 Pumpkin Pass', pick: ['🎃 PUMPKIN PASS', "Jack-O-Rod · a 12 km leafy pass · dead trees · Halloween night"],
    tagline: 'PUMPKIN PASS · 12 KM OF LEAFY ROAD · HALLOWEEN NIGHT', cruise: 'Cruise Pumpkin Pass · chain drifts for BOOs',
    roadText: '🍂 Fallen leaves (Pumpkin Pass): a little slick — the tail steps out easily and slides run long',
    hello: '🎃 BOO! Welcome to Pumpkin Pass', always: '🎃 Pumpkin Pass is always Halloween night',
  },
};
if (MOUNT) for (const k in MOUNT_THEMES) Object.assign(THEMES[k], MOUNT_THEMES[k]);
const THEME_MODES = new Set(['free', 'score', 'rush', 'zones']);
const THEME_CARS = new Set(Object.values(THEMES).map((t) => t.car));
let theme = store.get('theme', null) ?? (store.get('tungMode', false) ? 'tung' : ''); // (old saves: the Tung switch)
if (!THEMES[theme]) theme = '';
const TH = () => THEMES[theme] || null;
// theme groups: one main-menu switch + a picker each; the pause button / N key flips between the group's towns
const GROUPS = {
  brainrot: { btn: 'brainrot-mode', picks: 'brainrot-picks', icon: '🧠', def: 'tung' },
  holiday: { btn: 'holiday-mode', picks: 'holiday-picks', icon: '🎁', def: 'xmas' },
};
const members = (g) => Object.keys(THEMES).filter((id) => THEMES[id].group === g);
const GROUP = () => TH()?.group || '';
const nextIn = (g) => { const m = members(g); return m[(m.indexOf(theme) + 1) % m.length]; };
const groupPick = {}; // (the last town picked in each group, saved under the group's name)
for (const g in GROUPS) groupPick[g] = members(g).includes(store.get(g, GROUPS[g].def)) ? store.get(g, GROUPS[g].def) : GROUPS[g].def;
let normalCar = store.get('car', DEFAULT_CAR);
if (!CARS[normalCar] || carLocked(normalCar) || THEME_CARS.has(normalCar)) normalCar = DEFAULT_CAR;
let carId = theme ? THEMES[theme].car : normalCar; // the vehicle (garage)
const tunes = store.get('tunes', {}) || {}; // garage tuning per car: { carId: { lock: 2, rear: -1, … } } (tune.js)
const tuneOf = (id) => tunes[id] || {};
const looks = store.get('looks', {}) || {}; // body shop per car: { carId: look } (core/looks.js; free, looks only)
const lookOf = (id) => cleanLook(looks[id]);
function saveSettings() {
  store.set('gfx', settings);
}

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = NeutralToneMapping;
renderer.toneMappingExposure = 1;
renderer.info.autoReset = false; // count every pass of a frame (mirror + scene + post)
const frameInfo = { calls: 0, tris: 0, mirror: 0, shadow: 0 };
const scene = new Scene();
scene.fog = new Fog('#14132a', 80, 700);
const camera = new PerspectiveCamera(62, 1, 0.15, 2200);
let composer = null;
let fx = null;
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  composer?.setSize(innerWidth, innerHeight);
  fx?.setScale(innerHeight * renderer.getPixelRatio());
  viewOffset = null;
}
let viewOffset = null;
addEventListener('resize', resize);

let world = null;
let refl = null;
let sun = null;
let lensPass = null;
let bloomPass = null;
let postKey = '';
let postMods = null;
let hud = null;
let audio = null;
// render scale: values ≥ 1 are capped at the screen's own pixel density
function pixelRatio() {
  const dpr = devicePixelRatio || 1;
  return settings.res >= 1 ? Math.min(dpr, settings.res) : settings.res * Math.min(dpr, 1);
}
// sun-shadow map size → how far round the view it reaches (half width, m)
const SHADOW_R = { 0: 0, 1024: 110, 2048: 170, 4096: 240 };
let dayEnv = null;
let roadShown = -1; // the road wetness the HUD + garage show
const isDay = () => !!theme || settings.time === 'day'; // (the themed towns are lit like the day: sun + shadows, no rain / mirror)
function applyGraphics() {
  renderer.setPixelRatio(pixelRatio());
  resize();
  const day = isDay();
  world.setFar(settings.far);
  world.setDay(day, theme);
  world.props.setTheme(theme);
  audio?.setTheme(theme);
  hud?.setTheme(TH()?.prefix);
  world.setEffects({ drops: settings.drops, beams: settings.beams, steam: settings.particles !== 'low' });
  world.setRain(settings.rain);
  world.storm.on = !day && settings.lightning && settings.rain > 0;
  sim.road = TH()?.road || ''; // a themed town's road: plank (wood) / snow (surface.js ROAD)
  // the road under the tyres: soaked on a rainy night, damp with the rain off, dry in the sun
  // (only time of day + rain decide it, never the graphics quality)
  const wet = wetness(day, settings.rain);
  const roadKey = theme ? theme : wet;
  if (roadKey !== roadShown) {
    const first = roadShown < 0; // (the first time, the garage isn't built yet: it draws itself a little later)
    roadShown = roadKey;
    sim.wet = wet;
    hud.setRoad(wet, sim.road);
    if (!first) renderGarage();
  }
  audio?.setRain(day ? 0 : settings.rain, !day);
  // wet-street mirror at night, sun shadows by day
  refl.setOn(!day && !MOUNT && settings.mirror > 0, settings.mirror); // (the mountain road has no mirror pass: gloss + puddles only)
  sun.setQuality(settings.shadows, SHADOW_R[settings.shadows] ?? 170);
  sun.setOn(day && settings.shadows > 0);
  // the car: what its paint reflects + its lights
  if (day) dayEnv ||= createDayEnv(renderer, SUN_DIR);
  carView.setDay(day, day ? dayEnv : env);
  rival?.view.setDay(day, day ? dayEnv : env);
  for (const v of copPool) v.view.setDay(day, day ? dayEnv : env);
  fx?.setDay(day);
  // night: Neutral keeps neon saturated. Day: ACES = a sunny, contrasty film curve
  // (Neutral's toe would turn sunny-day shade into navy blue)
  renderer.toneMapping = day ? ACESFilmicToneMapping : NeutralToneMapping;
  renderer.toneMappingExposure = TH()?.exposure ?? (day ? 0.86 : 1);
  scene.fog.color.copy(world.fogColor);
  if (day) {
    const sk = TH()?.sky || ['#b8d0f0', '#8a857a', '#fff1dc'];
    hemi.color.set(sk[0]);
    hemi.groundColor.set(sk[1]);
    moon.color.set(sk[2]);
    moon.position.copy(SUN_DIR);
    for (const L of lampLights) L.intensity = 0;
  } else {
    hemi.color.copy(skyBase);
    hemi.groundColor.set('#1a1030');
    moon.color.set('#d8dcff');
    moon.position.set(-0.4, 1, -0.6);
  }
  $('tagline').textContent = TH() ? TH().tagline : MOUNT ? `MT. HAYATE · 12 KM PASS · ${day ? 'SUNNY DAY' : 'NIGHT RAIN'}` : `NEON BAY · 34 DISTRICTS · ${day ? 'SUNNY DAY' : 'NIGHT RAIN'}`;
  document.body.classList.toggle('day', day);
  document.body.classList.toggle('tung', theme === 'tung');
  document.body.classList.toggle('xmas', theme === 'xmas');
  document.body.classList.toggle('huss', theme === 'huss');
  document.body.classList.toggle('hall', theme === 'hall');
  renderTimes();
  // the car + particles use three's fog: keep it matched to the city's
  scene.fog.near = world.fogNear;
  scene.fog.far = world.fogFar;
  fx?.setQuality(settings.particles);
  CAM.fov = settings.fov;
  CAM.fovFast = settings.fov + 18;
  CAM.shake = settings.shake ? 1 : 0;
  if (hud) {
    hud.setUnits(settings.units);
    hud.el.fps.hidden = !settings.fps;
  }
  setupPost();
}
// bloom (neon glow) and/or lens effects → post-processing, loaded only when picked
async function setupPost() {
  const key = `${settings.bloom}|${settings.lens}`;
  if (!settings.bloom && !settings.lens) {
    composer?.dispose();
    composer = null;
    lensPass = null;
    postKey = '';
    return;
  }
  if (composer && postKey === key) {
    composer.setPixelRatio(pixelRatio());
    composer.setSize(innerWidth, innerHeight);
    tunePost();
    return;
  }
  postMods ||= Promise.all([
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
    import('three/addons/postprocessing/ShaderPass.js'),
    import('./render/post.js'),
  ]);
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }, { LensShader }] = await postMods;
  if (`${settings.bloom}|${settings.lens}` !== key || (composer && postKey === key)) return; // changed while loading
  composer?.dispose();
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = settings.bloom ? new UnrealBloomPass(new Vector2(innerWidth / 2, innerHeight / 2), 0.6, 0.5, 0.82) : null;
  if (bloomPass) composer.addPass(bloomPass);
  lensPass = null;
  if (settings.lens) {
    lensPass = new ShaderPass(LensShader);
    composer.addPass(lensPass);
  }
  composer.addPass(new OutputPass());
  composer.setPixelRatio(pixelRatio());
  composer.setSize(innerWidth, innerHeight);
  postKey = key;
  tunePost();
}
// by day only really bright things (the sun, glints on glass) glow
function tunePost() {
  const day = isDay();
  if (bloomPass) {
    const xm = theme === 'xmas' || theme === 'huss' || theme === 'hall'; // (fairy lights / disco lights / jack-o'-lanterns glow at dusk)
    bloomPass.strength = xm ? 0.55 : day ? 0.35 : 0.6;
    bloomPass.radius = xm ? 0.5 : day ? 0.4 : 0.5;
    bloomPass.threshold = xm ? 1.05 : day ? 1.5 : 0.82;
  }
  if (lensPass) {
    lensPass.uniforms.uAmount.value = day ? 0.6 : 1;
    lensPass.uniforms.uNight.value = day ? 0 : 1;
  }
}
const env = createCityEnv(renderer);
const hemi = new HemisphereLight('#bdbbe6', '#1a1030', 1.1);
scene.add(hemi);
const moon = new DirectionalLight('#d8dcff', 1.6);
moon.position.set(-0.4, 1, -0.6);
scene.add(moon);

// ---------- game objects ----------
const sim = createSim(TRACK, { handling: settings.handling, car: carId, T: carT(carId, tuneOf(carId)) });
const car = sim.car;
world = MOUNT ? (await mountRender).createMountainWorld(scene, TRACK) : createWorld(scene, TRACK, sim.props);
refl = createReflection(renderer, world.U);
refl.skip(world.rain.mesh, world.splash.mesh, world.beams.mesh, world.steam.pts);
refl.pointSize(world.glow.material.uniforms.uScale);
refl.onPass = (on) => world.mirrorPass(on, camera.position, settings.mirror < 0.5 ? 300 : settings.mirror < 0.7 ? 420 : 560);
// sun shadows: the city, every prop and the car cast them
sun = createSun(renderer, world.U);
sun.cast(world.city.group, ...world.props.meshes);
let carView = null;
const copPool = []; // Cop Chase car views: { view, cop, prev, pose, hit, who }
let rival = null; // the Drift Battle rival: { sim, view, prev, pose, hit } (made when a battle starts)
// build the model for the current vehicle (again when you swap in the garage)
function mountCar() {
  carView?.dispose();
  carView = createCarView(env, { U: world.U, paint: paint.hex, car: carId, T: car.T });
  carView.setSiren(carId === COP_CAR); // (drive the Interceptor: its light bar flashes)
  carView.setGlow(paint.glow);
  carView.setLook(lookOf(carId));
  scene.add(carView.root);
  for (const m of carView.casters) m.layers.enable(CASTERS);
  refl.skip(...carView.beams, ...carView.flares);
}
mountCar();
const marker = createMarker();
scene.add(marker.mesh);
// Drift Zones: a wide, low ring of pink light round the zone
const chaseEl = { stars: $('heat-stars'), heat: document.querySelector('#chase-box .heat'), bust: $('bust-fill'), bustBar: document.querySelector('.cbar.bust'), lose: $('lose-fill') };
const zoneRing = createMarker('#ff3d9a', { r: ZONES.r, h: 14, seg: 72 });
scene.add(zoneRing.mesh);
// the car is lit by the 2 nearest street lamps (2 pooled lights, always in the scene → no shader rebuilds)
const lampLights = [0, 1].map(() => {
  const L = new PointLight('#ffffff', 0, 0, 2);
  scene.add(L);
  return L;
});
const skyBase = new Color('#bdbbe6');
const tint = new Color();
const cam = createChaseCam(camera, TRACK);
fx = createFx(scene, settings.particles);
if (MOUNT) fx.setGround(TRACK.heightFn);
refl.skip(...fx.noMirror);
refl.pointSize(...fx.pointSizes);
if (TEST) window.__fx = fx;
fx.setScale(innerHeight * renderer.getPixelRatio());
audio = createAudio();
audio.setOn(settings.sound);
world.storm.thunder = (delay) => audio.thunder(delay);
hud = createHud(car.T);
cam.setCar(carSpec(carId), car.T);
audio.setCar(carSpec(carId).sound);
const maps = createMaps(TRACK);
const input = createInput({ onPause: togglePause, onReset: manualReset, onMute: toggleSound, onMap: toggleMap, onTime: () => toggleTime(true), onHorn: () => game.state === 'drive' && !game.paused && audio.sfx.horn(carSpec(carId).sound.horn || (car.T.mass > 2000 ? 'air' : 'beep')) });
applyGraphics();

const game = { state: 'loading', paused: false, acc: 0, mode: MODES[store.get('mode', 'free')] ? store.get('mode', 'free') : 'free', count: 0, timeLeft: 0, flash: 0, flashKind: '' };
if (MOUNT && !MOUNT_MODES.has(game.mode)) game.mode = 'free';
const D = createDrift();
const bests = store.get('bests', {}); // { free: n, score: n, rush: n, zones: n }
// time trials: trials[raceId][carId] = { t: best time (s), bonus: best drift bonus, splits: [gate times of the best run] }
const trials = store.get('trials', {});
const ROUTES = Object.fromEntries(RACES.map((r) => [r.id, raceRoute(CITY, r)])); // (races are set in Neon Bay's streets)
game.raceId = RACE_BY_ID[store.get('race', '')] ? store.get('race', '') : RACES[0].id;
game.battleId = BATTLE_BY_ID[store.get('battle', '')] ? store.get('battle', '') : BATTLES[0].id;
const battles = store.get('battles', {}); // { courseId: { won, played, best } }
game.battle = null;
// which rival you battle: the saved one if it's open, else the first open one you haven't beaten
{
  const saved = RIVALS.findIndex((r) => r.id === store.get('rival', ''));
  const next = RIVALS.findIndex((r, i) => ladderOpen(i) && !ladder[r.id]?.won);
  game.rivalId = RIVALS[saved >= 0 && ladderOpen(saved) ? saved : next >= 0 ? next : RIVALS.length - 1].id;
}
// the battle rival: its own sim (same road) + its own car model, made when a battle starts
function dropRival() {
  if (!rival) return;
  refl.unskip(rival.view.root);
  rival.view.dispose();
  scene.remove(rival.view.root);
  rival = null;
}
function makeRival(B) {
  dropRival();
  const rs = createSim(TRACK, { handling: 'arcade', car: B.rival.car, wet: sim.wet }); // (the rival drives its OWN car, stock)
  const view = createCarView(env, { U: world.U, paint: B.rival.paint, car: B.rival.car, T: rs.car.T });
  view.setGlow(B.rival.glow);
  view.setDay(isDay(), isDay() ? dayEnv : env);
  scene.add(view.root);
  for (const m of view.casters) m.layers.enable(CASTERS);
  refl.skip(view.root); // (not drawn again in the wet-road mirror: keeps the draw calls in check)
  rival = { sim: rs, view, prev: { x: 0, z: 0, h: 0 }, pose: { x: 0, z: 0, h: 0 }, hit: { scrape: 0, impact: 0, x: 0, z: 0, nx: 0, nz: 0 } };
  return rs;
}
// Cop Chase: one car view per cop (a pool, so new cops don't rebuild a model mid-chase): copPool (above)
function copView(cop) {
  let v = copPool.find((p) => !p.cop);
  if (!v) {
    const view = createCarView(env, { U: world.U, paint: '#eef0f6', car: COP_CAR, T: carSpec(COP_CAR).T });
    view.setGlow('#3a7bff');
    view.setSiren(true);
    scene.add(view.root); // (no sun shadow + not drawn again in the wet-road mirror: up to 4 cops stay cheap)
    refl.skip(view.root);
    v = { view, cop: null, prev: { x: 0, z: 0, h: 0 }, pose: { x: 0, z: 0, h: 0 }, hit: { scrape: 0, impact: 0, x: 0, z: 0, nx: 0, nz: 0 }, who: 2 + copPool.length };
    copPool.push(v);
  }
  v.view.setDay(isDay(), isDay() ? dayEnv : env);
  const c = cop.sim.car;
  v.cop = cop;
  v.prev.x = v.pose.x = c.x;
  v.prev.z = v.pose.z = c.z;
  v.prev.h = v.pose.h = c.h;
  v.view.root.visible = true;
  return v;
}
function freeCop(cop) {
  const v = copPool.find((p) => p.cop === cop);
  if (!v) return;
  v.cop = null;
  v.view.root.visible = false;
}
function dropCops() {
  for (const v of copPool) (v.cop = null), (v.view.root.visible = false);
  maps.state.cops = null;
  audio.setSiren(0);
}
function syncRival() {
  if (!rival) return;
  const c = rival.sim.car;
  rival.prev.x = rival.pose.x = c.x;
  rival.prev.z = rival.pose.z = c.z;
  rival.prev.h = rival.pose.h = c.h;
}
game.race = game.rush = game.zones = null;
game.timeBefore = null; // the time of day to go back to after a race forced its own
const fmtRace = (t) => {
  t = Math.max(0, t);
  const m = Math.floor(t / 60);
  const r = t - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
};
const parOf = (raceId) => PAR[raceId]?.[carId] || 0;
const prev = { x: car.x, z: car.z, h: car.h };
const pose = { x: car.x, z: car.z, h: car.h };
let testInput = null;
const frameHit = { scrape: 0, impact: 0, x: 0, z: 0, nx: 0, nz: 0 };

// ---------- menus ----------
const screens = ['menu', 'pause', 'results'];
function show(id) {
  for (const sc of screens) $(sc).hidden = sc !== id;
  // the settings panel lives in whichever screen is open
  if (id === 'menu') $('menu-settings').appendChild(setBox), $('menu-handling').appendChild(handBox);
  if (id === 'pause') $('pause-settings').appendChild(setBox), $('pause-handling').appendChild(handBox);
  $('hud').hidden = id !== null && id !== 'pause' ? true : game.state !== 'drive';
  updateTouch();
}
function updateTouch() {
  document.body.classList.toggle('touch-mode', input.isTouch);
  $('touch').hidden = !(input.isTouch && game.state === 'drive' && !game.paused);
}
input.onModeChange = updateTouch;

// tabs: <nav data-tab> buttons switch the <section data-tab> next to them
function tabs(navId, onTab) {
  const nav = $(navId);
  const root = nav.parentElement;
  const pick = (id) => {
    for (const b of nav.children) b.classList.toggle('on', b.dataset.tab === id);
    for (const sec of root.querySelectorAll('section.tab')) sec.hidden = sec.dataset.tab !== id;
    onTab?.(id);
  };
  for (const b of nav.children) b.addEventListener('click', () => pick(b.dataset.tab));
  return pick;
}
const menuTab = tabs('menu-tabs', (id) => {
  game.menuTab = id;
  if (id === 'garage') renderGarage(), openStudio();
});

// garage studio: a neon showroom with your car on a turntable (built the first time you open the garage)
let studio = null;
let studioCar = null;
function openStudio() {
  if (!studio) {
    studio = createGarage(renderer, env);
    studio.bind($('studio-drag'));
    studio.bind($('stage'));
  }
  if (studioCar !== carId) {
    studioCar = carId;
    studio.setCar(carId, car.T, paint.hex, paint.glow, lookOf(carId));
  }
}
const studioOn = () => !!studio && game.state === 'menu' && game.menuTab === 'garage' && !$('menu').hidden;
const studioRect = { x: 0, y: 0, w: 0, h: 0 };
function placeStudio() {
  if (innerWidth > 760) {
    const r = $('menu').querySelector('.side').getBoundingClientRect();
    studioRect.x = r.right;
    studioRect.y = innerHeight * 0.02;
    studioRect.w = innerWidth - r.right;
    studioRect.h = innerHeight * 0.9;
  } else {
    const r = $('stage').getBoundingClientRect();
    studioRect.x = r.left;
    studioRect.y = r.top;
    studioRect.w = r.width;
    studioRect.h = r.height;
  }
  return studioRect;
}
const pauseTab = tabs('pause-tabs');

// the settings + handling panels (built once, moved between the menu and pause screens)
const setBox = document.createElement('div');
const handBox = document.createElement('div');
// handling: builds the car's help layers from the preset / feel picks, live (same physics underneath)
function setHandling() {
  car.handling = settings.handling;
  car.H = makeHandling(settings);
  modeLabel();
}
// the HUD's mode name (+ a SIM / CUSTOM tag, so you always know which handling you're on)
function modeLabel() {
  const tag = { sim: ' · SIM', custom: ' · CUSTOM' }[settings.handling] || '';
  hud.el.mode.textContent = MODES[game.mode].name.toUpperCase() + tag;
}
function onSetting(key, value) {
  if (!change(settings, key, value).length) return;
  if (key === 'sound') audio.setOn(value);
  saveSettings();
  setPanel.refresh();
  handPanel.refresh();
  if (isHandling(key)) setHandling();
  else if (key !== 'sound') applyGraphics();
}
// neon night ⇄ sunny day (menu buttons, pause button, N key)
function renderTimes() {
  const box = $('times');
  if (!box) return;
  if (!box.children.length) {
    const blurb = { night: 'Rain, neon, wet streets', day: 'Dry roads, sun + shadows' };
    const icon = { night: '🌙', day: '☀️' };
    for (const [id, name] of TIMES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.time = id;
      b.className = 'mode time';
      b.innerHTML = `<b>${icon[id]} ${name.toUpperCase()}</b><small>${blurb[id]}</small>`;
      b.addEventListener('click', () => onSetting('time', id));
      box.appendChild(b);
    }
  }
  for (const b of box.children) b.classList.toggle('on', b.dataset.time === settings.time);
  const tb = $('time-btn');
  if (tb) {
    const g = GROUP();
    const other = g ? THEMES[nextIn(g)] : null;
    tb.textContent = other ? `${GROUPS[g].icon} Switch to ${other.name}` : isDay() ? '🌙 Switch to neon night' : '☀️ Switch to sunny day';
    tb.hidden = !!theme && !other; // (a themed town has its own fixed time; Brainrot / Holiday Mode flip between their towns)
  }
  for (const g in GROUPS) {
    const on = GROUP() === g;
    $(GROUPS[g].btn).classList.toggle('on', on);
    $(GROUPS[g].picks).hidden = !on;
    for (const b of $(GROUPS[g].picks).children) b.classList.toggle('on', b.dataset.th === theme);
  }
}
function toggleTime(fromKey = false) {
  if (GROUP()) {
    // Brainrot / Holiday Mode: N / the pause button flips between its towns (+ their cars)
    setTheme(nextIn(GROUP()));
    return;
  }
  if (theme) {
    toast(TH().always, 1.6);
    return;
  }
  if (game.race && game.state === 'drive') {
    toast(game.race.route.race.road === 'wet' ? '💧 This race is on the wet night road' : '☀ This race is on the dry day road', 1.6);
    return;
  }
  onSetting('time', isDay() ? 'night' : 'day');
  if (fromKey) toast(isDay() ? '☀️ Sunny day' : '🌙 Neon night', 1.4);
}
$('time-btn').addEventListener('click', () => toggleTime());
const setPanel = buildPanel(setBox, settings, onSetting);
const handPanel = buildPanel(handBox, settings, onSetting, HANDLING_SECTIONS);
setHandling(); // (a saved Custom setup)

// garage: paint + underglow
function swatches(boxId, list, current, onPick) {
  const box = $(boxId);
  box.innerHTML = '';
  for (const p of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch' + (p.hex === current() ? ' on' : '');
    b.innerHTML = `<i style="background:${p.hex || 'repeating-linear-gradient(45deg,#222 0 4px,#333 4px 8px)'}"></i>${p.name}`;
    b.addEventListener('click', () => {
      onPick(p);
      for (const c of box.children) c.classList.toggle('on', c === b);
    });
    box.appendChild(b);
  }
}
const paintName = () => (PAINTS.find((p) => p.hex === paint.hex) || PAINTS[0]).name;
swatches('paints', PAINTS, () => paint.hex, (p) => {
  paint.hex = p.hex;
  carView.setPaint(p.hex);
  studio?.setPaint(p.hex);
  store.set('paint', p.hex);
  $('showcase-paint').textContent = p.name;
});
swatches('glows', GLOWS, () => paint.glow, (g) => {
  paint.glow = g.hex;
  carView.setGlow(g.hex);
  studio?.setGlow(g.hex);
  store.set('glow', g.hex);
});
$('showcase-paint').textContent = paintName();

// garage: body shop (kit parts + decals, saved per car; everything free, looks only)
function setLook(look) {
  const l = cleanLook(look);
  if (isStockLook(l)) delete looks[carId];
  else looks[carId] = l;
  store.set('looks', looks);
  carView.setLook(l);
  for (const m of carView.casters) m.layers.enable(CASTERS);
  studio?.setLook(l);
  renderShop();
}
const editLook = (fn) => {
  const l = lookOf(carId);
  fn(l);
  setLook(l);
};
function renderShop() {
  const l = lookOf(carId);
  const n = KIT.filter((k) => l.kit[k.id] !== 'stock').length;
  $('kit-badge').textContent = n ? `${n} PART${n > 1 ? 'S' : ''}` : 'STOCK';
  $('kit-badge').classList.toggle('on', n > 0);
  $('look-presets').innerHTML =
    Object.entries(LOOK_PRESETS)
      .map(([id, p]) => `<button type="button" class="tune-pre" data-look="${id}">${p.name}</button>`)
      .join('') + '<button type="button" class="tune-pre" data-look="random">🎲 Random</button>';
  $('kit').innerHTML = KIT.map((k) => {
    const i = k.opts.findIndex((o) => o[0] === l.kit[k.id]);
    const dots = k.opts.map((_, j) => `<i class="${j === 0 ? 'zero' : ''}${j === i && j ? ' on' : ''}"></i>`).join('');
    return `<div class="tune-row"><span>${k.name}</span><button type="button" data-k="${k.id}" data-d="-1">‹</button><em class="${i ? 'mod' : ''}">${k.opts[i][1]}<b>${dots}</b></em><button type="button" data-k="${k.id}" data-d="1">›</button></div>`;
  }).join('');
  $('livs').innerHTML = LIVERIES.map(([id, name]) => `<button type="button" class="tune-pre${id === l.livery ? ' on' : ''}" data-liv="${id}">${name}</button>`).join('');
  for (const [box, key] of [['dcol1', 'color'], ['dcol2', 'color2']])
    $(box).innerHTML = DECAL_COLORS.map((c) => `<button type="button" title="${c.name}" data-c="${c.hex}" data-key="${key}" class="${c.hex === l[key] ? 'on' : ''}" style="background:${c.hex}"></button>`).join('');
  if (document.activeElement !== $('d-num')) $('d-num').value = l.number;
  if (document.activeElement !== $('d-text')) $('d-text').value = l.text;
  $('d-stick').textContent = `🏷 Sponsor stickers: ${l.stickers ? 'ON' : 'OFF'}`;
  $('d-stick').classList.toggle('on', l.stickers);
}
$('look-presets').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-look]');
  if (!b) return;
  const id = b.dataset.look;
  setLook(id === 'random' ? randomLook() : LOOK_PRESETS[id].look);
});
$('kit').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  const k = KIT.find((x) => x.id === b.dataset.k);
  editLook((l) => {
    const i = k.opts.findIndex((o) => o[0] === l.kit[k.id]);
    l.kit[k.id] = k.opts[(i + Number(b.dataset.d) + k.opts.length) % k.opts.length][0];
  });
});
$('livs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-liv]');
  if (b) editLook((l) => (l.livery = b.dataset.liv));
});
for (const box of ['dcol1', 'dcol2'])
  $(box).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-c]');
    if (b) editLook((l) => (l[b.dataset.key] = b.dataset.c));
  });
$('d-num').addEventListener('input', (e) => editLook((l) => (l.number = e.target.value)));
$('d-text').addEventListener('input', (e) => editLook((l) => (l.text = e.target.value)));
$('d-stick').addEventListener('click', () => editLook((l) => (l.stickers = !l.stickers)));

// garage: the vehicle picker + its stat bars (the numbers are measured with the real physics, once per car
// and road: on the rainy night's wet road it's slower off the line and needs longer to stop)
const clamp01 = (v) => Math.max(0, Math.min(1, v));
function renderGarage() {
  const box = $('cars');
  box.innerHTML = '';
  for (const v of CAR_LIST) {
    if (theme ? v.id !== TH().car : THEME_CARS.has(v.id)) continue; // (a themed mode's car lives only there, and is the only one there)
    const b = document.createElement('button');
    b.type = 'button';
    const lock = carLocked(v.id);
    b.className = 'car-btn' + (v.id === carId ? ' on' : '') + (lock ? ' locked' : '');
    b.style.setProperty('--cls', CLASSES[v.cls].color);
    const lt = lock ? lockText(v.id) : null;
    b.innerHTML = lock ? `<b>🔒 ${v.name}</b><small>${lt[0]}</small>` : `<b>${v.name}</b><small>${CLASSES[v.cls].name.toUpperCase()}</small>`;
    if (lock) b.title = lt[1];
    b.addEventListener('click', () => (lock ? toast(`🔒 ${lt[1].replace('this car', `the ${v.name}`)}!`, 2.6) : chooseCar(v.id)));
    box.appendChild(b);
  }
  const v = carSpec(carId);
  const cls = CLASSES[v.cls];
  $('car-class').textContent = cls.name.toUpperCase();
  $('car-class').style.color = cls.color;
  $('car-title').textContent = v.name.toUpperCase();
  $('car-drive').textContent = v.drive;
  $('car-blurb').textContent = v.blurb;
  $('showcase-car').textContent = v.name.toUpperCase();
  const m = measureCar(carId, theme ? ROAD[TH().road] : sim.wet, tuneOf(carId));
  const rd = $('car-road');
  rd.textContent = theme ? TH().roadText : sim.wet > 0 ? `💧 Wet road (rainy neon night${settings.rain ? '' : ', rain off'}): less grip, longer stops, puddles tug at the tyres` : '☀ Dry road (sunny day): full grip';
  rd.classList.toggle('wet', sim.wet > 0);
  const T = car.T;
  const kmh = settings.units === 'mph' ? 0.621371 : 1;
  const unit = settings.units === 'mph' ? 'mph' : 'km/h';
  const rows = [
    ['TOP SPEED', `${Math.round(m.top * kmh)} ${unit}`, m.top / 500],
    ['0–100 KM/H', `${m.t100.toFixed(1)} s`, (14 - m.t100) / 12],
    ['BRAKING', `${Math.round(m.brake)} m`, (66 - m.brake) / 30],
    ['WEIGHT', `${Math.round(T.mass).toLocaleString('en')} kg`, Math.log(T.mass / 700) / Math.log(8500 / 700)],
    ['GRIP', '★'.repeat(v.rate.grip), v.rate.grip / 5],
    ['DRIFT', '★'.repeat(v.rate.drift), v.rate.drift / 5],
  ];
  const st = $('car-stats');
  st.style.setProperty('--cls', cls.color);
  st.innerHTML = rows.map(([k, val, f]) => `<div class="stat"><span>${k}</span><em>${val}</em><i style="--k:${clamp01(f).toFixed(3)}"></i></div>`).join('');
  renderTune();
  renderShop();
}
// garage tuning: step buttons per option (tune.js); every change re-fits the car live and re-measures the stats
function renderTune() {
  const picks = tuneOf(carId);
  const n = tuneSteps(picks);
  $('tune-badge').textContent = n ? `TUNED · ${n} step${n > 1 ? 's' : ''}` : 'STOCK';
  $('tune-badge').classList.toggle('on', n > 0);
  $('tune-presets').innerHTML = Object.entries(TUNE_PRESETS)
    .map(([id, p]) => `<button type="button" class="tune-pre" data-pre="${id}">${p.name}</button>`)
    .join('');
  $('tune').innerHTML = tuneFor(carSpec(carId).T)
    .map((o) => {
      const v = pickOf(picks, o.id);
      const dots = Array.from({ length: o.max - o.min + 1 }, (_, i) => `<i class="${i + o.min === 0 ? 'zero' : ''}${(o.min + i <= v && o.min + i > 0) || (o.min + i >= v && o.min + i < 0) ? ' on' : ''}"></i>`).join('');
      return `<div class="tune-row" title="${o.help}"><span>${o.name}</span><button type="button" data-t="${o.id}" data-d="-1"${v <= o.min ? ' disabled' : ''}>−</button><em class="${v ? 'mod' : ''}">${o.labels[v - o.min]}<b>${dots}</b></em><button type="button" data-t="${o.id}" data-d="1"${v >= o.max ? ' disabled' : ''}>+</button></div>`;
    })
    .join('');
}
function setTune(picks) {
  const clean = {};
  for (const o of tuneFor(carSpec(carId).T)) {
    const v = pickOf(picks, o.id);
    if (v) clean[o.id] = v;
  }
  if (isStock(clean)) delete tunes[carId];
  else tunes[carId] = clean;
  store.set('tunes', tunes);
  setVehicle(sim, carId, carT(carId, clean));
  if (carView) {
    mountCar();
    carView.setDay(isDay(), isDay() ? dayEnv : env);
  }
  cam.setCar(carSpec(carId), car.T);
  hud.setCar(car.T);
  fx.clear();
  syncPose();
  cam.snap();
  renderGarage();
  if (studio) openStudio();
}
$('tune').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-t]');
  if (!b) return;
  const picks = { ...tuneOf(carId) };
  picks[b.dataset.t] = pickOf(picks, b.dataset.t) + Number(b.dataset.d);
  setTune(picks);
});
$('tune-presets').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pre]');
  if (b) setTune(TUNE_PRESETS[b.dataset.pre].picks);
});
function chooseCar(id) {
  if (!CARS[id] || id === carId || carLocked(id) || theme || THEME_CARS.has(id)) return;
  normalCar = id;
  store.set('car', id);
  swapCar(id);
}
function swapCar(id) {
  carId = id;
  setVehicle(sim, id, carT(id, tuneOf(id)));
  mountCar();
  carView.setDay(isDay(), isDay() ? dayEnv : env);
  cam.setCar(carSpec(id), car.T);
  hud.setCar(car.T);
  audio.setCar(carSpec(id).sound);
  fx.clear();
  syncPose();
  cam.snap();
  renderGarage();
  if (studio) openStudio();
}
renderGarage();

// the Tung Tung Mode switch (main menu): swaps in the Tung cart + Tung Tung Town, and back to your own car
function setTheme(th) {
  th = THEMES[th] ? th : '';
  if (theme === th) return;
  theme = th;
  store.set('theme', theme);
  if (GROUP()) store.set(GROUP(), (groupPick[GROUP()] = theme));
  if (theme && !THEME_MODES.has(game.mode)) game.mode = 'free';
  if (MOUNT && !MOUNT_MODES.has(game.mode)) game.mode = 'free';
  const id = theme ? TH().car : normalCar;
  if (id !== carId) swapCar(id);
  applyGraphics();
  renderGarage();
  renderModes();
  modeLabel();
  if (theme) audio.sfx.horn(TH().horn);
  toast(theme ? TH().hello : MOUNT ? '⛰ Back to Mt. Hayate' : '🌃 Back to Neon Bay', 2);
}
// the map picker (main menu)
for (const b of document.querySelectorAll('#map-picks button[data-map]')) {
  b.classList.toggle('on', b.dataset.map === mapId);
  b.addEventListener('click', () => setMap(b.dataset.map));
}
if (MOUNT) {
  // (Brainrot + Holiday Mode get mountain names)
  const blurb = { brainrot: 'Meme mountains with their own cars: pick Tung Tung Peak or Huss Hill', holiday: 'Holiday mountains with their own cars: pick Christmas Peak or Pumpkin Pass' };
  for (const g in GROUPS) {
    const sm = $(GROUPS[g].btn).querySelector('small');
    if (sm && blurb[g]) sm.textContent = blurb[g];
    for (const b of $(GROUPS[g].picks).querySelectorAll('button[data-th]')) {
      const t = MOUNT_THEMES[b.dataset.th];
      if (t) b.innerHTML = `<b>${t.pick[0]}</b><small>${t.pick[1]}</small>`;
    }
  }
  document.querySelector('.bigmap-head b').textContent = 'MT. HAYATE';
}
for (const g in GROUPS) {
  $(GROUPS[g].btn).addEventListener('click', () => setTheme(GROUP() === g ? '' : groupPick[g]));
  $(GROUPS[g].picks).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-th]');
    if (b) setTheme(b.dataset.th);
  });
}

function renderModes() {
  const box = $('modes');
  box.innerHTML = '';
  for (const m of MODE_LIST) {
    if (theme && !THEME_MODES.has(m.id)) continue; // (races + battles are set in the normal city)
    if (MOUNT && !MOUNT_MODES.has(m.id)) continue; // (the mountain: free roam + drift score for now)
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mode' + (m.id === game.mode ? ' on' : '');
    b.innerHTML = `<b>${m.name.toUpperCase()}</b><small>${m.blurb}</small>`;
    b.addEventListener('click', () => {
      game.mode = m.id;
      store.set('mode', m.id);
      renderModes();
    });
    box.appendChild(b);
  }
  const m = MODES[game.mode];
  const isRace = m.kind === 'race';
  $('time-box').hidden = isRace || !!theme; // a race picks its own road (wet night / dry day); a themed town has its own time
  const rb = $('races');
  rb.hidden = !isRace && m.kind !== 'battle';
  if (m.kind === 'battle') {
    rb.innerHTML = '';
    // the rival ladder: beat each one to unlock the next AND win their car
    const lad = document.createElement('div');
    lad.className = 'rivals';
    RIVALS.forEach((r, i) => {
      const open = ladderOpen(i);
      const rec = ladder[r.id];
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'rival' + (r.id === game.rivalId ? ' on' : '') + (open ? '' : ' locked') + (rec?.won ? ' beaten' : '');
      el.style.setProperty('--rc', r.glow);
      el.disabled = !open;
      const cv = CARS[r.car];
      el.innerHTML = `<span class="rv-n">${i + 1}</span><b>${open ? r.name : '🔒 ???'}</b><small>${open ? r.title : `Beat ${RIVALS[i - 1].name} first`}</small><em>${rec?.won ? `✔ BEATEN · ${cv.name} won` : open ? `Win: ${cv.name}` : 'Locked'}</em>`;
      el.title = open ? `${r.blurb} Drives the ${cv.name}.` : `Beat ${RIVALS[i - 1].name} to unlock`;
      el.addEventListener('click', () => {
        if (!open) return;
        game.rivalId = r.id;
        store.set('rival', r.id);
        renderModes();
      });
      lad.appendChild(el);
    });
    rb.appendChild(lad);
    const rv = RIVAL_BY_ID[game.rivalId];
    for (const b of BATTLES) {
      const rec = battles[b.id];
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'race' + (b.id === game.battleId ? ' on' : '');
      el.innerHTML = `<span class="road battle">⚔ ${b.pts.length - 2} CORNERS</span><b>${b.name}</b><small>${b.area} · vs ${rv.name}</small><em>${rec ? `${rec.won} / ${rec.played} won` : '—'}</em>`;
      el.title = b.blurb;
      el.addEventListener('click', () => {
        game.battleId = b.id;
        store.set('battle', b.id);
        renderModes();
      });
      rb.appendChild(el);
    }
    const rec = battles[game.battleId];
    const won = Object.values(battles).reduce((a, r) => a + r.won, 0);
    $('bests').innerHTML = `<div><small>Battles won</small><strong>${won}</strong></div><div><small>Best score here</small><strong>${rec?.best ? rec.best.toFixed(1) : '—'}</strong></div><div><small>Rival</small><strong style="color:${rv.glow === '#ff2a2a' ? '#ff5a5a' : rv.glow}">${rv.name}</strong></div>`;
    return;
  }
  if (isRace) {
    rb.innerHTML = '';
    for (const r of RACES) {
      const route = ROUTES[r.id];
      const mine = trials[r.id]?.[carId];
      const md = mine && medalFor(mine.t, parOf(r.id));
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'race' + (r.id === game.raceId ? ' on' : '');
      b.innerHTML = `<span class="road ${r.road}">${r.road === 'wet' ? '💧 WET · NIGHT' : '☀ DRY · DAY'}</span><b>${r.name}</b><small>${r.area} · ${(route.length / 1000).toFixed(1)} km · ${r.loop ? `${route.laps} laps` : 'sprint'}</small><em>${mine ? `${md ? md.icon + ' ' : ''}${fmtRace(mine.t)}` : '—'}</em>`;
      b.title = r.blurb;
      b.addEventListener('click', () => {
        game.raceId = r.id;
        store.set('race', r.id);
        renderModes();
      });
      rb.appendChild(b);
    }
    const r = RACE_BY_ID[game.raceId];
    const mine = trials[r.id]?.[carId];
    const par = parOf(r.id);
    const med = MEDALS.map(([id, k, icon]) => `<div class="medal${mine && mine.t <= par * k ? ' got' : ''}"><small>${icon} ${id}</small><strong>${fmtRace(par * k)}</strong></div>`).join('');
    $('bests').innerHTML = `<div><small>Best time · ${carSpec(carId).name}</small><strong>${mine ? fmtRace(mine.t) : '—'}</strong></div><div><small>Drift bonus</small><strong>${mine?.bonus ? fmtPts(mine.bonus) : '—'}</strong></div>${med}`;
    return;
  }
  const best = bests[m.id];
  $('bests').innerHTML = `<div><small>${m.bestLabel}</small><strong>${best ? (m.kind === 'rush' ? best : fmtPts(best)) : '—'}</strong></div>`;
}
renderModes();

// ---------- the city map ----------
const legend = $('map-legend');
legend.innerHTML = `<span><i style="background:linear-gradient(90deg,#22e5ff,#ff3d9a,#ffd23f,#3dff9a);box-shadow:0 0 6px #a35bff"></i>${maps.info.districts.length} DISTRICTS</span>` + '<span><i style="background:#ffd23f;transform:rotate(45deg)"></i>WAYPOINT</span>';
maps.state.onWaypoint = (w) => {
  if (!game.race && !game.rush) marker.set(w); // (in a race / rush the beam shows the next checkpoint)
  hud.el.wp.hidden = !w;
};
function toggleMap() {
  if (maps.isOpen) closeMap();
  else openMap();
}
function openMap() {
  if (game.state !== 'drive' || maps.isOpen) return;
  game.mapFromPause = game.paused;
  game.paused = true;
  input.reset();
  for (const sc of screens) $(sc).hidden = true;
  maps.open(pose);
  updateTouch();
}
function closeMap() {
  if (!maps.isOpen) return;
  maps.close();
  if (game.mapFromPause) show('pause');
  else {
    game.paused = false;
    input.reset();
    show(null);
    $('hud').hidden = false;
  }
  updateTouch();
}
$('mini-wrap').addEventListener('click', () => openMap());
$('map-btn').addEventListener('click', () => openMap());
$('map-close').addEventListener('click', () => closeMap());
$('map-clear').addEventListener('click', () => {
  maps.setWaypoint(null);
  maps.open(pose);
});

$('drive-btn').addEventListener('click', () => {
  audio.start();
  startDrive();
});
addEventListener('pointerdown', () => audio.start(), { once: true });
addEventListener('keydown', () => audio.start(), { once: true });
$('resume-btn').addEventListener('click', () => togglePause());
$('reset-btn').addEventListener('click', () => {
  manualReset();
  togglePause();
});
$('menu-btn').addEventListener('click', () => toMenu());
$('again-btn').addEventListener('click', () => startDrive());
$('results-menu-btn').addEventListener('click', () => toMenu());
$('pause-btn').addEventListener('click', () => togglePause());

let toastT = 0;
function toast(text, secs = 2) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), secs * 1000);
}

// a race is set on its own road: switch the time of day for it, and back afterwards
function restoreTime() {
  if (game.timeBefore == null) return;
  const t = game.timeBefore;
  game.timeBefore = null;
  if (settings.time !== t) onSetting('time', t);
}
function startDrive() {
  const m = MODES[game.mode];
  const race = m.kind === 'race' ? RACE_BY_ID[game.raceId] : null;
  if (race) {
    const want = race.road === 'wet' ? 'night' : 'day';
    if (game.timeBefore == null) game.timeBefore = settings.time;
    if (settings.time !== want) onSetting('time', want);
  } else restoreTime();
  restart(sim);
  resetDrift(D);
  fx.clear();
  game.race = game.rush = game.zones = game.battle = game.chase = null;
  dropRival();
  dropCops();
  marker.color('#ffd23f');
  marker.set(maps.state.waypoint);
  zoneRing.set(null);
  maps.state.route = maps.state.target = null;
  if (m.kind === 'chase') {
    game.chase = createChase(TRACK, sim, { seed: (Math.random() * 2e9) | 0, wet: sim.wet });
  } else if (m.kind === 'battle') {
    const B = createBattle(TRACK, BATTLE_BY_ID[game.battleId], null, { wet: sim.wet, rival: RIVAL_BY_ID[game.rivalId], single: true });
    B.rs = makeRival(B);
    startRun(B, car, placeCar);
    B.events.length = 0;
    game.battle = B;
    game.nextRun = 0;
    syncRival();
    marker.color('#22e5ff');
  } else if (race) {
    const route = ROUTES[race.id];
    placeCar(car, route.start.x, route.start.z, route.start.h);
    game.race = createRace(route);
    marker.color('#22e5ff');
    marker.set(route.gates[0]);
  } else if (m.kind === 'rush') {
    game.rush = createRush(TRACK, paceFor(TRACK, PAR, carId), (Math.random() * 2e9) | 0);
    stepRush(game.rush, TRACK, car, 0); // picks the first checkpoint
    game.rush.events.length = 0;
    marker.set(game.rush.gate);
  } else if (m.kind === 'zones') {
    game.zones = createZones(TRACK, (Math.random() * 2e9) | 0);
    stepZones(game.zones, car, 0);
    game.zones.events.length = 0;
    zoneRing.set(game.zones.zone);
  }
  $('time-btn').hidden = !!race;
  syncPose();
  cam.snap();
  input.reset();
  game.state = 'drive';
  game.paused = false;
  game.acc = 0;
  game.count = m.count ? 3.4 : 0;
  game.timeLeft = m.time;
  game.flash = 0;
  modeLabel();
  hud.el.objText.textContent = m.time ? 'Bank as many drift points as you can before time runs out' : (TH()?.cruise || (MOUNT ? 'Cruise the Mt. Hayate pass · chain drifts through the hairpins' : 'Cruise Neon Bay · chain drifts for points'));
  hud.el.bestLabel.textContent = m.bestLabel.toUpperCase();
  hud.el.best.textContent = bests[m.id] ? fmtPts(bests[m.id]) : '—';
  $('total-label').textContent = race ? 'DRIFT BONUS' : m.kind === 'rush' ? 'CHECKPOINTS' : m.kind === 'battle' ? 'JUDGES' : 'SCORE';
  $('chase-box').hidden = m.kind !== 'chase';
  if (m.kind === 'chase') hud.el.objText.textContent = 'Here they come! Keep moving · lose the cops to escape';
  if (m.kind === 'battle') {
    hud.el.bestLabel.textContent = game.battle.rival.name;
    hud.el.best.textContent = '—';
  }
  if (race) {
    const mine = trials[race.id]?.[carId];
    hud.el.best.textContent = mine ? fmtRace(mine.t) : fmtRace(parOf(race.id) * MEDALS[0][1]) + ' 🥇';
    hud.el.bestLabel.textContent = mine ? 'BEST TIME' : 'GOLD TIME';
  } else if (m.kind === 'rush') hud.el.best.textContent = bests.rush || '—';
  hud.el.timer.hidden = !m.time && !race && m.kind !== 'rush' && m.kind !== 'chase';
  game.objT = 0;
  show(null);
  $('hud').hidden = false;
  updateTouch();
}
function toMenu() {
  maps.close();
  restoreTime();
  game.race = game.rush = game.zones = game.battle = game.chase = null;
  dropRival();
  dropCops();
  marker.color('#ffd23f');
  marker.set(maps.state.waypoint);
  zoneRing.set(null);
  maps.state.route = maps.state.target = null;
  $('time-btn').hidden = false;
  game.state = 'menu';
  game.paused = false;
  renderModes();
  menuTab('drive');
  show('menu');
}
function finish() {
  bank(D);
  handleDrift();
  game.state = 'results';
  const m = MODES[game.mode];
  marker.set(null);
  zoneRing.set(null);
  maps.state.route = maps.state.target = null;
  if (m.kind === 'race') return finishRace();
  if (m.kind === 'rush') return finishRush();
  if (m.kind === 'battle') return finishBattle();
  if (m.kind === 'chase') return finishChase();
  $('r-title').textContent = 'TIME UP';
  $('r-stats').classList.remove('four');
  const score = D[m.best];
  const isNew = score > (bests[m.id] || 0);
  if (isNew) {
    bests[m.id] = score;
    store.set('bests', bests);
  }
  const best = (k) => (k === m.best && isNew ? '<em class="new">NEW BEST</em>' : '');
  $('r-big').textContent = fmtPts(D.total);
  $('r-sub').innerHTML = m.best === 'total' && isNew ? 'TOTAL SCORE · <em>NEW BEST!</em>' : `TOTAL SCORE · BEST ${fmtPts(bests[m.id] || 0)}`;
  $('r-stats').innerHTML = `
    <div><small>Best drift</small><strong>${fmtPts(D.best)}</strong>${best('best')}</div>
    <div><small>Longest</small><strong>${D.longest.toFixed(1)}s</strong></div>
    <div><small>Top combo</small><strong>×${D.maxMult}</strong></div>`;
  show('results');
}
function finishRace() {
  const R = game.race;
  const race = R.route.race;
  const par = parOf(race.id);
  const box = (trials[race.id] ||= {});
  const rec = box[carId];
  const t = R.t;
  const done = R.done;
  const isNew = done && (!rec || t < rec.t);
  const bonusNew = done && D.total > (rec?.bonus || 0);
  if (done) {
    box[carId] = { t: isNew ? t : rec.t, bonus: Math.max(D.total, rec?.bonus || 0), splits: isNew ? R.splits.slice() : rec.splits };
    store.set('trials', trials);
  }
  const md = done && medalFor(t, par);
  $('r-title').textContent = done ? 'FINISHED' : 'DID NOT FINISH';
  $('r-stats').classList.add('four');
  $('r-big').textContent = fmtRace(t);
  const bestT = box[carId]?.t;
  $('r-sub').innerHTML = `${md ? `<em class="medal-${md.id}">${md.icon} ${md.id.toUpperCase()}</em> · ` : ''}${isNew ? '<em>NEW BEST TIME!</em>' : bestT ? `BEST ${fmtRace(bestT)}` : race.name.toUpperCase()}`;
  const tag = (on) => (on ? '<em class="new">NEW BEST</em>' : '');
  $('r-stats').innerHTML = `
    <div><small>Drift bonus</small><strong>${fmtPts(D.total)}</strong>${tag(bonusNew)}</div>
    ${MEDALS.map(([id, k, icon]) => `<div class="${done && t <= par * k ? 'got' : 'miss'}"><small>${icon} ${id}</small><strong>${fmtRace(par * k)}</strong></div>`).join('')}`;
  show('results');
}
function finishBattle() {
  const B = game.battle;
  const rec = (battles[B.course.id] ||= { won: 0, played: 0, best: 0 });
  const win = B.winner === 'you';
  rec.played++;
  if (win) rec.won++;
  rec.best = Math.max(rec.best, B.final.you);
  store.set('battles', battles);
  // the ladder: the first win vs a rival wins its car and opens the next rival
  const lr = (ladder[B.rival.id] ||= { won: 0, played: 0 });
  const first = win && !lr.won;
  lr.played++;
  if (win) lr.won++;
  store.set('ladder', ladder);
  const ri = RIVALS.indexOf(B.rival);
  const nextR = RIVALS[ri + 1];
  if (first && nextR) {
    game.rivalId = nextR.id;
    store.set('rival', nextR.id);
  }
  $('r-title').textContent = win ? (first ? `YOU BEAT ${B.rival.name}!` : 'YOU WIN THE BATTLE!') : `${B.rival.name} WINS`;
  $('r-stats').classList.remove('four');
  $('r-big').textContent = `${B.final.you.toFixed(1)} – ${B.final.rival.toFixed(1)}`;
  $('r-sub').innerHTML = `${win ? '<em>🏆 WINNER</em> · ' : ''}YOU – ${B.rival.name} · ${B.course.name.toUpperCase()}${B.omt ? ` · ${B.omt} × ONE MORE TIME` : ''}`;
  const pair = B.runs.slice(B.single ? -1 : -2);
  const row = (r) => {
    const mine = r.you;
    const tip = r.lead === 'you' ? 'You led' : 'You chased';
    return `<div><small>${tip}</small><strong>${mine.score.toFixed(1)} – ${r.rival.score.toFixed(1)}</strong><em class="parts">${Math.round(mine.commit * 100)}% sideways · ${Math.round(mine.angle * 100)}% angle${r.lead === 'rival' ? ` · ${Math.round(mine.prox * 100)}% close` : ''}${mine.pen ? ` · −${mine.pen}` : ''}</em></div>`;
  };
  const prize = first
    ? `<div class="prize"><small>🔓 New car!</small><strong>${CARS[B.rival.car].name}</strong><em class="parts">${B.rival.name}'s car is yours: pick it in the Garage${nextR ? ` · next rival: ${nextR.name}` : ' · you beat the whole ladder! 🐺'}</em></div>`
    : `<div><small>vs ${B.rival.name}</small><strong>${lr.won} / ${lr.played}</strong><em class="parts">${lr.won ? `${CARS[B.rival.car].name} is in your garage` : `beat ${B.rival.name} to win the ${CARS[B.rival.car].name}`}</em></div>`;
  $('r-stats').innerHTML = pair.map(row).join('') + prize;
  if (first) renderGarage();
  show('results');
}
function finishChase() {
  const C = game.chase;
  const score = Math.round(C.pts + D.total);
  const isNew = score > (bests.chase || 0);
  if (isNew) {
    bests.chase = score;
    store.set('bests', bests);
  }
  const unlock = C.maxHeat >= COP_UNLOCK && (chaseRec.heat || 0) < COP_UNLOCK;
  chaseRec.heat = Math.max(chaseRec.heat || 0, C.maxHeat);
  chaseRec.played = (chaseRec.played || 0) + 1;
  chaseRec.escapes = (chaseRec.escapes || 0) + C.escapes;
  store.set('chase', chaseRec);
  dropCops();
  $('r-title').textContent = C.done && C.bust >= 1 ? '🚨 BUSTED!' : 'CHASE OVER';
  $('r-stats').classList.add('four');
  $('r-big').textContent = fmtPts(score);
  $('r-sub').innerHTML = `TOTAL SCORE · ${isNew ? '<em>NEW BEST!</em>' : `BEST ${fmtPts(bests.chase || 0)}`}`;
  const stars = (n) => '★'.repeat(n) + '☆'.repeat(CHASE.maxHeat - n);
  $('r-stats').innerHTML = `
    <div><small>Time on the run</small><strong>${fmtTime(Math.floor(C.t))}</strong></div>
    <div><small>Top heat</small><strong class="stars">${stars(C.maxHeat)}</strong></div>
    <div><small>Escapes</small><strong>${C.escapes}</strong></div>
    <div><small>Drift points</small><strong>${fmtPts(D.total)}</strong></div>
    ${unlock ? `<div class="prize"><small>🔓 New car!</small><strong>${CARS[COP_CAR].name}</strong><em class="parts">You reached Heat ${COP_UNLOCK}: the police car is yours. Pick it in the Garage!</em></div>` : (chaseRec.heat || 0) < COP_UNLOCK ? `<div><small>🔒 ${CARS[COP_CAR].name}</small><strong>Heat ${COP_UNLOCK}</strong><em class="parts">reach Heat ${COP_UNLOCK} to win the police car</em></div>` : ''}`;
  if (unlock) renderGarage();
  show('results');
}
function finishRush() {
  const R = game.rush;
  const isNew = R.n > (bests.rush || 0);
  if (isNew) {
    bests.rush = R.n;
    store.set('bests', bests);
  }
  $('r-title').textContent = 'OUT OF TIME';
  $('r-stats').classList.remove('four');
  $('r-big').textContent = String(R.n);
  $('r-sub').innerHTML = `CHECKPOINTS · ${isNew ? '<em>NEW BEST!</em>' : `BEST ${bests.rush || 0}`}`;
  $('r-stats').innerHTML = `
    <div><small>Drift bonus</small><strong>${fmtPts(D.total)}</strong></div>
    <div><small>Time driven</small><strong>${fmtTime(R.t)}</strong></div>
    <div><small>Best drift</small><strong>${fmtPts(D.best)}</strong></div>`;
  show('results');
}
function togglePause() {
  if (game.state !== 'drive') return;
  if (maps.isOpen) return closeMap();
  game.paused = !game.paused;
  input.reset();
  if (game.paused) pauseTab('game');
  show(game.paused ? 'pause' : null);
  $('hud').hidden = false;
  updateTouch();
}
function manualReset() {
  if (game.state !== 'drive' || game.count > 0) return;
  if (D.chain > 0) {
    D.events.push({ type: 'fail', why: 'RESET', pts: D.chain });
    D.chain = 0;
    D.mult = 1;
    D.on = false;
    handleDrift();
  }
  resetCar(sim);
  syncPose();
  cam.snap();
  toast('Back on the road');
}
function toggleSound() {
  settings.sound = !settings.sound;
  store.set('sound', settings.sound);
  audio.setOn(settings.sound);
  saveSettings();
  setPanel.refresh();
  toast(settings.sound ? 'Sound on' : 'Sound off', 1.2);
}
function syncPose() {
  prev.x = pose.x = car.x;
  prev.z = pose.z = car.z;
  prev.h = pose.h = car.h;
}

// ---------- the loop ----------
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function step(dt) {
  const inp = testInput || input.read(dt);
  prev.x = car.x;
  prev.z = car.z;
  prev.h = car.h;
  stepSim(sim, inp, STEP);
  // keep the biggest wall contact since the last frame (sparks / scrape sound)
  const ct = sim.contact;
  if (ct.impact > frameHit.impact || ct.scrape > frameHit.scrape) Object.assign(frameHit, ct);
  for (const e of sim.events) {
    if (e.type === 'impact') {
      audio.sfx.impact(e.speed);
      cam.bump(Math.min(0.4, e.speed * 0.015));
    } else if (e.type === 'cone' || e.type === 'prop') audio.sfx.cone();
  }
  sim.events.length = 0;
  // Drift Zones: only drifts inside the zone count (leaving it banks what you have)
  const Zs = game.zones;
  if (Zs) {
    stepZones(Zs, car, STEP);
    handleZones();
  }
  if (!Zs || Zs.inside) stepDrift(D, car, STEP, car.drifting ? wallGap(car, TRACK) : 9);
  else if (D.chain > 0) bank(D);
  handleDrift();
  if (game.race) {
    stepRace(game.race, car, STEP);
    handleRace();
  }
  if (game.rush) {
    stepRush(game.rush, TRACK, car, STEP);
    handleRush();
  }
  if (game.battle) stepBattleGame();
  if (game.chase) stepChaseGame();
  if (game.timeLeft > 0) {
    game.timeLeft -= STEP;
    if (game.timeLeft <= 0) {
      game.timeLeft = 0;
      finish();
    }
  }
}

// Cop Chase: the cops drive (their own sims), then what happened → pop-ups, sounds, the end
function stepChaseGame() {
  const C = game.chase;
  C.wet = sim.wet;
  for (const v of copPool) {
    if (!v.cop) continue;
    const c = v.cop.sim.car;
    v.prev.x = c.x;
    v.prev.z = c.z;
    v.prev.h = c.h;
  }
  stepChase(C, STEP);
  for (const v of copPool) {
    if (!v.cop) continue;
    const ct = v.cop.sim.contact;
    if (ct.impact > v.hit.impact || ct.scrape > v.hit.scrape) Object.assign(v.hit, ct);
  }
  for (const e of C.events) {
    if (e.type === 'spawn') copView(e.cop);
    else if (e.type === 'despawn') freeCop(e.cop);
    else if (e.type === 'spotted') hud.popup('🚨 SPOTTED!', '#ff2e4d');
    else if (e.type === 'bump') {
      audio.sfx.impact(4 + e.speed * 1.5);
      cam.bump(Math.min(0.35, 0.08 + e.speed * 0.02));
    } else if (e.type === 'heat') {
      hud.popup(`HEAT ${'★'.repeat(e.heat)}`, '#ffd23f');
      toast(e.heat >= CHASE.maxHeat ? 'MAX HEAT: every cop in Neon Bay is after you!' : `Heat ${e.heat}: more cops, faster cops!`, 2.4);
      audio.sfx.bank(2000);
    } else if (e.type === 'escape') {
      hud.popup(`ESCAPED! +${fmtPts(e.pts)}`, '#3dff9a');
      toast(`You lost them! +${fmtPts(e.pts)} · they'll be back at Heat ${Math.min(CHASE.maxHeat, e.heat + 1)}…`, 3);
      audio.sfx.bank(8000);
    } else if (e.type === 'busted') {
      C.events.length = 0;
      hud.popup('BUSTED!', '#ff2e4d');
      finish();
      return;
    }
  }
  C.events.length = 0;
}

// Drift Battle: the rival drives, both cars get judged; between runs it coasts to a stop
function stepBattleGame() {
  const B = game.battle;
  const rs = B.rs;
  rs.wet = B.wet = sim.wet;
  rival.prev.x = rs.car.x;
  rival.prev.z = rs.car.z;
  rival.prev.h = rs.car.h;
  if (B.phase === 'run') stepBattle(B, car, STEP, (s, inp, dt) => stepSim(s, inp, dt));
  else stepSim(rs, { brake: 1 }, STEP);
  const ct = rs.contact;
  if (ct.impact > rival.hit.impact || ct.scrape > rival.hit.scrape) Object.assign(rival.hit, ct);
  rs.events.length = 0;
  for (const e of B.events) {
    if (e.type === 'run') {
      hud.popup(e.lead === 'you' ? 'YOU LEAD!' : `CHASE ${B.rival.name}!`, '#22e5ff');
    } else if (e.type === 'contact') {
      hud.popup(e.who === 'you' ? `CONTACT −${8}` : `${B.rival.name} HIT YOU`, e.who === 'you' ? '#ff5a6e' : '#ffd23f');
      audio.sfx.impact(4 + e.speed * 2);
      cam.bump(0.15);
    } else if (e.type === 'pass') {
      hud.popup(e.who === 'you' ? 'NO PASSING! −20' : `${B.rival.name} PASSED`, '#ff5a6e');
    } else if (e.type === 'end') {
      const ys = e.you.score.toFixed(1);
      const rsc = e.rival.score.toFixed(1);
      toast(`${B.single ? 'Run done' : `Run ${e.run + 1} · ${e.lead === 'you' ? 'you led' : 'you chased'}`} · judges: YOU ${ys} – ${rsc} ${B.rival.name}${e.lost ? ' (leader lost the course)' : ''}`, 3.2);
      audio.sfx.bank(4000);
      if (B.phase !== 'done') game.nextRun = 3.4;
    } else if (e.type === 'omt') {
      hud.popup('ONE MORE TIME!', '#ffd23f');
      toast(`Too close to call (${e.you.toFixed(1)} – ${e.rival.toFixed(1)}): ONE MORE TIME!`, 3.2);
    } else if (e.type === 'done') {
      B.events.length = 0;
      finish();
      return;
    }
  }
  B.events.length = 0;
  if (game.nextRun > 0) {
    game.nextRun -= STEP;
    if (game.nextRun <= 0) nextBattleRun();
  }
}
function nextBattleRun() {
  const B = game.battle;
  bank(D);
  handleDrift();
  resetDrift(D);
  startRun(B, car, placeCar);
  syncPose();
  syncRival();
  fx.clear();
  cam.snap();
  input.reset();
  game.acc = 0;
  game.count = 3.4;
}

// race / rush / zone events → pop-ups, sounds, the beam
function handleRace() {
  const R = game.race;
  if (!R) return;
  for (const e of R.events) {
    if (e.type === 'finish') {
      audio.sfx.bank(5000);
      R.events.length = 0;
      finish();
      return;
    }
    const rec = trials[R.route.race.id]?.[carId];
    const was = rec?.splits?.[R.splits.length - 1];
    if (was != null) {
      const d = e.t - was;
      hud.popup(`${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(1)} s`, d <= 0 ? '#3dff9a' : '#ff5a6e');
    } else hud.popup(fmtRace(e.t), '#22e5ff');
    if (e.type === 'lap') {
      hud.popup(`LAP ${e.lap + 1} / ${R.route.laps}`, '#ffd23f');
      audio.sfx.link(3);
    } else audio.sfx.close();
    marker.set(R.route.gates[R.next]);
  }
  R.events.length = 0;
}
function handleRush() {
  const R = game.rush;
  if (!R) return;
  for (const e of R.events) {
    if (e.type === 'out') {
      audio.sfx.fail();
      R.events.length = 0;
      finish();
      return;
    }
    if (e.n) {
      hud.popup(`+${e.add.toFixed(1)} s`, '#3dff9a');
      audio.sfx.close();
    }
    marker.set(e.gate);
  }
  R.events.length = 0;
}
function handleZones() {
  const Zs = game.zones;
  for (const e of Zs.events) {
    if (e.type === 'zone') {
      zoneRing.set(e.zone);
      if (!e.first) {
        toast('🎯 The zone moved! Follow the pink ring', 2.2);
        audio.sfx.transition();
      }
    } else if (e.type === 'enter') hud.popup('IN THE ZONE', '#ff3d9a');
    else if (e.type === 'exit') hud.popup('ZONE EXIT', '#a35bff');
  }
  Zs.events.length = 0;
}

// drift events → pop-ups (sound comes later)
function handleDrift() {
  for (const e of D.events) {
    if (e.type === 'bank') {
      hud.popup(`+${fmtPts(e.pts)}`, '#22e5ff');
      audio.sfx.bank(e.pts);
      game.flash = 1.3;
      game.flashKind = 'banked';
      game.flashPts = e.pts;
      if (game.mode === 'free' && e.pts > (bests.free || 0)) {
        bests.free = e.pts;
        store.set('bests', bests);
        hud.el.best.textContent = fmtPts(e.pts);
        hud.popup('NEW BEST DRIFT!', '#ffd23f');
      }
    } else if (e.type === 'fail') {
      hud.popup(e.why, '#ff5a6e');
      audio.sfx.fail();
      game.flash = 1.3;
      game.flashKind = 'failed';
      game.flashPts = e.pts;
    } else if (e.type === 'link') {
      hud.popup(theme ? TH().calls[e.mult] || `${TH().more} ×${e.mult}!` : `COMBO ×${e.mult}`, '#ffd23f'); // (themed combo calls)
      audio.sfx.link(e.mult);
    } else if (e.type === 'transition') {
      hud.popup(TH()?.trans || 'TRANSITION!', '#a35bff');
      audio.sfx.transition();
    } else if (e.type === 'close') {
      hud.popup(TH()?.close || 'CLOSE!', '#3dff9a');
      audio.sfx.close();
    }
    else if (e.type === 'long') hud.popup('LONG DRIFT!', '#ff8a2b');
  }
  D.events.length = 0;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!TEST || !game.testPaused) tick(dt);
  draw(TEST && game.testPaused ? 0 : dt); // frozen frames for test screenshots
  requestAnimationFrame(frame);
}
function tick(dt) {
  if (game.state === 'drive' && !game.paused && game.count > 0) {
    game.count -= dt;
    return;
  }
  if (game.state === 'drive' && !game.paused) {
    game.acc += dt;
    let n = 0;
    while (game.acc >= STEP && n < 24) {
      step(STEP);
      game.acc -= STEP;
      n++;
    }
    if (n >= 24) game.acc = 0;
  }
}
// the mountain: the car pitches up / down the slope and leans with the road's camber
const tiltG = [0, 0];
function tilt(root, p) {
  TRACK.gradeFn(p.x, p.z, tiltG);
  const s = Math.sin(p.h);
  const c = Math.cos(p.h);
  root.rotation.order = 'YXZ';
  root.rotation.x = -Math.atan(tiltG[0] * s + tiltG[1] * c);
  root.rotation.z = Math.atan(tiltG[0] * c - tiltG[1] * s);
}
const carLight = [0, 0, 0];
const shade = { k: 0, target: 0, t: 0 }; // how much the car is in a building's shadow (day)
const menuCam = { d: 8.6, y: 2.6 };
let whereT = 0;
function draw(dt) {
  renderer.info.reset();
  const a = game.state === 'drive' ? Math.min(1, game.acc / STEP) : 1;
  pose.x = prev.x + (car.x - prev.x) * a;
  pose.z = prev.z + (car.z - prev.z) * a;
  pose.h = prev.h + wrap(car.h - prev.h) * a;
  carView.update(car, pose, dt);
  const driving = game.state === 'drive' && !game.paused;
  fx.update(car, pose, driving ? dt : 0, frameHit);
  if (rival) {
    const rc = rival.sim.car;
    const rp = rival.pose;
    rp.x = rival.prev.x + (rc.x - rival.prev.x) * a;
    rp.z = rival.prev.z + (rc.z - rival.prev.z) * a;
    rp.h = rival.prev.h + wrap(rc.h - rival.prev.h) * a;
    rival.view.update(rc, rp, dt);
    rival.view.root.position.y = heightAt(TRACK, rp.x, rp.z);
    if (MOUNT) tilt(rival.view.root, rp);
    // the chase cam can end up in the rival's bonnet when it chases you: hide it then
    const cdx = camera.position.x - rp.x;
    const cdz = camera.position.z - rp.z;
    const along = Math.abs(cdx * Math.sin(rp.h) + cdz * Math.cos(rp.h));
    const side = Math.abs(cdx * Math.cos(rp.h) - cdz * Math.sin(rp.h));
    rival.view.root.visible = !(along < rc.T.halfL + 0.9 && side < rc.T.halfW + 0.9 && camera.position.y < 2.6 + rc.T.cgH * 2);
    fx.update(rc, rp, driving ? dt : 0, rival.hit, 1);
    rival.hit.scrape = rival.hit.impact = 0;
  }
  if (game.chase) {
    let near = Infinity;
    for (const v of copPool) {
      if (!v.cop) continue;
      const rc = v.cop.sim.car;
      const rp = v.pose;
      rp.x = v.prev.x + (rc.x - v.prev.x) * a;
      rp.z = v.prev.z + (rc.z - v.prev.z) * a;
      rp.h = v.prev.h + wrap(rc.h - v.prev.h) * a;
      v.view.update(rc, rp, dt);
      v.view.root.position.y = heightAt(TRACK, rp.x, rp.z);
      fx.update(rc, rp, driving ? dt : 0, v.hit, v.who);
      v.hit.scrape = v.hit.impact = 0;
      near = Math.min(near, Math.hypot(rp.x - pose.x, rp.z - pose.z));
    }
    maps.state.cops = game.chase.cops.map((cp) => ({ x: cp.sim.car.x, z: cp.sim.car.z, sees: cp.sees }));
    audio.setSiren(driving && near < 400 ? Math.min(1, 40 / Math.max(20, near)) : 0, near < 45);
  }
  if (driving) audio.update(car, dt, frameHit.scrape);
  else audio.quiet();
  frameHit.scrape = frameHit.impact = 0;
  const onMenu = game.state === 'menu' || game.state === 'loading';
  if (onMenu) {
    // slow orbit round the car on the menu (closer in the garage)
    const t = performance.now() / 1000;
    const garage = game.menuTab === 'garage';
    // (a bigger vehicle: the camera backs off and rises with its size)
    const big = Math.max(1, car.T.halfL / 2.2);
    const tall = Math.max(1, (carSpec(carId).cam?.height ?? 2.35) / 2.35);
    menuCam.d += ((garage ? 6.2 : 8.6) * big - menuCam.d) * Math.min(1, dt * 2.5);
    menuCam.y += ((garage ? 1.5 : 2.6) * tall - menuCam.y) * Math.min(1, dt * 2.5);
    const gy = heightAt(TRACK, pose.x, pose.z);
    camera.position.set(pose.x + Math.sin(t * 0.15) * menuCam.d, gy + menuCam.y, pose.z + Math.cos(t * 0.15) * menuCam.d);
    if (TRACK.groundFn) camera.position.y = Math.max(camera.position.y, TRACK.groundFn(camera.position.x, camera.position.z) + 0.8);
    camera.lookAt(pose.x, gy + 0.7 * tall, pose.z);
  } else cam.update(car, pose, dt);
  // on wide screens the menu sits on the left, so shift the picture right
  const shift = onMenu && innerWidth > 760 ? Math.round(-innerWidth * 0.17) : 0;
  if (shift !== viewOffset) {
    viewOffset = shift;
    if (shift) camera.setViewOffset(innerWidth, innerHeight, shift, 0, innerWidth, innerHeight);
    else camera.clearViewOffset();
  }
  if (TEST && game.view) {
    // test hook: look at the car from any angle
    const [yaw, dist, hgt, at] = game.view;
    const a = pose.h + yaw;
    const gy = heightAt(TRACK, pose.x, pose.z);
    camera.position.set(pose.x + Math.sin(a) * dist, gy + hgt, pose.z + Math.cos(a) * dist);
    if (at) camera.lookAt(at[0], at[1] + (at.length > 3 ? 0 : gy), at[2]);
    else camera.lookAt(pose.x, gy + 0.6, pose.z);
  }
  carView.root.position.y = heightAt(TRACK, pose.x, pose.z);
  if (MOUNT) tilt(carView.root, pose);
  // the garage tab: draw the showroom instead of the city
  const inStudio = studioOn();
  $('menu').classList.toggle('studio', inStudio);
  if (inStudio) {
    const inf = studio.render(dt, placeStudio());
    frameInfo.calls = inf.calls;
    frameInfo.tris = inf.tris;
    frameInfo.mirror = frameInfo.shadow = 0;
    return;
  }
  camera.userData.pxScale = innerHeight * renderer.getPixelRatio() * 0.5 / Math.tan((camera.fov * Math.PI) / 360);
  world.update(game.paused ? 0 : dt, camera, car, pose);
  if (world.day) {
    // by day: the sun lights the car, dimmed while it drives through a building's shadow
    shade.t -= dt;
    if (shade.t <= 0 || dt === 0) {
      shade.t = 0.08;
      shade.target = world.shadeAt ? world.shadeAt(pose.x, pose.z, 1.1) : shadeAt(TRACK, pose.x, pose.z, 1.1);
    }
    shade.k += (shade.target - shade.k) * (dt > 0 ? Math.min(1, dt * 7) : 1);
    moon.intensity = 3.1 * (1 - shade.k * 0.88);
    hemi.intensity = 0.4; // (the day env map already lights the car with the sky)
    carLight[0] = 1 - shade.k * 0.55;
    carView.setShade(shade.k);
    fx.setLight(carLight, 0);
  } else {
    // the car is lit by the street around it (the city's baked light map)
    world.lightAt(pose.x, pose.z, carLight);
    const lsum = carLight[0] + carLight[1] + carLight[2];
    hemi.intensity = 0.45 + Math.min(1.4, lsum * 0.3) + world.U.uFlash.value * 2;
    // take on the colour of the street light around (neon shops tint the car)
    if (lsum > 0.02) hemi.color.copy(skyBase).lerp(tint.setRGB(carLight[0], carLight[1], carLight[2]).multiplyScalar(1 / Math.max(carLight[0], carLight[1], carLight[2])), 0.55);
    const near = world.beams.near(pose.x, pose.z, 2);
    for (let i = 0; i < 2; i++) {
      const L = lampLights[i];
      const l = near[i];
      if (l && l.d < 30) {
        L.position.set(l.x, l.y, l.z);
        L.color.set(l.color);
        L.intensity = (l.lantern ? 18 : 80) * (1 - Math.min(1, l.d / 30) ** 2);
      } else L.intensity = 0;
    }
    moon.intensity = 0.8 + world.U.uFlash.value * 6;
    fx.setLight(carLight, world.U.uWet.value);
  }
  marker.update(dt, camera.position);
  zoneRing.update(dt, camera.position);
  if (game.state === 'drive') drawHud(dt);
  sun.render(scene, camera);
  frameInfo.shadow = renderer.info.render.calls;
  refl.render(scene, camera);
  frameInfo.mirror = renderer.info.render.calls - frameInfo.shadow;
  if (lensPass) lensPass.uniforms.uTime.value = world.U.uTime.value;
  if (composer) composer.render();
  else renderer.render(scene, camera);
  frameInfo.calls = renderer.info.render.calls;
  frameInfo.tris = renderer.info.render.triangles;
}

function drawHud(dt) {
  hud.dash(car);
  hud.fps(dt);
  const el = hud.el;
  maps.drawMini(pose, car.speed, dt);
  whereT -= dt;
  if (whereT <= 0) {
    whereT = 0.25;
    hud.where(whereIs(TRACK, pose.x, pose.z));
  }
  const wp = maps.state.waypoint;
  if (wp) {
    const d = Math.hypot(wp.x - pose.x, wp.z - pose.z);
    el.wpDist.textContent = fmtDist(d, settings.units);
    if (d < 18) {
      maps.setWaypoint(null);
      toast('Waypoint reached');
      audio.sfx.close();
    }
  }
  // countdown
  const cd = $('countdown');
  const n = Math.ceil(game.count - 0.4);
  const txt = game.count > 0.4 ? String(n) : game.count > -0.6 && MODES[game.mode].count ? 'GO!' : '';
  if (game.count > -0.6 && game.count <= 0) game.count -= dt; // let "GO!" fade
  if (cd.textContent !== txt) {
    if (txt) audio.sfx.count(txt === 'GO!');
    cd.textContent = txt;
  }
  // race / rush / zones: what to do next + the minimap route
  const R = game.race;
  const Ru = game.rush;
  const Zs = game.zones;
  game.objT -= dt;
  if (game.objT <= 0 && (R || Ru || Zs || game.battle)) {
    game.objT = 0.2;
    let txt = '';
    if (R) {
      const n = R.route.gates.length;
      txt = `Checkpoint ${Math.min(n, R.next + 1)} / ${n}${R.route.laps > 1 ? ` · Lap ${Math.min(R.route.laps, R.lap + 1)} / ${R.route.laps}` : ''} · drift for bonus points`;
    } else if (Ru && Ru.gate) txt = `Checkpoint ${Ru.n + 1} · ${fmtDist(Math.hypot(Ru.gate.x - pose.x, Ru.gate.z - pose.z), settings.units)} · follow the yellow beam`;
    else if (Zs && Zs.zone) txt = Zs.inside ? `In the zone: drift! · moves in ${Math.ceil(Zs.stay)} s` : `Get to the pink zone · ${fmtDist(Math.max(0, Math.hypot(Zs.zone.x - pose.x, Zs.zone.z - pose.z) - Zs.zone.r), settings.units)} · moves in ${Math.ceil(Zs.stay)} s`;
    if (el.objText.textContent !== txt) el.objText.textContent = txt;
  }
  const Bt = game.battle;
  if (Bt && game.objT <= 0.2 && rival) {
    const gap = Math.hypot(rival.sim.car.x - car.x, rival.sim.car.z - car.z);
    const what = Bt.phase !== 'run' ? 'Judges are scoring…' : Bt.lead === 'you' ? `You lead: drift every corner · ${Bt.rival.name} is ${Math.round(gap)} m behind` : `Chase ${Bt.rival.name}: stay close and sideways · ${Math.round(gap)} m`;
    const txt = Bt.single ? `${Bt.omt ? `One more time ×${Bt.omt} · ` : ''}${what}` : `Run ${Bt.run % 2 === 0 ? 1 : 2} / 2${Bt.omt ? ` (one more time ×${Bt.omt})` : ''} · ${what}`;
    if (el.objText.textContent !== txt) el.objText.textContent = txt;
  }
  if (Bt) {
    // the course ahead on the minimap + the next corner's beam
    const P = Bt.path;
    const ahead = P.corners.filter((c) => c.i > Bt.yIdx - 4).slice(0, 5);
    const end = { x: P.P[P.end][0], z: P.P[P.end][1] };
    maps.state.route = Bt.phase === 'run' ? [...ahead, end] : null;
    const nx = ahead[0] || end;
    maps.state.target = Bt.phase === 'run' ? { x: nx.x, z: nx.z, r: 0, color: '#22e5ff' } : null;
    marker.set(Bt.phase === 'run' && Bt.lead === 'you' ? nx : null);
  } else maps.state.route = R && !R.done ? R.route.gates.slice(R.next, R.next + 6) : null;
  const tg = R && !R.done ? R.route.gates[R.next] : Ru?.gate || Zs?.zone || null;
  if (!Bt) maps.state.target = tg ? { x: tg.x, z: tg.z, r: Zs ? Zs.zone.r : 0, color: R ? '#22e5ff' : Zs ? '#ff3d9a' : '#ffd23f' } : null;
  // timer + total
  if (R || Ru) {
    const t = R ? fmtRace(R.t) : fmtTime(Math.ceil(Ru.time));
    if (el.timer.textContent !== t) el.timer.textContent = t;
    el.timer.classList.toggle('low', !!Ru && Ru.time < 6);
  } else if (game.timeLeft > 0 || MODES[game.mode].time) {
    const t = fmtTime(Math.ceil(game.timeLeft));
    if (el.timer.textContent !== t) el.timer.textContent = t;
    el.timer.classList.toggle('low', game.timeLeft < 10);
  }
  if (Bt) {
    // live judges' marks for this run (you) + the rival's next to "best"
    const yr = Bt.lead === 'you' ? 'lead' : 'chase';
    el.total.textContent = Bt.phase === 'run' ? judgeScore(Bt.you, yr).score.toFixed(1) : (Bt.runs.at(-1)?.you.score ?? 0).toFixed(1);
    el.best.textContent = Bt.phase === 'run' ? rivalScore(Bt.them, yr === 'lead' ? 'chase' : 'lead').score.toFixed(1) : (Bt.runs.at(-1)?.rival.score ?? 0).toFixed(1);
  } else if (game.chase) {
    const C = game.chase;
    el.total.textContent = fmtPts(Math.round(C.pts + D.total));
    const t = fmtTime(Math.floor(C.t));
    if (el.timer.textContent !== t) el.timer.textContent = t;
    el.timer.classList.toggle('low', C.bust > 0.4);
    const st = '★'.repeat(C.heat) + '☆'.repeat(CHASE.maxHeat - C.heat);
    if (chaseEl.stars.textContent !== st) chaseEl.stars.textContent = st;
    chaseEl.heat.classList.toggle('hot', C.heat >= 4);
    chaseEl.bust.style.width = `${(C.bust * 100).toFixed(0)}%`;
    chaseEl.bustBar.classList.toggle('on', C.bust > 0.05);
    chaseEl.lose.style.width = `${(C.lost * 100).toFixed(0)}%`;
    if (game.objT <= 0.2) {
      const txt = C.calm > 0 ? `You lost them! Cops back in ${Math.ceil(C.calm)} s · heat ${C.heat}` : !C.cops.length ? 'Police on the way…' : C.bust > 0.05 ? 'MOVE! A cop is boxing you in!' : C.seenBy ? `${C.seenBy} cop${C.seenBy > 1 ? 's' : ''} on your tail · ${fmtDist(C.nearest, settings.units)} · break the line of sight!` : C.lost > 0 ? 'Out of sight… keep going to escape!' : `${C.cops.length} cop${C.cops.length > 1 ? 's' : ''} hunting you · nearest ${fmtDist(C.nearest, settings.units)}`;
      if (el.objText.textContent !== txt) el.objText.textContent = txt;
    }
  } else el.total.textContent = Ru ? String(Ru.n) : fmtPts(D.total);
  // live drift box
  game.flash = Math.max(0, game.flash - dt);
  const live = D.chain > 0;
  el.drift.hidden = !live && game.flash <= 0;
  if (live) {
    el.drift.className = 'drift';
    el.driftPts.textContent = fmtPts(D.chain);
    el.driftMult.textContent = `×${D.mult}`;
    el.driftAngle.textContent = `${Math.round(D.angle)}°`;
    el.driftBar.style.width = `${(bankProgress(D) * 100).toFixed(0)}%`;
  } else if (game.flash > 0) {
    el.drift.className = 'drift ' + game.flashKind;
    el.driftPts.textContent = fmtPts(game.flashPts);
    el.driftBar.style.width = game.flashKind === 'banked' ? '100%' : '0%';
  }
}

// ---------- go ----------
syncPose();
requestAnimationFrame((t) => {
  last = t;
  draw(0);
  $('loading').hidden = true;
  game.state = 'menu';
  show('menu');
  requestAnimationFrame(frame);
});

// ---------- test hooks (?test=1) ----------
if (TEST) {
  window.__td = {
    world,
    get sim() {
      return sim;
    },
    get car() {
      return car;
    },
    game,
    start: () => startDrive(),
    vehicle: (id) => chooseCar(id),
    theme: (th = '') => setTheme(th), // a themed mode: 'tung' / 'huss' / 'xmas' / 'hall' / '' (off)
    get themeOn() { return theme; },
    get studio() {
      return studio;
    },
    get carView() {
      return carView;
    },
    tp(x, z, h = 0) {
      Object.assign(car, { x, z, h, vx: 0, vz: 0, w: 0 });
      syncPose();
      cam.snap();
    },
    input: (i) => (testInput = i ? { throttle: 0, brake: 0, steer: 0, handbrake: false, ...i } : null),
    pause: (on = true) => (game.testPaused = on),
    advance(sec) {
      const n = Math.round(sec / STEP);
      for (let i = 0; i < n; i++) step(STEP);
      game.acc = 0;
      draw(sec);
    },
    draw: () => ({ ...frameInfo }),
    view(yaw, dist = 6, h = 1.6, at = null) {
      game.view = yaw == null ? null : [yaw, dist, h, at];
    },
    paint(hex) {
      carView.setPaint(hex);
    },
    // body shop: look(l) sets this car's kit + decals (core/looks.js), look() reads it
    look(l) {
      if (l === undefined) return lookOf(carId);
      setLook(typeof l === 'string' ? (l === 'random' ? randomLook() : LOOK_PRESETS[l].look) : l);
    },
    quality(q) {
      change(settings, 'preset', q);
      setPanel.refresh();
      applyGraphics();
    },
    set: onSetting,
    settings,
    get sun() {
      return sun;
    },
    maps,
    map: (on = true) => (on ? openMap() : closeMap()),
    waypoint: (x, z) => maps.setWaypoint(x == null ? null : { x, z }),
    menuTab: (id) => menuTab(id),
    pauseTab: (id) => pauseTab(id),
    togglePause: () => togglePause(),
    ready: () => game.state !== 'loading',
    drift: D,
    mode: (m) => {
      game.mode = m;
      renderModes();
    },
    finish: () => finish(),
    race: (id) => {
      game.raceId = id;
      renderModes();
    },
    get run() {
      return { race: game.race, rush: game.rush, zones: game.zones, battle: game.battle };
    },
    battle: (id) => {
      game.battleId = id;
      renderModes();
    },
    get chase() {
      return game.chase;
    },
    get cops() {
      return copPool;
    },
    get rival() {
      return rival;
    },
    trials,
  };
}
