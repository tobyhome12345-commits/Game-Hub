// =============================================================
//  FX — little particles: chalk puffs, chimney smoke, falling
//  pebbles, rock dust, sparkles, updraft moths, floating text
// =============================================================
//  One flat pool, world units (metres, y up). Cheap: plain arcs.
// =============================================================

const TAU = Math.PI * 2;
const MAX = 700;

export function createFx() {
  const P = [];
  const texts = [];
  let quality = 'high';
  const add = (o) => {
    if (P.length >= MAX) P.shift();
    P.push(o);
  };
  const R = Math.random;
  const fx = {
    setQuality(q) {
      quality = q;
    },
    count: () => P.length,
    chalk(x, y, n = 5) {
      if (quality === 'low') n = Math.ceil(n / 2);
      for (let i = 0; i < n; i++) {
        add({ k: 'puff', x, y, vx: (R() - 0.5) * 1.2, vy: (R() - 0.2) * 0.9, r: 0.05 + R() * 0.07, g: 0.5, life: 0.5 + R() * 0.5, t: 0, c: '245,242,235', a: 0.75 });
      }
    },
    smoke(x, y) {
      add({ k: 'puff', x, y, vx: 0.15 + (R() - 0.5) * 0.2, vy: 0.55 + R() * 0.3, r: 0.12 + R() * 0.1, grow: 0.35, g: 0, life: 2.6 + R(), t: 0, c: '210,205,210', a: 0.38 });
    },
    dust(x, y, n = 8, c = '196,170,140') {
      if (quality === 'low') n = Math.ceil(n / 2);
      for (let i = 0; i < n; i++) {
        add({ k: 'puff', x: x + (R() - 0.5) * 0.6, y: y + (R() - 0.5) * 0.3, vx: (R() - 0.5) * 2.4, vy: R() * 1.4, r: 0.08 + R() * 0.12, grow: 0.5, g: 0.4, life: 0.6 + R() * 0.6, t: 0, c, a: 0.55 });
      }
    },
    pebbles(x, y, n = 6, c = '#8a6d58') {
      for (let i = 0; i < n; i++) {
        add({ k: 'peb', x: x + (R() - 0.5) * 0.5, y, vx: (R() - 0.5) * 2.5, vy: R() * 2.5, r: 0.04 + R() * 0.07, g: 24, life: 1.6, t: 0, col: c, rot: R() * 6, spin: (R() - 0.5) * 12 });
      }
    },
    trickle(x, y) {
      add({ k: 'peb', x: x + (R() - 0.5) * 0.4, y, vx: (R() - 0.5) * 0.3, vy: 0, r: 0.02 + R() * 0.035, g: 18, life: 1.2, t: 0, col: '#a48a72', rot: 0, spin: 4 });
    },
    sparkle(x, y, n = 10, c = '255,226,140') {
      for (let i = 0; i < n; i++) {
        const a = R() * TAU;
        const s = 1 + R() * 2.5;
        add({ k: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: 0.05 + R() * 0.05, g: -0.5, drag: 3, life: 0.5 + R() * 0.5, t: 0, c, a: 1 });
      }
    },
    splash(x, y, n = 6) {
      for (let i = 0; i < n; i++) add({ k: 'puff', x, y, vx: (R() - 0.5) * 1.5, vy: R() * 1.5, r: 0.04 + R() * 0.05, g: 8, life: 0.6, t: 0, c: '200,225,240', a: 0.8 });
    },
    moth(x, y) {
      add({ k: 'moth', x, y, vx: (R() - 0.5) * 1, vy: 1 + R() * 2, r: 0.09, g: 0, life: 2.5 + R(), t: 0, ph: R() * 6 });
    },
    streak(x, y, dir) {
      add({ k: 'streak', x, y, vx: dir * (14 + R() * 6), vy: (R() - 0.5) * 0.6, r: 0.6 + R() * 1.4, g: 0, life: 0.7, t: 0, a: 0.35 });
    },
    text(x, y, str, color = '#ffe08a') {
      texts.push({ x, y, str, color, t: 0, life: 1.4 });
    },
    update(dt) {
      for (let i = P.length - 1; i >= 0; i--) {
        const o = P[i];
        o.t += dt;
        if (o.t >= o.life) {
          P.splice(i, 1);
          continue;
        }
        if (o.drag) {
          o.vx *= Math.exp(-o.drag * dt);
          o.vy *= Math.exp(-o.drag * dt);
        }
        if (o.k === 'moth') {
          o.ph += dt * 18;
          o.vx += Math.sin(o.t * 3 + o.ph * 0.1) * dt * 3;
        }
        o.vy -= o.g * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        if (o.grow) o.r += o.grow * dt * 0.3;
        if (o.spin) o.rot += o.spin * dt;
      }
      for (let i = texts.length - 1; i >= 0; i--) {
        const q = texts[i];
        q.t += dt;
        q.y += dt * 0.9;
        if (q.t > q.life) texts.splice(i, 1);
      }
    },
    draw(ctx) {
      for (const o of P) {
        const k = 1 - o.t / o.life;
        if (o.k === 'puff' || o.k === 'spark') {
          ctx.fillStyle = `rgba(${o.c},${o.a * k})`;
          ctx.beginPath();
          ctx.arc(o.x, o.y, o.r * (o.k === 'spark' ? k : 1), 0, TAU);
          ctx.fill();
        } else if (o.k === 'peb') {
          ctx.save();
          ctx.translate(o.x, o.y);
          ctx.rotate(o.rot);
          ctx.fillStyle = o.col;
          ctx.globalAlpha = Math.min(1, k * 3);
          ctx.beginPath();
          ctx.moveTo(-o.r, -o.r * 0.6);
          ctx.lineTo(o.r * 0.7, -o.r);
          ctx.lineTo(o.r, o.r * 0.5);
          ctx.lineTo(-o.r * 0.4, o.r);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (o.k === 'moth') {
          const f = Math.abs(Math.sin(o.ph));
          const a = Math.min(1, k * 2, o.t * 3);
          ctx.fillStyle = `rgba(255,236,170,${0.25 * a})`;
          ctx.beginPath();
          ctx.arc(o.x, o.y, 0.35, 0, TAU);
          ctx.fill();
          ctx.fillStyle = `rgba(255,246,210,${a})`;
          ctx.beginPath();
          ctx.ellipse(o.x - 0.07, o.y, 0.1 * f + 0.02, 0.07, 0.3, 0, TAU);
          ctx.ellipse(o.x + 0.07, o.y, 0.1 * f + 0.02, 0.07, -0.3, 0, TAU);
          ctx.fill();
        } else if (o.k === 'streak') {
          ctx.strokeStyle = `rgba(255,255,255,${o.a * Math.sin(k * Math.PI)})`;
          ctx.lineWidth = 0.03;
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.lineTo(o.x - Math.sign(o.vx) * o.r, o.y);
          ctx.stroke();
        }
      }
      for (const q of texts) {
        const a = Math.min(1, (q.life - q.t) * 3);
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.scale(0.01, -0.01);
        ctx.globalAlpha = a;
        ctx.font = '800 42px Outfit, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 8;
        ctx.strokeStyle = 'rgba(30,20,30,0.7)';
        ctx.strokeText(q.str, 0, 0);
        ctx.fillStyle = q.color;
        ctx.fillText(q.str, 0, 0);
        ctx.restore();
      }
    },
  };
  return fx;
}
