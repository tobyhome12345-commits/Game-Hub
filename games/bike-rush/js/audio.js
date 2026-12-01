// =============================================================
//  SOUND — every sound is made by code (no audio files to load)
// =============================================================
//  Loops: tyre rumble, gravel crunch, wind, skid.
//  One-shots: landing thud, crash, checkpoint chime, trick ding.
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function loadMuted() {
  try {
    return localStorage.getItem('bikeRush.muted') === '1';
  } catch {
    return false;
  }
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let muted = loadMuted();
  const loops = {};

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);

    // 2 seconds of white noise, reused by everything
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;

    const loop = (type, freq, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(master);
      return { f, g };
    };
    loops.roll = loop('lowpass', 300, 0.8);
    loops.gravel = loop('bandpass', 1500, 1.1);
    loops.wind = loop('bandpass', 700, 0.5);
    loops.skid = loop('bandpass', 2400, 5);
    src.start();
  }

  // called every frame with the bike state
  function update(s) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = clamp(s.speed / 20, 0, 1.3);
    const on = s.active ? 1 : 0;
    const ground = s.grounded ? on : 0;
    loops.roll.g.gain.setTargetAtTime(ground * (0.04 + 0.5 * v), t, 0.06);
    loops.roll.f.frequency.setTargetAtTime(180 + 420 * v, t, 0.1);
    loops.gravel.g.gain.setTargetAtTime(ground * (1 - s.onTrail) * 0.22 * v, t, 0.06);
    loops.wind.g.gain.setTargetAtTime(on * (0.01 + 0.16 * v * v + (s.grounded ? 0 : 0.06)), t, 0.15);
    loops.wind.f.frequency.setTargetAtTime(500 + 900 * v, t, 0.2);
    loops.skid.g.gain.setTargetAtTime(ground * s.sliding * 0.22 * clamp(v * 2, 0, 1), t, 0.04);
  }

  function blip({ freq = 440, to = freq, dur = 0.15, type = 'sine', vol = 0.3, delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function burst({ dur = 0.3, freq = 800, vol = 0.4, type = 'lowpass' }) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  const sfx = {
    land(impact) {
      const k = clamp(impact / 10, 0.15, 1);
      blip({ freq: 120, to: 45, dur: 0.22, vol: 0.5 * k });
      burst({ dur: 0.18, freq: 900, vol: 0.25 * k });
    },
    hop() {
      blip({ freq: 220, to: 330, dur: 0.08, vol: 0.12, type: 'triangle' });
    },
    pop() {
      blip({ freq: 520, to: 1040, dur: 0.12, vol: 0.18, type: 'triangle' });
    },
    crash() {
      burst({ dur: 0.8, freq: 500, vol: 0.6 });
      blip({ freq: 90, to: 35, dur: 0.35, vol: 0.6 });
      blip({ freq: 70, to: 30, dur: 0.3, vol: 0.4, delay: 0.28 });
      burst({ dur: 0.4, freq: 2500, vol: 0.15, type: 'bandpass' });
    },
    trick(rank) {
      const notes = [523, 659, 784, 1047, 1319];
      const count = clamp(1 + rank, 2, 5);
      for (let i = 0; i < count; i++) blip({ freq: notes[i], dur: 0.16, vol: 0.14, type: 'triangle', delay: i * 0.07 });
    },
    bank() {
      blip({ freq: 784, dur: 0.12, vol: 0.12, type: 'square', delay: 0 });
      blip({ freq: 1175, dur: 0.22, vol: 0.12, type: 'square', delay: 0.09 });
    },
    checkpoint() {
      blip({ freq: 880, dur: 0.18, vol: 0.2 });
      blip({ freq: 1320, dur: 0.35, vol: 0.2, delay: 0.12 });
    },
    beep(go) {
      blip({ freq: go ? 1046 : 523, dur: go ? 0.45 : 0.2, vol: 0.22, type: 'square' });
    },
    finish() {
      [523, 659, 784, 1047].forEach((f, i) => blip({ freq: f, dur: 0.3, vol: 0.18, type: 'triangle', delay: i * 0.11 }));
    },
  };

  function toggleMute() {
    muted = !muted;
    try {
      localStorage.setItem('bikeRush.muted', muted ? '1' : '0');
    } catch {
      /* private mode: fine */
    }
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
    return muted;
  }

  return { start, update, sfx, toggleMute, isMuted: () => muted, suspend: () => ctx?.suspend(), resume: () => ctx?.resume() };
}
