// =============================================================
//  AUDIO — every sound is made by code (no sound files!)
// =============================================================
//  Wind that gets louder when you glide, soft footsteps, a whoosh
//  when you jump, a thud when you land, splashes, bird chirps, and
//  a little bell tune when you find a Sky Shard.
// =============================================================

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let wind = null;
  let volume = 0.7;
  let muted = false;
  let ducked = false;
  let stepT = 0;
  let birdT = 3;
  let climbT = 0;

  function applyVolume() {
    if (!master) return;
    const v = muted ? 0 : volume * (ducked ? 0.35 : 1);
    master.gain.setTargetAtTime(v, ctx.currentTime, 0.08);
  }

  function makeNoise() {
    const len = ctx.sampleRate * 2;
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // slightly "pink" noise: softer than pure hiss
      last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
      d[i] = last * 1.6;
    }
    return b;
  }

  // a short burst of filtered noise (steps, thuds, splashes, whooshes)
  function burst({ freq = 800, q = 1, type = 'bandpass', dur = 0.12, gain = 0.3, attack = 0.005, sweep = 0, delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  // a single tone (bells, bird chirps, thumps)
  function tone({ freq = 440, to = 0, type = 'sine', dur = 0.3, gain = 0.2, attack = 0.005, delay = 0 }) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function startWind() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 400;
    f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0.03;
    src.connect(f).connect(g).connect(master);
    src.start();
    wind = { f, g, gust: 0 };
  }

  function bird() {
    // two or three quick chirps from a random little bird
    const base = 2200 + Math.random() * 1600;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) tone({ freq: base * (1 + Math.random() * 0.15), to: base * 1.35, dur: 0.09, gain: 0.025, delay: i * 0.13 });
  }

  return {
    start(vol) {
      volume = vol;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
          ctx = new AC();
        } catch {
          ctx = null;
          return;
        }
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        noiseBuf = makeNoise();
        startWind();
      }
      ctx.resume?.();
      applyVolume();
    },
    duck(on) {
      ducked = on;
      applyVolume();
    },
    toggleMute() {
      muted = !muted;
      applyVolume();
    },
    setVolume(v) {
      volume = v;
      applyVolume();
    },
    event(e, p) {
      if (!ctx) return;
      switch (e.type) {
        case 'jump':
          burst({ freq: 900, q: 0.8, dur: 0.22, gain: 0.07, attack: 0.03, sweep: 1.8 });
          break;
        case 'land': {
          const k = Math.min(1, e.impact / 25);
          burst({ type: 'lowpass', freq: 260 + 200 * k, q: 0.5, dur: 0.15 + 0.2 * k, gain: 0.12 + 0.35 * k });
          if (k > 0.5) tone({ freq: 90, to: 45, dur: 0.3, gain: 0.25 * k });
          break;
        }
        case 'glideOpen':
          burst({ freq: 1400, q: 1.2, dur: 0.18, gain: 0.16, attack: 0.01, sweep: 0.5 });
          burst({ freq: 700, q: 1, dur: 0.25, gain: 0.1, delay: 0.05 });
          break;
        case 'glideClose':
          burst({ freq: 1000, q: 1.2, dur: 0.12, gain: 0.1, sweep: 0.6 });
          break;
        case 'grab':
        case 'mantle':
          burst({ freq: 1800, q: 2, dur: 0.07, gain: 0.08 });
          break;
        case 'climbJump':
          burst({ freq: 1200, q: 0.8, dur: 0.2, gain: 0.08, attack: 0.02, sweep: 1.5 });
          break;
        case 'slip':
          burst({ freq: 2200, q: 1, dur: 0.35, gain: 0.06, sweep: 0.4 });
          break;
        case 'splash': {
          const k = Math.min(1, (e.speed || 5) / 15);
          burst({ type: 'lowpass', freq: 1800, q: 0.6, dur: 0.4 + 0.4 * k, gain: 0.12 + 0.2 * k, sweep: 0.3 });
          burst({ freq: 3000, q: 1, dur: 0.25, gain: 0.05, delay: 0.08 });
          break;
        }
        case 'hurt':
          tone({ freq: 160, to: 70, type: 'triangle', dur: 0.25, gain: 0.2 });
          break;
        case 'ko':
          tone({ freq: 300, to: 80, type: 'triangle', dur: 1.0, gain: 0.18 });
          break;
        case 'winded':
          burst({ freq: 700, q: 0.7, dur: 0.6, gain: 0.08, attack: 0.15 });
          burst({ freq: 600, q: 0.7, dur: 0.6, gain: 0.06, attack: 0.15, delay: 0.75 });
          break;
        default:
      }
      void p;
    },
    // a bell tune: one per shard, a longer one for the fifth (or a soft hum for the Waystone)
    chime(all, attune = false) {
      if (!ctx) return;
      if (attune) {
        for (const [f, d] of [[392, 0], [587, 0.12], [784, 0.24]]) tone({ freq: f, type: 'sine', dur: 1.6, gain: 0.08, attack: 0.05, delay: d });
        return;
      }
      const notes = all ? [523, 659, 784, 1047, 1319, 1568] : [784, 988, 1175];
      notes.forEach((f, i) => {
        tone({ freq: f, type: 'triangle', dur: 0.9, gain: 0.09, delay: i * 0.09 });
        tone({ freq: f * 2, type: 'sine', dur: 0.5, gain: 0.03, delay: i * 0.09 });
      });
    },
    update(p, dt) {
      if (!ctx || !wind) return;
      const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
      // wind: a soft breeze, much louder when gliding or falling fast
      wind.gust += dt * 0.4;
      const breeze = 0.025 + 0.015 * Math.sin(wind.gust) * Math.sin(wind.gust * 0.37);
      const rush = p.state === 'glide' ? 0.05 + speed * 0.006 : p.state === 'air' ? Math.min(0.16, speed * 0.005) : 0;
      wind.g.gain.setTargetAtTime(breeze + rush, ctx.currentTime, 0.2);
      wind.f.frequency.setTargetAtTime(380 + speed * 30, ctx.currentTime, 0.25);
      // footsteps
      const flat = Math.hypot(p.vel.x, p.vel.z);
      if (p.state === 'ground' && flat > 0.8) {
        stepT -= dt * (flat / 2.6);
        if (stepT <= 0) {
          stepT = 1;
          burst({ type: 'lowpass', freq: 520 + Math.random() * 200, q: 0.7, dur: 0.08, gain: p.sprinting ? 0.075 : 0.05 });
        }
      } else stepT = Math.min(stepT, 0.3);
      // swimming strokes
      if (p.state === 'swim' && flat > 0.5) {
        stepT -= dt * (flat / 2.2);
        if (stepT <= 0) {
          stepT = 1;
          burst({ type: 'lowpass', freq: 1200, q: 0.5, dur: 0.3, gain: 0.05, sweep: 0.4 });
        }
      }
      // hand-over-hand climbing
      if (p.state === 'climb' && p.climb?.moving) {
        climbT -= dt * 2.4;
        if (climbT <= 0) {
          climbT = 1;
          burst({ freq: 1500 + Math.random() * 600, q: 2, dur: 0.05, gain: 0.04 });
        }
      }
      // birds in the meadow (not up high or out at sea)
      birdT -= dt;
      if (birdT <= 0) {
        birdT = 4 + Math.random() * 9;
        if (p.pos.y < 60 && p.state !== 'swim') bird();
      }
    },
  };
}
