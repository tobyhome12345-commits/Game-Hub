// =============================================================
//  3D BACKGROUND — soft floating low-poly shapes (Three.js)
// =============================================================
//  Built to be light on your computer:
//   • only ~16 simple shapes that share geometry + materials
//   • resolution capped so big/retina screens don't melt
//   • stops drawing completely when the tab is hidden
//   • draws a single still frame if the device asks for less motion
// =============================================================

import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Fog,
  Group,
  Mesh,
  IcosahedronGeometry,
  OctahedronGeometry,
  TorusGeometry,
  TetrahedronGeometry,
  MeshStandardMaterial,
  MeshBasicMaterial,
  HemisphereLight,
  DirectionalLight,
  PointLight,
  Color,
  MathUtils,
} from 'three';

const PALETTE = ['#6c63ff', '#00c2ff', '#ff5f9e', '#8f7bff', '#3dd9c1'];

export function startBackground(canvas) {
  let renderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      alpha: true, // let the CSS gradient show through
      antialias: window.devicePixelRatio < 2,
      powerPreference: 'low-power',
    });
  } catch (err) {
    // No WebGL? No problem — the CSS gradient still looks good.
    console.warn('3D background disabled:', err);
    canvas.remove();
    return { pause() {}, resume() {} };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  scene.fog = new Fog(new Color('#0a0c14'), 12, 34);

  const camera = new PerspectiveCamera(55, 1, 0.1, 100);
  camera.position.set(0, 0, 14);

  // --- Lights ------------------------------------------------
  scene.add(new HemisphereLight('#b8c4ff', '#120d2a', 1.1));
  const sun = new DirectionalLight('#ffffff', 1.4);
  sun.position.set(6, 10, 8);
  scene.add(sun);
  const glowA = new PointLight('#6c63ff', 40, 30);
  glowA.position.set(-8, -4, 4);
  const glowB = new PointLight('#00c2ff', 30, 30);
  glowB.position.set(9, 5, 2);
  scene.add(glowA, glowB);

  // --- Shapes ------------------------------------------------
  const geometries = [
    new IcosahedronGeometry(1, 0),
    new OctahedronGeometry(1, 0),
    new TorusGeometry(0.75, 0.28, 8, 24),
    new TetrahedronGeometry(1.1, 0),
  ];
  const solids = PALETTE.map(
    (c) =>
      new MeshStandardMaterial({
        color: c,
        flatShading: true,
        roughness: 0.45,
        metalness: 0.15,
      }),
  );
  const wire = new MeshBasicMaterial({
    color: '#8f9cff',
    wireframe: true,
    transparent: true,
    opacity: 0.25,
  });

  const field = new Group();
  scene.add(field);

  const shapes = [];
  const COUNT = 16;
  for (let i = 0; i < COUNT; i++) {
    const isWire = i % 5 === 0;
    const mesh = new Mesh(
      geometries[i % geometries.length],
      isWire ? wire : solids[i % solids.length],
    );
    // Spread the shapes around the edges so the middle stays readable
    const side = i % 2 === 0 ? -1 : 1;
    mesh.position.set(
      side * MathUtils.randFloat(4, 15),
      MathUtils.randFloat(-9, 9),
      MathUtils.randFloat(-14, 1),
    );
    const s = isWire ? MathUtils.randFloat(1.6, 2.6) : MathUtils.randFloat(0.5, 1.4);
    mesh.scale.setScalar(s);
    mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    mesh.userData = {
      baseY: mesh.position.y,
      spinX: MathUtils.randFloat(0.05, 0.25) * (Math.random() < 0.5 ? -1 : 1),
      spinY: MathUtils.randFloat(0.05, 0.3) * (Math.random() < 0.5 ? -1 : 1),
      bob: MathUtils.randFloat(0.25, 0.7),
      phase: Math.random() * Math.PI * 2,
    };
    field.add(mesh);
    shapes.push(mesh);
  }

  // --- Mouse + scroll parallax --------------------------------
  const pointer = { x: 0, y: 0 };
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    },
    { passive: true },
  );

  // --- Loop state --------------------------------------------
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let running = false;
  let rafId = 0;
  let last = performance.now();
  let t = 0;

  // --- Resize ------------------------------------------------
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Pull the camera back a bit on narrow (phone) screens
    camera.position.z = w < 700 ? 18 : 14;
    camera.updateProjectionMatrix();
    if (!running) renderer.render(scene, camera); // keep still frame sharp
  }
  window.addEventListener('resize', resize);
  resize();

  // --- Animation loop ----------------------------------------
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); // clamp big jumps
    last = now;
    t += dt;

    for (const m of shapes) {
      const d = m.userData;
      m.rotation.x += d.spinX * dt;
      m.rotation.y += d.spinY * dt;
      m.position.y = d.baseY + Math.sin(t * d.bob + d.phase) * 0.6;
    }
    field.rotation.y = Math.sin(t * 0.05) * 0.15;

    // Ease the camera toward the mouse + scroll position
    const scrollShift = -window.scrollY * 0.004;
    camera.position.x += (pointer.x * 1.2 - camera.position.x) * 0.04;
    camera.position.y += (-pointer.y * 0.8 + scrollShift - camera.position.y) * 0.04;
    camera.lookAt(0, scrollShift, 0);

    renderer.render(scene, camera);
    if (running) rafId = requestAnimationFrame(frame);
  }

  function resume() {
    if (running || reduceMotion) return;
    running = true;
    last = performance.now();
    rafId = requestAnimationFrame(frame);
  }
  function pause() {
    running = false;
    cancelAnimationFrame(rafId);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else resume();
  });

  resume(); // (does nothing if reduced motion — resize() already drew a still frame)

  // Later, a game can call pause() so the hub stops drawing while you play.
  return { pause, resume };
}
