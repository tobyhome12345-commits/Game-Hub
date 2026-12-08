// Wildreach fox pose check (Node): does the fox stand on its paws in every pose?
// Run: node games/wildreach/tools/foxpose.mjs [--verbose] [--coat=red|arctic]
// (with no --coat it checks the red fox, then runs itself again for the arctic fox's winter coat)
//
// Poses the real skinned mesh (render/fox.js) on flat ground for: standing, walk / trot / gallop
// through whole strides, sit, lie (curled up), sniff, eat, cower, a happy wag. For each it checks:
//  - nothing goes through the floor (lowest skinned vertex ≥ -2 cm)
//  - while moving: some paw is always on (or within a few cm of) the ground, no floating
//  - standing / sitting: all four paws on the ground; sitting: the rump on the ground too
//  - lying: the belly on the ground, the nose near it
//  - sniffing / eating: the nose gets down into the grass (≤ 12 cm)
import { Vector3 } from 'three';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeFoxRig, poseFox, BONES } from '../js/render/fox.js';

const VERBOSE = process.argv.includes('--verbose');
const COAT_ARG = (process.argv.find((a) => a.startsWith('--coat=')) || '').slice(7);
const COAT = COAT_ARG || 'red';
const v = makeFoxRig(null, COAT);
v.t = 0; // (breathing etc. start at the same moment every run)
const mesh = v.mesh;
const pos = mesh.geometry.attributes.position;
const si = mesh.geometry.attributes.skinIndex;
const sw = mesh.geometry.attributes.skinWeight;
const _v = new Vector3();

// which vertices belong (mostly) to which part
const part = (pred) => {
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    let best = 0;
    let bi = 0;
    for (let j = 0; j < 4; j++) {
      const w = sw.getComponent(i, j);
      if (w > best) {
        best = w;
        bi = si.getComponent(i, j);
      }
    }
    if (pred(BONES[bi], i)) out.push(i);
  }
  return out;
};
const lowerLegs = { elL: part((b) => b === 'elL'), elR: part((b) => b === 'elR'), kneeL: part((b) => b === 'kneeL'), kneeR: part((b) => b === 'kneeR') };
const all = part(() => true);
const bodyIdx = part((b) => b === 'hips' || b === 'spine' || b === 'chest');
const headIdx = part((b) => b === 'head' || b === 'jaw');
const rumpIdx = part((b, i) => b === 'hips' && pos.getZ(i) > 0.15);

function lowest(list) {
  let lo = Infinity;
  for (const i of list) {
    _v.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, _v);
    _v.applyMatrix4(mesh.matrixWorld);
    lo = Math.min(lo, _v.y);
  }
  return lo;
}

// a fake sim fox to pose from
const f = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, yaw: 0, pyaw: 0, anim: { speed: 0, sit: 0, lie: 0, cower: 0, eat: 0, happy: 0, alert: 0, sniff: 0, dig: 0, growl: 0, look: { x: 0, y: 0, z: 0 }, looking: false } };
const settle = (anim, secs = 3) => {
  Object.assign(f.anim, { speed: 0, sit: 0, lie: 0, cower: 0, eat: 0, happy: 0, alert: 0, sniff: 0, dig: 0, growl: 0 }, anim);
  for (let i = 0; i < secs * 60; i++) poseFox(v, f, 1 / 60, 1, { flat: true });
  v.root.updateMatrixWorld(true);
};

let fails = 0;
const check = (name, ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} ${msg}`);
  if (!ok) fails++;
};
const paws = () => Object.fromEntries(Object.entries(lowerLegs).map(([k, l]) => [k, lowest(l)]));
const fmt = (o) => Object.entries(o).map(([k, y]) => `${k} ${(y * 100).toFixed(1)}`).join('  ');

// standing
settle({});
{
  const p = paws();
  const lo = lowest(all);
  check('stand', Object.values(p).every((y) => Math.abs(y) < 0.025) && lo > -0.02, `paws (cm) ${fmt(p)}  lowest ${(lo * 100).toFixed(1)} cm`);
}
// moving: through whole strides
for (const [name, speed] of [['walk', 1.25], ['trot', 3.3], ['run', 6.2], ['gallop', 10.5]]) {
  settle({ speed }, 2);
  let minLo = Infinity;
  let worstFloat = 0; // the lowest paw's height (should stay near 0)
  let frames = 0;
  let floatFrames = 0;
  for (let i = 0; i < 120; i++) {
    poseFox(v, f, 1 / 60, 1, { flat: true });
    v.root.updateMatrixWorld(true);
    const p = paws();
    const low = Math.min(...Object.values(p));
    minLo = Math.min(minLo, lowest(all));
    worstFloat = Math.max(worstFloat, low);
    if (low > 0.04) floatFrames++;
    frames++;
  }
  // (a gallop has a moment with every paw off the ground: that's real)
  const allowFloat = name === 'gallop' || name === 'run' ? 0.35 : 0.05;
  check(name, minLo > -0.03 && floatFrames / frames <= allowFloat, `lowest point ${(minLo * 100).toFixed(1)} cm, all paws up ${((floatFrames / frames) * 100).toFixed(0)}% of frames (lowest paw at most ${(worstFloat * 100).toFixed(1)} cm up)`);
}
// sit
settle({ sit: 1 });
{
  const p = paws();
  const rump = lowest(rumpIdx);
  const lo = lowest(all);
  check('sit', Math.abs(p.elL) < 0.03 && Math.abs(p.elR) < 0.03 && rump < 0.05 && lo > -0.025, `front paws ${(p.elL * 100).toFixed(1)}/${(p.elR * 100).toFixed(1)} cm, back paws ${(p.kneeL * 100).toFixed(1)}/${(p.kneeR * 100).toFixed(1)} cm, rump ${(rump * 100).toFixed(1)} cm, lowest ${(lo * 100).toFixed(1)} cm`);
}
// lie
settle({ sit: 1, lie: 1 }, 5);
{
  const belly = lowest(bodyIdx);
  const head = lowest(headIdx);
  const lo = lowest(all);
  check('lie', belly < 0.04 && head < 0.12 && lo > -0.025, `belly ${(belly * 100).toFixed(1)} cm, chin ${(head * 100).toFixed(1)} cm, lowest ${(lo * 100).toFixed(1)} cm`);
}
// sniff / eat
for (const [name, a] of [['sniff', { sniff: 1 }], ['eat', { eat: 1 }]]) {
  settle(a);
  const head = lowest(headIdx);
  const lo = lowest(all);
  check(name, head < 0.12 && lo > -0.025, `nose ${(head * 100).toFixed(1)} cm off the ground, lowest ${(lo * 100).toFixed(1)} cm`);
}
// digging: the scraping front paws must never go through the ground, nose down near it
{
  settle({ dig: 1 }, 2);
  let lo = Infinity;
  let head = Infinity;
  for (let i = 0; i < 60; i++) {
    poseFox(v, f, 1 / 60, 1, { flat: true });
    v.root.updateMatrixWorld(true);
    lo = Math.min(lo, lowest(all));
    head = Math.min(head, lowest(headIdx));
  }
  check('dig', lo > -0.025 && head < 0.16, `lowest ${(lo * 100).toFixed(1)} cm, nose ${(head * 100).toFixed(1)} cm off the ground`);
}
settle({ growl: 1, cower: 0.45, alert: 1 });
check('growl', lowest(all) > -0.025, `lowest ${(lowest(all) * 100).toFixed(1)} cm`);
// cower + wag
settle({ cower: 1 });
{
  const lo = lowest(all);
  const p = paws();
  check('cower', lo > -0.025 && Object.values(p).every((y) => y < 0.04), `paws ${fmt(p)}  lowest ${(lo * 100).toFixed(1)} cm`);
}
settle({ happy: 2, sit: 1 });
check('wag', lowest(all) > -0.025, `lowest ${(lowest(all) * 100).toFixed(1)} cm`);
if (VERBOSE) console.log('vertices', pos.count);
const tag = COAT_ARG ? ` (${COAT})` : '';
console.log(fails ? `FOX POSES${tag}: ${fails} problem(s)` : `FOX POSES OK${tag}`);
// (then the arctic fox, in its own run: the geometry is built once per process)
if (!COAT_ARG) {
  console.log('--- arctic coat ---');
  try {
    process.stdout.write(execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--coat=arctic', ...(VERBOSE ? ['--verbose'] : [])], { encoding: 'utf8' }));
  } catch (e) {
    process.stdout.write(e.stdout || '');
    fails++;
  }
}
process.exit(fails ? 1 : 0);
