// =============================================================
//  CRASH TUMBLE — rider and bike fly apart and bounce down the hill
// =============================================================
//  Not a full ragdoll (that would be heavy) — two spinning,
//  bouncing bodies plus flailing arms and legs. Looks great, costs
//  almost nothing.
// =============================================================

import { Group, Vector3, Quaternion } from 'three';

const G = 10.5;
const tmpQ = new Quaternion();
const tmpV = new Vector3();
const n = new Vector3();

export function createRagdoll(rider) {
  const riderPivot = new Group();
  const bikePivot = new Group();
  let bodies = [];
  let scene = null;

  function start(sceneRef, bikeVel) {
    scene = sceneRef;
    rider.root.updateMatrixWorld(true);

    // spin around the middle of each object, not its feet
    riderPivot.position.copy(rider.rider.localToWorld(tmpV.set(0, 1.15, 0.05)));
    riderPivot.quaternion.identity();
    scene.add(riderPivot);
    riderPivot.attach(rider.rider);

    bikePivot.position.copy(rider.root.localToWorld(tmpV.set(0, 0.45, 0)));
    bikePivot.quaternion.identity();
    scene.add(bikePivot);
    bikePivot.attach(rider.root);

    const rnd = () => Math.random() - 0.5;
    const speed = bikeVel.length();
    bodies = [
      {
        obj: riderPivot,
        vel: bikeVel.clone().multiplyScalar(0.85).add(tmpV.set(rnd(), 2.6 + Math.random() * 1.5, rnd())),
        spin: new Vector3(rnd() * 2, rnd(), rnd() * 2).normalize().multiplyScalar(5 + speed * 0.25),
        r: 0.42,
      },
      {
        obj: bikePivot,
        vel: bikeVel.clone().multiplyScalar(0.6).add(tmpV.set(rnd(), 1.4, rnd())),
        spin: new Vector3(rnd(), rnd() * 2, rnd()).normalize().multiplyScalar(3 + speed * 0.2),
        r: 0.5,
      },
    ];
    rider.pose.flail = 1;
  }

  function step(dt, trail) {
    for (const b of bodies) {
      b.vel.y -= G * dt;
      b.vel.multiplyScalar(Math.exp(-0.25 * dt));
      b.obj.position.addScaledVector(b.vel, dt);
      const angle = b.spin.length() * dt;
      if (angle > 1e-5) {
        tmpQ.setFromAxisAngle(tmpV.copy(b.spin).normalize(), angle);
        b.obj.quaternion.premultiply(tmpQ);
      }
      const p = b.obj.position;
      const ground = trail.heightAt(p.x, p.z) + b.r;
      if (p.y < ground) {
        p.y = ground;
        trail.normalAt(p.x, p.z, n);
        const vn = b.vel.dot(n);
        if (vn < 0) {
          b.vel.addScaledVector(n, -1.35 * vn); // bounce (a bit)
          b.vel.multiplyScalar(0.8); // scrape along the ground
          b.spin.multiplyScalar(0.72);
        }
      }
    }
  }

  // put everything back together for the respawn
  function stop() {
    if (!scene) return;
    rider.body.add(rider.rider);
    rider.rider.position.set(0, 0, 0);
    rider.rider.quaternion.identity();
    scene.add(rider.root);
    scene.remove(riderPivot, bikePivot);
    rider.pose.flail = 0;
    bodies = [];
    scene = null;
  }

  return { start, step, stop, target: riderPivot.position };
}
