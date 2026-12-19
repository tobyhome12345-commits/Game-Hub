// =============================================================
//  AUDIO — tiny synth sound effects (no files to load)
// =============================================================
//  play(name, strength) for one-shots; setWind(k) for the rushing
//  air that grows with speed / height of a fall; step() for feet.
// =============================================================

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let wind = null;
  let on = true;

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = on ? 0.5 : 0;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // looping wind
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(master);
    src.start();
    wind = { f, g };
  }
  // browsers only allow sound after a click / key
  const unlock = () => {
    init();
    ctx?.resume?.();
  };
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);

  function tone(freq, to, time, type = 'sine', vol = 0.3, delay = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + time);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + time);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + time + 0.02);
  }
  function noise(time, freq, vol = 0.3, type = 'lowpass', delay = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + time);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + time + 0.02);
  }

  const SOUNDS = {
    jump: () => tone(300, 520, 0.12, 'triangle', 0.18),
    longjump: () => tone(260, 640, 0.18, 'triangle', 0.2),
    walljump: () => {
      noise(0.08, 1800, 0.25, 'bandpass');
      tone(380, 700, 0.14, 'triangle', 0.18);
    },
    land: (k = 1) => noise(0.12, 400 + 300 * k, 0.25 * Math.min(1, 0.3 + k)),
    stun: () => {
      noise(0.3, 300, 0.5);
      tone(160, 60, 0.3, 'sawtooth', 0.12);
    },
    roll: () => noise(0.35, 700, 0.25),
    slide: () => noise(0.4, 1200, 0.15, 'bandpass'),
    wallrun: () => noise(0.25, 2400, 0.12, 'bandpass'),
    climb: () => noise(0.15, 900, 0.18, 'bandpass'),
    grab: () => {
      noise(0.05, 2500, 0.25, 'highpass');
      tone(200, 150, 0.08, 'square', 0.06);
    },
    climbup: () => noise(0.2, 600, 0.18),
    vault: () => noise(0.15, 1000, 0.2, 'bandpass'),
    pad: () => tone(200, 1200, 0.4, 'sine', 0.3),
    checkpoint: () => {
      tone(660, 660, 0.18, 'triangle', 0.22);
      tone(990, 990, 0.3, 'triangle', 0.22, 0.12);
    },
    finish: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.5, 'triangle', 0.22, i * 0.12)),
    respawn: () => tone(500, 200, 0.3, 'sine', 0.2),
    step: () => noise(0.04, 900 + Math.random() * 400, 0.06),
  };

  return {
    play(name, k) {
      if (on && ctx) SOUNDS[name]?.(k);
    },
    setWind(k) {
      if (!wind) return;
      const t = ctx.currentTime;
      wind.g.gain.setTargetAtTime(on ? Math.min(0.35, k * 0.35) : 0, t, 0.15);
      wind.f.frequency.setTargetAtTime(300 + k * 900, t, 0.2);
    },
    setOn(v) {
      on = v;
      if (master) master.gain.value = on ? 0.5 : 0;
    },
    get on() {
      return on;
    },
  };
}
