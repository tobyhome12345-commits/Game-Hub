// =============================================================
//  CAR MODEL — a low neon coupe, built from code
// =============================================================
//  Faces +z (so rotation.y = the physics heading h). Front wheels
//  steer, all wheels spin, the body rolls / pitches with the weight
//  shift, the tail lights flare when braking and the underglow pulses.
// =============================================================

import {
  Group, Mesh, Shape, ExtrudeGeometry, CylinderGeometry, BoxGeometry, PlaneGeometry, MeshStandardMaterial,
  MeshBasicMaterial, CanvasTexture, AdditiveBlending, Color, SRGBColorSpace,
} from 'three';
import { TUNING } from '../core/car.js';

const T = TUNING;

function glowTexture(inner = 'rgba(255,255,255,1)') {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// a side profile (z forward, y up) extruded across the car
function extrudeProfile(pts, width, bevel) {
  const s = new Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); // shape x → car z, extrusion → car -x
  g.translate((width - bevel * 2) / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

export function createCarView(env, opts = {}) {
  const paint = new Color(opts.paint || '#ff2d8a');
  const accent = new Color(opts.accent || '#22e5ff');
  const root = new Group(); // placed at the car's position + heading
  const body = new Group(); // rolls / pitches
  root.add(body);

  const paintMat = new MeshStandardMaterial({ color: paint, metalness: 0.6, roughness: 0.28, envMap: env, envMapIntensity: 1.3 });
  const glassMat = new MeshStandardMaterial({ color: '#0b0d18', metalness: 0.9, roughness: 0.12, envMap: env, envMapIntensity: 0.75 });
  const darkMat = new MeshStandardMaterial({ color: '#15151f', metalness: 0.3, roughness: 0.6, envMap: env, envMapIntensity: 0.6 });
  const tyreMat = new MeshStandardMaterial({ color: '#0c0c10', metalness: 0, roughness: 0.9 });
  const rimMat = new MeshStandardMaterial({ color: '#c9cde0', metalness: 1, roughness: 0.25, envMap: env });

  // ---- body shell ----
  const shell = extrudeProfile(
    [
      [-2.22, 0.26],
      [2.12, 0.26],
      [2.22, 0.42],
      [2.16, 0.6],
      [1.15, 0.76],
      [0.42, 0.84],
      [-1.55, 0.9],
      [-2.18, 0.86],
      [-2.26, 0.55],
    ],
    T.halfW * 2 - 0.04,
    0.07,
  );
  const shellMesh = new Mesh(shell, paintMat);
  body.add(shellMesh);
  // cabin (glass)
  const cabin = extrudeProfile(
    [
      [0.5, 0.82],
      [-0.12, 1.26],
      [-1.0, 1.3],
      [-1.62, 0.9],
    ],
    1.42,
    0.08,
  );
  body.add(new Mesh(cabin, glassMat));
  // roof stripe + spoiler
  const spoiler = new Mesh(new BoxGeometry(1.7, 0.05, 0.32), darkMat);
  spoiler.position.set(0, 1.08, -2.0);
  body.add(spoiler);
  for (const sx of [-0.62, 0.62]) {
    const leg = new Mesh(new BoxGeometry(0.06, 0.2, 0.18), darkMat);
    leg.position.set(sx, 0.97, -1.95);
    body.add(leg);
  }
  // dark sills + splitter
  const sill = new Mesh(new BoxGeometry(T.halfW * 2 + 0.02, 0.1, 4.2), darkMat);
  sill.position.set(0, 0.25, 0);
  body.add(sill);

  // ---- lights (unlit, bright: bloom makes them glow) ----
  const head = new MeshBasicMaterial({ color: new Color('#eaf6ff').multiplyScalar(2.2) });
  for (const sx of [-0.62, 0.62]) {
    const l = new Mesh(new BoxGeometry(0.42, 0.07, 0.04), head);
    l.position.set(sx, 0.6, 2.17);
    l.rotation.x = -0.15;
    body.add(l);
  }
  const tailMat = new MeshBasicMaterial({ color: new Color('#ff2246') });
  const tail = new Mesh(new BoxGeometry(1.6, 0.07, 0.04), tailMat);
  tail.position.set(0, 0.74, -2.25);
  body.add(tail);
  // side neon stripes
  const stripeMat = new MeshBasicMaterial({ color: accent.clone().multiplyScalar(1.6) });
  for (const sx of [-1, 1]) {
    const st = new Mesh(new BoxGeometry(0.02, 0.04, 3.2), stripeMat);
    st.position.set(sx * (T.halfW + 0.005), 0.46, 0.05);
    body.add(st);
  }

  // ---- wheels ----
  const wheels = [];
  const tyre = new CylinderGeometry(T.wheelR, T.wheelR, 0.26, 20);
  tyre.rotateZ(Math.PI / 2);
  const rim = new CylinderGeometry(T.wheelR * 0.66, T.wheelR * 0.66, 0.27, 10);
  rim.rotateZ(Math.PI / 2);
  const spoke = new BoxGeometry(0.275, 0.05, T.wheelR * 1.25);
  const rimGlow = new MeshBasicMaterial({ color: accent.clone().multiplyScalar(1.3) });
  for (const [z, front] of [[T.a, true], [-T.b, false]]) {
    for (const sx of [-1, 1]) {
      const pivot = new Group(); // steers
      pivot.position.set(sx * (T.halfW - 0.16), T.wheelR, z);
      const spin = new Group(); // rolls
      spin.add(new Mesh(tyre, tyreMat));
      spin.add(new Mesh(rim, rimMat));
      for (let k = 0; k < 3; k++) {
        const sp = new Mesh(spoke, k === 0 ? rimGlow : darkMat);
        sp.rotation.x = (k / 3) * Math.PI;
        spin.add(sp);
      }
      pivot.add(spin);
      root.add(pivot);
      wheels.push({ pivot, spin, front });
    }
  }

  // ---- underglow + headlight pool on the ground ----
  const under = new Mesh(
    new PlaneGeometry(5.2, 3.2),
    new MeshBasicMaterial({ map: glowTexture(), color: accent.clone().multiplyScalar(0.9), transparent: true, blending: AdditiveBlending, depthWrite: false }),
  );
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.03;
  root.add(under);
  const beam = new Mesh(
    new PlaneGeometry(7, 16),
    new MeshBasicMaterial({ map: glowTexture(), color: new Color('#cfe6ff').multiplyScalar(0.32), transparent: true, blending: AdditiveBlending, depthWrite: false }),
  );
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0.035, 9.5);
  root.add(beam);

  let pulse = 0;
  // c = car state (physics), pose = { x, z, h } drawn position, dt = frame time
  function update(c, pose, dt) {
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.h;
    // body roll / pitch from the (filtered) accelerations
    const pitch = Math.max(-0.06, Math.min(0.06, -c.ax * 0.006));
    const roll = Math.max(-0.07, Math.min(0.07, -c.ay * 0.0065));
    body.rotation.set(pitch, 0, roll);
    body.position.y = Math.min(0.03, Math.abs(c.ay) * 0.002);
    for (const w of wheels) {
      w.pivot.rotation.y = w.front ? c.steer : 0;
      w.spin.rotation.x = w.front ? c.wheelF : c.wheelR;
    }
    const braking = c.brake > 0.1 || c.hb || c.rev;
    tailMat.color.set(c.rev ? '#ffffff' : '#ff2246').multiplyScalar(braking ? 3.2 : 1.1);
    pulse += dt;
    under.material.opacity = 0.75 + Math.sin(pulse * 3) * 0.12 + Math.min(0.3, c.speed * 0.006);
  }

  return { root, update, paintMat, setPaint: (hex) => paintMat.color.set(hex) };
}
