// =============================================================
//  GARAGE STUDIO — a neon showroom for the garage tab
// =============================================================
//  Its own little scene + camera, drawn by the game's renderer
//  INSTEAD of the city while the garage tab is open:
//  • the chosen vehicle (its own createCarView copy, so the game car
//    stays parked in the city) on a slowly turning glass turntable
//  • a dark room: gradient walls, neon tubes, a lit LED ring
//  • a glossy floor: the car is drawn mirrored first, then the
//    see-through floor + turntable over it (no extra render target)
//  • drag to spin (it keeps turning on its own after a moment),
//    scroll / pinch to zoom; front wheels turned like a showroom car
//  render(dt, rect): rect = where the car should sit on screen
//  ({ x, y, w, h } in CSS px; the desktop uses the space right of
//  the menu, phones a window at the top of the garage tab).
// =============================================================

import {
  Scene, Group, Mesh, PerspectiveCamera, CylinderGeometry, SphereGeometry, PlaneGeometry, TorusGeometry, BoxGeometry, CircleGeometry,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, HemisphereLight, DirectionalLight, PointLight, Color, BackSide,
} from 'three';
import { createCarView } from './car.js';

export function createGarage(renderer, env) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 200);

  // ---- the room ----
  const room = new Mesh(
    new SphereGeometry(40, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        void main(){
          float h = normalize(vP).y;
          vec3 low = vec3(.012, .01, .03), mid = vec3(.07, .035, .13), top = vec3(.02, .015, .05);
          vec3 c = h < .08 ? mix(low, mid, smoothstep(-.05, .08, h)) : mix(mid, top, smoothstep(.08, .55, h));
          // soft spotlight glow behind the car
          float a = atan(vP.x, vP.z);
          c += vec3(.16, .06, .26) * exp(-pow(h - .08, 2.) * 60.) * (.6 + .4 * cos(a * 2.));
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  scene.add(room);

  // neon tubes round the walls + two light bars overhead (they glow in the floor too)
  const decor = new Group();
  const tube = (hex, k) => new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(k) });
  const cyan = tube('#22e5ff', 2.2);
  const pink = tube('#ff3d9a', 2.2);
  const white = tube('#eef2ff', 1.6);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    const m = new Mesh(new CylinderGeometry(0.05, 0.05, 3.2, 8), i % 2 ? pink : cyan);
    m.position.set(Math.sin(a) * 15, 1.9, Math.cos(a) * 15);
    decor.add(m);
  }
  const ring = new Mesh(new TorusGeometry(15, 0.04, 6, 96), cyan);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.25;
  decor.add(ring);
  for (const x of [-1.6, 1.6]) {
    const bar = new Mesh(new BoxGeometry(0.16, 0.05, 7), white);
    bar.position.set(x, 6.2, 0);
    decor.add(bar);
  }
  scene.add(decor);

  // glossy see-through floor (the mirrored car shows through it)
  const floorMat = new MeshStandardMaterial({ color: '#06060b', metalness: 0.5, roughness: 0.28, envMap: env, envMapIntensity: 0.5, transparent: true, opacity: 0.86 });
  const floor = new Mesh(new CircleGeometry(40, 48), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // ---- the turntable (spins with the car) ----
  const spin = new Group();
  scene.add(spin);
  const deckMat = new MeshStandardMaterial({ color: '#0b0b14', metalness: 0.7, roughness: 0.22, envMap: env, envMapIntensity: 0.7, transparent: true, opacity: 0.8 });
  const ledMat = new MeshBasicMaterial({ color: new Color('#22e5ff').multiplyScalar(2) });
  let deck = null;
  let led = null;
  const DECK = 0.07; // the deck's top: the car stands on it

  // ---- lights ----
  scene.add(new HemisphereLight('#c9c6ff', '#140c26', 0.9));
  const key = new DirectionalLight('#ffffff', 2.4);
  key.position.set(3, 6, 4);
  scene.add(key);
  const rimA = new PointLight('#22e5ff', 0, 30, 2);
  const rimB = new PointLight('#ff3d9a', 0, 30, 2);
  scene.add(rimA, rimB);

  // ---- the car ----
  let view = null;
  let T = null;
  let size = 2.2;
  const state = { ax: 0, ay: 0, steer: 0.32, wheelF: 0, wheelR: 0, brake: 0, hb: false, rev: false, spool: 0, burn: 0, speed: 0 };
  const pose = { x: 0, z: 0, h: 0 };
  function setCar(id, carT, paint, glow, look) {
    view?.dispose();
    T = carT;
    view = createCarView(env, { car: id, T, paint });
    view.setGlow(glow);
    if (look) view.setLook(look);
    view.setLights(true);
    for (const b of view.beams) b.visible = false; // (no rain or haze in here)
    view.root.position.y = DECK;
    spin.add(view.root);
    size = Math.max(T.halfL, T.halfW * 2);
    // a turntable sized to the vehicle
    if (deck) {
      spin.remove(deck, led);
      deck.geometry.dispose();
      led.geometry.dispose();
    }
    const R = T.halfL * 1.18 + 0.3;
    deck = new Mesh(new CylinderGeometry(R, R + 0.05, DECK, 64), deckMat);
    deck.position.y = DECK / 2;
    led = new Mesh(new TorusGeometry(R + 0.02, 0.018, 6, 96), ledMat);
    led.rotation.x = Math.PI / 2;
    led.position.y = DECK;
    spin.add(deck, led);
    rimA.position.set(-R * 1.4, 1.6, -R * 0.9);
    rimB.position.set(R * 1.4, 1.6, -R * 0.9);
    rimA.intensity = rimB.intensity = 14 * (T.halfL / 2.2) ** 2;
    zoom = 1;
  }
  const setPaint = (hex) => view?.setPaint(hex);
  const setLook = (look) => view?.setLook(look);
  function setGlow(hex) {
    view?.setGlow(hex);
    ledMat.color.set(hex || '#22e5ff').multiplyScalar(2);
  }

  // ---- drag to spin, scroll / pinch to zoom ----
  let yaw = 2.4; // turntable angle
  let vel = 0; // spin speed after a flick
  let idle = 0; // seconds since you last touched it
  let zoom = 1;
  const pts = new Map();
  let pinch = 0;
  function bind(el) {
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
      idle = 0;
      vel = 0;
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.clientX;
        p.y = e.clientY;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoom = Math.max(0.7, Math.min(1.5, zoom * (d0 / Math.max(1, d1))));
        pinch = 1;
        return;
      }
      const dx = e.clientX - p.x;
      // flick speed from the REAL time between moves (smoothed, capped), so it
      // spins the same on a 60 Hz mouse and a 240 Hz touch screen
      const ms = Math.max(4, e.timeStamp - p.t);
      p.x = e.clientX;
      p.y = e.clientY;
      p.t = e.timeStamp;
      yaw += dx * 0.009;
      const v = Math.max(-6, Math.min(6, (dx * 0.009 * 1000) / ms));
      vel += (v - vel) * 0.5;
      idle = 0;
    });
    const up = (e) => {
      const p = pts.get(e.pointerId);
      // held still before letting go = no flick
      if (p && e.timeStamp - p.t > 90) vel = 0;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      zoom = Math.max(0.7, Math.min(1.5, zoom * (e.deltaY > 0 ? 1.08 : 1 / 1.08)));
      idle = 0;
      e.preventDefault();
    }, { passive: false });
  }

  // ---- draw ----
  let t = 0;
  const info = { calls: 0, tris: 0 };
  function render(dt, rect) {
    if (!view) return info;
    t += dt;
    idle += dt;
    // a flick keeps turning and slows down; left alone it turns on its own again
    vel *= Math.exp(-dt * 2.2);
    const auto = Math.min(1, Math.max(0, idle - 2.5)) * 0.22;
    yaw += (vel + auto) * dt;
    spin.rotation.y = yaw;
    view.update(state, pose, dt);
    // the front wheels ease from side to side every few seconds (a showroom pose)
    state.steer = 0.32 * Math.sin(t * 0.35);

    // camera: a three-quarter view a bit above, backed off for bigger vehicles
    const W = innerWidth;
    const H = innerHeight;
    const tall = 0.55 + (T.cgH || 0.5) * 0.9;
    const fit = Math.max(size * 2.15, (T.halfW * 2 + 0.6) * 1.6) * zoom * Math.max(1, (H / Math.max(80, rect.h)) * 0.55);
    camera.aspect = W / H;
    const d = fit / (2 * Math.tan((camera.fov * Math.PI) / 360)) * (W < H ? Math.min(1.9, H / W) : 1);
    camera.position.set(0, tall * 0.75 + d * 0.2, d);
    camera.lookAt(0, tall * 0.5, 0);
    // put the picture's centre where the car should be on screen
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    camera.updateProjectionMatrix();

    const ac = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.clear();
    // 1) the room + the car mirrored in the deck's top
    floor.visible = false;
    decor.visible = false;
    spin.scale.y = -1;
    spin.position.y = DECK * 2;
    renderer.render(scene, camera);
    // 2) everything else, on top, with the see-through floor over the reflection
    renderer.clearDepth();
    room.visible = false;
    floor.visible = decor.visible = true;
    spin.scale.y = 1;
    spin.position.y = 0;
    renderer.render(scene, camera);
    room.visible = true;
    renderer.autoClear = ac;
    info.calls = renderer.info.render.calls;
    info.tris = renderer.info.render.triangles;
    return info;
  }
  function dispose() {
    view?.dispose();
    view = null;
  }
  return { scene, camera, setCar, setPaint, setGlow, setLook, bind, render, dispose, get yaw() { return yaw; }, set yaw(v) { yaw = v; idle = 0; vel = 0; } };
}
