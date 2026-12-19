// =============================================================
//  WORLD LOOK — course boxes, flags, sky, cloud sea, sun
// =============================================================
//  All boxes go into ONE vertex-coloured mesh (flat shaded):
//    rock  – warm lilac stone, sunlit top
//    climb – orange-ish stone (the walls you climb / grab)
//    run   – cyan with glowing stripes (wall-run walls)
//    pad   – hot pink launch pads
//  The top 10 cm of every side face is lighter: that's the edge
//  you can grab, so it pops out.
//
//  Levels: createWorld(scene) makes the shared bits (sky, cloud sea,
//  far peaks, sun); setCourse(course) builds a level's own bits
//  (course mesh, flags, and for a tower level the round wall with
//  its wall-run panels and height rings) and throws the old ones away.
// =============================================================

import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  MeshBasicMaterial,
  Color,
  Group,
  SphereGeometry,
  ShaderMaterial,
  BackSide,
  PlaneGeometry,
  CylinderGeometry,
  DirectionalLight,
  HemisphereLight,
  DoubleSide,
  AdditiveBlending,
  RingGeometry,
  CanvasTexture,
  SRGBColorSpace,
  RepeatWrapping,
} from 'three';

const KIND_COLOR = {
  rock: ['#c9b3c8', '#7d6585'], // top, side
  climb: ['#f2b98a', '#c46f5c'],
  run: ['#9ff3ff', '#2aa6c4'],
  pad: ['#ff9ad0', '#f5576c'],
};

export function createWorld(scene) {
  let course = null;
  let group = null;
  let flags = [];

  function buildLevel() {
    group = new Group();
    scene.add(group);

    // ---------- the course mesh ----------
    const pos = [];
    const nor = [];
    const col = [];
    const glowPos = [];
    const c = new Color();
    const quad = (a, b, cc, d, n, ca, cb = ca, cc2 = cb, cd = ca) => {
      // a b c d counter-clockwise seen from the normal side
      for (const [v, cv] of [
        [a, ca],
        [b, cb],
        [cc, cc2],
        [a, ca],
        [cc, cc2],
        [d, cd],
      ]) {
        pos.push(v[0], v[1], v[2]);
        nor.push(n[0], n[1], n[2]);
        col.push(cv.r, cv.g, cv.b);
      }
    };
    let seed = 1;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const b of course.boxes) {
      const [topHex, sideHex] = KIND_COLOR[b.kind] || KIND_COLOR.rock;
      const j = 0.92 + rnd() * 0.12;
      const top = new Color(topHex).multiplyScalar(j);
      const side = new Color(sideHex).multiplyScalar(j);
      const sideLow = side.clone().multiplyScalar(0.55);
      const edge = top.clone().lerp(new Color('#ffffff'), 0.25);
      const { x0, y0, z0, x1, y1, z1 } = b;
      // top
      quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], top);
      // bottom
      quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], side.clone().multiplyScalar(0.6));
      // sides: lower part (gradient) + a light edge strip at the top
      const e = Math.min(0.1, (y1 - y0) / 3);
      const ye = y1 - e;
      const sides = [
        [
          [x0, z1],
          [x1, z1],
          [0, 0, 1],
        ],
        [
          [x1, z0],
          [x0, z0],
          [0, 0, -1],
        ],
        [
          [x1, z1],
          [x1, z0],
          [1, 0, 0],
        ],
        [
          [x0, z0],
          [x0, z1],
          [-1, 0, 0],
        ],
      ];
      for (const [[ax, az], [bx, bz], n] of sides) {
        quad([ax, y0, az], [bx, y0, bz], [bx, ye, bz], [ax, ye, az], n, sideLow, sideLow, side, side);
        quad([ax, ye, az], [bx, ye, bz], [bx, y1, bz], [ax, y1, az], n, edge);
      }
      if (b.kind === 'run') {
        // glowing stripes along the long faces
        const long = b.x1 - b.x0 > b.z1 - b.z0 ? 'x' : 'z';
        for (const yy of [0.9, 1.9, 2.9]) {
          const y = b.y1 - 4 + yy;
          if (y < b.y0 + 0.2 || y > b.y1 - 0.2) continue;
          glowPos.push({ b, long, y });
        }
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // ---------- glow stripes on run walls ----------
    {
      const sp = [];
      for (const { b, long, y } of glowPos) {
        const h = 0.12;
        const o = 0.012;
        if (long === 'x') {
          for (const z of [b.z0 - o, b.z1 + o]) sp.push([b.x0 + 0.1, y, z, b.x1 - 0.1, y + h, z, 'z']);
        } else {
          for (const x of [b.x0 - o, b.x1 + o]) sp.push([x, y, b.z0 + 0.1, x, y + h, b.z1 - 0.1, 'x']);
        }
      }
      const p = [];
      for (const [ax, ay, az, bx, by, bz, ax2] of sp) {
        const v =
          ax2 === 'z'
            ? [
                [ax, ay, az],
                [bx, ay, az],
                [bx, by, az],
                [ax, by, az],
              ]
            : [
                [ax, ay, az],
                [ax, ay, bz],
                [ax, by, bz],
                [ax, by, az],
              ];
        for (const i of [0, 1, 2, 0, 2, 3]) p.push(...v[i]);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(p, 3));
      group.add(new Mesh(g, new MeshBasicMaterial({ color: '#c8fbff', side: DoubleSide })));
    }

    // ---------- flags (checkpoints) ----------
    flags = course.checkpoints.map((cp, i) => {
      const f = new Group();
      const pole = new Mesh(new CylinderGeometry(0.04, 0.05, 2.6, 6), new MeshLambertMaterial({ color: '#f4eefc' }));
      pole.position.y = 1.3;
      pole.castShadow = true;
      f.add(pole);
      const clothMat = new MeshLambertMaterial({ color: cp.finish ? '#ffd166' : '#ffffff', side: DoubleSide });
      const cloth = new Mesh(new PlaneGeometry(cp.finish ? 1.6 : 1.1, cp.finish ? 1.0 : 0.7, 6, 1), clothMat);
      cloth.geometry.translate(cp.finish ? 0.8 : 0.55, 0, 0);
      cloth.position.y = cp.finish ? 2.1 : 2.2;
      f.add(cloth);
      const ring = new Mesh(
        new RingGeometry(1.5, 1.75, 40),
        new MeshBasicMaterial({ color: '#f093fb', transparent: true, opacity: 0.5, side: DoubleSide, blending: AdditiveBlending, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      f.add(ring);
      // stand the flag at the side of the path
      const sx = Math.cos(cp.yaw) * 1.15;
      const sz = -Math.sin(cp.yaw) * 1.15;
      pole.position.x = cloth.position.x = sx;
      pole.position.z = cloth.position.z = sz;
      f.position.set(cp.x, cp.y, cp.z);
      if (i === 0) {
        pole.visible = cloth.visible = false;
      }
      group.add(f);
      return { f, cloth, clothMat, ring, base: cloth.geometry.attributes.position.array.slice() };
    });
    if (course.cyl) buildTower(group, course);
  }

  function setFlags(reached, next) {
    flags.forEach((fl, i) => {
      const cp = course.checkpoints[i];
      fl.clothMat.color.set(cp.finish ? '#ffd166' : i <= reached ? '#f093fb' : '#ffffff');
      fl.ring.visible = i === next;
    });
  }

  // ---------- sky ----------
  const sky = new Mesh(
    new SphereGeometry(900, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uSun: { value: [0.55, 0.22, -0.8] } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 uSun;
        void main(){
          float h = vDir.y;
          vec3 top = vec3(0.16, 0.10, 0.34);
          vec3 mid = vec3(0.62, 0.36, 0.72);
          vec3 hor = vec3(1.0, 0.62, 0.58);
          vec3 low = vec3(0.55, 0.38, 0.62);
          vec3 c = h > 0.0 ? mix(hor, mix(mid, top, smoothstep(0.25, 0.9, h)), smoothstep(0.0, 0.25, h)) : mix(hor, low, smoothstep(0.0, 0.25, -h));
          float s = max(dot(normalize(vDir), normalize(uSun)), 0.0);
          c += vec3(1.0, 0.8, 0.55) * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.35);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // ---------- sea of clouds far below ----------
  let cloudY = -22;
  const clouds = new Mesh(
    new PlaneGeometry(2400, 2400, 1, 1),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCam: { value: [0, 0, 0] } },
      vertexShader: `varying vec2 vP; varying float vD; uniform vec3 uCam; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xz; vD = length(w.xz - uCam.xz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        varying vec2 vP; varying float vD; uniform float uTime;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 p = vP * 0.018 + vec2(uTime * 0.01, 0.0);
          float v = n(p) * 0.5 + n(p * 2.1) * 0.3 + n(p * 4.3) * 0.2;
          vec3 c = mix(vec3(0.62, 0.42, 0.70), vec3(1.0, 0.82, 0.86), smoothstep(0.3, 0.8, v));
          float fade = 1.0 - smoothstep(250.0, 900.0, vD);
          c = mix(vec3(1.0, 0.62, 0.58), c, fade);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  clouds.rotation.x = -Math.PI / 2;
  clouds.position.y = cloudY;
  scene.add(clouds);

  // ---------- a few far-off peaks for scale ----------
  const peaks = new Group();
  scene.add(peaks);
  {
    const mat = new MeshLambertMaterial({ color: '#8a6aa0', flatShading: true });
    let s2 = 7;
    const r2 = () => (s2 = (s2 * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + r2() * 0.3;
      const d = 260 + r2() * 220;
      const h = 60 + r2() * 140;
      const m = new Mesh(new CylinderGeometry(0, 40 + r2() * 50, h, 5 + Math.floor(r2() * 3)), mat);
      m.position.set(Math.sin(a) * d, cloudY + h / 2 - 15, Math.cos(a) * d);
      m.rotation.y = r2() * 6;
      peaks.add(m);
    }
  }

  // ---------- light ----------
  const hemi = new HemisphereLight('#ffd9ec', '#5b3f78', 1.35);
  scene.add(hemi);
  const sun = new DirectionalLight('#ffe1c2', 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const S = 26;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 140 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);
  const sunDir = [0.55, 0.75, -0.45];

  function update(dt, t, focus, camPos) {
    // flags flutter
    for (const fl of flags) {
      const a = fl.cloth.geometry.attributes.position;
      const arr = a.array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = fl.base[i];
        arr[i + 2] = fl.base[i + 2] + Math.sin(t * 6 + x * 4) * 0.08 * x;
      }
      a.needsUpdate = true;
      fl.ring.rotation.z = t * 0.6;
      fl.ring.material.opacity = 0.35 + Math.sin(t * 4) * 0.15;
    }
    clouds.material.uniforms.uTime.value = t;
    clouds.material.uniforms.uCam.value = [camPos.x, camPos.y, camPos.z];
    sky.position.copy(camPos);
    // the shadow box follows the runner
    sun.position.set(focus.x + sunDir[0] * 60, focus.y + sunDir[1] * 60, focus.z + sunDir[2] * 60);
    sun.target.position.set(focus.x, focus.y, focus.z);
  }

  function setCourse(c) {
    if (group) {
      scene.remove(group);
      group.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) for (const m of [].concat(o.material)) (m.map?.dispose(), m.dispose());
      });
    }
    course = c;
    buildLevel();
    cloudY = c.killY + 6;
    clouds.position.y = cloudY;
    peaks.position.y = cloudY + 22;
    // inside a tower most things are in the shade: more sky light
    hemi.intensity = c.cyl ? 1.9 : 1.35;
  }

  return {
    setCourse,
    update,
    setFlags,
    get group() {
      return group;
    },
  };
}

// soft stone bricks (white-ish, tinted by the wall's vertex colours)
function brickTexture(r, H) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#8f8196';
  g.fillRect(0, 0, 256, 256);
  let sd = 3;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let row = 0; row < 4; row++) {
    for (let k = -1; k < 2; k++) {
      const x = k * 128 + (row % 2) * 64;
      const v = 222 + Math.floor(rnd() * 26);
      g.fillStyle = `rgb(${v}, ${v - 6}, ${v})`;
      g.fillRect(x + 3, row * 64 + 3, 122, 58);
      // a lighter top edge on each brick
      g.fillStyle = 'rgba(255, 255, 255, 0.25)';
      g.fillRect(x + 3, row * 64 + 3, 122, 6);
    }
  }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  // bricks ~2.4 m wide, 0.8 m tall
  t.repeat.set(Math.round((2 * Math.PI * r) / 4.8), H / 3.2);
  t.anisotropy = 4;
  return t;
}

// ---------- a tower level's round wall ----------
// The wall is seen from INSIDE (BackSide). three.js cylinders put a
// vertex at (r·sin θ, r·cos θ), the course uses (cos a, sin a), so a
// course angle a is θ = π/2 − a.
function buildTower(group, course) {
  const { x, z, r, y0, y1 } = course.cyl;
  const H = y1 - y0;
  // stone wall: soft bands every 10 m, a bit of colour noise per block
  const seg = 72;
  const rows = Math.ceil(H / 2);
  const wall = new CylinderGeometry(r, r, H, seg, rows, true);
  const cols = [];
  const pa = wall.attributes.position;
  const c = new Color();
  const band = [new Color('#d9c3df'), new Color('#c4a9cf')];
  for (let i = 0; i < pa.count; i++) {
    const y = pa.getY(i) + H / 2 + y0;
    const th = Math.atan2(pa.getX(i), pa.getZ(i));
    c.copy(band[Math.floor(Math.max(0, y) / 10) % 2]);
    // brick-ish jitter (same for a whole 2 m × ~1.7 m block)
    const k = Math.sin(Math.floor(y / 2) * 12.9898 + Math.floor((th + 4) * 3.7) * 78.233) * 43758.5453;
    c.multiplyScalar(0.92 + (k - Math.floor(k)) * 0.14);
    // a little darker toward the bottom, brighter up near the open top
    c.multiplyScalar(0.8 + 0.3 * Math.min(1, Math.max(0, y) / 200));
    cols.push(c.r, c.g, c.b);
  }
  wall.setAttribute('color', new Float32BufferAttribute(cols, 3));
  const wallMesh = new Mesh(wall, new MeshLambertMaterial({ vertexColors: true, side: BackSide, map: brickTexture(r, H) }));
  wallMesh.position.set(x, y0 + H / 2, z);
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  // glowing height rings every 25 m (all one mesh)
  {
    const p = [];
    const n = 96;
    for (let yy = 25; yy < y1 - 2; yy += 25) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        const rr = r - 0.02;
        const v = [
          [x + Math.cos(a0) * rr, yy, z + Math.sin(a0) * rr],
          [x + Math.cos(a1) * rr, yy, z + Math.sin(a1) * rr],
          [x + Math.cos(a1) * rr, yy + 0.18, z + Math.sin(a1) * rr],
          [x + Math.cos(a0) * rr, yy + 0.18, z + Math.sin(a0) * rr],
        ];
        for (const k of [0, 1, 2, 0, 2, 3]) p.push(...v[k]);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    group.add(new Mesh(g, new MeshBasicMaterial({ color: '#ffd9f2', side: DoubleSide, fog: false })));
  }

  // height labels on the wall ("25 m", "50 m"…), a few round each ring
  {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 64 * 8;
    const g2 = cv.getContext('2d');
    g2.font = '900 46px Outfit, system-ui, sans-serif';
    g2.textAlign = 'center';
    g2.textBaseline = 'middle';
    const levels = [];
    for (let yy = 25; yy < y1 - 2; yy += 25) levels.push(yy);
    levels.slice(0, 8).forEach((yy, i) => {
      g2.fillStyle = 'rgba(255, 230, 246, 0.95)';
      g2.fillText(`${yy} m`, 256, 32 + i * 64);
    });
    const tex = new CanvasTexture(cv);
    tex.colorSpace = SRGBColorSpace;
    const p = [];
    const uv = [];
    const w = 7;
    const h = w / 8;
    levels.slice(0, 8).forEach((yy, i) => {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + i * 0.7;
        const rr = r - 0.04;
        const tx = -Math.sin(a);
        const tz = Math.cos(a);
        // label quad, readable from the middle (left→right as you face the wall)
        const cx = x + Math.cos(a) * rr;
        const cz = z + Math.sin(a) * rr;
        const y = yy + 0.3;
        const v = [
          [cx - tx * w * 0.5, y, cz - tz * w * 0.5],
          [cx + tx * w * 0.5, y, cz + tz * w * 0.5],
          [cx + tx * w * 0.5, y + h, cz + tz * w * 0.5],
          [cx - tx * w * 0.5, y + h, cz - tz * w * 0.5],
        ];
        const v0 = 1 - (i + 1) / 8;
        const v1 = 1 - i / 8;
        const t = [
          [0, v0],
          [1, v0],
          [1, v1],
          [0, v1],
        ];
        for (const q of [0, 1, 2, 0, 2, 3]) {
          p.push(...v[q]);
          uv.push(...t[q]);
        }
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    group.add(new Mesh(g, new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: DoubleSide })));
  }

  // wall-run panels: cyan strips on the wall with bright stripes
  {
    const panelGeo = [];
    const stripeGeo = [];
    const arc = (out, a0, a1, ya, yb, rr) => {
      const n = Math.max(2, Math.ceil(((a1 - a0) * rr) / 0.6));
      for (let i = 0; i < n; i++) {
        const t0 = a0 + ((a1 - a0) * i) / n;
        const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
        const v = [
          [x + Math.cos(t0) * rr, ya, z + Math.sin(t0) * rr],
          [x + Math.cos(t1) * rr, ya, z + Math.sin(t1) * rr],
          [x + Math.cos(t1) * rr, yb, z + Math.sin(t1) * rr],
          [x + Math.cos(t0) * rr, yb, z + Math.sin(t0) * rr],
        ];
        for (const k of [0, 1, 2, 0, 2, 3]) out.push(...v[k]);
      }
    };
    for (const pn of course.panels || []) {
      arc(panelGeo, pn.th0, pn.th1, pn.y0, pn.y1, r - 0.03);
      for (const yy of [0.9, 1.9, 2.9]) if (pn.y0 + yy + 0.12 < pn.y1) arc(stripeGeo, pn.th0 + 0.01, pn.th1 - 0.01, pn.y0 + yy, pn.y0 + yy + 0.12, r - 0.05);
    }
    if (panelGeo.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(panelGeo, 3));
      g.computeVertexNormals();
      const m = new Mesh(g, new MeshLambertMaterial({ color: '#2aa6c4', emissive: '#0b4a5c', side: DoubleSide }));
      m.receiveShadow = true;
      group.add(m);
      const g2 = new BufferGeometry();
      g2.setAttribute('position', new Float32BufferAttribute(stripeGeo, 3));
      group.add(new Mesh(g2, new MeshBasicMaterial({ color: '#c8fbff', side: DoubleSide })));
    }
  }
}
