// =============================================================
//  ROPE VIEW — fixed lines, pitons and your own rope
// =============================================================
//  Fixed lines sag a little (same curve as linePoint in core/rope.js,
//  so you hang exactly on the drawn rope). Your active rope runs from
//  the piton you're clipped to down to your harness: straight when
//  it's taut, droopy when there's slack.
// =============================================================

const TAU = Math.PI * 2;

const LINE_COL = { post: '#d9bf8c', me: '#e8604c' };

function ropeStroke(ctx, col, w) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(30,18,22,0.5)';
  ctx.lineWidth = w + 0.035;
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}

// the sag curve as a quadratic: control point = midpoint - 2*sag
function linePath(ctx, L) {
  ctx.beginPath();
  ctx.moveTo(L.ax, L.ay);
  ctx.quadraticCurveTo((L.ax + L.bx) / 2, (L.ay + L.by) / 2 - 2 * L.sag, L.bx, L.by);
}

export function drawLines(ctx, R, box, hiLine) {
  const { x0, y0, x1, y1 } = box;
  for (const L of R.lines) {
    if (Math.max(L.ax, L.bx) < x0 || Math.min(L.ax, L.bx) > x1) continue;
    if (Math.max(L.ay, L.by) < y0 || Math.min(L.ay, L.by) - L.sag > y1) continue;
    // shadow on the wall
    ctx.save();
    ctx.translate(0.12, -0.14);
    linePath(ctx, L);
    ctx.strokeStyle = 'rgba(25,15,25,0.22)';
    ctx.lineWidth = 0.07;
    ctx.stroke();
    ctx.restore();
    linePath(ctx, L);
    const col = LINE_COL[L.owner] || LINE_COL.me;
    ropeStroke(ctx, L === hiLine ? '#fff1c4' : col, 0.055);
    // twist marks
    ctx.setLineDash([0.06, 0.16]);
    linePath(ctx, L);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 0.03;
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function drawPitons(ctx, R, box, clip, t) {
  const { x0, y0, x1, y1 } = box;
  for (const pt of R.pitons.values()) {
    if (pt.x < x0 || pt.x > x1 || pt.y < y0 || pt.y > y1) continue;
    if (pt.owner === 'post') continue; // posts are drawn by village.js
    // spike
    ctx.fillStyle = '#5b6070';
    ctx.beginPath();
    ctx.moveTo(pt.x - 0.12, pt.y + 0.03);
    ctx.lineTo(pt.x + 0.06, pt.y + 0.05);
    ctx.lineTo(pt.x + 0.12, pt.y);
    ctx.lineTo(pt.x + 0.06, pt.y - 0.05);
    ctx.lineTo(pt.x - 0.12, pt.y - 0.03);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,16,24,0.8)';
    ctx.lineWidth = 0.02;
    ctx.stroke();
    // ring
    ctx.strokeStyle = pt.id === clip ? '#ffd36a' : '#c9ccd6';
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y - 0.09, 0.075, 0, TAU);
    ctx.stroke();
    if (pt.id === clip) {
      ctx.strokeStyle = `rgba(255,211,106,${0.35 + 0.25 * Math.sin(t * 5)})`;
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 0.28, 0, TAU);
      ctx.stroke();
    }
  }
}

// your rope: piton -> harness (hx, hy)
export function drawActiveRope(ctx, pt, hx, hy, ropeL, taut, t) {
  const dx = hx - pt.x;
  const dy = hy - pt.y;
  const d = Math.hypot(dx, dy);
  const slack = Math.max(0, ropeL - d);
  // a droopy curve: the slack hangs down
  const sag = taut ? 0 : Math.min(2.2, Math.sqrt(slack * d) * 0.55 + slack * 0.25);
  const wob = taut ? 0 : Math.sin(t * 2.3) * 0.08 * Math.min(1, slack);
  ctx.beginPath();
  ctx.moveTo(pt.x, pt.y - 0.09);
  ctx.quadraticCurveTo(pt.x + dx / 2 + wob, pt.y + dy / 2 - 2 * sag, hx, hy);
  ropeStroke(ctx, '#e8604c', 0.05);
}

// the "next piton" ghost shows where F would place one
export function drawPitonGhost(ctx, x, y, ok, t) {
  ctx.strokeStyle = ok ? `rgba(255,236,160,${0.5 + 0.3 * Math.sin(t * 6)})` : 'rgba(255,120,100,0.6)';
  ctx.lineWidth = 0.03;
  ctx.setLineDash([0.07, 0.07]);
  ctx.beginPath();
  ctx.arc(x, y, 0.2, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
}
