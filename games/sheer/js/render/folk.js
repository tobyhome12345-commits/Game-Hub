// =============================================================
//  FOLK — draws a Ledgefolk (the hero and every villager)
// =============================================================
//  Smooth vector drawing (no pixels): a round head, a bean-shaped
//  body, bendy arms and legs worked out with 2-bone IK so hands and
//  feet land exactly where the animation puts them.
//
//  World units (metres), y UP (the canvas transform flips it).
//
//  pose = {
//    x, y          hips
//    lean          body tilt (radians, + = toward +x)
//    facing        -1 left .. 0 at you .. +1 right   (front view)
//    view          'front' (face) or 'back' (climbing, facing the wall)
//    hands: [L, R] world points    feet: [L, R] world points
//    blink 0..1, mouth 'smile'|'o'|'flat'|'grit'|'open', eyeX, eyeY
//    scale         1 = 1.2 m tall
//    satchel       draw the post bag    scarf: [{x,y}...] tail points
//    cloak 0..1    the Wingcloak spread
//  }
// =============================================================

const TAU = Math.PI * 2;

// two-bone IK: where does the elbow/knee go? (bend = +1 or -1 picks the side)
const J = { x: 0, y: 0, ex: 0, ey: 0 };
export function ik2(ax, ay, bx, by, l1, l2, bend, out = J) {
  let dx = bx - ax;
  let dy = by - ay;
  let d = Math.hypot(dx, dy) || 1e-6;
  const max = (l1 + l2) * 0.999;
  const min = Math.abs(l1 - l2) + 1e-3;
  if (d > max) {
    dx *= max / d;
    dy *= max / d;
    d = max;
  } else if (d < min) {
    dx *= min / d;
    dy *= min / d;
    d = min;
  }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d;
  const uy = dy / d;
  out.x = ax + ux * a - uy * h * bend;
  out.y = ay + uy * a + ux * h * bend;
  out.ex = ax + dx;
  out.ey = ay + dy;
  return out;
}

export function shade(hex, k) {
  // k < 1 darker, > 1 lighter
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (k < 1) {
    r *= k;
    g *= k;
    b *= k;
  } else {
    const t = k - 1;
    r += (255 - r) * t;
    g += (255 - g) * t;
    b += (255 - b) * t;
  }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

const OUT = '#2a2230';
const shadeCache = new Map();
function sh(hex, k) {
  const key = hex + k;
  let v = shadeCache.get(key);
  if (!v) {
    v = shade(hex, k);
    shadeCache.set(key, v);
  }
  return v;
}

function limb(ctx, ax, ay, jx, jy, ex, ey, w, col) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = OUT;
  ctx.lineWidth = w + 0.045;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(jx, jy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}

function blob(ctx, x, y, rx, ry, col, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.lineWidth = 0.022;
  ctx.strokeStyle = OUT;
  ctx.stroke();
}

const E = { x: 0, y: 0, ex: 0, ey: 0 };

export function drawFolk(ctx, P, look) {
  const s = P.scale || 1;
  const lean = P.lean || 0;
  const cs = Math.cos(lean);
  const sn = Math.sin(lean);
  // body-space point -> world (body leans around the hips)
  const bx = (x, y) => P.x + (x * cs + y * sn) * s;
  const by = (x, y) => P.y + (-x * sn + y * cs) * s;
  const back = P.view === 'back';
  const f = back ? 0 : P.facing || 0;
  const body = look.body;
  const pants = look.pants || '#3b4256';
  const boots = look.boots || '#6b4430';
  const skin = look.skin || '#f1c9a5';

  const armW = 0.1 * s;
  const legW = 0.125 * s;
  const UA = 0.21 * s;
  const FA = 0.2 * s;
  const TH = 0.25 * s;
  const SH = 0.25 * s;

  // joints
  const shL = [bx(-0.15 + f * 0.03, 0.31), by(-0.15 + f * 0.03, 0.31)];
  const shR = [bx(0.15 + f * 0.03, 0.31), by(0.15 + f * 0.03, 0.31)];
  const hpL = [bx(-0.09, -0.03), by(-0.09, -0.03)];
  const hpR = [bx(0.09, -0.03), by(0.09, -0.03)];

  // which side is nearer the camera (front view): drawn last
  const nearRight = f >= 0;

  const drawArm = (i) => {
    const sh0 = i === 0 ? shL : shR;
    const h = P.hands[i];
    // elbows bend outward and down
    const side = i === 0 ? -1 : 1;
    const bend = back ? side * (h.y > sh0[1] ? -1 : 1) : (h.x - sh0[0]) * side >= 0 ? -side : side;
    ik2(sh0[0], sh0[1], h.x, h.y, UA, FA, bend * (P.armBend || 1), E);
    const sleeve = sh(body, i === (nearRight ? 1 : 0) || back ? 1 : 0.86);
    limb(ctx, sh0[0], sh0[1], E.x, E.y, E.ex, E.ey, armW, sleeve);
    // cuff + hand
    blob(ctx, E.ex, E.ey, 0.062 * s, 0.062 * s, skin);
  };
  const drawLeg = (i) => {
    const hp = i === 0 ? hpL : hpR;
    const ft = P.feet[i];
    const side = i === 0 ? -1 : 1;
    // knees: forward in front view, outward on the wall
    let bend;
    if (back) bend = side * (ft.y < hp[1] ? 1 : -1);
    else bend = (f >= 0 ? 1 : -1) * (ft.y < hp[1] ? -1 : 1);
    ik2(hp[0], hp[1], ft.x, ft.y, TH, SH, bend, E);
    const col = sh(pants, i === (nearRight ? 1 : 0) || back ? 1 : 0.82);
    limb(ctx, hp[0], hp[1], E.x, E.y, E.ex, E.ey, legW, col);
    // boot
    const toe = back ? 0 : f >= 0 ? 1 : -1;
    blob(ctx, E.ex + toe * 0.045 * s, E.ey - 0.01 * s, 0.085 * s, 0.055 * s, boots);
  };

  ctx.save();
  if (P.alpha !== undefined && P.alpha < 1) ctx.globalAlpha *= P.alpha;

  // ---- the Wingcloak (behind everything) ----
  if (P.cloak > 0.02) {
    const c = P.cloak;
    ctx.beginPath();
    ctx.moveTo(bx(0, 0.34), by(0, 0.34));
    ctx.lineTo(P.hands[0].x - 0.05 * s, P.hands[0].y + 0.02);
    ctx.quadraticCurveTo(bx(-0.5 * c, -0.3), by(-0.5 * c, -0.3), bx(0, -0.38), by(0, -0.38));
    ctx.quadraticCurveTo(bx(0.5 * c, -0.3), by(0.5 * c, -0.3), P.hands[1].x + 0.05 * s, P.hands[1].y + 0.02);
    ctx.closePath();
    ctx.fillStyle = look.cloak || '#6e4fa3';
    ctx.globalAlpha *= 0.95;
    ctx.fill();
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.globalAlpha /= 0.95;
  }

  // ---- far limbs ----
  if (back) {
    drawLeg(0);
    drawLeg(1);
  } else {
    drawArm(nearRight ? 0 : 1);
    drawLeg(nearRight ? 0 : 1);
    drawLeg(nearRight ? 1 : 0);
  }

  // ---- torso (a bean) ----
  ctx.beginPath();
  ctx.moveTo(bx(-0.21, -0.02), by(-0.21, -0.02));
  ctx.quadraticCurveTo(bx(-0.25, 0.2), by(-0.25, 0.2), bx(-0.16, 0.37), by(-0.16, 0.37));
  ctx.quadraticCurveTo(bx(0, 0.43), by(0, 0.43), bx(0.16, 0.37), by(0.16, 0.37));
  ctx.quadraticCurveTo(bx(0.25, 0.2), by(0.25, 0.2), bx(0.21, -0.02), by(0.21, -0.02));
  ctx.quadraticCurveTo(bx(0, -0.12), by(0, -0.12), bx(-0.21, -0.02), by(-0.21, -0.02));
  ctx.closePath();
  ctx.fillStyle = body;
  ctx.fill();
  ctx.lineWidth = 0.024;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  // soft light on the upper-left, shadow low-right
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.ellipse(bx(-0.08, 0.24), by(-0.08, 0.24), 0.13 * s, 0.09 * s, -lean, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(20,10,40,0.18)';
  ctx.beginPath();
  ctx.ellipse(bx(0.14, -0.02), by(0.14, -0.02), 0.2 * s, 0.12 * s, -lean, 0, TAU);
  ctx.fill();
  if (look.extra === 'apron' && !back) {
    ctx.fillStyle = '#f5efe2';
    ctx.fillRect(bx(-0.12 + f * 0.04, -0.1), by(0, 0.26), 0.24 * s, -0.36 * s);
  }
  ctx.restore();
  // belt
  ctx.strokeStyle = sh(body, 0.55);
  ctx.lineWidth = 0.035 * s;
  ctx.beginPath();
  ctx.moveTo(bx(-0.21, 0.03), by(-0.21, 0.03));
  ctx.quadraticCurveTo(bx(0, -0.03), by(0, -0.03), bx(0.21, 0.03), by(0.21, 0.03));
  ctx.stroke();

  // ---- the post satchel ----
  if (P.satchel) {
    if (back) {
      // on the back
      roundRect(ctx, bx(-0.15, 0.27), by(-0.15, 0.27), 0.3 * s, 0.26 * s, 0.05 * s, '#9a6a42', lean);
      roundRect(ctx, bx(-0.155, 0.28), by(-0.155, 0.28), 0.31 * s, 0.12 * s, 0.04 * s, '#7c5233', lean);
      envelope(ctx, bx(0, 0.13), by(0, 0.13), 0.09 * s, lean);
    } else {
      // strap across the chest, bag on the hip
      const side = f >= 0 ? -1 : 1;
      ctx.strokeStyle = '#6f4a2c';
      ctx.lineWidth = 0.04 * s;
      ctx.beginPath();
      ctx.moveTo(bx(-side * 0.14, 0.34), by(-side * 0.14, 0.34));
      ctx.lineTo(bx(side * 0.2, 0.02), by(side * 0.2, 0.02));
      ctx.stroke();
      const sx = side * 0.2;
      roundRect(ctx, bx(sx - 0.12, 0.1), by(sx - 0.12, 0.1), 0.24 * s, 0.2 * s, 0.045 * s, '#9a6a42', lean);
      roundRect(ctx, bx(sx - 0.125, 0.11), by(sx - 0.125, 0.11), 0.25 * s, 0.09 * s, 0.035 * s, '#7c5233', lean);
      envelope(ctx, bx(sx, -0.03), by(sx, -0.03), 0.07 * s, lean);
    }
  }
  if (look.extra === 'rope' && !back) {
    ctx.strokeStyle = '#c9a26b';
    ctx.lineWidth = 0.035 * s;
    ctx.beginPath();
    ctx.ellipse(bx(-0.05, 0.18), by(-0.05, 0.18), 0.14 * s, 0.1 * s, 0.5, 0, TAU);
    ctx.stroke();
  }

  // ---- near arm(s) ----
  if (back) {
    drawArm(0);
    drawArm(1);
  } else drawArm(nearRight ? 1 : 0);

  // ---- head ----
  const hx = bx(f * 0.03 + (P.headX || 0), 0.62 + (P.headY || 0));
  const hy = by(f * 0.03 + (P.headX || 0), 0.62 + (P.headY || 0));
  const hr = 0.245 * s;
  drawHead(ctx, hx, hy, hr, P, look, f, back, s);

  // ---- scarf (neck + tails) ----
  if (look.scarf) {
    const nx = bx(0, 0.39);
    const ny = by(0, 0.39);
    ctx.lineCap = 'round';
    if (P.scarf && P.scarf.length) {
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 0.1 * s;
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      for (const q of P.scarf) ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.strokeStyle = look.scarf;
      ctx.lineWidth = 0.065 * s;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(nx, ny, 0.18 * s, 0.065 * s, -lean, 0, TAU);
    ctx.fillStyle = look.scarf;
    ctx.fill();
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = OUT;
    ctx.stroke();
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r, col, rot) {
  // x, y = top-left corner (world, y up), size going right and DOWN
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-rot);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.quadraticCurveTo(w, 0, w, -r);
  ctx.lineTo(w, -h + r);
  ctx.quadraticCurveTo(w, -h, w - r, -h);
  ctx.lineTo(r, -h);
  ctx.quadraticCurveTo(0, -h, 0, -h + r);
  ctx.lineTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.lineWidth = 0.02;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.restore();
}

function envelope(ctx, x, y, w, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-rot);
  const h = w * 0.66;
  ctx.fillStyle = '#f6ecd4';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = '#b5523f';
  ctx.lineWidth = w * 0.12;
  ctx.beginPath();
  ctx.moveTo(-w / 2, h / 2);
  ctx.lineTo(0, 0);
  ctx.lineTo(w / 2, h / 2);
  ctx.stroke();
  ctx.restore();
}

function drawHead(ctx, hx, hy, hr, P, look, f, back, s) {
  const skin = look.skin || '#f1c9a5';
  const hair = look.hair || '#5b3b28';
  // ears
  if (!back) {
    blob(ctx, hx - hr * 0.95 + f * 0.04, hy - 0.01, 0.05 * s, 0.065 * s, skin);
    blob(ctx, hx + hr * 0.95 + f * 0.04, hy - 0.01, 0.05 * s, 0.065 * s, skin);
  }
  // head
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, TAU);
  ctx.fillStyle = back ? (look.hat === 'hood' ? look.hood || '#f2b84b' : hair) : skin;
  ctx.fill();
  ctx.lineWidth = 0.024;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  if (!back) {
    // hair fringe
    ctx.save();
    ctx.beginPath();
    ctx.arc(hx, hy, hr, 0, TAU);
    ctx.clip();
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.ellipse(hx - f * 0.05, hy + hr * 0.78, hr * 1.1, hr * 0.5, 0, 0, TAU);
    ctx.fill();
    // cheek light
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.ellipse(hx - hr * 0.35, hy + hr * 0.2, hr * 0.4, hr * 0.3, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    // face
    const ex = hx + f * hr * 0.32 + (P.eyeX || 0) * 0.02;
    const ey = hy - 0.005 + (P.eyeY || 0) * 0.015;
    const gap = hr * (0.36 - Math.abs(f) * 0.1);
    const blink = P.blink || 0;
    ctx.fillStyle = OUT;
    for (const k of [-1, 1]) {
      const x = ex + k * gap;
      if (blink > 0.5) {
        ctx.strokeStyle = OUT;
        ctx.lineWidth = 0.018;
        ctx.beginPath();
        ctx.moveTo(x - 0.03, ey);
        ctx.lineTo(x + 0.03, ey);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(x, ey, 0.028 * s, 0.042 * s * (1 - blink), 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x - 0.008, ey + 0.014, 0.009 * s, 0, TAU);
        ctx.fill();
        ctx.fillStyle = OUT;
      }
    }
    // blush
    ctx.fillStyle = 'rgba(235,110,110,0.3)';
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(ex + k * gap * 1.45, ey - 0.06, 0.04 * s, 0.025 * s, 0, 0, TAU);
      ctx.fill();
    }
    // mouth
    const mx = ex;
    const my = ey - 0.085 * s;
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.018;
    ctx.beginPath();
    const m = P.mouth || 'smile';
    if (m === 'o' || m === 'open') {
      ctx.fillStyle = '#7a2e36';
      ctx.ellipse(mx, my - 0.005, 0.03 * s, (m === 'o' ? 0.035 : 0.022) * s, 0, 0, TAU);
      ctx.fill();
    } else if (m === 'flat') {
      ctx.moveTo(mx - 0.035, my);
      ctx.lineTo(mx + 0.035, my);
      ctx.stroke();
    } else if (m === 'grit') {
      ctx.moveTo(mx - 0.04, my);
      ctx.quadraticCurveTo(mx, my + 0.02, mx + 0.04, my);
      ctx.stroke();
    } else {
      ctx.arc(mx, my + 0.03, 0.04 * s, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    }
    if (look.extra === 'beard') {
      ctx.fillStyle = look.hair || '#ddd';
      ctx.beginPath();
      ctx.ellipse(hx + f * 0.05, hy - hr * 0.62, hr * 0.62, hr * 0.42, 0, Math.PI, TAU);
      ctx.fill();
      ctx.lineWidth = 0.018;
      ctx.stroke();
    }
    if (look.extra === 'glasses') {
      ctx.strokeStyle = '#3a3350';
      ctx.lineWidth = 0.018;
      for (const k of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(ex + k * gap, ey, 0.065 * s, 0, TAU);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(ex - gap + 0.065, ey);
      ctx.lineTo(ex + gap - 0.065, ey);
      ctx.stroke();
    }
  }
  drawHat(ctx, hx, hy, hr, look, f, back, s);
}

function drawHat(ctx, hx, hy, hr, look, f, back, s) {
  const hat = look.hat;
  ctx.lineWidth = 0.022;
  ctx.strokeStyle = OUT;
  const fillPath = (col) => {
    ctx.fillStyle = col;
    ctx.fill();
    ctx.stroke();
  };
  switch (hat) {
    case 'hood': {
      // the hero's mustard hood + goggles
      const col = look.hood || '#f2b84b';
      ctx.beginPath();
      if (back) {
        ctx.arc(hx, hy, hr * 1.06, 0, TAU);
        fillPath(col);
        ctx.strokeStyle = sh(col, 0.7);
        ctx.lineWidth = 0.02;
        ctx.beginPath();
        ctx.moveTo(hx, hy + hr);
        ctx.lineTo(hx, hy - hr * 0.6);
        ctx.stroke();
      } else {
        ctx.arc(hx, hy + 0.01, hr * 1.08, Math.PI * 0.05, Math.PI * 0.95, false);
        ctx.quadraticCurveTo(hx, hy + hr * 0.25, hx + hr * 1.07, hy + hr * 0.08);
        fillPath(col);
        // goggles on the hood
        ctx.fillStyle = '#5a4a6a';
        ctx.beginPath();
        ctx.roundRect?.(hx - hr * 0.7 + f * 0.03, hy + hr * 0.42, hr * 1.4, hr * 0.26, hr * 0.12);
        ctx.fill();
        for (const k of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(hx + k * hr * 0.33 + f * 0.03, hy + hr * 0.55, hr * 0.17, 0, TAU);
          ctx.fillStyle = '#9fd8e8';
          ctx.fill();
          ctx.stroke();
        }
      }
      // a little pompom
      blob(ctx, hx - f * 0.03, hy + hr * 1.08, 0.06 * s, 0.06 * s, '#fff3d6');
      break;
    }
    case 'bun':
      blob(ctx, hx, hy + hr * 1.0, hr * 0.42, hr * 0.38, look.hair);
      if (!back) {
        ctx.beginPath();
        ctx.arc(hx, hy + 0.02, hr * 1.02, Math.PI * 0.1, Math.PI * 0.9);
        ctx.lineWidth = 0.05 * s;
        ctx.strokeStyle = look.hair;
        ctx.stroke();
      }
      break;
    case 'chef':
      ctx.beginPath();
      ctx.moveTo(hx - hr * 0.7, hy + hr * 0.6);
      ctx.lineTo(hx - hr * 0.75, hy + hr * 1.3);
      ctx.arc(hx - hr * 0.4, hy + hr * 1.45, hr * 0.38, Math.PI, 0, true);
      ctx.arc(hx + hr * 0.15, hy + hr * 1.6, hr * 0.42, Math.PI, 0, true);
      ctx.arc(hx + hr * 0.55, hy + hr * 1.4, hr * 0.3, Math.PI * 1.1, 0, true);
      ctx.lineTo(hx + hr * 0.7, hy + hr * 0.6);
      ctx.closePath();
      fillPath('#fbf8f0');
      break;
    case 'cap':
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.25, hr * 0.98, 0, Math.PI, false);
      ctx.closePath();
      fillPath(look.body);
      ctx.beginPath();
      ctx.ellipse(hx + (f >= 0 ? 1 : -1) * hr * 0.75, hy + hr * 0.27, hr * 0.55, hr * 0.12, 0, 0, TAU);
      fillPath(sh(look.body, 0.75));
      break;
    case 'propeller':
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.2, hr * 1.0, 0, Math.PI, false);
      ctx.closePath();
      fillPath('#3f7fd0');
      ctx.fillStyle = '#e94f4f';
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.2, hr * 1.0, Math.PI * 0.33, Math.PI * 0.66, false);
      ctx.lineTo(hx, hy + hr * 0.2);
      ctx.fill();
      ctx.strokeStyle = OUT;
      ctx.beginPath();
      ctx.moveTo(hx, hy + hr * 1.2);
      ctx.lineTo(hx, hy + hr * 1.45);
      ctx.stroke();
      {
        const t = performance.now() / 120;
        const w = Math.cos(t) * hr * 0.7;
        ctx.beginPath();
        ctx.ellipse(hx, hy + hr * 1.47, Math.abs(w) + 0.01, hr * 0.08, 0, 0, TAU);
        fillPath('#f6c344');
      }
      break;
    case 'hood':
      break;
    case 'feather':
      ctx.strokeStyle = '#7a3b2a';
      ctx.lineWidth = 0.05 * s;
      ctx.beginPath();
      ctx.arc(hx, hy, hr * 1.0, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.save();
      ctx.translate(hx + hr * 0.6, hy + hr * 0.9);
      ctx.rotate(-0.5);
      ctx.beginPath();
      ctx.ellipse(0, hr * 0.5, hr * 0.16, hr * 0.62, 0, 0, TAU);
      ctx.fillStyle = '#f4f1ea';
      ctx.fill();
      ctx.lineWidth = 0.018;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.restore();
      break;
    case 'goggles':
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.arc(hx, hy + 0.03, hr * 1.02, 0, Math.PI, false);
      ctx.fill();
      ctx.strokeStyle = '#4b3b30';
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(hx - hr, hy + hr * 0.45);
      ctx.lineTo(hx + hr, hy + hr * 0.45);
      ctx.stroke();
      for (const k of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(hx + k * hr * 0.35, hy + hr * 0.48, hr * 0.2, 0, TAU);
        ctx.fillStyle = '#f2c14e';
        ctx.fill();
        ctx.lineWidth = 0.02;
        ctx.strokeStyle = OUT;
        ctx.stroke();
      }
      break;
    case 'mushroom':
      ctx.beginPath();
      ctx.ellipse(hx, hy + hr * 0.75, hr * 1.5, hr * 0.75, 0, 0, Math.PI);
      ctx.closePath();
      fillPath('#c0473a');
      ctx.fillStyle = '#fbefdc';
      for (const [dx, dy, r] of [[-0.6, 1.1, 0.18], [0.1, 1.3, 0.15], [0.75, 1.0, 0.14], [-1.1, 0.85, 0.1]]) {
        ctx.beginPath();
        ctx.arc(hx + dx * hr, hy + dy * hr, r * hr, 0, TAU);
        ctx.fill();
      }
      break;
    case 'beanie':
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.2, hr * 1.0, 0, Math.PI, false);
      ctx.closePath();
      fillPath('#f2a33b');
      blob(ctx, hx, hy + hr * 1.25, 0.05 * s, 0.05 * s, '#fff3d6');
      break;
    case 'lampcap':
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.2, hr * 1.0, 0, Math.PI, false);
      ctx.closePath();
      fillPath('#3a3f4d');
      blob(ctx, hx + f * hr * 0.4, hy + hr * 0.75, hr * 0.22, hr * 0.18, '#ffe08a');
      break;
    case 'scarf':
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.05, hr * 1.06, Math.PI * 0.02, Math.PI * 0.98, false);
      ctx.closePath();
      fillPath('#f6d365');
      ctx.fillStyle = '#e0504e';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(hx - hr * 0.6 + i * hr * 0.4, hy + hr * 0.55, hr * 0.08, 0, TAU);
        ctx.fill();
      }
      break;
    case 'tophat':
      ctx.beginPath();
      ctx.ellipse(hx, hy + hr * 0.72, hr * 1.0, hr * 0.16, 0, 0, TAU);
      fillPath('#2e2a33');
      ctx.beginPath();
      ctx.rect(hx - hr * 0.6, hy + hr * 0.72, hr * 1.2, hr * 0.85);
      fillPath('#2e2a33');
      ctx.fillStyle = '#c0473a';
      ctx.fillRect(hx - hr * 0.6, hy + hr * 0.8, hr * 1.2, hr * 0.16);
      break;
    case 'bandana':
      ctx.beginPath();
      ctx.arc(hx, hy + hr * 0.15, hr * 1.02, 0, Math.PI, false);
      ctx.closePath();
      fillPath('#e0504e');
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(hx - hr * 0.7 + i * hr * 0.35, hy + hr * 0.5 + (i % 2) * hr * 0.2, hr * 0.06, 0, TAU);
        ctx.fill();
      }
      break;
    default:
      break;
  }
}
