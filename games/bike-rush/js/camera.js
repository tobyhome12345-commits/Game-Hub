// =============================================================
//  CHASE CAMERA — smooth follow cam with a speed-feel FOV
// =============================================================
//  • On the ground it follows where the bike points.
//  • In the air it follows where you're FLYING, so spins don't
//    whip the camera around (you can watch your own trick!).
//  • Never dips under the ground.
// =============================================================

import { Vector3 } from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export function createChaseCam(camera, getTrail) {
  const pos = new Vector3();
  const look = new Vector3();
  const dir = new Vector3(0, 0, -1);
  const want = new Vector3();
  const tmp = new Vector3();
  const shakeOff = new Vector3();
  let fov = camera.fov;
  let shake = 0;
  let t = 0;

  function followDir(s, out) {
    const hs = Math.hypot(s.vel.x, s.vel.z);
    out.set(-Math.sin(s.heading), 0, -Math.cos(s.heading));
    if (!s.grounded && hs > 1) {
      out.set(s.vel.x / hs, 0, s.vel.z / hs);
    } else if (hs > 3) {
      // blend heading with travel direction (smooths out slides)
      out.lerp(tmp.set(s.vel.x / hs, 0, s.vel.z / hs), 0.5).normalize();
    }
    return out;
  }

  function placeBehind(s, out) {
    const speed = s.speed;
    const dist = 4.4 + clamp(speed / 22, 0, 1) * 1.5;
    const height = 1.75 + clamp(speed / 22, 0, 1) * 0.25;
    out.copy(s.pos).addScaledVector(dir, -dist);
    out.y += height;
    const trail = getTrail();
    const ground = trail.heightAt(out.x, out.z) + 0.9;
    if (out.y < ground) out.y = ground;
    return out;
  }

  // jump straight to the right spot (start of a run / respawn)
  function snap(s) {
    followDir(s, dir);
    placeBehind(s, pos);
    look.copy(s.pos).add(tmp.set(0, 1, 0)).addScaledVector(dir, 2.5);
    shake = 0;
    apply();
  }

  // s = { pos, vel, heading, grounded, speed, rough }
  function update(s, dt) {
    t += dt;
    followDir(s, want);
    dir.lerp(want, ease(s.grounded ? 4 : 1.4, dt)).normalize();

    placeBehind(s, want);
    pos.x += (want.x - pos.x) * ease(11, dt);
    pos.z += (want.z - pos.z) * ease(11, dt);
    pos.y += (want.y - pos.y) * ease(s.grounded ? 7 : 4, dt);
    const ground = getTrail().heightAt(pos.x, pos.z) + 0.6;
    if (pos.y < ground) pos.y = ground;

    want.copy(s.pos).add(tmp.set(0, 1.05, 0)).addScaledVector(dir, 2.6);
    look.lerp(want, ease(16, dt));

    const fovWant = 64 + clamp((s.speed - 7) * 0.9, 0, 17);
    fov += (fovWant - fov) * ease(3, dt);

    // rumble on rough ground at speed
    if (s.grounded) shake = Math.max(shake, (s.rough || 0) * clamp(s.speed / 20, 0, 1) * 0.05);
    apply(dt);
  }

  // watch a crash: hold position-ish, keep the tumbling rider in view
  function watch(target, dt) {
    t += dt;
    want.copy(target).addScaledVector(dir, -6.5);
    want.y = Math.max(want.y + 2.6, getTrail().heightAt(want.x, want.z) + 1.2);
    pos.lerp(want, ease(2.5, dt));
    look.lerp(tmp.copy(target).add(new Vector3(0, 0.5, 0)), ease(6, dt));
    fov += (62 - fov) * ease(3, dt);
    apply(dt);
  }

  function apply(dt = 0) {
    shake *= Math.exp(-7 * dt);
    shakeOff.set(Math.sin(t * 47.3), Math.sin(t * 59.1 + 1.3), Math.sin(t * 41.7 + 2.1)).multiplyScalar(shake);
    camera.position.copy(pos).add(shakeOff);
    camera.lookAt(look);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  function addShake(amount) {
    shake = Math.min(0.35, shake + amount);
  }

  return { snap, update, watch, addShake, dir };
}
