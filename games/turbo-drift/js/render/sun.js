// =============================================================
//  SUN — real shadows for the sunny day
// =============================================================
//  An orthographic "sun camera" looks down along the sun's direction
//  (SUN_DIR) at a square of the city around (and a bit ahead of) the
//  view, and draws how far away everything is into a depth texture.
//  The world shader then checks each pixel against it (uShadow, in
//  hardware, 3×3 soft taps): farther from the sun than what's stored
//  = in shadow. Buildings, lamps, trees, parked cars AND your car cast
//  shadows; the square is snapped to whole texels so edges don't crawl.
//  Only things on layer CASTERS are drawn (no sky, rain, sprites…).
//  carShade() is a cheap CPU check for "is the car in a building's
//  shadow?" (it dims the sun light on the car's paint).
// =============================================================

import {
  WebGLRenderTarget, DepthTexture, UnsignedIntType, LessEqualCompare, LinearFilter, NearestFilter, RedFormat, UnsignedByteType,
  OrthographicCamera, MeshBasicMaterial, DoubleSide, Matrix4, Vector3,
} from 'three';
import { SUN_DIR } from './worldMat.js';

export const CASTERS = 3; // the layer shadow casters are on

export function createSun(renderer, U) {
  const rt = new WebGLRenderTarget(16, 16, { depthBuffer: true, format: RedFormat, type: UnsignedByteType, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
  const depth = new DepthTexture(16, 16, UnsignedIntType);
  depth.compareFunction = LessEqualCompare;
  depth.minFilter = depth.magFilter = LinearFilter; // + compare = bilinear soft edges
  rt.depthTexture = depth;
  const cam = new OrthographicCamera(-100, 100, 100, -100, 1, 2600);
  cam.layers.set(CASTERS);
  const mat = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
  const bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const right = new Vector3();
  const up = new Vector3();
  const c = new Vector3();
  const fwd = new Vector3();
  let on = false;
  let size = 2048;
  let R = 160; // half the square's width (m)

  // n = texels across (0 = no shadows), r = half width (m)
  function setQuality(n, r) {
    size = n;
    R = r;
    if (n > 0 && on) rt.setSize(n, n);
    cam.left = cam.bottom = -R;
    cam.right = cam.top = R;
    cam.updateProjectionMatrix();
    U.uShadowP.value.set(on && n > 0 ? 1 : 0, 1 / Math.max(1, n), (2 * R) / Math.max(1, n), 0);
  }
  function setOn(v) {
    on = !!v;
    if (on && size > 0) rt.setSize(size, size);
    else rt.setSize(16, 16); // (frees the big map at night)
    setQuality(size, R);
    U.uShadow.value = on ? depth : null;
  }

  // draw the depth map for this frame: centred a little ahead of the camera
  function render(scene, view) {
    if (!on || size <= 0) return;
    view.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    c.copy(view.position).addScaledVector(fwd, R * 0.45);
    c.y = 0;
    // snap the centre to whole texels in the sun's view (no crawling edges)
    cam.position.copy(c).addScaledVector(SUN_DIR, 1200);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    right.setFromMatrixColumn(cam.matrixWorld, 0);
    up.setFromMatrixColumn(cam.matrixWorld, 1);
    const ts = (2 * R) / size;
    const a = c.dot(right);
    const b = c.dot(up);
    c.addScaledVector(right, Math.round(a / ts) * ts - a).addScaledVector(up, Math.round(b / ts) * ts - b);
    cam.position.copy(c).addScaledVector(SUN_DIR, 1200);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    U.uShadowMat.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    const prevRT = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    U.uShadow.value = null; // (never bound while it's being drawn: a GL feedback loop drops the draw)
    scene.overrideMaterial = mat;
    renderer.setRenderTarget(rt);
    renderer.clear(true, true, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevRT);
    scene.overrideMaterial = prevOverride;
    U.uShadow.value = depth;
  }

  // put objects (and everything inside them) on the casters layer
  function cast(...objs) {
    for (const o of objs) o.traverse((m) => m.layers.enable(CASTERS));
  }
  return { render, setOn, setQuality, cast, cam, get on() { return on; } };
}

// is the point (x, y, z) in the shadow of a building? 0 = full sun … 1 = shade.
// Walks toward the sun over the track's solid boxes (buildings know their height).
export function shadeAt(track, x, z, y = 1) {
  const hx = SUN_DIR.x;
  const hz = SUN_DIR.z;
  const hl = Math.hypot(hx, hz);
  const tan = SUN_DIR.y / hl; // height gained per metre walked toward the sun
  const dx = hx / hl;
  const dz = hz / hl;
  for (let t = 0.5; t < 320; t += 2) {
    const px = x + dx * t;
    const pz = z + dz * t;
    const py = y + t * tan;
    if (py > 300) break;
    for (const s of track.near(px, pz, 0.5)) {
      const h = s.h ?? s.height ?? 0;
      if (h <= py) continue;
      if (s.type === 'circle') {
        if ((px - s.x) ** 2 + (pz - s.z) ** 2 < s.r * s.r) return 1;
      } else {
        const ox = px - s.x;
        const oz = pz - s.z;
        if (Math.abs(ox * s.ux + oz * s.uz) < s.hx && Math.abs(ox * s.vx + oz * s.vz) < s.hz) return 1;
      }
    }
  }
  return 0;
}
