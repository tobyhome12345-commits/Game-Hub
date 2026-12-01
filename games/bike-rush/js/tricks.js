// =============================================================
//  TRICKS + COMBOS
// =============================================================
//  When you land, we look at how far you rotated in the air:
//    spins (left/right) -> 360, 720, 1080 ...
//    flips (W/S)        -> Backflip, Frontflip, Double ...
//  Land tricks back-to-back to build a COMBO: each trick adds +1
//  to the multiplier. The combo is banked (added to your score)
//  when its timer runs out or you pass a checkpoint. Crash = lost!
// =============================================================

const TAU = Math.PI * 2;
export const COMBO_TIME = 3.2; // seconds to land the next trick

const FLIP_WORDS = ['', '', 'Double ', 'Triple ', 'Quad '];

export function nameTrick(land) {
  const spins = Math.floor((Math.abs(land.yawAccum) + 0.75) / TAU);
  const flips = Math.floor((Math.abs(land.pitchAccum) + 0.9) / TAU);
  const parts = [];
  let points = 0;
  if (flips > 0) {
    const kind = land.pitchAccum > 0 ? 'Backflip' : 'Frontflip';
    parts.push((FLIP_WORDS[flips] ?? `${flips}x `) + kind);
    points += flips * (land.pitchAccum > 0 ? 700 : 800);
  }
  if (spins > 0) {
    parts.push(flips > 0 ? `${spins * 360}` : `${spins * 360} Spin`);
    points += spins * 450;
  }
  if (flips > 0 && spins > 0) points += 400; // combined trick bonus

  // just big air, no rotation
  if (!parts.length && land.airTime > 0.9) {
    parts.push('Big Air');
    points += Math.round(land.airTime * 120);
  } else if (parts.length && land.airTime > 1.3) {
    points += Math.round(land.airTime * 80);
  }
  if (!parts.length) return null;

  const perfect = land.quality > 0.85;
  if (perfect) points = Math.round(points * 1.25);
  return { name: parts.join(' '), points, perfect, rank: flips * 2 + spins };
}

export function createTricks() {
  const t = {
    score: 0, // banked points
    comboPts: 0,
    comboMult: 0,
    timer: 0,
    best: null, // best single trick this run
  };

  // returns the trick (or null) so the HUD can show it
  function land(ev) {
    const trick = nameTrick(ev);
    if (!trick) return null;
    t.comboPts += trick.points;
    t.comboMult += 1;
    t.timer = COMBO_TIME;
    if (!t.best || trick.points > t.best.points) t.best = trick;
    return trick;
  }

  // returns the amount banked (or 0)
  function bank() {
    if (!t.comboMult) return 0;
    const total = t.comboPts * t.comboMult;
    t.score += total;
    t.comboPts = 0;
    t.comboMult = 0;
    t.timer = 0;
    return total;
  }

  function update(dt, grounded) {
    if (!t.comboMult) return 0;
    if (grounded) t.timer -= dt; // the clock only runs while you're on the ground
    return t.timer <= 0 ? bank() : 0;
  }

  function lose() {
    const lost = t.comboPts * t.comboMult;
    t.comboPts = 0;
    t.comboMult = 0;
    t.timer = 0;
    return lost;
  }

  function addBonus(points) {
    t.score += points;
  }

  function reset() {
    t.score = t.comboPts = t.comboMult = t.timer = 0;
    t.best = null;
  }

  return { state: t, land, bank, update, lose, addBonus, reset };
}
