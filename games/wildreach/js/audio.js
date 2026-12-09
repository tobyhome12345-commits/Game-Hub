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
  // the region's sounds: birdsong? how windy? (crunchy snow footsteps)
  let place = { birds: true, wind: 1, snow: false };
  let climbT = 0;
  let hum = null; // the staff charging up: { o, o2, g }
  let drone = null; // a low, tense drone while something chases you
  let tension = 0;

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

  // a fox yip: a quick bright up-down chirp (k = loudness, pitch = higher for a scared one)
  function yip(k = 1, delay = 0, pitch = 1) {
    if (k <= 0.01) return;
    tone({ freq: 1050 * pitch, to: 1650 * pitch, type: 'triangle', dur: 0.08, gain: 0.07 * k, delay });
    tone({ freq: 1500 * pitch, to: 900 * pitch, type: 'sine', dur: 0.12, gain: 0.05 * k, delay: delay + 0.06 });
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

  // the charge: a low hum that rises while you hold it
  function humStart() {
    humStop();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o.type = 'sawtooth';
    o2.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(220, t + 1.2);
    o2.frequency.setValueAtTime(330, t);
    o2.frequency.exponentialRampToValueAtTime(660, t + 1.2);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(1800, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.3);
    o.connect(f);
    o2.connect(f);
    f.connect(g).connect(master);
    o.start(t);
    o2.start(t);
    hum = { o, o2, g };
  }
  function humStop() {
    if (!hum) return;
    const t = ctx.currentTime;
    hum.g.gain.cancelScheduledValues(t);
    hum.g.gain.setTargetAtTime(0.0001, t, 0.04);
    hum.o.stop(t + 0.3);
    hum.o2.stop(t + 0.3);
    hum = null;
  }

  // the tension drone: two detuned low notes + a slow throb (quiet until something's after you)
  function startDrone() {
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 320;
    const oscs = [];
    for (const [fr, type] of [[55, 'sawtooth'], [55 * 1.012, 'sawtooth'], [82.4, 'triangle']]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = fr;
      o.connect(f);
      o.start(t);
      oscs.push(o);
    }
    // a throb
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 1.6;
    const lg = ctx.createGain();
    lg.gain.value = 120;
    lfo.connect(lg).connect(f.frequency);
    lfo.start(t);
    f.connect(g).connect(master);
    drone = { g, f, oscs, lfo };
  }

  // a creature sound, quieter far away
  function near(e, p, far = 45) {
    if (e.x === undefined) return 1;
    const d = Math.hypot(e.x - p.pos.x, (e.y ?? p.pos.y) - p.pos.y, e.z - p.pos.z);
    return Math.max(0.1, 1 - d / far);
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
        // ---- the Dawnstaff and friends ----
        case 'swing': {
          // a whoosh (the third, two-handed one deeper and bigger)
          const big = e.n === 2;
          burst({ freq: big ? 700 : 1100 + e.n * 250, q: 1.4, dur: big ? 0.32 : 0.2, gain: big ? 0.16 : 0.11, attack: 0.04, sweep: big ? 0.45 : 1.7, delay: big ? 0.16 : 0.05 });
          break;
        }
        case 'strike':
          if (e.n === 2) tone({ freq: 120, to: 50, type: 'triangle', dur: 0.25, gain: 0.16 }); // the slam into the ground
          break;
        case 'chargeStart':
          humStart();
          break;
        case 'chargeStop':
          humStop();
          break;
        case 'burst': {
          // a bright shimmer + a soft boom
          const k = e.level ?? 0;
          for (const [f, d] of [[880, 0], [1320, 0.03], [1760, 0.06], [2640, 0.09]]) tone({ freq: f * (1 + 0.2 * k), to: f * 1.5, type: 'sine', dur: 0.7, gain: 0.05 + 0.03 * k, delay: d });
          tone({ freq: 90, to: 40, type: 'sine', dur: 0.5, gain: 0.22 + 0.1 * k });
          burst({ type: 'lowpass', freq: 900, q: 0.5, dur: 0.5, gain: 0.12, sweep: 0.3 });
          break;
        }
        case 'roll':
          burst({ freq: 500, q: 0.8, dur: 0.32, gain: 0.1, attack: 0.03, sweep: 0.6 });
          burst({ type: 'lowpass', freq: 300, q: 0.5, dur: 0.12, gain: 0.08, delay: 0.25 });
          break;
        case 'throw':
          burst({ freq: 1500, q: 1.2, dur: 0.16, gain: 0.08, attack: 0.03, sweep: 1.6, delay: 0.12 });
          break;
        case 'clack': {
          // a stone knocking on something, quieter far away
          const d = Math.hypot(e.x - p.pos.x, e.y - p.pos.y, e.z - p.pos.z);
          const k = Math.max(0.15, 1 - d / 40) * (e.first ? 1 : 0.5);
          burst({ freq: 2400 + Math.random() * 900, q: 4, dur: 0.06, gain: 0.12 * k });
          burst({ freq: 900, q: 2, dur: 0.05, gain: 0.07 * k, delay: 0.01 });
          break;
        }
        case 'sneakOn':
          burst({ freq: 600, q: 0.6, dur: 0.18, gain: 0.04, attack: 0.04 });
          break;
        case 'sneakOff':
          burst({ freq: 800, q: 0.6, dur: 0.14, gain: 0.035, attack: 0.03 });
          break;
        case 'noStamina':
          tone({ freq: 180, to: 140, type: 'triangle', dur: 0.18, gain: 0.08 });
          break;
        // ---- the gloom ----
        case 'gloomSuspect': {
          // "hm?": a breathy, questioning rumble
          const k = near(e, p, 35);
          burst({ type: 'lowpass', freq: 380, q: 0.8, dur: 0.35, gain: 0.08 * k, attack: 0.06, sweep: 1.6 });
          tone({ freq: 140, to: 190, type: 'triangle', dur: 0.32, gain: 0.07 * k, attack: 0.05 });
          break;
        }
        case 'gloomAlert': {
          // a sting + a snarl: it has seen you
          const k = near(e, p);
          tone({ freq: 233, to: 220, type: 'sawtooth', dur: 0.4, gain: 0.05 + 0.04 * k });
          tone({ freq: 247, to: 233, type: 'sawtooth', dur: 0.4, gain: 0.04 + 0.03 * k, delay: 0.02 });
          burst({ type: 'lowpass', freq: 240, q: 1.5, dur: 0.6, gain: 0.2 * k, attack: 0.05, sweep: 1.8, delay: 0.05 });
          break;
        }
        case 'gloomWindup': {
          const k = near(e, p, 30);
          burst({ type: 'lowpass', freq: 160, q: 2.5, dur: 0.55, gain: 0.22 * k, attack: 0.25, sweep: 2.6 });
          break;
        }
        case 'gloomLunge': {
          const k = near(e, p, 30);
          burst({ freq: 900, q: 1.2, dur: 0.22, gain: 0.14 * k, attack: 0.02, sweep: 0.5 });
          break;
        }
        case 'gloomBite':
          burst({ freq: 2600, q: 3, dur: 0.07, gain: 0.16 });
          tone({ freq: 110, to: 55, type: 'triangle', dur: 0.2, gain: 0.18 });
          break;
        case 'gloomHit': {
          // a thud into smoke + a hiss
          const k = near(e, p, 30);
          tone({ freq: e.kind === 'stone' ? 300 : 150, to: 60, type: 'triangle', dur: 0.18, gain: (e.kind === 'stone' ? 0.06 : 0.18) * k });
          burst({ freq: 1400, q: 0.8, dur: 0.3, gain: 0.08 * k, sweep: 0.5, delay: 0.03 });
          break;
        }
        case 'gloomDead': {
          // it dissolves: falling shimmer + a long breath out
          const k = near(e, p);
          for (const [f, d] of [[1200, 0], [900, 0.06], [700, 0.12]]) tone({ freq: f, to: f * 0.5, type: 'sine', dur: 0.8, gain: 0.04 * k, delay: d });
          burst({ freq: 600, q: 0.6, dur: 1.1, gain: 0.12 * k, attack: 0.05, sweep: 0.25 });
          break;
        }
        // ---- the Spitter ----
        case 'spitWindup': {
          // a wet, rising gurgle as it swells up
          const k = near(e, p, 35);
          burst({ type: 'bandpass', freq: 300, q: 3, dur: 0.65, gain: 0.16 * k, attack: 0.4, sweep: 3.2 });
          tone({ freq: 150, to: 330, type: 'triangle', dur: 0.62, gain: 0.05 * k, attack: 0.3 });
          break;
        }
        case 'spit': {
          // "ptoo!": a pop + a hiss
          const k = near(e, p, 35);
          tone({ freq: 520, to: 140, type: 'sine', dur: 0.14, gain: 0.16 * k });
          burst({ freq: 2400, q: 1.2, dur: 0.18, gain: 0.09 * k, sweep: 0.4, delay: 0.02 });
          break;
        }
        case 'orbHit':
          // a fizzing splash on you
          burst({ freq: 1600, q: 0.7, dur: 0.35, gain: 0.16, sweep: 0.4 });
          tone({ freq: 260, to: 90, type: 'triangle', dur: 0.22, gain: 0.14 });
          break;
        case 'orbPop': {
          const k = near(e, p, 30);
          burst({ freq: e.batted ? 3000 : 1900, q: 1.5, dur: 0.14, gain: (e.batted ? 0.12 : 0.06) * k, sweep: 0.6 });
          break;
        }
        case 'orbBat':
          // the staff smacks it straight back: a bright "tock" + a rising zing
          tone({ freq: 880, to: 660, type: 'triangle', dur: 0.1, gain: 0.14 });
          tone({ freq: 700, to: 1800, type: 'sine', dur: 0.28, gain: 0.06, delay: 0.03 });
          break;
        // ---- the Warden ----
        case 'wardenSnore': {
          // a long, rumbling breath in... and out
          const k = near(e, p, 22);
          if (k < 0.15) break;
          burst({ type: 'lowpass', freq: 140, q: 1.2, dur: 1.3, gain: 0.14 * k, attack: 0.7, sweep: 1.4 });
          tone({ freq: 48, to: 58, type: 'sawtooth', dur: 1.2, gain: 0.035 * k, attack: 0.6 });
          burst({ type: 'lowpass', freq: 220, q: 0.8, dur: 1.0, gain: 0.09 * k, attack: 0.2, sweep: 0.5, delay: 1.4 });
          break;
        }
        case 'wardenWake': {
          const k = near(e, p, 40);
          tone({ freq: 65, to: 110, type: 'sawtooth', dur: 1.0, gain: 0.08 * k, attack: 0.3 });
          burst({ type: 'lowpass', freq: 260, q: 1, dur: 1.1, gain: 0.18 * k, attack: 0.4, sweep: 1.5 });
          break;
        }
        case 'wardenRoar':
        case 'wardenSummon': {
          // a huge roar (calling up help: with an eerie wail over it)
          const k = near(e, p, 60);
          for (const [f, to, d] of [[92, 70, 0], [97, 72, 0.02], [140, 96, 0.04]]) tone({ freq: f, to, type: 'sawtooth', dur: 1.3, gain: 0.07 * k, attack: 0.1, delay: d });
          burst({ type: 'lowpass', freq: 520, q: 0.7, dur: 1.3, gain: 0.3 * k, attack: 0.08, sweep: 0.6 });
          if (e.type === 'wardenSummon') for (const [f, d] of [[330, 0.2], [311, 0.5]]) tone({ freq: f, to: f * 0.5, type: 'sine', dur: 1.1, gain: 0.05 * k, delay: d });
          break;
        }
        case 'wardenWindup': {
          // a claw drawn back: a rising growl. Rearing up: a deeper, longer one + stone grinding
          const k = near(e, p, 40);
          if (e.atk === 'slam') {
            burst({ type: 'lowpass', freq: 110, q: 2.5, dur: 1.05, gain: 0.3 * k, attack: 0.6, sweep: 2.8 });
            burst({ freq: 900, q: 4, dur: 0.6, gain: 0.04 * k, attack: 0.3, delay: 0.25 });
          } else burst({ type: 'lowpass', freq: 150, q: 2.5, dur: 0.75, gain: 0.26 * k, attack: 0.35, sweep: 2.4 });
          break;
        }
        case 'wardenSweep': {
          const k = near(e, p, 35);
          burst({ freq: 650, q: 0.9, dur: 0.38, gain: 0.22 * k, attack: 0.03, sweep: 0.35 });
          break;
        }
        case 'wardenSmash': {
          const k = near(e, p, 35);
          burst({ freq: 480, q: 0.9, dur: 0.15, gain: 0.18 * k, attack: 0.02, sweep: 0.5 });
          break;
        }
        case 'wardenSlam': {
          // BOOM + cracking stone
          const k = near(e, p, 60);
          tone({ freq: 62, to: 28, type: 'sine', dur: 1.0, gain: 0.5 * k });
          burst({ type: 'lowpass', freq: 340, q: 0.6, dur: 0.9, gain: 0.45 * k, sweep: 0.4 });
          for (let i = 0; i < 5; i++) burst({ freq: 1800 + Math.random() * 1800, q: 5, dur: 0.06, gain: 0.06 * k, delay: 0.04 + i * 0.05 });
          break;
        }
        case 'wardenExposed': {
          // its crystal opens: a bright, glassy chord
          const k = near(e, p, 40);
          for (const [f, d] of [[1047, 0], [1319, 0.05], [1568, 0.1]]) tone({ freq: f, type: 'triangle', dur: 0.9, gain: 0.05 * k, delay: d });
          break;
        }
        case 'wardenSleep': {
          const k = near(e, p, 30);
          burst({ type: 'lowpass', freq: 200, q: 0.8, dur: 0.9, gain: 0.1 * k, attack: 0.2, sweep: 0.5 });
          break;
        }
        case 'unbindStart':
          tone({ freq: 392, to: 523, type: 'sine', dur: 0.6, gain: 0.05, attack: 0.1 });
          break;
        case 'unbindStop':
          tone({ freq: 220, to: 160, type: 'triangle', dur: 0.4, gain: 0.08 });
          break;
        case 'sealBroken': {
          // glassy shatter + a boom + a rising bell
          for (let i = 0; i < 7; i++) burst({ freq: 2500 + Math.random() * 3000, q: 6, dur: 0.12, gain: 0.07, delay: i * 0.035 });
          tone({ freq: 80, to: 40, type: 'sine', dur: 0.7, gain: 0.3 });
          for (const [f, d] of [[523, 0.15], [659, 0.25], [784, 0.35], [1047, 0.45]]) tone({ freq: f, type: 'triangle', dur: 1.2, gain: 0.07, delay: d });
          break;
        }
        // ---- the fox (quieter far away) ----
        case 'berries':
          // a leafy rustle + a little pluck
          burst({ freq: 2600, q: 0.8, dur: 0.3, gain: 0.06, attack: 0.03, sweep: 0.7 });
          tone({ freq: 880, to: 1150, type: 'sine', dur: 0.12, gain: 0.05, delay: 0.16 });
          break;
        case 'toss':
          burst({ freq: 1800, q: 1.2, dur: 0.14, gain: 0.04, attack: 0.03, sweep: 1.3, delay: 0.18 });
          break;
        case 'berryLand':
          burst({ type: 'lowpass', freq: 700, q: 0.8, dur: 0.06, gain: 0.05 * near(e, p) });
          break;
        case 'foxCome':
          yip(0.6 * near(e, p));
          break;
        case 'foxFlee': {
          const k = near(e, p);
          yip(k, 0, 1.25);
          burst({ freq: 2000, q: 0.7, dur: 0.35, gain: 0.05 * k, attack: 0.02, sweep: 0.6, delay: 0.1 });
          break;
        }
        case 'foxEat':
          // munch munch munch
          for (let i = 0; i < 3; i++) burst({ type: 'lowpass', freq: 1300 + i * 150, q: 1.5, dur: 0.06, gain: 0.05 * near(e, p), delay: 0.15 + i * 0.17 });
          break;
        case 'foxTrust':
          yip(0.8, 0.5);
          yip(0.6, 0.68, 1.1);
          break;
        case 'foxFriend':
          for (const [d, k] of [[0, 1], [0.16, 1.1], [0.32, 1.25]]) yip(0.9, d, k);
          for (const [f, d] of [[659, 0.5], [784, 0.6], [988, 0.7], [1319, 0.82]]) tone({ freq: f, type: 'triangle', dur: 1.0, gain: 0.07, delay: d });
          break;
        case 'foxPet':
          // a happy little whine
          tone({ freq: 760, to: 980, type: 'sine', dur: 0.3, gain: 0.045, attack: 0.06 });
          tone({ freq: 980, to: 1250, type: 'sine', dur: 0.35, gain: 0.04, attack: 0.06, delay: 0.35 });
          break;
        case 'foxHide':
          tone({ freq: 1000, to: 640, type: 'sine', dur: 0.4, gain: 0.04 * near(e, p), attack: 0.05 });
          break;
        case 'wildFlee': {
          const k = near(e, p, 60);
          if (e.kind === 'rabbit') {
            // the warning thump of a hind foot, then a patter through the grass
            for (const d of [0, 0.19]) tone({ freq: 120, to: 60, type: 'sine', dur: 0.12, gain: 0.16 * k, delay: d });
            for (let i = 0; i < 7; i++) burst({ freq: 2600 + Math.random() * 900, q: 0.9, dur: 0.05, gain: 0.025 * k * (1 - i / 8), delay: 0.32 + i * 0.09 });
          } else if (e.kind === 'reindeer') {
            // a deep snort, then a long thunder of heavy hooves (and the click-click of reindeer knees!)
            burst({ freq: 850, q: 0.5, dur: 0.32, gain: 0.1 * k, attack: 0.015, sweep: 0.4 });
            for (let i = 0; i < 16; i++) {
              const d = 0.3 + i * 0.1 + (i % 3) * 0.03 + Math.random() * 0.02;
              tone({ freq: 70 + Math.random() * 18, to: 42, type: 'sine', dur: 0.12, gain: 0.15 * k * (1 - i / 18), delay: d });
              if (i % 2 === 0) burst({ freq: 2600 + Math.random() * 600, q: 4, dur: 0.025, gain: 0.02 * k * (1 - i / 18), delay: d + 0.02 });
            }
          } else if (e.kind === 'goat') {
            // a wobbly bleat ("meh-eh-eh"), then stones clattering down the slope
            for (let i = 0; i < 5; i++) {
              tone({ freq: 440 - i * 10, to: 410 - i * 10, type: 'sawtooth', dur: 0.085, gain: 0.03 * k, attack: 0.01, delay: i * 0.075 });
              tone({ freq: 880 - i * 20, type: 'triangle', dur: 0.08, gain: 0.012 * k, attack: 0.01, delay: i * 0.075 });
            }
            for (let i = 0; i < 9; i++) {
              const d = 0.5 + i * 0.11 + Math.random() * 0.08;
              burst({ freq: 3000 + Math.random() * 1600, q: 3, dur: 0.03, gain: 0.04 * k * (1 - i / 11), delay: d });
              tone({ freq: 900 + Math.random() * 600, to: 700, type: 'sine', dur: 0.04, gain: 0.025 * k * (1 - i / 11), delay: d + 0.01 });
            }
          } else if (e.kind === 'ptarmigan') {
            // a WHIRR of little wings (one bird after another), then their croaky "kok-kok-kok-kowww"
            for (let b = 0; b < 5; b++) {
              const st = b * 0.08 + Math.random() * 0.05;
              for (let i = 0; i < 14; i++) burst({ freq: 650 + Math.random() * 450, q: 0.7, dur: 0.035, gain: 0.05 * k * (1 - i / 16), delay: st + i * 0.042 });
            }
            for (let i = 0; i < 4; i++) tone({ freq: 270, to: 245, type: 'sawtooth', dur: 0.06, gain: 0.025 * k, attack: 0.005, delay: 0.75 + i * 0.1 });
            tone({ freq: 235, to: 310, type: 'sawtooth', dur: 0.26, gain: 0.025 * k, attack: 0.02, delay: 1.18 });
          } else {
            // a sharp snort, then hooves thudding away
            burst({ freq: 1500, q: 0.6, dur: 0.22, gain: 0.09 * k, attack: 0.01, sweep: 0.45 });
            for (let i = 0; i < 8; i++) tone({ freq: 95 + Math.random() * 20, to: 55, type: 'sine', dur: 0.09, gain: 0.12 * k * (1 - i / 9), delay: 0.25 + i * 0.13 + (i % 2) * 0.04 });
          }
          break;
        }
        case 'foxSmell':
          // sniff sniff
          for (const d of [0, 0.14, 0.3]) burst({ freq: 3200, q: 1.5, dur: 0.07, gain: 0.035 * near(e, p), attack: 0.02, delay: d });
          break;
        case 'foxDig': {
          // scritch-scratch for a couple of seconds
          const k = near(e, p);
          for (let i = 0; i < 14; i++) burst({ type: 'lowpass', freq: 900 + Math.random() * 500, q: 0.8, dur: 0.07, gain: 0.05 * k, delay: 0.05 + i * 0.16 + Math.random() * 0.04 });
          break;
        }
        case 'seedDug':
          // a sparkly rising "ta-da"
          for (const [f, d] of [[880, 0], [1175, 0.08], [1568, 0.16]]) tone({ freq: f, type: 'sine', dur: 0.6, gain: 0.05 * near(e, p), delay: d });
          yip(0.5 * near(e, p), 0.3, 1.1);
          break;
        case 'seedTake':
          for (const [f, d] of [[1047, 0], [1319, 0.07], [1760, 0.14]]) tone({ freq: f, type: 'triangle', dur: 0.7, gain: 0.07, delay: d });
          break;
        case 'healthUp':
          for (const [f, d] of [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.3], [1319, 0.42]]) tone({ freq: f, type: 'triangle', dur: 1.1, gain: 0.08, delay: d });
          tone({ freq: 130, to: 260, type: 'sine', dur: 0.9, gain: 0.12 });
          break;
        case 'foxGrowl': {
          // a low rumbling growl (a buzzy note, wobbling)
          if (!ctx) break;
          const t = ctx.currentTime;
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(95, t);
          o.frequency.linearRampToValueAtTime(82, t + 1.1);
          const f = ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = 520;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.09 * near(e, p), t + 0.12);
          g.gain.setValueAtTime(0.09 * near(e, p), t + 0.9);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 23;
          const lg = ctx.createGain();
          lg.gain.value = 0.04 * near(e, p);
          lfo.connect(lg).connect(g.gain);
          o.connect(f).connect(g).connect(master);
          o.start(t);
          lfo.start(t);
          o.stop(t + 1.3);
          lfo.stop(t + 1.3);
          break;
        }
        case 'foxPop':
          burst({ freq: 1700, q: 0.7, dur: 0.3, gain: 0.03 * near(e, p), attack: 0.04, sweep: 0.7 });
          break;
        case 'pickup':
          for (const [f, d] of [[523, 0], [784, 0.1], [1047, 0.2], [1568, 0.32]]) tone({ freq: f, type: 'triangle', dur: 1.1, gain: 0.08, delay: d });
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
    // the region's sounds ({ birds, wind, snow })
    setPlace(cfg) {
      place = { ...place, ...cfg };
    },
    // how tense things are (0 = calm .. 1 = something is right on you)
    tension(k) {
      tension = k;
      if (drone && k === 0) drone.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3);
    },
    update(p, dt) {
      if (!ctx || !wind) return;
      if (!drone && tension > 0.01) startDrone();
      if (drone) drone.g.gain.setTargetAtTime(0.0001 + tension * 0.07, ctx.currentTime, tension > 0.05 ? 0.4 : 1.2);
      const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
      // wind: a soft breeze, much louder when gliding or falling fast
      wind.gust += dt * 0.4;
      let breeze = 0.025 + 0.015 * Math.sin(wind.gust) * Math.sin(wind.gust * 0.37);
      // windier regions howl more, the higher you go
      if (place.wind !== 1) breeze *= place.wind * (1 + Math.min(1.5, Math.max(0, p.pos.y) / 500)) * (0.8 + 0.35 * Math.sin(wind.gust * 2.3) * Math.sin(wind.gust * 0.71));
      const rush = p.state === 'glide' ? 0.05 + speed * 0.006 : p.state === 'air' ? Math.min(0.16, speed * 0.005) : 0;
      wind.g.gain.setTargetAtTime(breeze + rush, ctx.currentTime, 0.2);
      wind.f.frequency.setTargetAtTime(380 + speed * 30, ctx.currentTime, 0.25);
      // footsteps
      const flat = Math.hypot(p.vel.x, p.vel.z);
      if (p.state === 'ground' && flat > 0.8) {
        stepT -= dt * (flat / 2.6);
        if (stepT <= 0) {
          stepT = 1;
          if (place.snow) burst({ type: 'bandpass', freq: 1100 + Math.random() * 500, q: 0.9, dur: 0.11, gain: p.sprinting ? 0.06 : p.sneak ? 0.016 : 0.04 }); // crunch
          else burst({ type: 'lowpass', freq: 520 + Math.random() * 200, q: 0.7, dur: 0.08, gain: p.sprinting ? 0.075 : p.sneak ? 0.018 : 0.05 });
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
        if (place.birds && p.pos.y < 60 && p.state !== 'swim') bird();
      }
    },
  };
}
