// =============================================================
//  AUDIO — every sound is made by code (no sound files)
// =============================================================
//  wind (louder up high, in gusts and when you fall fast), climbing
//  taps, chalk puffs, piton tinks, rope creaks, thuds, glint sparkles,
//  a delivery chime, rock rumbles, and soft plucky music that changes
//  key at night.
// =============================================================

let ac = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let windGain = null;
let windFilter = null;
let noiseBuf = null;
const prefs = { sound: true, music: true };
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem('sheer.audio') || '{}'));
} catch {
  // keep defaults
}

function savePrefs() {
  try {
    localStorage.setItem('sheer.audio', JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export const audioPrefs = prefs;

// must be called from a click / key press (browsers need a gesture)
export function initAudio() {
  if (ac) {
    if (ac.state === 'suspended') ac.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = 0.9;
  master.connect(ac.destination);
  sfxBus = ac.createGain();
  sfxBus.gain.value = prefs.sound ? 1 : 0;
  sfxBus.connect(master);
  musicBus = ac.createGain();
  musicBus.gain.value = prefs.music ? 0.55 : 0;
  musicBus.connect(master);
  // white noise, reused by everything noisy
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) {
    // a bit of pink-ish smoothing
    b = b * 0.6 + (Math.random() * 2 - 1) * 0.4;
    d[i] = b * 1.6;
  }
  // the wind: looping noise through a moving low-pass
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  windFilter = ac.createBiquadFilter();
  windFilter.type = 'lowpass';
  windFilter.frequency.value = 400;
  windFilter.Q.value = 0.7;
  windGain = ac.createGain();
  windGain.gain.value = 0;
  src.connect(windFilter);
  windFilter.connect(windGain);
  windGain.connect(sfxBus);
  src.start();
}

export function setSound(on) {
  prefs.sound = on;
  savePrefs();
  if (sfxBus) sfxBus.gain.setTargetAtTime(on ? 1 : 0, ac.currentTime, 0.05);
}
export function setMusic(on) {
  prefs.music = on;
  savePrefs();
  if (musicBus) musicBus.gain.setTargetAtTime(on ? 0.55 : 0, ac.currentTime, 0.1);
}

// ---------- building blocks ----------
function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}

function tone(freq, { type = 'sine', vol = 0.2, a = 0.005, dec = 0.3, at = 0, slide = 0, bus = sfxBus } = {}) {
  if (!ac) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + a + dec);
  env(g, t, a, vol, dec);
  o.connect(g);
  g.connect(bus);
  o.start(t);
  o.stop(t + a + dec + 0.05);
}

function noise({ vol = 0.2, a = 0.005, dec = 0.2, f = 1200, q = 0.8, type = 'bandpass', at = 0, slide = 0 } = {}) {
  if (!ac) return;
  const t = ac.currentTime + at;
  const s = ac.createBufferSource();
  s.buffer = noiseBuf;
  const fl = ac.createBiquadFilter();
  fl.type = type;
  fl.frequency.setValueAtTime(f, t);
  if (slide) fl.frequency.exponentialRampToValueAtTime(Math.max(40, f * slide), t + a + dec);
  fl.Q.value = q;
  const g = ac.createGain();
  env(g, t, a, vol, dec);
  s.connect(fl);
  fl.connect(g);
  g.connect(sfxBus);
  s.start(t, Math.random() * 1.5);
  s.stop(t + a + dec + 0.05);
}

// ---------- sound effects ----------
const R = Math.random;
export const sfx = {
  hand() {
    noise({ vol: 0.05, dec: 0.05, f: 2600 + R() * 1200, q: 1.5 });
  },
  foot() {
    noise({ vol: 0.06, dec: 0.06, f: 700 + R() * 300, q: 1.2 });
  },
  step() {
    noise({ vol: 0.07, dec: 0.07, f: 420 + R() * 200, q: 1 });
    tone(90 + R() * 20, { vol: 0.05, dec: 0.06 });
  },
  grab() {
    noise({ vol: 0.12, dec: 0.12, f: 3000, q: 0.6, slide: 0.5 }); // chalk puff
  },
  jump() {
    noise({ vol: 0.1, a: 0.02, dec: 0.18, f: 600, q: 0.7, slide: 2.5 });
  },
  lunge() {
    noise({ vol: 0.14, a: 0.02, dec: 0.22, f: 500, q: 0.7, slide: 3 });
    tone(220, { type: 'triangle', vol: 0.05, dec: 0.15, slide: 1.6 });
  },
  land(k = 1) {
    tone(70, { vol: 0.25 * k, dec: 0.18, slide: 0.6 });
    noise({ vol: 0.12 * k, dec: 0.12, f: 500, q: 0.6 });
  },
  thud() {
    tone(55, { vol: 0.4, dec: 0.4, slide: 0.5 });
    noise({ vol: 0.25, dec: 0.3, f: 300, q: 0.5 });
  },
  piton() {
    // three hammer taps, then a ring
    for (let i = 0; i < 3; i++) {
      tone(1900 + i * 140, { type: 'triangle', vol: 0.1, dec: 0.08, at: i * 0.09 });
      noise({ vol: 0.06, dec: 0.03, f: 4000, q: 2, at: i * 0.09 });
    }
    tone(2600, { vol: 0.06, dec: 0.6, at: 0.27 });
    tone(3910, { vol: 0.03, dec: 0.4, at: 0.27 });
  },
  clip() {
    tone(1500, { type: 'triangle', vol: 0.08, dec: 0.06 });
    tone(2200, { type: 'triangle', vol: 0.06, dec: 0.08, at: 0.05 });
  },
  unclip() {
    tone(2200, { type: 'triangle', vol: 0.06, dec: 0.06 });
    tone(1400, { type: 'triangle', vol: 0.06, dec: 0.08, at: 0.05 });
  },
  creak(k = 1) {
    // a rope going taut
    tone(140 + R() * 40, { type: 'sawtooth', vol: 0.04 * k, a: 0.02, dec: 0.25, slide: 1.35 });
    noise({ vol: 0.05 * k, dec: 0.2, f: 900, q: 4 });
  },
  fling() {
    noise({ vol: 0.16, a: 0.03, dec: 0.3, f: 400, q: 0.6, slide: 4 });
  },
  line() {
    noise({ vol: 0.05, a: 0.05, dec: 0.25, f: 1800, q: 3 });
  },
  slip() {
    noise({ vol: 0.12, dec: 0.25, f: 2400, q: 1, slide: 0.3 });
    tone(500, { type: 'triangle', vol: 0.05, dec: 0.2, slide: 0.5 });
  },
  glint() {
    const base = 1318;
    [1, 1.26, 1.5, 2].forEach((m, i) => tone(base * m, { vol: 0.06, dec: 0.25, at: i * 0.05 }));
  },
  deliver() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, { type: 'triangle', vol: 0.1, dec: 0.5, at: i * 0.08 }));
  },
  buy() {
    [784, 988, 1318].forEach((f, i) => tone(f, { type: 'triangle', vol: 0.08, dec: 0.3, at: i * 0.06 }));
  },
  crash() {
    for (let i = 0; i < 6; i++) tone(2000 + R() * 2500, { type: 'triangle', vol: 0.05, dec: 0.15 + R() * 0.2, at: R() * 0.08 });
    noise({ vol: 0.2, dec: 0.25, f: 5000, q: 0.5 });
  },
  crumble() {
    for (let i = 0; i < 5; i++) noise({ vol: 0.08, dec: 0.06, f: 600 + R() * 900, q: 1.5, at: i * 0.05 + R() * 0.03 });
  },
  rumble() {
    noise({ vol: 0.25, a: 0.25, dec: 1.2, f: 140, q: 0.6, type: 'lowpass' });
  },
  rock() {
    tone(60, { vol: 0.25, dec: 0.25, slide: 0.7 });
    noise({ vol: 0.15, dec: 0.2, f: 400, q: 0.7 });
  },
  gust() {
    noise({ vol: 0.18, a: 0.6, dec: 1.6, f: 300, q: 0.5, slide: 3 });
  },
  moths() {
    [880, 1108, 1318, 1760].forEach((f, i) => tone(f, { vol: 0.05, a: 0.05, dec: 0.8, at: i * 0.15 }));
  },
  talk() {
    tone(500 + R() * 200, { type: 'triangle', vol: 0.03, dec: 0.04 });
  },
  page() {
    noise({ vol: 0.08, a: 0.02, dec: 0.18, f: 3500, q: 0.6 });
  },
  lamp() {
    [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, { type: 'triangle', vol: 0.09, dec: 1.2, at: i * 0.12 }));
  },
};

// ---------- continuous: the wind ----------
//  alt = altitude, speed = how fast you're moving, gust = 0..1
export function updateWind(alt, speed, gust) {
  if (!ac) return;
  const high = Math.max(0, Math.min(1, (alt - 40) / 300));
  const low = Math.max(0, Math.min(1, (-alt - 150) / 250));
  const v = 0.035 + high * 0.08 + low * 0.03 + Math.min(1, speed / 25) * 0.12 + gust * 0.2;
  windGain.gain.setTargetAtTime(v, ac.currentTime, 0.3);
  windFilter.frequency.setTargetAtTime(300 + high * 500 + speed * 25 + gust * 900, ac.currentTime, 0.3);
}

// ---------- music: soft plucks on a pentatonic scale ----------
const DAY = [0, 2, 4, 7, 9]; // major pentatonic
const NIGHT = [0, 3, 5, 7, 10]; // minor pentatonic
let nextNote = 0;
let bar = 0;
let chord = 0;
const ROOTS = [0, 5, 7, 3]; // a slow loop of roots

function pluck(freq, at, vol) {
  // a soft plucked string: triangle + quick lowpass close
  const t = ac.currentTime + at;
  const o = ac.createOscillator();
  const o2 = ac.createOscillator();
  const f = ac.createBiquadFilter();
  const g = ac.createGain();
  o.type = 'triangle';
  o2.type = 'sine';
  o.frequency.value = freq;
  o2.frequency.value = freq * 2.002;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq * 6, t);
  f.frequency.exponentialRampToValueAtTime(freq * 1.2, t + 0.6);
  env(g, t, 0.004, vol, 1.4);
  o.connect(f);
  o2.connect(f);
  f.connect(g);
  g.connect(musicBus);
  o.start(t);
  o2.start(t);
  o.stop(t + 1.5);
  o2.stop(t + 1.5);
}

export function updateMusic(dt, night, intensity = 0) {
  if (!ac || !prefs.music) return;
  nextNote -= dt;
  if (nextNote > 0) return;
  const scale = night > 0.5 ? NIGHT : DAY;
  const tempo = 0.42 - intensity * 0.12;
  nextNote = tempo * (Math.random() < 0.3 ? 2 : 1);
  bar++;
  if (bar % 16 === 0) chord = (chord + 1) % ROOTS.length;
  const root = 220 * Math.pow(2, ROOTS[chord] / 12) * (night > 0.5 ? 0.84 : 1);
  // bass every 8th beat
  if (bar % 8 === 0) pluck(root / 2, 0, 0.12);
  if (Math.random() < 0.72) {
    const deg = scale[Math.floor(Math.random() * scale.length)];
    const oct = Math.random() < 0.3 ? 2 : 1;
    pluck(root * Math.pow(2, deg / 12) * oct, 0, 0.07);
  }
}
