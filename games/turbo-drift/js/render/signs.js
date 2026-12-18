// =============================================================
//  SIGNS — every neon sign + billboard drawn by code into ONE atlas
// =============================================================
//  2048 × 2048 canvas:
//   • rows 0–7   (y 0–1023): 32 horizontal shop signs, 512 × 128
//   • y 1024–1535: 16 vertical blade signs, 128 × 512
//   • y 1536–2047: 8 billboards, 512 × 256
//  The world shader shows them as glowing panels (style 'sign').
//  All names are made up for this game.
// =============================================================

import { CanvasTexture, SRGBColorSpace, LinearMipmapLinearFilter, ClampToEdgeWrapping } from 'three';

const NEON = ['#22e5ff', '#ff3d9a', '#a35bff', '#ffd23f', '#3dff9a', '#ff8a2b', '#ff4d4d', '#7cf3ff'];
export const H_SIGNS = ['RAMEN', 'NOODLE BAR', 'KARAOKE', 'ARCADE', 'HOTEL', 'SUSHI', 'BAR', 'PIXEL CAFE', '24/7', 'DINER', 'GAMES', 'NEON NIGHTS', 'COFFEE', 'TATTOO', 'PHARMACY', 'BOOKS', 'CYBER', 'DUMPLINGS', 'TEA HOUSE', 'RECORDS', 'LAUNDRY', 'MOTEL', 'VIDEO', 'CLUB', 'GARAGE', 'TACOS', 'BOBA', 'GYM', 'OPEN', 'LOUNGE', 'PIZZA', 'NOVA'];
export const V_SIGNS = ['HOTEL', 'ラーメン', 'BAR', '寿司', 'KARAOKE', '夜', 'CLUB', 'カフェ', 'ARCADE', '酒', 'DINER', 'GAMES', 'NOODLES', '電気', 'PIXEL', 'MOTEL'];
export const BILLBOARDS = ['NOVA COLA', 'SKYDRIVE', 'KITSUNE AIR', 'ORBIT', 'HYPERWAVE', 'LUMEN TV', 'DRIFT KINGS', 'ZEN TEA'];

// uv rectangles (u0, v0, u1, v1) in the atlas (v = 0 at the bottom, like GL)
export function hSignUv(i) {
  i %= 32;
  const x = (i % 4) * 512;
  const y = Math.floor(i / 4) * 128;
  return rect(x, y, 512, 128);
}
export function vSignUv(i) {
  i %= 16;
  return rect(i * 128, 1024, 128, 512);
}
export function billboardUv(i) {
  i %= 8;
  return rect((i % 4) * 512, 1536 + Math.floor(i / 4) * 256, 512, 256);
}
function rect(x, y, w, h) {
  const S = 2048;
  const pad = 2;
  return [(x + pad) / S, 1 - (y + h - pad) / S, (x + w - pad) / S, 1 - (y + pad) / S];
}
export const signColor = (i) => NEON[i % NEON.length];

export function makeSignAtlas() {
  const S = 2048;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  const font = (px, w = 800) => `${w} ${px}px "Rajdhani", "Arial Narrow", "Segoe UI", system-ui, sans-serif`;

  // neon text: wide soft glow, tighter glow, white-hot core
  function neonText(text, x, y, px, color, maxW, vertical) {
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = font(px);
    const draw = (blur, col, alpha, lw) => {
      g.shadowColor = color;
      g.shadowBlur = blur;
      g.globalAlpha = alpha;
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.fillStyle = col;
      if (vertical) {
        const chars = [...text];
        const step = Math.min(px * 1.02, maxW / chars.length);
        chars.forEach((ch, k) => {
          const yy = y - ((chars.length - 1) * step) / 2 + k * step;
          g.strokeText(ch, x, yy);
          g.fillText(ch, x, yy);
        });
      } else {
        g.strokeText(text, x, y, maxW);
        g.fillText(text, x, y, maxW);
      }
    };
    draw(26, color, 0.9, px * 0.12);
    draw(10, color, 1, px * 0.06);
    g.shadowBlur = 0;
    draw(0, '#ffffff', 0.85, px * 0.015);
    g.restore();
  }
  function frame(x, y, w, h, color) {
    g.save();
    g.shadowColor = color;
    g.shadowBlur = 14;
    g.strokeStyle = color;
    g.lineWidth = 5;
    g.globalAlpha = 0.9;
    g.strokeRect(x + 10, y + 10, w - 20, h - 20);
    g.restore();
  }

  // horizontal shop signs
  H_SIGNS.forEach((t, i) => {
    const x = (i % 4) * 512;
    const y = Math.floor(i / 4) * 128;
    const c = NEON[i % NEON.length];
    g.fillStyle = '#05040a';
    g.fillRect(x + 2, y + 2, 508, 124);
    if (i % 3 === 0) frame(x, y, 512, 128, NEON[(i + 3) % NEON.length]);
    neonText(t, x + 256, y + 66, t.length > 8 ? 62 : 80, c, 440);
  });
  // vertical blade signs
  V_SIGNS.forEach((t, i) => {
    const x = i * 128;
    const y = 1024;
    const c = NEON[(i * 3 + 1) % NEON.length];
    g.fillStyle = '#05040a';
    g.fillRect(x + 2, y + 2, 124, 508);
    frame(x, y, 128, 512, c);
    neonText(t, x + 64, y + 256, 78, c, 440, true);
  });
  // billboards: a gradient, a shape, the name
  BILLBOARDS.forEach((t, i) => {
    const x = (i % 4) * 512;
    const y = 1536 + Math.floor(i / 4) * 256;
    const a = NEON[i % NEON.length];
    const b = NEON[(i + 2) % NEON.length];
    const gr = g.createLinearGradient(x, y, x + 512, y + 256);
    gr.addColorStop(0, '#0b0820');
    gr.addColorStop(1, '#1a0b2e');
    g.fillStyle = gr;
    g.fillRect(x + 2, y + 2, 508, 252);
    g.save();
    g.beginPath();
    g.rect(x + 2, y + 2, 508, 252);
    g.clip();
    // art: sunset rings / grid / waves / circles
    const kind = i % 4;
    g.globalAlpha = 0.85;
    if (kind === 0) {
      for (let k = 0; k < 7; k++) {
        g.fillStyle = k % 2 ? a : b;
        g.globalAlpha = 0.25 + k * 0.08;
        g.beginPath();
        g.arc(x + 380, y + 200, 150 - k * 18, Math.PI, 0);
        g.fill();
      }
    } else if (kind === 1) {
      g.strokeStyle = a;
      g.lineWidth = 2;
      for (let k = 0; k < 12; k++) {
        g.beginPath();
        g.moveTo(x + 256, y + 120);
        g.lineTo(x - 200 + k * 80, y + 256);
        g.stroke();
      }
      for (let k = 0; k < 6; k++) {
        g.beginPath();
        g.moveTo(x, y + 130 + k * k * 4);
        g.lineTo(x + 512, y + 130 + k * k * 4);
        g.stroke();
      }
    } else if (kind === 2) {
      for (let k = 0; k < 5; k++) {
        g.strokeStyle = k % 2 ? a : b;
        g.lineWidth = 6;
        g.beginPath();
        for (let s = 0; s <= 512; s += 8) g.lineTo(x + s, y + 150 + k * 20 + Math.sin(s / 40 + k) * 18);
        g.stroke();
      }
    } else {
      for (let k = 0; k < 9; k++) {
        g.fillStyle = k % 2 ? a : b;
        g.globalAlpha = 0.5;
        g.beginPath();
        g.arc(x + 60 + k * 55, y + 190 - (k % 3) * 30, 18 + (k % 4) * 10, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.restore();
    frame(x, y, 512, 256, a);
    neonText(t, x + 256, y + 96, t.length > 9 ? 58 : 72, '#ffffff', 470);
    g.save();
    g.font = font(26, 600);
    g.fillStyle = a;
    g.textAlign = 'center';
    g.fillText(['FEEL THE NIGHT', 'ALWAYS ON', 'FLY HIGHER', 'BEYOND', 'TUNE IN', 'SEE MORE', 'SLIDE IN STYLE', 'BREATHE'][i], x + 256, y + 150);
    g.restore();
  });

  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.flipY = true;
  return t;
}
