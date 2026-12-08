// =============================================================
//  NPC — the Ledgefolk: standing, breathing, blinking, turning to
//  look at you, waving hello, and talking (mouth moves)
// =============================================================

import { NPCS } from '../core/places.js';
import { drawFolk } from './folk.js';

export function createNpcs() {
  return NPCS.map((n, i) => ({
    n,
    blinkT: 1 + i * 0.37,
    blink: 0,
    facing: 0.4 * (i % 2 ? 1 : -1),
    wave: 0,
    waved: false,
    talking: false,
    t: i * 1.3,
    bob: 0,
    pose: {
      x: 0, y: 0, lean: 0, facing: 0, view: 'front',
      hands: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
      feet: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
      blink: 0, mouth: 'smile', eyeX: 0, eyeY: 0, scale: n.small ? 0.74 : 1, satchel: false, scarf: [], cloak: 0, headX: 0, headY: 0,
    },
  }));
}

// hx, hy = the hero's position (to look at them)
export function updateNpcs(list, dt, hx, hy, talkingTo, box) {
  for (const a of list) {
    const n = a.n;
    if (n.x < box.x0 - 4 || n.x > box.x1 + 4 || n.y < box.y0 - 4 || n.y > box.y1 + 4) continue;
    a.t += dt;
    const d = Math.hypot(hx - n.x, hy - n.y);
    const near = d < 5;
    a.talking = talkingTo === n.id;
    // turn toward you when you're close
    const want = near || a.talking ? Math.sign(hx - n.x) * 0.75 : Math.sin(a.t * 0.23 + n.x) * 0.5;
    a.facing += (want - a.facing) * (1 - Math.exp(-dt * 4));
    // wave the first time you come near
    if (near && !a.waved && !a.talking) {
      a.waved = true;
      a.wave = 1.6;
    }
    if (d > 12) a.waved = false;
    a.wave = Math.max(0, a.wave - dt);
    a.blinkT -= dt;
    if (a.blinkT <= 0) {
      a.blink = 0.14;
      a.blinkT = 2 + Math.random() * 3.5;
    }
    a.blink = Math.max(0, a.blink - dt);
    const P = a.pose;
    const s = P.scale;
    const breathe = Math.sin(a.t * 2.1) * 0.012;
    P.x = n.x;
    P.y = n.y + 0.5 * s + breathe;
    P.facing = a.facing;
    P.blink = a.blink > 0 ? 1 : 0;
    P.eyeX = Math.max(-1, Math.min(1, (hx - n.x) / 4)) * 0.5;
    P.eyeY = Math.max(-1, Math.min(1, (hy - n.y - 0.5) / 4)) * 0.4;
    P.headX = P.eyeX * 0.02;
    P.headY = 0;
    P.mouth = a.talking ? (Math.sin(a.t * 16) > 0.1 ? 'open' : 'smile') : a.wave > 0 ? 'open' : 'smile';
    P.lean = Math.sin(a.t * 0.7) * 0.02;
    // feet planted, hands at the sides (one waves)
    P.feet[0].x = n.x - 0.12 * s;
    P.feet[0].y = n.y + 0.06 * s;
    P.feet[1].x = n.x + 0.12 * s;
    P.feet[1].y = n.y + 0.06 * s;
    const sw = Math.sin(a.t * 1.3) * 0.02;
    P.hands[0].x = n.x - 0.26 * s;
    P.hands[0].y = P.y + (0.0 + sw) * s;
    P.hands[1].x = n.x + 0.26 * s;
    P.hands[1].y = P.y + (0.0 - sw) * s;
    if (a.wave > 0) {
      const i = a.facing >= 0 ? 1 : 0;
      const side = i ? 1 : -1;
      const w = Math.sin(a.wave * 14) * 0.08;
      const k = Math.min(1, a.wave * 3, (1.6 - a.wave) * 6);
      P.hands[i].x = n.x + side * (0.26 + 0.12 * k + w * k) * s;
      P.hands[i].y = P.y + (0.0 + 0.62 * k) * s;
    } else if (a.talking) {
      // little hand gestures while talking
      const i = a.facing >= 0 ? 1 : 0;
      const side = i ? 1 : -1;
      const g = (Math.sin(a.t * 3.1) * 0.5 + 0.5) * 0.18;
      P.hands[i].x = n.x + side * (0.3 + g * 0.4) * s;
      P.hands[i].y = P.y + (0.14 + g) * s;
    }
  }
}

export function drawNpcs(ctx, list, box) {
  for (const a of list) {
    const n = a.n;
    if (n.x < box.x0 - 2 || n.x > box.x1 + 2 || n.y < box.y0 - 2 || n.y > box.y1 + 2) continue;
    // soft contact shadow
    ctx.fillStyle = 'rgba(20,12,18,0.25)';
    ctx.beginPath();
    ctx.ellipse(n.x, n.y + 0.04, 0.34 * a.pose.scale, 0.06, 0, 0, Math.PI * 2);
    ctx.fill();
    drawFolk(ctx, a.pose, n.look);
    if (n.twin) {
      // the second twin stands just beside, mirrored
      const P = a.pose;
      const save = { x: P.x, facing: P.facing, hx0: P.hands[0].x, hx1: P.hands[1].x, fx0: P.feet[0].x, fx1: P.feet[1].x };
      const dx = 0.62;
      P.x += dx;
      P.facing = -P.facing * 0.6 - 0.3;
      P.hands[0].x += dx;
      P.hands[1].x += dx;
      P.feet[0].x += dx;
      P.feet[1].x += dx;
      drawFolk(ctx, P, { ...n.look, body: '#c4643f', hair: '#3f8f8a' });
      P.x = save.x;
      P.facing = save.facing;
      P.hands[0].x = save.hx0;
      P.hands[1].x = save.hx1;
      P.feet[0].x = save.fx0;
      P.feet[1].x = save.fx1;
    }
  }
}

// the NPC you can talk to (closest within reach)
export function npcNear(x, y, r = 1.6) {
  let best = null;
  let bd = r;
  for (const n of NPCS) {
    const d = Math.hypot(n.x + (n.twin ? 0.3 : 0) - x, n.y + 0.5 - y);
    if (d < bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}
