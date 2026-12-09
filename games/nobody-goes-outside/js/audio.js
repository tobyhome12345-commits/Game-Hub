// =============================================================
//  AUDIO — every sound is made by code (no sound files)
// =============================================================
//  The Hold hums (deep machine drone + rumble + far-off clanks, all
//  echoing in the shaft), footsteps clang on metal stairs, the
//  speakers ding-dong, and people "talk" in a mumbly babble while
//  the subtitles say the words.
// =============================================================

let ac = null, master = null, sfxBus = null, verb = null, verbIn = null, ambGain = null, ambFilter = null, noiseBuf = null, heart = null;
const prefs = { sound: true };
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem('ngo.audio') || '{}'));
} catch {
  // keep defaults
}
export const audioPrefs = prefs;

export function setSound(on) {
  prefs.sound = on;
  try {
    localStorage.setItem('ngo.audio', JSON.stringify(prefs));
  } catch {
    // ignore
  }
  if (master) master.gain.setTargetAtTime(on ? 0.9 : 0, ac.currentTime, 0.05);
}

export function initAudio() {
  if (ac) {
    if (ac.state === 'suspended') ac.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = prefs.sound ? 0.9 : 0;
  master.connect(ac.destination);
  sfxBus = ac.createGain();
  sfxBus.connect(master);
  // a big echoey space (the shaft)
  verb = ac.createConvolver();
  verb.buffer = impulse(3.2, 2.2);
  verbIn = ac.createGain();
  verbIn.gain.value = 0.55;
  verbIn.connect(verb);
  verb.connect(master);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  startAmbience();
}

function impulse(sec, decay) {
  const len = Math.floor(ac.sampleRate * sec);
  const b = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return b;
}

const now = () => ac.currentTime;

function noise(dur, t = now()) {
  const s = ac.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.05);
  return s;
}

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

// route through dry + echo, optionally panned
function out(node, wet = 0.2, pan = 0) {
  let last = node;
  if (pan && ac.createStereoPanner) {
    const p = ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p);
    last = p;
  }
  last.connect(sfxBus);
  if (wet > 0) {
    const w = ac.createGain();
    w.gain.value = wet;
    last.connect(w);
    w.connect(verbIn);
  }
}

// ---------- the hum of the Hold ----------
function startAmbience() {
  ambGain = ac.createGain();
  ambGain.gain.value = 0;
  ambFilter = ac.createBiquadFilter();
  ambFilter.type = 'lowpass';
  ambFilter.frequency.value = 220;
  ambFilter.connect(ambGain);
  ambGain.connect(master);
  const w = ac.createGain();
  w.gain.value = 0.4;
  ambGain.connect(w);
  w.connect(verbIn);
  for (const [f, v] of [[48, 0.22], [72.3, 0.12], [96.6, 0.05]]) {
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const g = ac.createGain();
    g.gain.value = v;
    // slow wobble
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.07 + Math.random() * 0.1;
    const lg = ac.createGain();
    lg.gain.value = v * 0.4;
    lfo.connect(lg);
    lg.connect(g.gain);
    lfo.start();
    o.connect(g);
    g.connect(ambFilter);
    o.start();
  }
  const n = ac.createBufferSource();
  n.buffer = noiseBuf;
  n.loop = true;
  const nf = ac.createBiquadFilter();
  nf.type = 'lowpass';
  nf.frequency.value = 140;
  const ng = ac.createGain();
  ng.gain.value = 0.9;
  n.connect(nf);
  nf.connect(ng);
  ng.connect(ambFilter);
  n.start();
  // far-off clanks and hisses, now and then
  const tick = () => {
    if (!ac) return;
    if (ambGain.gain.value > 0.01) {
      if (Math.random() < 0.6) clank(0.06 + Math.random() * 0.08, (Math.random() - 0.5) * 1.6, 0.9);
      else hiss(0.03);
    }
    setTimeout(tick, 3500 + Math.random() * 7000);
  };
  setTimeout(tick, 3000);
}

// level: 0 silent … 1 full · inside: muffled (in a flat)
export function setAmbience(level, inside = false) {
  if (!ac) return;
  ambGain.gain.setTargetAtTime(level * 0.22, now(), 0.6);
  ambFilter.frequency.setTargetAtTime(inside ? 120 : 260, now(), 0.4);
  verbIn.gain.setTargetAtTime(inside ? 0.18 : 0.55, now(), 0.4);
}

function clank(vol, pan = 0, wet = 0.5) {
  const t = now();
  for (const f of [180 + Math.random() * 120, 410 + Math.random() * 200]) {
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.92, t + 0.5);
    const g = ac.createGain();
    env(g, t, 0.004, vol, 0.6);
    o.connect(g);
    out(g, wet, pan);
    o.start(t);
    o.stop(t + 0.7);
  }
}

function hiss(vol) {
  const t = now();
  const n = noise(1.6, t);
  const f = ac.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 2500;
  const g = ac.createGain();
  env(g, t, 0.3, vol, 1.2);
  n.connect(f);
  f.connect(g);
  out(g, 0.6, (Math.random() - 0.5) * 1.4);
}

// ---------- footsteps ----------
export function step(floor, gait, vol = 1, pan = 0, wet = 0.15) {
  if (!ac) return;
  const t = now();
  const loud = { crouch: 0.12, walk: 0.32, run: 0.6 }[gait] * vol;
  if (loud < 0.004) return;
  const n = noise(0.12, t);
  const f = ac.createBiquadFilter();
  const g = ac.createGain();
  if (floor === 'metal') {
    f.type = 'bandpass';
    f.frequency.value = 1500 + Math.random() * 600;
    f.Q.value = 1.4;
    env(g, t, 0.002, loud * 0.5, 0.08);
    // the stair rings a little
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 300 + Math.random() * 160;
    const og = ac.createGain();
    env(og, t, 0.002, loud * 0.12, 0.16);
    o.connect(og);
    out(og, wet * 2, pan);
    o.start(t);
    o.stop(t + 0.25);
  } else {
    f.type = 'lowpass';
    f.frequency.value = 520;
    env(g, t, 0.003, loud * 0.7, 0.09);
  }
  n.connect(f);
  f.connect(g);
  out(g, wet, pan);
}

// ---------- one-off sounds ----------
export function sfx(name, opt = {}) {
  if (!ac) return;
  const t = now();
  switch (name) {
    case 'bang': {
      // a fist on a metal door
      for (let i = 0; i < 3; i++) {
        const tt = t + i * 0.32;
        const o = ac.createOscillator();
        o.frequency.setValueAtTime(95, tt);
        o.frequency.exponentialRampToValueAtTime(45, tt + 0.2);
        const g = ac.createGain();
        env(g, tt, 0.003, 0.9, 0.28);
        o.connect(g);
        out(g, 0.3);
        o.start(tt);
        o.stop(tt + 0.35);
        const n = noise(0.12, tt);
        const f = ac.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 900;
        const ng = ac.createGain();
        env(ng, tt, 0.002, 0.5, 0.1);
        n.connect(f);
        f.connect(ng);
        out(ng, 0.3);
      }
      break;
    }
    case 'creak': {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(140, t);
      o.frequency.linearRampToValueAtTime(220, t + 0.5);
      o.frequency.linearRampToValueAtTime(170, t + 0.9);
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 6;
      const g = ac.createGain();
      env(g, t, 0.1, 0.08 * (opt.vol ?? 1), 0.85);
      o.connect(f);
      f.connect(g);
      out(g, 0.3);
      o.start(t);
      o.stop(t + 1.1);
      break;
    }
    case 'slam': {
      const o = ac.createOscillator();
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(35, t + 0.4);
      const g = ac.createGain();
      env(g, t, 0.003, 0.9 * (opt.vol ?? 1), 0.5);
      o.connect(g);
      out(g, 0.6);
      o.start(t);
      o.stop(t + 0.6);
      clank(0.12 * (opt.vol ?? 1), 0, 0.7);
      break;
    }
    case 'scuffle': {
      for (let i = 0; i < 5; i++) {
        const tt = t + i * 0.16 + Math.random() * 0.08;
        const n = noise(0.15, tt);
        const f = ac.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 600 + Math.random() * 500;
        const g = ac.createGain();
        env(g, tt, 0.005, 0.3, 0.14);
        n.connect(f);
        f.connect(g);
        out(g, 0.25);
      }
      break;
    }
    case 'paper': {
      const n = noise(0.35, t);
      const f = ac.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 2200;
      const g = ac.createGain();
      env(g, t, 0.02, 0.12, 0.3);
      n.connect(f);
      f.connect(g);
      out(g, 0.05);
      break;
    }
    case 'pickup':
      notes([[660, 0], [880, 0.09]], 'sine', 0.12, 0.5, 0.25);
      break;
    case 'wonder':
      // a warm chord: the outside
      notes([[220, 0], [277.2, 0.08], [329.6, 0.16], [440, 0.3], [554.4, 0.5]], 'triangle', 0.07, 4.5, 0.5, 0.9);
      break;
    case 'chime':
      notes([[784, 0], [622.3, 0.55], [523.3, 1.1]], 'sine', 0.16, 1.4, 0.8);
      break;
    case 'huh':
      notes([[520, 0], [700, 0.08]], 'square', 0.025, 0.18, 0.1);
      break;
    case 'heard':
      notes([[400, 0]], 'square', 0.02, 0.15, 0.1);
      break;
    case 'alert': {
      notes([[233, 0], [247, 0], [349, 0]], 'sawtooth', 0.06, 0.9, 0.4);
      sfx('slam', { vol: 0.5 });
      break;
    }
    case 'calm':
      notes([[500, 0], [400, 0.1]], 'sine', 0.03, 0.3, 0.2);
      break;
    case 'static': {
      const n = noise(1.4, t);
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1800;
      f.Q.value = 0.6;
      const g = ac.createGain();
      env(g, t, 0.05, 0.08, 1.2);
      n.connect(f);
      f.connect(g);
      out(g, 0.1);
      break;
    }
    case 'locked':
      clank(0.14, 0, 0.3);
      notes([[150, 0.05]], 'square', 0.04, 0.12, 0.05);
      break;
    case 'drone':
      notes([[55, 0], [82.4, 0.4], [110, 1]], 'sawtooth', 0.05, 6, 0.6, 2.5);
      break;
  }
}

function notes(list, type, vol, dur, wet, attack = 0.01) {
  const t = now();
  for (const [f, at] of list) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ac.createGain();
    env(g, t + at, attack, vol, dur);
    o.connect(g);
    out(g, wet);
    o.start(t + at);
    o.stop(t + at + attack + dur + 0.1);
  }
}

// ---------- mumbly "speech" under the subtitles ----------
const VOICE = {
  dad: { base: 120, spread: 30, type: 'sawtooth', vol: 0.05, rate: 7, whisper: true },
  kit: { base: 230, spread: 60, type: 'triangle', vol: 0.05, rate: 8.5, whisper: true },
  keeper: { base: 95, spread: 20, type: 'sawtooth', vol: 0.08, rate: 6.5 },
  keeper2: { base: 85, spread: 18, type: 'sawtooth', vol: 0.06, rate: 6.5 },
  steward: { base: 150, spread: 35, type: 'sawtooth', vol: 0.07, rate: 6, radio: true },
  radio: { base: 170, spread: 40, type: 'sawtooth', vol: 0.04, rate: 7, radio: true },
};

export function babble(who, text, { muffled = false } = {}) {
  if (!ac) return 0;
  const v = VOICE[who] || VOICE.kit;
  const syl = Math.max(2, Math.round(text.length / 3.4));
  const t0 = now() + 0.05;
  const dur = syl / v.rate;
  const g = ac.createGain();
  g.gain.value = muffled ? 0.5 : 1;
  const bp = ac.createBiquadFilter();
  bp.type = v.radio ? 'bandpass' : 'lowpass';
  bp.frequency.value = v.radio ? 1400 : muffled ? 500 : 2600;
  bp.Q.value = v.radio ? 1.2 : 0.7;
  g.connect(bp);
  out(bp, v.radio ? 0.9 : muffled ? 0.5 : 0.12);
  for (let i = 0; i < syl; i++) {
    const t = t0 + i / v.rate + (Math.random() - 0.5) * 0.02;
    const len = (0.6 + Math.random() * 0.35) / v.rate;
    const o = ac.createOscillator();
    o.type = v.type;
    const f = v.base + (Math.random() - 0.5) * v.spread * 2;
    o.frequency.setValueAtTime(f, t);
    o.frequency.linearRampToValueAtTime(f * (0.92 + Math.random() * 0.12), t + len);
    // a vowel-ish formant
    const fm = ac.createBiquadFilter();
    fm.type = 'bandpass';
    fm.frequency.value = 400 + Math.random() * 1400;
    fm.Q.value = 3;
    const sg = ac.createGain();
    env(sg, t, 0.015, v.vol * (v.whisper ? 0.7 : 1), len);
    o.connect(fm);
    fm.connect(sg);
    sg.connect(g);
    o.start(t);
    o.stop(t + len + 0.05);
    if (v.whisper) {
      const n = noise(len, t);
      const nf = ac.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 2500;
      const ng = ac.createGain();
      env(ng, t, 0.01, v.vol * 0.5, len);
      n.connect(nf);
      nf.connect(ng);
      ng.connect(g);
    }
  }
  return dur;
}

// ---------- heartbeat when you're nearly spotted ----------
export function setTension(k) {
  if (!ac) return;
  if (!heart) {
    heart = { next: 0 };
  }
  if (k < 0.15) return;
  const t = now();
  if (t < heart.next) return;
  const gap = 0.95 - k * 0.5;
  heart.next = t + gap;
  for (const [at, v] of [[0, 1], [0.16, 0.6]]) {
    const o = ac.createOscillator();
    o.frequency.setValueAtTime(58, t + at);
    o.frequency.exponentialRampToValueAtTime(38, t + at + 0.12);
    const g = ac.createGain();
    env(g, t + at, 0.005, 0.35 * k * v, 0.14);
    o.connect(g);
    out(g, 0);
    o.start(t + at);
    o.stop(t + at + 0.2);
  }
}
