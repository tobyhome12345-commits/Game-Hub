// =============================================================
//  RIDER + BIKE MODEL — built from simple shapes (no files needed)
// =============================================================
//  The bike points toward -z. The model's origin is on the ground,
//  halfway between the wheels. Arms and legs use a tiny bit of
//  "IK" so hands stay on the bars and feet stay on the pedals.
// =============================================================

import {
  Group,
  Mesh,
  Vector3,
  Quaternion,
  CylinderGeometry,
  CapsuleGeometry,
  TorusGeometry,
  SphereGeometry,
  BoxGeometry,
  PlaneGeometry,
  MeshLambertMaterial,
  MeshBasicMaterial,
  CanvasTexture,
} from 'three';

const WHEEL_R = 0.34;
const WHEELBASE = 1.18;

const mat = (color) => new MeshLambertMaterial({ color, flatShading: true });
const M = {
  frame: mat('#ff6a2b'),
  frameDark: mat('#2b2f3a'),
  tyre: mat('#1c1c1f'),
  rim: mat('#9aa3b5'),
  jersey: mat('#1f8fff'),
  jerseyDark: mat('#1667c4'),
  pants: mat('#262a36'),
  helmet: mat('#ffb02e'),
  visor: mat('#14161c'),
  skin: mat('#f0c08e'),
  glove: mat('#1c1c1f'),
  shoe: mat('#f2f2f2'),
};

const UP = new Vector3(0, 1, 0);
const tmpV = new Vector3();
const tmpQ = new Quaternion();

// A cylinder/capsule we can stretch between any two points each frame
function makeRod(radius, material, capsule = false) {
  const geo = capsule ? new CapsuleGeometry(radius, 1, 3, 8) : new CylinderGeometry(radius, radius, 1, 7);
  const mesh = new Mesh(geo, material);
  mesh.userData.capsule = capsule;
  mesh.userData.radius = radius;
  return mesh;
}
function placeRod(rod, a, b) {
  tmpV.subVectors(b, a);
  const len = tmpV.length();
  rod.position.addVectors(a, b).multiplyScalar(0.5);
  rod.quaternion.setFromUnitVectors(UP, tmpV.divideScalar(len || 1));
  // capsule: the body is length 1 plus round ends
  rod.scale.set(1, rod.userData.capsule ? Math.max(0.01, len - rod.userData.radius * 2) : len, 1);
}

// Two-bone IK: where does the knee/elbow go?
const ikDir = new Vector3();
const ikBend = new Vector3();
function solveJoint(root, end, l1, l2, hint, out) {
  ikBend.copy(hint); // copy first: callers may pass a shared temp vector
  const dir = ikDir.subVectors(end, root);
  let dist = dir.length();
  dist = Math.min(Math.max(dist, 0.01), l1 + l2 - 0.001);
  dir.normalize();
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // bend direction: the hint with the part along dir removed
  ikBend.addScaledVector(dir, -ikBend.dot(dir)).normalize();
  return out.copy(root).addScaledVector(dir, a).addScaledVector(ikBend, h);
}

function makeWheel() {
  const g = new Group();
  const tyre = new Mesh(new TorusGeometry(WHEEL_R - 0.045, 0.05, 6, 20), M.tyre);
  const rim = new Mesh(new TorusGeometry(WHEEL_R - 0.1, 0.018, 4, 20), M.rim);
  const hub = new Mesh(new CylinderGeometry(0.035, 0.035, 0.12, 8), M.frameDark);
  hub.rotation.x = Math.PI / 2;
  g.add(tyre, rim, hub);
  // spokes (3 thin bars so you can SEE the wheel spin)
  for (let i = 0; i < 3; i++) {
    const s = new Mesh(new BoxGeometry(0.012, (WHEEL_R - 0.1) * 2, 0.012), M.rim);
    s.rotation.z = (i * Math.PI) / 3;
    g.add(s);
  }
  // wheels spin in the bike's side plane
  const holder = new Group();
  holder.rotation.y = Math.PI / 2;
  holder.add(g);
  holder.userData.spinner = g;
  return holder;
}

export function createRider() {
  const root = new Group(); // follows the bike position + rotation
  const body = new Group(); // moves with the suspension
  root.add(body);

  // ---------- bike ----------
  const rearAxle = new Vector3(0, WHEEL_R, WHEELBASE / 2);
  const frontAxle = new Vector3(0, WHEEL_R, -WHEELBASE / 2);
  const bb = new Vector3(0, 0.36, 0.06); // bottom bracket (pedal axle)
  const seat = new Vector3(0, 0.84, 0.2);
  const headTop = new Vector3(0, 0.96, -0.42);
  const headBottom = new Vector3(0, 0.76, -0.47);

  const rearWheel = makeWheel();
  rearWheel.position.copy(rearAxle);
  const frontWheel = makeWheel();
  root.add(rearWheel);

  const frame = new Group();
  body.add(frame);
  const rods = [
    [bb, headBottom, 0.034, M.frame],
    [seat, headTop, 0.03, M.frame],
    [bb, seat, 0.03, M.frame],
    [rearAxle, bb, 0.022, M.frame],
    [rearAxle, seat.clone().add(new Vector3(0, -0.05, -0.02)), 0.02, M.frame],
    [headBottom, headTop, 0.04, M.frameDark],
  ];
  for (const [a, b, r, m] of rods) {
    const rod = makeRod(r, m);
    placeRod(rod, a, b);
    frame.add(rod);
  }
  const saddle = new Mesh(new BoxGeometry(0.12, 0.05, 0.26), M.frameDark);
  saddle.position.copy(seat).add(new Vector3(0, 0.05, 0.02));
  frame.add(saddle);

  // front end: fork + wheel + bars all turn together when steering
  const front = new Group();
  front.position.copy(headTop);
  frame.add(front);
  const forkL = makeRod(0.025, M.frameDark);
  const forkR = makeRod(0.025, M.frameDark);
  const fa = frontAxle.clone().sub(headTop);
  placeRod(forkL, new Vector3(-0.07, -0.18, -0.05), fa.clone().add(new Vector3(-0.07, 0, 0)));
  placeRod(forkR, new Vector3(0.07, -0.18, -0.05), fa.clone().add(new Vector3(0.07, 0, 0)));
  const crown = new Mesh(new BoxGeometry(0.2, 0.05, 0.08), M.frameDark);
  crown.position.set(0, -0.18, -0.05);
  const bar = makeRod(0.018, M.frameDark);
  placeRod(bar, new Vector3(-0.38, 0.1, -0.06), new Vector3(0.38, 0.1, -0.06));
  const stem = makeRod(0.025, M.frameDark);
  placeRod(stem, new Vector3(0, 0, 0), new Vector3(0, 0.1, -0.06));
  frontWheel.position.copy(fa);
  front.add(forkL, forkR, crown, bar, stem, frontWheel);
  // front wheel is positioned relative to the head tube; note the suspension
  // moves "body", so the front wheel rides along with the frame. Good enough!

  // crank + pedals
  const crank = new Group();
  crank.position.copy(bb);
  frame.add(crank);
  const armL = new Mesh(new BoxGeometry(0.02, 0.17, 0.03), M.frameDark);
  armL.position.set(-0.09, -0.085, 0);
  const armR = armL.clone();
  armR.position.set(0.09, 0.085, 0);
  const pedalL = new Mesh(new BoxGeometry(0.1, 0.02, 0.09), M.frameDark);
  pedalL.position.set(-0.13, -0.17, 0);
  const pedalR = pedalL.clone();
  pedalR.position.set(0.13, 0.17, 0);
  crank.add(armL, armR, pedalL, pedalR);

  // ---------- rider ----------
  const rider = new Group();
  body.add(rider);
  const torso = makeRod(0.15, M.jersey, true);
  const neck = makeRod(0.05, M.skin);
  const head = new Group();
  const helmet = new Mesh(new SphereGeometry(0.15, 10, 8), M.helmet);
  helmet.scale.set(1, 0.95, 1.12);
  const visor = new Mesh(new BoxGeometry(0.2, 0.06, 0.1), M.visor);
  visor.position.set(0, -0.02, -0.12);
  const peak = new Mesh(new BoxGeometry(0.24, 0.02, 0.12), M.helmet);
  peak.position.set(0, 0.07, -0.15);
  peak.rotation.x = -0.25;
  head.add(helmet, visor, peak);
  const limbs = {};
  for (const side of ['L', 'R']) {
    limbs['upperArm' + side] = makeRod(0.05, M.jersey, true);
    limbs['foreArm' + side] = makeRod(0.045, M.jerseyDark, true);
    limbs['hand' + side] = new Mesh(new SphereGeometry(0.05, 6, 5), M.glove);
    limbs['thigh' + side] = makeRod(0.07, M.pants, true);
    limbs['shin' + side] = makeRod(0.055, M.pants, true);
    limbs['foot' + side] = new Mesh(new BoxGeometry(0.1, 0.07, 0.22), M.shoe);
  }
  rider.add(torso, neck, head, ...Object.values(limbs));

  // ---------- blob shadow ----------
  const shadow = makeShadow();

  // ---------- pose state ----------
  const pose = { crouch: 0, steer: 0, crank: 0, wheel: 0, lean: 0, susp: 0, suspVel: 0, flail: 0 };
  const P = {
    hip: new Vector3(),
    shoulder: new Vector3(),
    neck: new Vector3(),
    hand: new Vector3(),
    foot: new Vector3(),
    knee: new Vector3(),
    elbow: new Vector3(),
    hipS: new Vector3(),
    shoulderS: new Vector3(),
  };

  // Called every frame with the latest bike state (dt in seconds)
  function update(state, dt) {
    // smooth everything so it never pops
    const k = (rate) => 1 - Math.exp(-rate * dt);
    pose.crouch += (state.crouch - pose.crouch) * k(14);
    pose.steer += (state.steer - pose.steer) * k(10);
    pose.lean += (state.lean - pose.lean) * k(10);
    pose.wheel += state.wheelSpeed * dt;
    pose.crank += state.pedal * dt * 9;
    // springy suspension
    pose.suspVel += (-pose.susp * 160 - pose.suspVel * 14) * dt;
    pose.susp += pose.suspVel * dt;
    pose.susp = Math.max(-0.18, Math.min(0.05, pose.susp));

    rearWheel.userData.spinner.rotation.z = -pose.wheel;
    frontWheel.userData.spinner.rotation.z = -pose.wheel;
    front.rotation.y = -pose.steer * 0.45;
    crank.rotation.x = -pose.crank;
    body.position.y = pose.susp;

    // rider body: attack position, crouch lowers + pushes hips back
    const c = pose.crouch;
    const tuck = state.air ? 0.15 : 0;
    P.hip.set(0, 1.0 - 0.28 * c - tuck - pose.susp * 0.6, 0.24 + 0.08 * c);
    P.shoulder.set(0, 1.42 - 0.2 * c - tuck * 0.7, -0.12 + 0.05 * c);
    // lean the body into turns a bit more than the bike
    P.hip.x = -pose.lean * 0.08;
    P.shoulder.x = -pose.lean * 0.12;
    placeRod(torso, P.hip, P.shoulder);
    P.neck.copy(P.shoulder).add(tmpV.set(0, 0.19, -0.08));
    placeRod(neck, P.shoulder, P.neck);
    head.position.copy(P.neck);
    head.rotation.set(0.25 + 0.2 * c, -pose.steer * 0.2, 0);

    for (const [side, sx] of [['L', -1], ['R', 1]]) {
      // hands on the grips (they turn with the bars)
      const ang = -pose.steer * 0.45;
      const gx = sx * 0.34;
      const gz = -0.06;
      P.hand.set(
        headTop.x + gx * Math.cos(ang) + gz * Math.sin(ang),
        headTop.y + 0.1 + pose.susp * 0,
        headTop.z - gx * Math.sin(ang) + gz * Math.cos(ang),
      );
      if (pose.flail > 0) P.hand.add(tmpV.set(sx * 0.5, 0.5, 0.2).multiplyScalar(pose.flail));
      P.shoulderS.copy(P.shoulder).add(tmpV.set(sx * 0.19, -0.04, 0));
      solveJoint(P.shoulderS, P.hand, 0.3, 0.3, tmpV.set(sx * 0.8, -0.3, 0.6), P.elbow);
      placeRod(limbs['upperArm' + side], P.shoulderS, P.elbow);
      placeRod(limbs['foreArm' + side], P.elbow, P.hand);
      limbs['hand' + side].position.copy(P.hand);

      // feet on the pedals (which go round when pedalling)
      const a = pose.crank + (sx < 0 ? Math.PI : 0);
      P.foot.set(sx * 0.14, bb.y + Math.cos(a) * 0.17 + 0.05, bb.z - Math.sin(a) * 0.17);
      if (pose.flail > 0) P.foot.add(tmpV.set(sx * 0.3, 0.2, 0.4).multiplyScalar(pose.flail));
      P.hipS.copy(P.hip).add(tmpV.set(sx * 0.11, 0, 0));
      solveJoint(P.hipS, P.foot, 0.46, 0.46, tmpV.set(sx * 0.25, 0.3, -1), P.knee);
      placeRod(limbs['thigh' + side], P.hipS, P.knee);
      placeRod(limbs['shin' + side], P.knee, P.foot);
      limbs['foot' + side].position.copy(P.foot).add(tmpV.set(0, -0.02, -0.03));
    }
  }

  // landing squash
  function bump(impact) {
    pose.suspVel -= Math.min(4, impact * 0.35);
  }

  return { root, body, rider, frame, front, rearWheel, shadow, update, bump, pose };
}

function makeShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const mesh = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      map: new CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.renderOrder = 1;
  return mesh;
}

export { WHEEL_R };
