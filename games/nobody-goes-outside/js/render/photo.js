// =============================================================
//  THE PHOTO — what Dad found inside the pipe wall
// =============================================================
//  Painted by code: a blue sky, a sun, soft clouds, green hills,
//  one big tree, a path… and, if you look closely, a small grey
//  hatch in the hillside. Old and faded, with a white border.
//  The back has handwriting on it.
// =============================================================

const HAND = "'Caveat', 'Comic Sans MS', cursive";

function rng(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function drawPhoto(W = 900, H = 1060) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const R = rng(2024);
  // white border (an instant photo)
  ctx.fillStyle = '#efe9dc';
  ctx.fillRect(0, 0, W, H);
  const m = 46, iw = W - m * 2, ih = iw; // square picture
  ctx.save();
  ctx.beginPath();
  ctx.rect(m, m, iw, ih);
  ctx.clip();
  ctx.translate(m, m);
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, ih * 0.62);
  sky.addColorStop(0, '#3d8fd8');
  sky.addColorStop(0.6, '#7cc0ec');
  sky.addColorStop(1, '#cde8f2');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, iw, ih);
  // sun
  const sx = iw * 0.74, sy = ih * 0.2;
  const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, iw * 0.3);
  glow.addColorStop(0, 'rgba(255,250,220,0.95)');
  glow.addColorStop(0.15, 'rgba(255,240,190,0.6)');
  glow.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, iw, ih);
  ctx.fillStyle = '#fffbe8';
  ctx.beginPath();
  ctx.arc(sx, sy, iw * 0.045, 0, Math.PI * 2);
  ctx.fill();
  // clouds
  const cloud = (x, y, s) => {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.ellipse(x + (i - 3) * s * 0.42 + (R() - 0.5) * s * 0.2, y - Math.sin((i / 6) * Math.PI) * s * 0.35, s * (0.35 + R() * 0.2), s * (0.22 + R() * 0.12), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  cloud(iw * 0.22, ih * 0.16, 80);
  cloud(iw * 0.5, ih * 0.3, 55);
  cloud(iw * 0.9, ih * 0.38, 45);
  // birds
  ctx.strokeStyle = 'rgba(40,50,60,0.7)';
  ctx.lineWidth = 3;
  for (const [x, y, s] of [[0.36, 0.22, 14], [0.41, 0.25, 10], [0.33, 0.27, 9]]) {
    ctx.beginPath();
    ctx.moveTo(iw * x - s, ih * y - s * 0.3);
    ctx.quadraticCurveTo(iw * x - s * 0.4, ih * y - s * 0.7, iw * x, ih * y);
    ctx.quadraticCurveTo(iw * x + s * 0.4, ih * y - s * 0.7, iw * x + s, ih * y - s * 0.3);
    ctx.stroke();
  }
  // far hills (blue-green, hazy)
  const hill = (y0, amp, col, seed, freq) => {
    const r = rng(seed);
    const ph = r() * 10;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, ih);
    for (let x = 0; x <= iw; x += 6) {
      const y = y0 - Math.sin(x * freq + ph) * amp - Math.sin(x * freq * 2.3 + ph * 2) * amp * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(iw, ih);
    ctx.fill();
  };
  hill(ih * 0.58, 26, '#8fb7a8', 3, 0.006);
  hill(ih * 0.64, 34, '#6fa86a', 7, 0.0075);
  // the hill with the hatch on it
  hill(ih * 0.72, 30, '#5a9a48', 11, 0.005);
  {
    // a little grey dome, half dug into the slope
    const hx = iw * 0.2, hy = ih * 0.665;
    ctx.fillStyle = '#7d7f80';
    ctx.beginPath();
    ctx.ellipse(hx, hy, 34, 18, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#4d4f52';
    ctx.fillRect(hx - 6, hy - 14, 12, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.ellipse(hx - 10, hy - 9, 12, 4, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  // near meadow
  const grass = ctx.createLinearGradient(0, ih * 0.75, 0, ih);
  grass.addColorStop(0, '#4f9a3a');
  grass.addColorStop(1, '#3a7d2a');
  ctx.fillStyle = grass;
  ctx.beginPath();
  ctx.moveTo(0, ih);
  for (let x = 0; x <= iw; x += 6) ctx.lineTo(x, ih * 0.8 - Math.sin(x * 0.004 + 1) * 22);
  ctx.lineTo(iw, ih);
  ctx.fill();
  // a path winding away
  ctx.fillStyle = 'rgba(214,190,140,0.9)';
  ctx.beginPath();
  ctx.moveTo(iw * 0.42, ih);
  ctx.bezierCurveTo(iw * 0.48, ih * 0.9, iw * 0.62, ih * 0.86, iw * 0.55, ih * 0.79);
  ctx.lineTo(iw * 0.565, ih * 0.79);
  ctx.bezierCurveTo(iw * 0.66, ih * 0.87, iw * 0.56, ih * 0.92, iw * 0.6, ih);
  ctx.fill();
  // the big tree
  const tx = iw * 0.76, ty = ih * 0.8;
  ctx.fillStyle = '#5b4030';
  ctx.beginPath();
  ctx.moveTo(tx - 12, ty);
  ctx.lineTo(tx - 6, ty - 120);
  ctx.lineTo(tx + 6, ty - 120);
  ctx.lineTo(tx + 14, ty);
  ctx.fill();
  for (let i = 0; i < 26; i++) {
    const a = R() * Math.PI * 2, d = R() * 70;
    ctx.fillStyle = ['#3f8a35', '#4f9e40', '#357a2c', '#5aad48'][i % 4];
    ctx.beginPath();
    ctx.arc(tx + Math.cos(a) * d, ty - 150 + Math.sin(a) * d * 0.7, 34 + R() * 20, 0, Math.PI * 2);
    ctx.fill();
  }
  // flowers + grass flecks
  for (let i = 0; i < 260; i++) {
    const x = R() * iw, y = ih * 0.8 + R() * ih * 0.2;
    ctx.fillStyle = R() < 0.12 ? ['#f2e14a', '#ffffff', '#e8745a'][Math.floor(R() * 3)] : `rgba(30,${90 + R() * 60},20,0.6)`;
    ctx.fillRect(x, y, 3, 3 + R() * 5);
  }
  // age: warm fade, grain, scratches, vignette
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(255,225,180,0.35)';
  ctx.fillRect(0, 0, iw, ih);
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = R() < 0.5 ? `rgba(255,255,255,${R() * 0.07})` : `rgba(0,0,0,${R() * 0.07})`;
    ctx.fillRect(R() * iw, R() * ih, 2, 2);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    const x = R() * iw, y = R() * ih * 0.7, len = 60 + R() * 160;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (R() - 0.5) * 30, y + len / 2, x + (R() - 0.5) * 50, y + len);
    ctx.stroke();
  }
  const vig = ctx.createRadialGradient(iw / 2, ih / 2, iw * 0.3, iw / 2, ih / 2, iw * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(60,40,20,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, iw, ih);
  ctx.restore();
  // a crease and stains on the border
  ctx.strokeStyle = 'rgba(120,100,70,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.36);
  ctx.lineTo(W, H * 0.33);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = `rgba(150,110,60,${0.02 + R() * 0.05})`;
    ctx.beginPath();
    ctx.arc(R() * W, R() * H, 8 + R() * 26, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

export function drawPhotoBack(W = 900, H = 1060) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const R = rng(77);
  ctx.fillStyle = '#e6dfcf';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(140,110,70,${R() * 0.08})`;
    ctx.beginPath();
    ctx.arc(R() * W, R() * H, 20 + R() * 80, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(120,100,70,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.36);
  ctx.lineTo(W, H * 0.33);
  ctx.stroke();
  ctx.fillStyle = 'rgba(40,45,80,0.85)';
  ctx.textAlign = 'center';
  ctx.font = `700 78px ${HAND}`;
  ctx.save();
  ctx.translate(W / 2, H * 0.47);
  ctx.rotate(-0.05);
  ctx.fillText('Taken the morning', 0, -60);
  ctx.fillText('we went down.', 0, 30);
  ctx.font = `700 92px ${HAND}`;
  ctx.fillText('It will wait for us.', 0, 160);
  ctx.restore();
  // a faded stamp
  ctx.save();
  ctx.translate(W * 0.72, H * 0.84);
  ctx.rotate(0.18);
  ctx.strokeStyle = 'rgba(150,40,40,0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(-130, -45, 260, 90);
  ctx.fillStyle = 'rgba(150,40,40,0.45)';
  ctx.font = "800 34px 'Outfit', sans-serif";
  ctx.fillText('DAY 1', 0, 12);
  ctx.restore();
  return c;
}
