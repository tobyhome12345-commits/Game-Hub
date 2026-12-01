// =============================================================
//  WORLD — sky, lights, trees, rocks, gates and jump flags
// =============================================================
//  Trees, rocks and flags use "instancing": thousands of copies
//  drawn in ONE go, which keeps the game light on your computer.
// =============================================================

import {
  Scene,
  Fog,
  Color,
  Group,
  Mesh,
  InstancedMesh,
  Object3D,
  HemisphereLight,
  DirectionalLight,
  SphereGeometry,
  CylinderGeometry,
  ConeGeometry,
  DodecahedronGeometry,
  PlaneGeometry,
  BoxGeometry,
  BufferAttribute,
  MeshBasicMaterial,
  MeshLambertMaterial,
  CanvasTexture,
  BackSide,
  DoubleSide,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, fbm2, lerp } from './rng.js';
import { HALF_WIDTH } from './trail.js';
import { buildTerrain } from './terrain.js';

export const SKY_HORIZON = new Color('#cfe4f2');
const SKY_TOP = new Color('#4f95d9');
const BUCKET = 8; // collision buckets every 8 m down the trail

export function buildWorld(trail) {
  const scene = new Scene();
  scene.fog = new Fog(SKY_HORIZON, 70, 300);
  scene.background = SKY_HORIZON;

  // ---------- lights ----------
  scene.add(new HemisphereLight('#d6ecff', '#5d7a3a', 1.45));
  const sun = new DirectionalLight('#fff1d6', 1.9);
  sun.position.set(-0.45, 1, 0.35);
  scene.add(sun);

  // ---------- sky dome + far mountains (follow the camera) ----------
  const skyGroup = new Group();
  skyGroup.add(makeSkyDome());
  skyGroup.add(makeMountains(trail.seed));
  scene.add(skyGroup);

  // ---------- ground ----------
  const terrain = buildTerrain(trail);
  for (const m of terrain.meshes) scene.add(m);

  // ---------- trees + rocks ----------
  const rand = mulberry32(trail.seed ^ 0x9e3779b9);
  const buckets = new Map();
  const addCollider = (x, z, r, type) => {
    const b = Math.floor(-z / BUCKET);
    if (!buckets.has(b)) buckets.set(b, []);
    buckets.get(b).push({ x, z, r, type });
  };

  const trees = [];
  for (let s = trail.sMin + 5; s < trail.sMax - 5; s += 3) {
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 3; k++) {
        const ad = lerp(HALF_WIDTH + 3, 68, Math.pow(rand(), 0.8));
        const ss = s + rand() * 3;
        const x = trail.centerX(ss) + side * ad;
        const z = -ss;
        const forest = fbm2(x / 70, z / 70, trail.seed % 977, 2); // clearings & thick woods
        let chance = ad < 12 ? 0.12 : ad < 30 ? 0.45 : 0.6;
        chance *= forest > -0.15 ? 1 : 0.15;
        if (rand() > chance) continue;
        const scale = lerp(0.75, 1.45, rand());
        trees.push({ x, z, y: trail.heightAt(x, z) - 0.15, scale, tint: rand(), rot: rand() * 6.3 });
        addCollider(x, z, 0.32 * scale, 'tree');
      }
    }
  }
  // trees are grouped in 250 m chunks so the ones behind you aren't drawn
  const treeChunks = new Map();
  for (const t of trees) {
    const k = Math.floor(-t.z / 250);
    if (!treeChunks.has(k)) treeChunks.set(k, []);
    treeChunks.get(k).push(t);
  }
  const treeGeo = makeTreeGeometry();
  for (const list of treeChunks.values()) scene.add(...makeTrees(list, treeGeo));

  const rocks = [];
  for (let s = trail.sMin + 5; s < trail.sMax - 5; s += 4) {
    if (rand() < 0.55) {
      const side = rand() < 0.5 ? -1 : 1;
      // some rocks right next to the trail (watch out!), most out in the grass
      const ad = rand() < 0.35 ? lerp(HALF_WIDTH + 1.6, HALF_WIDTH + 6, rand()) : lerp(HALF_WIDTH + 6, 60, rand());
      const x = trail.centerX(s) + side * ad;
      const z = -s;
      const size = lerp(0.35, 1.3, Math.pow(rand(), 1.7));
      rocks.push({ x, z, y: trail.heightAt(x, z) - size * 0.25, size, rot: rand() * 6.3, squash: lerp(0.55, 0.9, rand()) });
      if (size > 0.5) addCollider(x, z, size * 0.85, 'rock');
    }
  }
  scene.add(makeRocks(rocks));

  // ---------- gates ----------
  scene.add(makeGate(trail, 10, 'BIKE RUSH', '#ff5e3a', '#ffb02e'));
  trail.checkpoints.forEach((s, i) =>
    scene.add(makeGate(trail, s, `CHECKPOINT ${i + 1}`, '#1f8fff', '#00c2ff')),
  );
  scene.add(makeGate(trail, trail.finish, 'FINISH', null, null, true));

  // ---------- little flags on jump lips ----------
  scene.add(...makeLipFlags(trail));

  // Things near position (x, z) you can crash into
  function collidersNear(z) {
    const b = Math.floor(-z / BUCKET);
    return [buckets.get(b - 1), buckets.get(b), buckets.get(b + 1)];
  }

  return {
    scene,
    skyGroup,
    collidersNear,
    stats: { trees: trees.length, rocks: rocks.length, terrainVerts: terrain.vertexCount },
  };
}

// ---------------------------------------------------------------
function makeSkyDome() {
  // Radius is small enough to stay inside the camera's view distance.
  // It's drawn first and never hides anything, so its size doesn't matter.
  const geo = new SphereGeometry(300, 24, 12);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / 300);
    c.copy(SKY_HORIZON).lerp(SKY_TOP, Math.pow(t, 0.6));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  const mat = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false });
  const dome = new Mesh(geo, mat);
  dome.renderOrder = -3;
  return dome;
}

function makeMountains(seed) {
  // 2 layers x 16 peaks, drawn as 2 instanced meshes (2 draw calls)
  const rand = mulberry32(seed ^ 0x51ed);
  const group = new Group();
  const geo = new ConeGeometry(1, 1, 6, 1);
  geo.translate(0, 0.5, 0);
  const o = new Object3D();
  for (let layer = 0; layer < 2; layer++) {
    const count = 16;
    const mesh = new InstancedMesh(
      geo,
      new MeshBasicMaterial({ color: layer === 0 ? '#9fb6cf' : '#b7c9dc', fog: false, depthWrite: false }),
      count,
    );
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand() * 0.3 + layer * 0.2;
      const dist = layer === 0 ? 240 : 285;
      // tall cones with their base far below, so they never look like they float
      const h = 160 + lerp(35, 85, rand()) * (layer === 0 ? 1 : 1.3);
      o.scale.set(lerp(105, 160, rand()), h, lerp(105, 160, rand()));
      o.position.set(Math.cos(a) * dist, -185, Math.sin(a) * dist);
      o.rotation.set(0, rand() * 6.3, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    mesh.frustumCulled = false;
    mesh.renderOrder = -1 - layer;
    group.add(mesh);
  }
  return group;
}

function makeTreeGeometry() {
  const trunk = new CylinderGeometry(0.16, 0.24, 2.2, 6);
  trunk.translate(0, 1.1, 0);
  const a = new ConeGeometry(1.7, 3.6, 7);
  a.translate(0, 3.4, 0);
  const b = new ConeGeometry(1.25, 2.8, 7);
  b.translate(0, 5.0, 0);
  const c = new ConeGeometry(0.75, 1.9, 7);
  c.translate(0, 6.3, 0);
  return {
    trunk,
    leaves: mergeGeometries([a, b, c]),
    trunkMat: new MeshLambertMaterial({ color: '#6b4a2e', flatShading: true }),
    leafMat: new MeshLambertMaterial({ color: '#ffffff', flatShading: true }),
  };
}

function makeTrees(list, g) {
  const trunks = new InstancedMesh(g.trunk, g.trunkMat, list.length);
  const leaves = new InstancedMesh(g.leaves, g.leafMat, list.length);
  const o = new Object3D();
  const col = new Color();
  const dark = new Color('#2f6b35');
  const light = new Color('#5e9c45');
  list.forEach((t, i) => {
    o.position.set(t.x, t.y, t.z);
    o.rotation.set(0, t.rot, 0);
    o.scale.setScalar(t.scale);
    o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    leaves.setMatrixAt(i, o.matrix);
    leaves.setColorAt(i, col.copy(dark).lerp(light, t.tint));
  });
  trunks.computeBoundingSphere();
  leaves.computeBoundingSphere();
  return [trunks, leaves];
}

function makeRocks(list) {
  const geo = new DodecahedronGeometry(1, 0);
  const mesh = new InstancedMesh(geo, new MeshLambertMaterial({ color: '#ffffff', flatShading: true }), list.length);
  const o = new Object3D();
  const col = new Color();
  list.forEach((r, i) => {
    o.position.set(r.x, r.y, r.z);
    o.rotation.set(r.rot * 0.3, r.rot, r.rot * 0.2);
    o.scale.set(r.size, r.size * r.squash, r.size * 1.1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    const g = 0.5 + r.rot * 0.02;
    mesh.setColorAt(i, col.setRGB(g, g, g * 0.95));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

function bannerTexture(text, colorA, colorB, checkered) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (checkered) {
    const sq = 24;
    for (let y = 0; y < 96; y += sq)
      for (let x = 0; x < 512; x += sq) {
        ctx.fillStyle = (x / sq + y / sq) % 2 ? '#111' : '#fff';
        ctx.fillRect(x, y, sq, sq);
      }
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(96, 14, 320, 68);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, colorA);
    grad.addColorStop(1, colorB);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 96);
  }
  ctx.fillStyle = '#fff';
  ctx.font = '800 52px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGate(trail, s, text, colorA, colorB, checkered = false) {
  // Built around (0,0,0) then turned to sit square across the trail
  const group = new Group();
  const cx = trail.centerX(s);
  const z = -s;
  const yaw = trail.headingAt(s);
  const half = HALF_WIDTH + 1.8;
  const ground = (side) =>
    trail.heightAt(cx + side * half * Math.cos(yaw), z - side * half * Math.sin(yaw));
  const top = Math.max(ground(-1), ground(1)) + 4.2;
  const postMat = new MeshLambertMaterial({ color: checkered ? '#222' : '#f4f4f4' });
  for (const side of [-1, 1]) {
    const g = ground(side);
    const h = top - g + 0.3;
    const post = new Mesh(new CylinderGeometry(0.13, 0.16, h, 8), postMat);
    post.position.set(side * half, g + h / 2 - 0.2, 0);
    group.add(post);
  }
  const banner = new Mesh(
    new PlaneGeometry(half * 2, half * 2 * (96 / 512)),
    new MeshBasicMaterial({ map: bannerTexture(text, colorA, colorB, checkered), side: DoubleSide }),
  );
  banner.position.set(0, top - 0.35, 0);
  group.add(banner);
  group.position.set(cx, 0, z);
  group.rotation.y = yaw;
  return group;
}

function makeLipFlags(trail) {
  const n = trail.markers.length * 2;
  const poleGeo = new CylinderGeometry(0.04, 0.04, 1.6, 5);
  poleGeo.translate(0, 0.8, 0);
  const flagGeo = new BoxGeometry(0.02, 0.32, 0.5);
  flagGeo.translate(0, 1.42, -0.25);
  const poles = new InstancedMesh(poleGeo, new MeshLambertMaterial({ color: '#eeeeee' }), n);
  const flags = new InstancedMesh(flagGeo, new MeshLambertMaterial({ color: '#ff6a2b' }), n);
  const o = new Object3D();
  let i = 0;
  for (const m of trail.markers) {
    for (const side of [-1, 1]) {
      const x = trail.centerX(m.s) + side * (HALF_WIDTH + 0.9);
      const z = -m.s;
      o.position.set(x, trail.heightAt(x, z) - 0.05, z);
      o.rotation.set(0, trail.headingAt(m.s), 0);
      o.updateMatrix();
      poles.setMatrixAt(i, o.matrix);
      flags.setMatrixAt(i, o.matrix);
      i++;
    }
  }
  poles.computeBoundingSphere();
  flags.computeBoundingSphere();
  return [poles, flags];
}
