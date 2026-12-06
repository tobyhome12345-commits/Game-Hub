// Wildreach: do the solid shapes (core/colliders.js) match the 3D models (render/models.js)?
// Run: node games/wildreach/tools/colcheck.mjs
//   rock  — the top you stand on vs the stone's real surface, and how far the outline sticks out
//   log   — how far the drawn log sticks out of its solid shape (the little twig is skipped)
//   stump, bush — how far the drawn thing reaches past its solid radius (bush leaves are meant to be soft)
//   tent, sign boards — drawn inside their blocks
import { Mesh, MeshBasicMaterial, Raycaster, Vector3, DoubleSide } from 'three';
import { rock, log, stump, bush } from '../js/render/models.js';
import { rockCollider, logCollider, cylCollider, domeHeight, propPush } from '../js/core/colliders.js';
import { createWorld } from '../js/core/world.js';

let bad = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'BAD '} ${msg}`);
  if (!ok) bad++;
};
const pct = (arr, q) => arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(arr.length * q))];

// ---- rock: rain down on the model, compare with the height map ----
{
  const mesh = new Mesh(rock(0), new MeshBasicMaterial({ side: DoubleSide }));
  const rc = new Raycaster();
  const t = rockCollider(0, 0, 0, 1, 0);
  const flat = [];
  for (let z = -0.7; z <= 0.7; z += 0.04) {
    for (let x = -0.75; x <= 0.75; x += 0.04) {
      rc.set(new Vector3(x, 5, z), new Vector3(0, -1, 0));
      const hit = rc.intersectObject(mesh)[0];
      if (hit && Math.abs(hit.face.normal.y) > 0.7) flat.push(Math.abs(hit.point.y - domeHeight(t, x, z)));
    }
  }
  check(pct(flat, 0.9) < 0.03, `rock top surface: 90% within ${pct(flat, 0.9).toFixed(3)} m (scale 1)`);
  // outline just above the ground (rocks are sunk 0.12 × scale)
  let worst = 0;
  const o = { nx: 0, nz: 0 };
  for (let a = 0; a < Math.PI * 2; a += 0.2) {
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    rc.set(new Vector3(ux * 2, 0.16, uz * 2), new Vector3(-ux, 0, -uz));
    const hit = rc.intersectObject(mesh)[0];
    const model = hit ? 2 - hit.distance : 0;
    const shape = propPush(t, ux * 1e-3, uz * 1e-3, 0.16, 2, o) - 2 + 1e-3;
    worst = Math.max(worst, Math.abs(model - shape));
  }
  check(worst < 0.08, `rock outline near the ground: within ${worst.toFixed(3)} m`);
}

// ---- log: every vertex of the trunk inside the solid shape ----
{
  const g = log(0);
  const P = g.attributes.position;
  const t = logCollider(0, 0, 0, 1, 0);
  let out = 0;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    const y = P.getY(i);
    const z = P.getZ(i);
    if (y > 0.66 || (x > 0.5 && y > 0.45)) continue; // the twig on top
    // how far outside: grow the probe until it touches
    const lat = Math.abs(z);
    const along = Math.abs(x);
    const w = y <= t.cy ? t.cr : Math.sqrt(Math.max(0, t.cr * t.cr - (y - t.cy) ** 2));
    out = Math.max(out, lat - w, along - t.half);
  }
  check(out < 0.05, `log trunk sticks out at most ${out.toFixed(3)} m`);
}

// ---- stump / bush: how far the drawing reaches past the solid radius (info + sanity) ----
for (const [name, make, r, h] of [['stump', stump, 0.22, 0.49], ['bush', bush, 0.68, 0.95]]) {
  const P = make(0).attributes.position;
  let reach = 0;
  let top = 0;
  for (let i = 0; i < P.count; i++) {
    if (P.getY(i) > 0.15) reach = Math.max(reach, Math.hypot(P.getX(i), P.getZ(i)));
    top = Math.max(top, P.getY(i));
  }
  const t = cylCollider(name, 0, 0, 0, r, h, name === 'stump');
  console.log(`info ${name}: drawn ${reach.toFixed(2)} m wide (radius) × ${top.toFixed(2)} m tall, solid radius ${t.r} × ${h} m tall`);
  if (name === 'stump') check(Math.abs(top - h) < 0.06, `stump top within ${Math.abs(top - h).toFixed(3)} m of where you stand`);
  else check(reach - r < 0.45 && reach > r, `bush leaves reach ${(reach - r).toFixed(2)} m past the solid part (soft, bends away)`);
}

// ---- camp ----
{
  const world = createWorld();
  const tent = world.boxes.find((b) => b.kind === 'tent');
  check(tent.roof && tent.roof.w >= 1.05 && tent.roof.h >= 1.55 && tent.roof.w <= tent.hx, 'tent: sloped roof around the drawn canvas (1.05 m half-width, 1.55 m ridge)');
  const boards = world.boxes.filter((b) => b.kind === 'board');
  check(boards.length === 3 && boards.every((b) => b.hx * 2 >= 0.94 && b.hy * 2 >= 0.21 && b.hz * 2 >= 0.035), 'sign boards: 3 solid boards around the drawn ones');
  check(world.props.some((p) => p.kind === 'fire' && p.r >= 0.78), 'campfire: solid ring around the stones (0.8 m)');
}

console.log(bad ? `${bad} PROBLEM(S)` : 'ALL SHAPES MATCH');
process.exitCode = bad ? 1 : 0;
