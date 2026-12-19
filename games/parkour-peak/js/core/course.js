// =============================================================
//  COURSE — the climb, built from axis-aligned boxes (DOM-free)
// =============================================================
//  Units are metres, y = up. Every solid thing is a box
//  { x0, y0, z0, x1, y1, z1, kind }:
//    rock  – normal stone slab / block
//    run   – a wall made for wall-running (glows cyan)
//    climb – a wall made for wall-climbing / ledges (warm orange)
//    pad   – launch pad: land on it and it fires you up
//
//  The course is written with a little "cursor" that walks forward
//  and turns left after every stage, so the stages spiral upward.
//  Stage boxes are given in the cursor's LOCAL frame:
//    a = along (forward), s = side (+ = right), u = up (0 = floor)
//
//  Each stage starts with a checkpoint. The last checkpoint is the
//  summit (the finish line).
// =============================================================

export const KINDS = ['rock', 'run', 'climb', 'pad'];

export function buildCourse() {
  const boxes = [];
  const checkpoints = [];
  const stages = [];

  // cursor: position (floor top at cy) + heading (dx, dz)
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let dx = 0;
  let dz = 1;

  // local → world
  const wx = (a, s) => cx + dx * a - dz * s;
  const wz = (a, s) => cz + dz * a + dx * s;

  function box(a0, a1, s0, s1, u0, u1, kind = 'rock') {
    const xa = wx(a0, s0);
    const xb = wx(a1, s1);
    const za = wz(a0, s0);
    const zb = wz(a1, s1);
    const b = {
      id: boxes.length,
      x0: Math.min(xa, xb),
      x1: Math.max(xa, xb),
      y0: cy + u0,
      y1: cy + u1,
      z0: Math.min(za, zb),
      z1: Math.max(za, zb),
      kind,
    };
    boxes.push(b);
    return b;
  }
  // a floating stone slab: top at u, 1.2 m thick
  const slab = (a0, a1, s0, s1, u = 0, kind = 'rock') => box(a0, a1, s0, s1, u - 1.2, u, kind);

  function checkpoint(a, name, tip, move) {
    checkpoints.push({ x: wx(a, 0), y: cy, z: wz(a, 0), yaw: Math.atan2(dx, dz), name, tip, move });
  }
  function stage(name, fn) {
    const frame = { x: cx, y: cy, z: cz, dx, dz };
    const len = fn();
    stages.push({ name, frame, len, cp: checkpoints.length - 1 });
    // walk to the end of the stage and turn left round its last platform
    cx += dx * len.a;
    cz += dz * len.a;
    cy += len.u;
    cx -= dx * 2;
    cz -= dz * 2;
    [dx, dz] = [dz, -dx];
    cx += dx * 2;
    cz += dz * 2;
  }

  // ---------- 1. run + jump ----------
  stage('The Steps', () => {
    slab(-10, 6, -4, 6, 0); // start plaza
    checkpoint(0, 'The Steps', 'Run and jump across the stones. Hold jump for a higher hop.', 'jump');
    slab(8.5, 11.5, -1.5, 1.5, 0.5);
    slab(14.5, 17.5, -1.5, 1.5, 1.0);
    slab(21, 24, -1.5, 1.5, 1.5);
    slab(28, 34, -2, 2, 2);
    return { a: 34, u: 2 };
  });

  // ---------- 2. vault ----------
  stage('Hurdles', () => {
    slab(0, 20, -2, 2, 0);
    checkpoint(2, 'Hurdles', 'Run straight into low walls to vault them.', 'vault');
    box(6, 6.8, -2, 2, 0, 1.0);
    box(11, 11.8, -2, 2, 0, 1.1);
    box(16, 20, -2, 2, 0, 1.2);
    return { a: 20, u: 1.2 };
  });

  // ---------- 3. slide ----------
  stage('Low Gap', () => {
    slab(0, 22, -2, 2, 0);
    checkpoint(2, 'Low Gap', 'Hold crouch while running to slide under the low roof.', 'slide');
    box(6, 10, -2, 2, 1.1, 3.2); // the roof
    box(6, 10, -2.6, -2, 0, 3.2); // side posts
    box(6, 10, 2, 2.6, 0, 3.2);
    slab(26.5, 31, -2, 2, -0.5);
    return { a: 31, u: -0.5 };
  });

  // ---------- 4. ledge grab ----------
  stage('First Ledge', () => {
    slab(0, 7, -2, 2, 0);
    checkpoint(2, 'First Ledge', 'Jump at the wall to grab its edge, then push forward (or jump) to climb up.', 'ledge');
    box(7, 13, -2, 2, -1.2, 2.8, 'climb');
    return { a: 13, u: 2.8 };
  });

  // ---------- 5. wall climb ----------
  stage('Wall Climb', () => {
    slab(0, 7, -2, 2, 0);
    checkpoint(2, 'Wall Climb', 'Run at the tall wall, jump and keep holding forward to run up it.', 'climb');
    box(7, 13, -2, 2, -1.2, 4.6, 'climb');
    return { a: 13, u: 4.6 };
  });

  // ---------- 6. wall run ----------
  stage('Wall Run', () => {
    slab(0, 6, -2, 2, 0);
    checkpoint(2, 'Wall Run', 'Jump toward the cyan wall at speed and hold forward to run along it.', 'wallrun');
    box(4, 17, 2.4, 3.2, -2.5, 4, 'run');
    slab(15, 20, -2, 2, 0);
    return { a: 20, u: 0 };
  });

  // ---------- 7. wall jump chimney ----------
  stage('Chimney', () => {
    slab(0, 9, -1.4, 1.4, 0);
    checkpoint(2, 'Chimney', 'Jump between the two walls: press jump each time you touch one. Grab the top ledge.', 'walljump');
    box(5, 9, -2.2, -1.4, -1.2, 7.2, 'climb');
    box(5, 9, 1.4, 2.2, -1.2, 7.2, 'climb');
    box(9, 14, -2.2, 2.2, -1.2, 6.5, 'climb');
    return { a: 14, u: 6.5 };
  });

  // ---------- 8. two wall runs ----------
  stage('Switchback', () => {
    slab(0, 6, -2, 2, 0);
    checkpoint(2, 'Switchback', 'Wall-run, jump across to the other wall, run again.', 'combo');
    box(4, 14, 2.4, 3.2, -2, 4, 'run');
    box(13, 25, -3.2, -2.4, -1.5, 5, 'run');
    slab(25, 30, -2, 2, 0.5);
    return { a: 30, u: 0.5 };
  });

  // ---------- 9. launch pad to the summit ----------
  stage('The Peak', () => {
    slab(0, 8, -2, 2, 0);
    checkpoint(2, 'The Peak', 'Land on the pad to launch, then grab the summit ledge.', 'pad');
    box(5.5, 7.5, -1, 1, 0, 0.25, 'pad');
    box(8, 16, -3, 3, -1.2, 6, 'climb');
    return { a: 16, u: 6 };
  });

  // the finish flag: on top of the last block (the cursor has turned left, so step back)
  const last = boxes[boxes.length - 1];
  checkpoints.push({
    x: (last.x0 + last.x1) / 2,
    y: last.y1,
    z: (last.z0 + last.z1) / 2,
    yaw: checkpoints[checkpoints.length - 1].yaw,
    name: 'Summit',
    tip: 'You made it to the top!',
    move: 'finish',
    finish: true,
  });

  let minY = Infinity;
  for (const b of boxes) minY = Math.min(minY, b.y0);
  return { boxes, checkpoints, stages, killY: minY - 14 };
}

export const COURSE = buildCourse();
