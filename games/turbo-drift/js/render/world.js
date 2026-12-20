// =============================================================
//  WORLD — puts the whole city together and keeps it updated
// =============================================================
//  createWorld(scene, track, simProps) builds: the sign atlas, the
//  chunked city, the light map, the props, the far lamp glow and the
//  sky. update() feeds the shaders the time, the car (headlights)
//  and lightning, hides far chunks and streams props near the camera.
//  setDay(on) flips the whole look between the rainy neon night and a
//  dry sunny day (sky, light, haze, rain, lamp glow, holograms…).
// =============================================================

import { Color } from 'three';
import { sharedUniforms } from './worldMat.js';
import { makeSignAtlas } from './signs.js';
import { buildCity } from './city.js';
import { makeLightMap, lightAtFactory, LM } from './lightmap.js';
import { createProps, createLampGlow } from './props.js';
import { makeSky } from './sky.js';
import { createRain } from './rain.js';
import { createSplashes } from './splash.js';
import { createHolograms } from './holo.js';
import { createSteam } from './steam.js';
import { createBeams } from './beams.js';

export function createWorld(scene, track, simProps) {
  const t0 = performance.now();
  const U = sharedUniforms();
  U.uSigns.value = makeSignAtlas();
  const city = buildCity(track, U);
  const lm = makeLightMap(city.lights);
  U.uLm.value = lm;
  U.uLmRect.value.set(LM.x0, LM.z0, 1 / LM.size);
  const props = createProps(track, simProps, U);
  const glow = createLampGlow(city.lampHeads, U);
  const sky = makeSky(U);
  const rain = createRain(U);
  const splash = createSplashes(U);
  const holo = createHolograms(track, U);
  const steam = createSteam(track, U);
  const beams = createBeams(simProps, U);
  scene.add(city.group, ...props.meshes, glow, sky, rain.mesh, splash.mesh, beams.mesh, holo.mesh, steam.pts);
  const lightAt = lightAtFactory(lm);
  const stats = { buildMs: Math.round(performance.now() - t0), tris: city.tris, chunks: city.chunks.length, lights: city.lights.length, signs: city.signs };

  // lightning: a random flash every so often (double flicker)
  const storm = { next: 8 + Math.random() * 14, t: -1, on: true, thunder: null };
  let far = 700;
  let rainK = 1;
  let rainCount = 5500;
  let day = false;
  let beamsOn = true;
  // the two looks: sky, haze and ambient colours (sRGB hex → linear)
  const LOOK = {
    night: { amb: new Color('#2c2a4a'), fog: new Color('#14132a'), top: new Color('#04040b'), hor: new Color('#2a1a48') },
    day: { amb: new Color('#bfcde2').multiplyScalar(1.45), fog: new Color('#b7cadb'), top: new Color('#2f6fd6'), hor: new Color('#b6d0ec'), sun: new Color(1, 0.93, 0.82).multiplyScalar(3), bounce: new Color(0.3, 0.28, 0.25) },
    // Tung Tung Town: a warm sahur dawn (peach haze, violet-to-orange sky, low golden sun)
    tung: { amb: new Color('#e6b896').multiplyScalar(1.15), fog: new Color('#e9a77c'), top: new Color('#4a3a8a'), hor: new Color('#ffb27a'), sun: new Color(1, 0.72, 0.46).multiplyScalar(2.9), bounce: new Color(0.38, 0.24, 0.14) },
    // Christmas Town: a snowy dusk (blue-violet sky, pink horizon, a low warm sun, light bounced off the snow)
    xmas: { amb: new Color('#a9b8e6'), fog: new Color('#9aa6cf'), top: new Color('#1a2160'), hor: new Color('#f0a8b4'), sun: new Color(1, 0.8, 0.62).multiplyScalar(1.9), bounce: new Color(0.42, 0.45, 0.55) },
    // Huss Valley: a party dusk (deep violet sky, hot-pink horizon, a low pink sun)
    // Pumpkin Hollow: a Halloween night (inky violet sky, a last orange glow on the horizon, cold moonlight, purple mist)
    hall: { amb: new Color('#8a7cb0'), fog: new Color('#3e3458'), top: new Color('#08051a'), hor: new Color('#e2642a'), sun: new Color(0.72, 0.76, 1).multiplyScalar(1.5), bounce: new Color(0.2, 0.15, 0.22) },
    huss: { amb: new Color('#c4a0dc'), fog: new Color('#6e3f8c'), top: new Color('#16082e'), hor: new Color('#ff5aa8'), sun: new Color(1, 0.6, 0.74).multiplyScalar(1.8), bounce: new Color(0.36, 0.2, 0.3) },
  };
  let theme = ''; // '' | 'tung' | 'huss' | 'xmas' | 'hall' (a themed mode's town: drawn on top of the day look)
  function fog() {
    // rain thickens the haze a little; by day it's a long, pale haze
    if (day) U.uFog.value.set(Math.min(240, far * 0.3), far);
    else U.uFog.value.set(Math.min(110, far * 0.15) * (1 - rainK * 0.3), far * (1 - rainK * 0.08));
  }
  function setFar(f) {
    far = f;
    fog();
  }
  // k: 0 = dry night … 1 = downpour (roads stay damp even when it stops)
  function setRain(k) {
    rainK = k;
    const r = day ? 0 : k; // sunny days are dry: no rain, no wet road, no puddles
    U.uRain.value = r;
    U.uWet.value = day ? 0 : 0.45 + 0.55 * Math.min(1, k * 1.6);
    // (Christmas Town: the rain streaks turn into slow snowflakes, always falling; no splashes)
    // (Pumpkin Hollow: they turn into autumn leaves tumbling down instead)
    rain.uniforms.uSnow.value = theme === 'xmas' ? 1 : theme === 'hall' ? 2 : 0;
    rain.setAmount(theme === 'xmas' ? 0.7 : theme === 'hall' ? 0.3 : r, rainCount);
    splash.setAmount(r, rainCount * 0.25);
    fog();
  }
  // how many drops / whether lamp beams show (graphics quality)
  function setEffects({ drops = 5500, beams: b = true, steam: st = true } = {}) {
    rainCount = drops;
    beamsOn = b;
    beams.mesh.visible = b && !day;
    steam.pts.visible = st;
    setRain(rainK);
  }
  // neon night ⇄ sunny day
  function setDay(on, th = '') {
    theme = th || '';
    day = !!on || !!theme;
    const L = LOOK[theme] || (day ? LOOK.day : LOOK.night);
    U.uDay.value = day ? 1 : 0;
    U.uTung.value = theme === 'tung' ? 1 : 0;
    U.uXmas.value = theme === 'xmas' ? 1 : 0;
    U.uHuss.value = theme === 'huss' ? 1 : 0;
    U.uHall.value = theme === 'hall' ? 1 : 0;
    if (day) {
      U.uSunCol.value.copy(L.sun);
      U.uBounce.value.copy(L.bounce);
    }
    U.uAmb.value.copy(L.amb);
    U.uFogCol.value.copy(L.fog);
    U.uSkyTop.value.copy(L.top);
    U.uSkyHor.value.copy(L.hor);
    U.uHead.value.w = day ? 0 : 1; // headlights off by day
    // street lamps are off by day, and the holograms only show up at night
    glow.visible = !day || !!theme; // (the themed towns keep their lanterns / street lamps lit)
    holo.mesh.visible = !day;
    beams.mesh.visible = beamsOn && !day;
    storm.t = -1;
    U.uFlash.value = 0;
    setRain(rainK);
  }
  setRain(1);

  // the mirror pass draws less: no far chunks (their reflections land in the
  // fogged distance) and no small street clutter
  const MIRROR_SKIP = ['bin', 'bench', 'hydrant', 'cone', 'sign'].map((k) => props.byKind[k]).filter(Boolean);
  const saved = [];
  function mirrorPass(on, pos, dist) {
    if (on) {
      saved.length = 0;
      for (const c of city.chunks) {
        saved.push(c.mesh.visible);
        if (c.mesh.visible && Math.hypot(c.x - pos.x, c.z - pos.z) > dist) c.mesh.visible = false;
      }
      for (const m of MIRROR_SKIP) {
        saved.push(m.visible);
        m.visible = false;
      }
    } else {
      let i = 0;
      for (const c of city.chunks) c.mesh.visible = saved[i++];
      for (const m of MIRROR_SKIP) m.visible = saved[i++];
    }
  }

  function update(dt, camera, car, pose) {
    U.uTime.value += dt;
    const sh = Math.sin(pose.h);
    const ch = Math.cos(pose.h);
    U.uCar.value.set(pose.x, pose.z, sh, ch);
    U.uBrake.value += ((car.brake > 0.05 ? 1 : 0) - U.uBrake.value) * Math.min(1, dt * 12);
    // lightning
    if (storm.on) {
      storm.next -= dt;
      if (storm.next <= 0) {
        storm.t = 0;
        storm.next = 10 + Math.random() * 22;
        storm.thunder?.(1.5 + Math.random() * 2);
      }
    }
    if (storm.t >= 0) {
      storm.t += dt;
      const t = storm.t;
      const f = Math.max(0, 1 - t / 0.12) + (t > 0.18 ? Math.max(0, 1 - (t - 0.18) / 0.35) * 0.8 : 0);
      U.uFlash.value = f * 0.9;
      if (t > 0.6) {
        storm.t = -1;
        U.uFlash.value = 0;
      }
    }
    city.update(camera.position, far);
    rain.update(camera, dt);
    if (splash.mesh.visible) splash.update(camera);
    if (beams.mesh.visible) beams.update(camera.position, dt);
    props.update(camera.position, dt);
    sky.position.copy(camera.position);
    glow.material.uniforms.uScale.value = camera.userData.pxScale || 400;
    steam.uniforms.uScale.value = camera.userData.pxScale || 400;
  }
  return { U, update, mirrorPass, lightAt, setFar, setRain, setEffects, setDay, get day() { return day; }, get theme() { return theme; }, get fogColor() { return U.uFogCol.value; }, get fogNear() { return U.uFog.value.x; }, get fogFar() { return U.uFog.value.y; }, stats, storm, props, city, sky, glow, rain, splash, beams, holo, steam };
}
