// =============================================================
//  THINGS — glints, loose rock, falling rocks, the Portaledge
// =============================================================

const TAU = Math.PI * 2;
const OUT = 'rgba(30,20,30,0.85)';

// ---------- Glints: little crystals growing out of the rock ----------
export function drawGlint(ctx, g, t, lights) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 3 + g.x * 1.7);
  const s = 0.16 + g.v * 0.025;
  const hue = g.v >= 4 ? ['#b6f0ff', '#5cc8f0'] : g.v >= 2 ? ['#ffd2f4', '#e070c8'] : ['#fff2b8', '#f0b640'];
  // glow
  const gr = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, s * 3.2);
  gr.addColorStop(0, `rgba(255,250,220,${0.35 + 0.25 * pulse})`);
  gr.addColorStop(1, 'rgba(255,250,220,0)');
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(g.x, g.y, s * 3.2, 0, TAU);
  ctx.fill();
  // 3 shards
  for (let i = -1; i <= 1; i++) {
    const a = i * 0.5;
    const h = s * (i === 0 ? 1.5 : 1);
    const bx = g.x + i * s * 0.35;
    const by = g.y - s * 0.4;
    const tx = bx + Math.sin(a) * h;
    const ty = by + Math.cos(a) * h;
    const w = s * 0.32;
    ctx.beginPath();
    ctx.moveTo(bx - w * Math.cos(a), by + w * Math.sin(a));
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx + w * Math.cos(a), by - w * Math.sin(a));
    ctx.closePath();
    ctx.fillStyle = hue[1];
    ctx.fill();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.015;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx + w * Math.cos(a), by - w * Math.sin(a));
    ctx.closePath();
    ctx.fillStyle = hue[0];
    ctx.fill();
  }
  // twinkle
  if (pulse > 0.8) {
    const k = (pulse - 0.8) * 5;
    ctx.strokeStyle = `rgba(255,255,255,${k})`;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(g.x - 0.18, g.y + s * 1.2);
    ctx.lineTo(g.x + 0.18, g.y + s * 1.2);
    ctx.moveTo(g.x, g.y + s * 1.2 - 0.18);
    ctx.lineTo(g.x, g.y + s * 1.2 + 0.18);
    ctx.stroke();
  }
  if (lights) lights.push({ x: g.x, y: g.y, r: 1.6, c: [255, 230, 170], i: 0.5 });
}

// ---------- loose rock that's about to go / gone ----------
export function drawCrumble(ctx, H, box, t) {
  for (const c of H.crumble.values()) {
    if (c.x < box.x0 - 1 || c.x > box.x1 + 1 || c.y < box.y0 - 1 || c.y > box.y1 + 1) continue;
    const r = 0.45;
    if (!c.gone) {
      const sx = Math.sin(t * 60 + c.x) * 0.03 * (c.t / 0.75);
      ctx.save();
      ctx.translate(c.x + sx, c.y);
      ctx.fillStyle = 'rgba(150,120,95,0.55)';
      plate(ctx, r);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,25,20,0.8)';
      ctx.lineWidth = 0.025;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, r * 0.1);
      ctx.lineTo(0, -r * 0.1);
      ctx.lineTo(r * 0.3, r * 0.5);
      ctx.stroke();
      ctx.restore();
    } else {
      // a fresh scar: darker hollow
      const back = Math.min(1, (30 - c.t) / 3);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.globalAlpha = back;
      ctx.fillStyle = 'rgba(45,30,28,0.55)';
      plate(ctx, r);
      ctx.fill();
      ctx.fillStyle = 'rgba(230,210,190,0.18)';
      ctx.beginPath();
      ctx.ellipse(-0.05, 0.12, r * 0.6, r * 0.25, 0.2, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
}

function plate(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(-r, -r * 0.2);
  ctx.lineTo(-r * 0.5, r * 0.7);
  ctx.lineTo(r * 0.4, r * 0.8);
  ctx.lineTo(r, r * 0.1);
  ctx.lineTo(r * 0.6, -r * 0.8);
  ctx.lineTo(-r * 0.4, -r * 0.9);
  ctx.closePath();
}

// ---------- falling rocks (and the warning shadow above you) ----------
export function drawRocks(ctx, H, box, t) {
  for (const k of H.rocks) {
    if (k.x < box.x0 - 2 || k.x > box.x1 + 2) continue;
    if (k.warn > 0) {
      // a growing shadow + dust on the wall where it'll fall
      const a = 1 - k.warn / 1.25;
      ctx.fillStyle = `rgba(20,10,10,${0.12 + a * 0.2})`;
      ctx.beginPath();
      ctx.ellipse(k.x, Math.min(k.y, box.y1 - 0.5), k.r * (0.6 + a), k.r * 0.5 * (0.6 + a), 0, 0, TAU);
      ctx.fill();
      continue;
    }
    if (k.y < box.y0 - 2 || k.y > box.y1 + 2) continue;
    // motion streak
    ctx.strokeStyle = 'rgba(80,60,50,0.25)';
    ctx.lineWidth = k.r * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(k.x, k.y);
    ctx.lineTo(k.x - k.vx * 0.05, k.y - k.vy * 0.05);
    ctx.stroke();
    ctx.save();
    ctx.translate(k.x, k.y);
    ctx.rotate(k.spin);
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const rr = k.r * (0.8 + 0.25 * Math.sin(i * 2.7 + k.id));
      if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#8a6e5a';
    ctx.fill();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.03;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,220,0.25)';
    ctx.beginPath();
    ctx.ellipse(-k.r * 0.25, k.r * 0.25, k.r * 0.4, k.r * 0.25, 0.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

// ---------- the Portaledge (a hanging tent you can pitch anywhere) ----------
export function drawPortaledge(ctx, c, t, night, lights) {
  const { x, y } = c; // y = the floor you stand on
  const w = 2.2;
  // hanging straps up to the anchor
  ctx.strokeStyle = '#3c3a44';
  ctx.lineWidth = 0.035;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x, y + 2.4);
  ctx.lineTo(x + w / 2, y);
  ctx.stroke();
  // anchor
  ctx.fillStyle = '#c9ccd6';
  ctx.beginPath();
  ctx.arc(x, y + 2.45, 0.08, 0, TAU);
  ctx.fill();
  // tent fly
  ctx.beginPath();
  ctx.moveTo(x - w / 2 - 0.05, y + 0.02);
  ctx.lineTo(x - w / 2 + 0.25, y + 1.3);
  ctx.quadraticCurveTo(x, y + 2.2, x + w / 2 - 0.25, y + 1.3);
  ctx.lineTo(x + w / 2 + 0.05, y + 0.02);
  ctx.closePath();
  ctx.fillStyle = '#e07b39';
  ctx.fill();
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.03;
  ctx.stroke();
  // door
  ctx.beginPath();
  ctx.moveTo(x - 0.35, y + 0.02);
  ctx.quadraticCurveTo(x, y + 1.4, x + 0.35, y + 0.02);
  ctx.fillStyle = night > 0.3 ? '#ffd88a' : '#7a3c1e';
  ctx.fill();
  // frame
  ctx.fillStyle = '#4a4f5e';
  ctx.fillRect(x - w / 2 - 0.08, y - 0.12, w + 0.16, 0.14);
  ctx.strokeStyle = OUT;
  ctx.strokeRect(x - w / 2 - 0.08, y - 0.12, w + 0.16, 0.14);
  // little flag
  ctx.fillStyle = '#f2b84b';
  ctx.beginPath();
  ctx.moveTo(x + 0.6, y + 1.55);
  ctx.lineTo(x + 0.6 + 0.35, y + 1.45 + Math.sin(t * 3) * 0.04);
  ctx.lineTo(x + 0.6, y + 1.35);
  ctx.fill();
  if (lights && night > 0.1) lights.push({ x, y: y + 0.6, r: 4, c: [255, 200, 120], i: 0.9 });
}
