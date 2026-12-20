// =============================================================
//  WET-ROAD MIRROR — a planar reflection of the city (Medium and up)
// =============================================================
//  A second camera sits mirrored under the road (y → -y) looking up
//  and draws the scene into a small HDR texture. The world shader
//  then reads it at each wet spot's projected position, wobbles it
//  with rain ripples and blurs it a little (mip bias), so neon,
//  lamps and your own car shine in the puddles.
//  While it renders: the mirror itself is off (no feedback) and
//  everything below the road is cut away (uClip).
// =============================================================

import { PerspectiveCamera, WebGLRenderTarget, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Vector3 } from 'three';

export function createReflection(renderer, U) {
  const rt = new WebGLRenderTarget(16, 16, { type: HalfFloatType, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: true });
  const cam = new PerspectiveCamera();
  cam.matrixAutoUpdate = true;
  const rot = new Matrix4();
  const look = new Vector3();
  const bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  let scale = 0.5;
  let on = false;
  let onPass = null; // (true | false, mirror camera) → the world can draw less while mirrored
  const hidden = [];
  const sized = []; // point-size uniforms: points must shrink with the smaller mirror image

  function setSize(w, h) {
    rt.setSize(Math.max(16, Math.round(w * scale)), Math.max(16, Math.round(h * scale)));
  }
  function setOn(v, s = 0.5) {
    on = v;
    scale = s;
    U.uReflOn.value = 0;
    if (!on) rt.setSize(16, 16);
  }
  // things not worth drawing twice (rain, beams, particles)
  function skip(...objs) {
    hidden.push(...objs);
  }
  function unskip(...objs) {
    for (const o of objs) {
      const i = hidden.indexOf(o);
      if (i >= 0) hidden.splice(i, 1);
    }
  }
  function pointSize(...uniforms) {
    sized.push(...uniforms);
  }

  function render(scene, camera) {
    if (!on) {
      U.uReflOn.value = 0;
      return;
    }
    const size = renderer.getDrawingBufferSize(look);
    const w = Math.max(16, Math.round(size.x * scale));
    const h = Math.max(16, Math.round(size.y * scale));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    // mirror the camera across the road plane (y = 0)
    camera.updateMatrixWorld();
    rot.extractRotation(camera.matrixWorld);
    const p = camera.position;
    cam.position.set(p.x, -p.y, p.z);
    look.set(0, 0, -1).applyMatrix4(rot);
    cam.up.set(0, 1, 0).applyMatrix4(rot);
    cam.up.y = -cam.up.y;
    cam.lookAt(p.x + look.x, -(p.y + look.y), p.z + look.z);
    cam.near = camera.near;
    cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    U.uReflMat.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    onPass?.(true, cam);
    const vis = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    U.uReflOn.value = 0;
    U.uRefl.value = null; // never read the mirror while drawing INTO it (a GL feedback loop drops the draw)
    U.uClip.value = -0.03;
    U.uSkyK.value = 0.4;
    for (const u of sized) u.value *= scale;
    const prevRT = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevRT);
    U.uClip.value = -1e9;
    U.uSkyK.value = 1;
    for (const u of sized) u.value /= scale;
    hidden.forEach((o, i) => (o.visible = vis[i]));
    onPass?.(false, cam);
    U.uRefl.value = rt.texture;
    U.uReflOn.value = 1;
  }
  return { render, setOn, setSize, skip, unskip, pointSize, set onPass(f) { onPass = f; }, get on() { return on; }, rt };
}
