// =============================================================
//  LABELS — every sign, number, poster and picture in the Hold
// =============================================================
//  Each one is drawn on a canvas by code, then they all get packed
//  into ONE texture (textures.js atlas) and stuck on the walls.
// =============================================================

const FONT = "'Outfit', 'Arial Black', system-ui, sans-serif";
const HAND = "'Caveat', 'Comic Sans MS', cursive";

function rng(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

// knock bits off painted text so it looks old
function wear(ctx, w, h, amount, seed) {
  const R = rng(seed);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < amount; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.3 + R() * 0.7})`;
    const r = 1 + R() * 5;
    ctx.beginPath();
    ctx.arc(R() * w, R() * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function stencil(text, color, size, seed, opts = {}) {
  return (ctx, w, h) => {
    ctx.fillStyle = color;
    ctx.font = `900 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (opts.spacing) ctx.letterSpacing = opts.spacing;
    ctx.fillText(text, w / 2, h / 2 + size * 0.04);
    // stencil gaps
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillRect(0, h / 2 - size * 0.04, w, size * 0.07);
    ctx.restore();
    wear(ctx, w, h, opts.wear ?? 160, seed);
  };
}

function plateSign(lines, bg, fg, seed, stripes) {
  return (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (stripes) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, 18);
      ctx.rect(0, h - 18, w, 18);
      ctx.clip();
      for (let x = -h; x < w + h; x += 36) {
        ctx.fillStyle = '#1b1b1b';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 18, 0);
        ctx.lineTo(x + 18 + h, h);
        ctx.lineTo(x + h, h);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const n = lines.length;
    lines.forEach(([text, size], i) => {
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.fillText(text, w / 2, h * ((i + 1) / (n + 1)) + (n === 1 ? 2 : 0));
    });
    // rivets
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    for (const [x, y] of [[12, 12], [w - 12, 12], [12, h - 12], [w - 12, h - 12]]) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // grime
    const R = rng(seed);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(40,30,20,${R() * 0.12})`;
      ctx.beginPath();
      ctx.arc(R() * w, R() * h, 4 + R() * 18, 0, Math.PI * 2);
      ctx.fill();
    }
  };
}

function paper(ctx, w, h, seed, tint = '#efe6d2') {
  const R = rng(seed);
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(120,90,50,${R() * 0.06})`;
    ctx.beginPath();
    ctx.arc(R() * w, R() * h, 5 + R() * 30, 0, Math.PI * 2);
    ctx.fill();
  }
}

function scribbleLines(ctx, x, y, w, rows, gap, seed, color = 'rgba(40,40,60,0.75)') {
  const R = rng(seed);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (let r = 0; r < rows; r++) {
    let cx = x;
    const end = x + w * (0.55 + R() * 0.45);
    while (cx < end) {
      const len = 6 + R() * 22;
      ctx.beginPath();
      ctx.moveTo(cx, y + r * gap);
      for (let i = 0; i < len; i += 3) ctx.lineTo(cx + i, y + r * gap + Math.sin(i * 1.3 + R() * 3) * 2.2);
      ctx.stroke();
      cx += len + 5;
    }
  }
}

export function labelItems() {
  const items = [];
  // level numbers, painted big beside every door
  for (let n = 78; n <= 90; n++) {
    items.push({ id: `lvl${n}`, w: 256, h: 150, draw: stencil(String(n), '#e9dcc0', 140, n * 13) });
  }
  items.push({ id: 'works', w: 1024, h: 150, draw: stencil('THE WORKS', '#d98a3d', 120, 3, { wear: 600 }) });
  items.push({
    id: 'rule',
    w: 1024,
    h: 240,
    draw: (ctx, w, h) => {
      ctx.fillStyle = '#b99a4a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2a2420';
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h - 14, w, 14);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 40px ${FONT}`;
      ctx.fillText('REMEMBER THE RULE', w / 2, 58);
      ctx.font = `900 96px ${FONT}`;
      ctx.fillText('NOBODY GOES OUTSIDE', w / 2, 150);
      wear(ctx, w, h, 900, 77);
    },
  });
  items.push({ id: 'stores', w: 384, h: 110, draw: plateSign([['STORES · 87', 54]], '#d9b23a', '#1d1a14', 4) });
  items.push({ id: 'pump', w: 384, h: 130, draw: plateSign([['PUMP ROOM · 86', 44], ['KEEPERS ONLY', 26]], '#7d2a22', '#f2e6d0', 5) });
  items.push({ id: 'ashby', w: 256, h: 80, draw: plateSign([['88-12 · ASHBY', 34]], '#b7a888', '#2a2218', 6) });
  items.push({ id: 'lockdown', w: 512, h: 170, draw: plateSign([['LOCKDOWN', 66], ['BY ORDER OF THE STEWARD', 26]], '#e1b93b', '#1b1712', 7, true) });
  items.push({ id: 'closed', w: 512, h: 170, draw: plateSign([['MACHINE FLOOR', 50], ['CLOSED · LOCKDOWN', 30]], '#e1b93b', '#1b1712', 8, true) });
  items.push({ id: 'greens', w: 256, h: 150, draw: (ctx, w, h) => {
    ctx.fillStyle = '#6fae5a';
    ctx.beginPath();
    ctx.moveTo(w / 2, 10);
    ctx.lineTo(w / 2 + 44, 62);
    ctx.lineTo(w / 2 - 44, 62);
    ctx.fill();
    ctx.font = `900 54px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('GREENS', w / 2, 118);
    wear(ctx, w, h, 200, 91);
  } });
  items.push({ id: 'down', w: 256, h: 150, draw: (ctx, w, h) => {
    ctx.fillStyle = '#d98a3d';
    ctx.beginPath();
    ctx.moveTo(w / 2, 140);
    ctx.lineTo(w / 2 + 44, 88);
    ctx.lineTo(w / 2 - 44, 88);
    ctx.fill();
    ctx.font = `900 50px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('MACHINES', w / 2, 60);
    wear(ctx, w, h, 200, 92);
  } });
  // the poster in Kit's flat
  items.push({
    id: 'poster',
    w: 360,
    h: 512,
    draw: (ctx, w, h) => {
      ctx.fillStyle = '#d8c9a3';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#8c2b22';
      ctx.fillRect(0, 0, w, 96);
      ctx.fillStyle = '#f4ead3';
      ctx.font = `900 64px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('THE RULE', w / 2, 70);
      // the Hold, drawn as a cut-away: little bridges round a spiral
      ctx.strokeStyle = '#2b2620';
      ctx.lineWidth = 5;
      ctx.strokeRect(110, 150, 140, 210);
      ctx.lineWidth = 3;
      for (let i = 0; i < 8; i++) {
        const y = 170 + i * 24;
        ctx.beginPath();
        ctx.moveTo(130, y);
        ctx.lineTo(230, y + 12);
        ctx.stroke();
      }
      // a grey sky, a skull-cloud
      ctx.fillStyle = '#7d766a';
      ctx.fillRect(40, 112, 280, 30);
      ctx.fillStyle = '#2b2620';
      ctx.beginPath();
      ctx.arc(180, 127, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `800 26px ${FONT}`;
      ctx.fillText('The air outside is death.', w / 2, 400);
      ctx.fillText('The Hold keeps us.', w / 2, 432);
      ctx.fillStyle = '#8c2b22';
      ctx.font = `900 30px ${FONT}`;
      ctx.fillText('NOBODY GOES OUTSIDE', w / 2, 476);
      wear(ctx, w, h, 220, 31);
    },
  });
  items.push({
    id: 'clock',
    w: 256,
    h: 256,
    draw: (ctx, w) => {
      const c = w / 2;
      ctx.fillStyle = '#3b2f25';
      ctx.beginPath();
      ctx.arc(c, c, c - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#efe4c8';
      ctx.beginPath();
      ctx.arc(c, c, c - 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a2420';
      ctx.font = `700 28px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 1; i <= 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
        ctx.fillText(String(i), c + Math.cos(a) * 86, c + Math.sin(a) * 86);
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c + 40, c - 34);
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c - 12, c - 76);
      ctx.stroke();
    },
  });
  items.push({
    id: 'drawing',
    w: 256,
    h: 192,
    draw: (ctx, w, h) => {
      paper(ctx, w, h, 12, '#f3ecd9');
      ctx.lineCap = 'round';
      // crayon sun
      ctx.fillStyle = '#f2c230';
      ctx.beginPath();
      ctx.arc(150, 62, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f0a020';
      ctx.lineWidth = 5;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(150 + Math.cos(a) * 38, 62 + Math.sin(a) * 38);
        ctx.lineTo(150 + Math.cos(a) * 54, 62 + Math.sin(a) * 54);
        ctx.stroke();
      }
      ctx.strokeStyle = '#4c9a3f';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 160);
      ctx.quadraticCurveTo(70, 120, 140, 158);
      ctx.quadraticCurveTo(200, 130, 256, 150);
      ctx.stroke();
      // two stick people
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 3;
      for (const [x, s] of [[50, 1.3], [80, 0.9]]) {
        ctx.beginPath();
        ctx.arc(x, 150 - 44 * s, 8 * s, 0, Math.PI * 2);
        ctx.moveTo(x, 150 - 36 * s);
        ctx.lineTo(x, 150 - 14 * s);
        ctx.lineTo(x - 8 * s, 150);
        ctx.moveTo(x, 150 - 14 * s);
        ctx.lineTo(x + 8 * s, 150);
        ctx.moveTo(x - 12 * s, 150 - 28 * s);
        ctx.lineTo(x + 12 * s, 150 - 28 * s);
        ctx.stroke();
      }
      ctx.fillStyle = '#c0392b';
      ctx.font = `700 30px ${HAND}`;
      ctx.fillText('the SUN?', 168, 128);
    },
  });
  items.push({
    id: 'frame',
    w: 192,
    h: 240,
    draw: (ctx, w, h) => {
      ctx.fillStyle = '#4a3726';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 16, 0, h - 16);
      g.addColorStop(0, '#3c3a4a');
      g.addColorStop(1, '#7a5a3a');
      ctx.fillStyle = g;
      ctx.fillRect(16, 16, w - 32, h - 32);
      // lanterns
      for (const [x, y] of [[50, 50], [130, 40], [100, 80], [160, 90]]) {
        const lg = ctx.createRadialGradient(x, y, 0, x, y, 16);
        lg.addColorStop(0, 'rgba(255,200,110,1)');
        lg.addColorStop(1, 'rgba(255,200,110,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(x - 16, y - 16, 32, 32);
      }
      // dad + kid, silhouettes
      ctx.fillStyle = '#2a201a';
      ctx.beginPath();
      ctx.arc(80, 122, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(58, 140, 44, 90);
      ctx.beginPath();
      ctx.arc(124, 150, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(110, 162, 28, 66);
      ctx.fillStyle = 'rgba(255,230,180,0.12)';
      ctx.fillRect(16, 16, w - 32, h - 32);
    },
  });
  items.push({
    id: 'schedule',
    w: 256,
    h: 320,
    draw: (ctx, w, h) => {
      paper(ctx, w, h, 21);
      ctx.fillStyle = '#2a2a3a';
      ctx.font = `800 24px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('KEEPER BEAT', w / 2, 40);
      ctx.font = `700 18px ${FONT}`;
      ctx.fillText('LEVELS 86–87', w / 2, 64);
      ctx.textAlign = 'left';
      ctx.font = `700 22px ${FONT}`;
      for (let i = 0; i < 4; i++) ctx.fillText(`${i + 1}.`, 20, 112 + i * 48);
      scribbleLines(ctx, 48, 106, 180, 4, 48, 3);
      ctx.fillStyle = '#9b2a20';
      ctx.font = `800 20px ${FONT}`;
      ctx.fillText('GATE STAYS LOCKED', 34, 300);
    },
  });
  items.push({
    id: 'calendar',
    w: 192,
    h: 240,
    draw: (ctx, w, h) => {
      paper(ctx, w, h, 33, '#e8e0cc');
      ctx.fillStyle = '#7d2a22';
      ctx.fillRect(0, 0, w, 44);
      ctx.fillStyle = '#f2e6d0';
      ctx.font = `800 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('SHIFT ROTA', w / 2, 30);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) ctx.strokeRect(12 + c * 28, 60 + r * 34, 28, 34);
      ctx.fillStyle = 'rgba(200,40,30,0.8)';
      ctx.font = `700 24px ${HAND}`;
      ctx.fillText('✗', 12 + 3 * 28 + 14, 60 + 2 * 34 + 26);
    },
  });
  items.push({ id: 'paperA', w: 128, h: 160, draw: (ctx, w, h) => {
    paper(ctx, w, h, 41);
    scribbleLines(ctx, 12, 24, 100, 7, 18, 5);
  } });
  items.push({ id: 'paperB', w: 128, h: 160, draw: (ctx, w, h) => {
    paper(ctx, w, h, 42, '#e3dccb');
    scribbleLines(ctx, 12, 30, 100, 6, 20, 9, 'rgba(120,40,40,0.7)');
  } });
  return items;
}
