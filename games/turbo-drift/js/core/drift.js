// =============================================================
//  DRIFT SCORE — points for sliding (no DOM)
// =============================================================
//  While the car slides (car.drifting), points flow in:
//      angle (°) × speed (m/s) × RATE × bonuses × multiplier
//  Bonuses: CLOSE to a wall (up to ×2), and a pop-up bonus for
//  flicking the slide from one side to the other (TRANSITION) and for
//  holding one for ages (LONG DRIFT).
//  Drifts LINK into a chain: start a new slide within BANK seconds of
//  the last one and the multiplier goes up (max ×5).
//  The chain BANKS (points are safe) after BANK seconds of straight
//  driving. It FAILS (points lost!) if you crash, spin out or stop.
//  Events (for the HUD + sound): start, bank, fail, link, transition,
//  close, long.
// =============================================================

export const SCORE = {
  rate: 1, // points per (degree × m/s × second)
  bank: 1.2, // s of grip driving to bank the chain
  linkMin: 0.4, // s a slide must last before the next one adds to the multiplier
  maxMult: 5,
  close: 1.6, // m: closer than this to a wall = proximity bonus
  closeMax: 2, // bonus at 0 m
  transition: 300, // bonus points (× multiplier) for switching sides
  transitionWindow: 0.9, // s: the switch must happen this quickly
  long: 4, // s: a LONG DRIFT bonus every this many seconds of one slide
  longPts: 500,
  crash: 3.5, // m/s impact that breaks the chain
  spin: 1.95, // rad (~112°) = spun out
  stop: 2, // m/s: slower than this while chaining = lost
};

export function createDrift() {
  return {
    on: false, // sliding right now
    chain: 0, // points in the chain (not safe yet)
    mult: 1,
    angle: 0, // degrees, for the HUD
    side: 0, // which way the current slide goes (+1 / -1)
    slideT: 0, // how long this slide has lasted
    gripT: 0, // how long since the last slide (banks at SCORE.bank)
    lastSide: 0,
    lastSideT: 99, // time since the last slide ended
    longs: 0,
    prevSlide: 0,
    closeT: 0,
    close: false,
    closeShown: false,
    total: 0, // banked points
    best: 0, // best single banked chain
    longest: 0, // longest single slide (s)
    maxMult: 1,
    chains: 0, // banked chains
    events: [],
  };
}

export function resetDrift(D) {
  Object.assign(D, createDrift());
}

const S = SCORE;

// one step: c = the car, gap = distance from the car's body to the nearest wall
export function stepDrift(D, c, dt, gap = 9) {
  const ev = D.events;
  const sliding = c.drifting;
  const deg = Math.abs(c.beta) * (180 / Math.PI);
  D.angle = sliding ? deg : D.angle * Math.exp(-dt * 8);
  const active = D.chain > 0 || D.on;

  // ---- fails ----
  if (active) {
    let why = null;
    if (c.impact > S.crash) why = 'CRASHED';
    else if (Math.abs(c.beta) > S.spin || (c.speed > 3 && c.u < -1)) why = 'SPUN OUT';
    else if (c.speed < S.stop) why = 'STALLED';
    if (why) {
      ev.push({ type: 'fail', why, pts: D.chain });
      D.chain = 0;
      D.mult = 1;
      D.on = false;
      D.slideT = 0;
      D.gripT = 0;
      D.longs = 0;
      return;
    }
  }

  if (sliding) {
    const side = Math.sign(c.beta);
    if (!D.on) {
      // a new slide: first of a chain, or a link
      if (D.chain > 0) {
        if (D.lastSide && side !== D.lastSide && D.lastSideT < S.transitionWindow) {
          D.chain += S.transition * D.mult;
          ev.push({ type: 'transition', pts: S.transition * D.mult });
        }
        if (D.prevSlide >= S.linkMin && D.mult < S.maxMult) {
          D.mult++;
          ev.push({ type: 'link', mult: D.mult });
        }
      } else ev.push({ type: 'start' });
      D.on = true;
      D.side = side;
      D.slideT = 0;
      D.longs = 0;
    } else if (side !== D.side) {
      // flicked straight through to the other side without gripping up
      D.chain += S.transition * D.mult;
      ev.push({ type: 'transition', pts: S.transition * D.mult });
      if (D.slideT >= S.linkMin && D.mult < S.maxMult) {
        D.mult++;
        ev.push({ type: 'link', mult: D.mult });
      }
      D.side = side;
      D.slideT = 0;
      D.longs = 0;
    }
    D.slideT += dt;
    D.gripT = 0;
    // proximity
    let near = 1;
    D.close = gap < S.close;
    if (D.close) {
      near = 1 + (S.closeMax - 1) * (1 - gap / S.close);
      D.closeT += dt;
      if (D.closeT > 0.25 && !D.closeShown) {
        ev.push({ type: 'close' });
        D.closeShown = true;
      }
    } else {
      D.closeT = 0;
      D.closeShown = false;
    }
    D.chain += deg * c.speed * S.rate * near * D.mult * (c.H?.score ?? 1) * dt; // (sim handling scores a bit more)
    if (D.slideT > S.long * (D.longs + 1)) {
      D.longs++;
      D.chain += S.longPts * D.mult;
      ev.push({ type: 'long', pts: S.longPts * D.mult });
    }
    D.longest = Math.max(D.longest, D.slideT);
  } else {
    if (D.on) {
      D.on = false;
      D.lastSide = D.side;
      D.lastSideT = 0;
      D.prevSlide = D.slideT;
    }
    D.lastSideT += dt;
    D.close = false;
    if (D.chain > 0) {
      D.gripT += dt;
      if (D.gripT >= S.bank) bank(D);
    }
  }
  D.maxMult = Math.max(D.maxMult, D.mult);
}

// make the chain safe (also used when a timed run ends)
export function bank(D) {
  if (D.chain <= 0) return;
  const pts = Math.round(D.chain);
  D.total += pts;
  D.best = Math.max(D.best, pts);
  D.chains++;
  D.events.push({ type: 'bank', pts, mult: D.mult });
  D.chain = 0;
  D.mult = 1;
  D.gripT = 0;
  D.on = false;
}

// how full the "banking" bar is (0..1)
export const bankProgress = (D) => (D.on || D.chain <= 0 ? 0 : Math.min(1, D.gripT / S.bank));
