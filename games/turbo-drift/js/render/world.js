// =============================================================
//  WORLD — puts the whole city together and keeps it updated
// =============================================================
//  createWorld(scene, track, simProps) builds: the sign atlas, the
//  chunked city, the light map, the props, the far lamp glow and the
//  sky. update() feeds the shaders the time, the car (headlights)
//  and lightning, hides far chunks and streams props near the camera.
// =============================================================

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
  function fog() {
    // rain thickens the haze a little
    U.uFog.value.set(Math.min(110, far * 0.15) * (1 - rainK * 0.3), far * (1 - rainK * 0.08));
  }
  function setFar(f) {
    far = f;
    fog();
  }
  // k: 0 = dry night … 1 = downpour (roads stay damp even when it stops)
  function setRain(k) {
    rainK = k;
    U.uRain.value = k;
    U.uWet.value = 0.45 + 0.55 * Math.min(1, k * 1.6);
    rain.setAmount(k, rainCount);
    splash.setAmount(k, rainCount * 0.25);
    fog();
  }
  // how many drops / whether lamp beams show (graphics quality)
  function setEffects({ drops = 5500, beams: b = true, steam: st = true } = {}) {
    rainCount = drops;
    beams.mesh.visible = b;
    steam.pts.visible = st;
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
  return { U, update, mirrorPass, lightAt, setFar, setRain, setEffects, get fogNear() { return U.uFog.value.x; }, get fogFar() { return U.uFog.value.y; }, stats, storm, props, city, sky, glow, rain, splash, beams, holo, steam };
}
