// =============================================================
//  HERO ANIM — little helpers that make the hero feel alive
// =============================================================
//  Springs (backpack, hair bun), blinking, breathing and a tracker
//  for how the body is speeding up / slowing down. No DOM, no
//  drawing: the Node tests (tools/animtest.mjs) run these too.
// =============================================================

import { Vector3 } from 'three';

// a tiny repeatable random-number maker (so tests give the same answer every run)
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// x chases `target` like a weight on a spring: overshoots a little, wobbles, settles
export class Spring {
  constructor(k = 120, damp = 9) {
    this.k = k;
    this.c = damp;
    this.x = 0;
    this.v = 0;
  }
  step(target, dt) {
    const n = Math.max(1, Math.ceil(dt * 120)); // small sub-steps keep stiff springs stable
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (target - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  reset(x = 0) {
    this.x = x;
    this.v = 0;
  }
}

// how a point on the body is moving: velocity + (smoothed) acceleration, in the hero's own
// frame (x = right, y = up, z = forward)
export class Motion {
  constructor(smooth = 14) {
    this.p = new Vector3();
    this.v = new Vector3();
    this.a = new Vector3();
    this.local = new Vector3();
    this.k = smooth;
    this.ok = false;
    this._v = new Vector3();
  }
  update(pos, yaw, dt) {
    if (dt <= 1e-5) return this.local; // paused
    if (!this.ok) {
      this.p.copy(pos);
      this.v.set(0, 0, 0);
      this.a.set(0, 0, 0);
      this.ok = true;
      this.local.set(0, 0, 0);
      return this.local;
    }
    this._v.copy(pos).sub(this.p).divideScalar(dt);
    this.p.copy(pos);
    const k = 1 - Math.exp(-dt * this.k);
    // acceleration from the change in velocity (capped: teleports and corner shifts aren't real)
    const ax = Math.max(-60, Math.min(60, (this._v.x - this.v.x) / dt));
    const ay = Math.max(-60, Math.min(60, (this._v.y - this.v.y) / dt));
    const az = Math.max(-60, Math.min(60, (this._v.z - this.v.z) / dt));
    this.a.x += (ax - this.a.x) * k;
    this.a.y += (ay - this.a.y) * k;
    this.a.z += (az - this.a.z) * k;
    this.v.copy(this._v);
    // world -> the hero's frame (forward = -z world when yaw = 0)
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    this.local.set(this.a.x * c - this.a.z * s, this.a.y, -(this.a.x * s + this.a.z * c));
    return this.local;
  }
  reset() {
    this.ok = false;
  }
}

// blinking: every 2–6 s, sometimes twice. Returns how shut the eyes are (0 open .. 1 shut)
export function makeBlink(rand) {
  let wait = 1.5 + rand() * 3;
  let t = -1; // time into the current blink (-1 = not blinking)
  let again = false;
  return (dt, shut) => {
    if (shut) {
      t = -1;
      return 1;
    }
    if (t < 0) {
      wait -= dt;
      if (wait <= 0) {
        t = 0;
        again = rand() < 0.18;
        wait = 2 + rand() * 4;
      }
      return 0;
    }
    t += dt;
    const c = t < 0.05 ? t / 0.05 : t < 0.08 ? 1 : Math.max(0, 1 - (t - 0.08) / 0.1);
    if (t >= 0.18) {
      t = -1;
      if (again) {
        again = false;
        wait = 0.12;
      }
    }
    return c;
  };
}

// breathing: slow and small at rest, fast and deep after effort. Returns { b: -1..1 (in/out), effort: 0..1 }
export function makeBreath() {
  let phase = 0;
  let effort = 0;
  const out = { b: 0, effort: 0, pant: 0 };
  return (dt, want) => {
    // effort builds quickly and calms down slowly
    effort += (want - effort) * (1 - Math.exp(-dt * (want > effort ? 1.2 : 0.22)));
    phase += dt * Math.PI * 2 * (0.27 + 0.75 * effort);
    out.b = Math.sin(phase) * (0.35 + 0.65 * effort);
    out.effort = effort;
    out.pant = Math.max(0, effort - 0.45) / 0.55; // mouth open, puffing
    return out;
  };
}
