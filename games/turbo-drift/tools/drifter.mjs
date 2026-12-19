// =============================================================
//  DRIFTER BOT — drives a slide like a skilled human (no assists needed)
// =============================================================
//  drifter(car, target, state) → { throttle, steer }
//  target: drift angle in rad (+ = drifting left). The bot:
//   • works the throttle to set the angle (more gas = more angle), damping the swing
//   • countersteers so the front wheels follow the slide, trimmed by the error
//   • knows the wheels self-steer toward the slide when you go light on the
//     steering (sim's caster, `selfAlign`), and solves for the stick it needs
//  Used by tools/feel.mjs and tools/drivetest.mjs for the Sim handling.
// =============================================================
import { STEP } from '../js/core/sim.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function drifter(c, target, st) {
  const T = c.T; // (this vehicle's steering)
  const s = Math.sign(target) || 1;
  const b = s * c.beta; // angle on the drift side
  const db = (b - (st.pb ?? b)) / STEP;
  st.pb = b;
  const err = Math.abs(target) - b; // + = needs more angle
  const thr = clamp(0.55 + err * 2.2 - db * 0.35, 0, 1);
  const fade = T.steerFade / (T.steerFade + Math.max(0, c.u));
  const slideK = clamp((Math.abs(c.beta) - 0.08) / 0.25, 0, 1);
  // (a drift car's angle kit: more lock while sliding, up to its lockMax)
  const lock = Math.min(T.steerHigh + (T.steerMax - T.steerHigh) * fade + c.H.driftSteer + (T.slideLock || 0) * slideK, T.lockMax ?? 0.95);
  const wheel = b - 0.12 - err * 0.9 + db * 0.15; // rad of countersteer wanted (+ = toward the slide)
  const cs = c.H.selfAlign ? b * c.H.countersteer * slideK : 0;
  const x = wheel >= cs ? (wheel - cs) / Math.max(0.05, lock - cs) : (wheel - cs) / (cs + lock);
  return { throttle: thr, steer: s * clamp(x, -1, 1) };
}
