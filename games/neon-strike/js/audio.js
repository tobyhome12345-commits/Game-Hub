// =============================================================
//  SOUND — every effect is synthesised (no audio files)
// =============================================================
//  Enemy sounds are positioned in 3D, so you can hear where
//  shots and footsteps are coming from.
// =============================================================

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let volume = 0.7;

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor(); // keeps big fights from clipping
    master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function setVolume(v) {
    volume = v;
    if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  }

  // where your ears are
  function listener(x, y, z, yaw) {
    if (!ctx) return;
    const L = ctx.listener;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (L.positionX) {
      L.positionX.value = x;
      L.positionY.value = y;
      L.positionZ.value = z;
      L.forwardX.value = fx;
      L.forwardY.value = 0;
      L.forwardZ.value = fz;
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      L.setPosition(x, y, z);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  // output node: plain (your own sounds) or 3D-positioned
  function out(pos) {
    if (!pos) return master;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 5;
    p.rolloffFactor = 1.1;
    p.maxDistance = 90;
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
    } else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(master);
    return p;
  }

  function tone(dest, { f = 440, f2 = f, dur = 0.1, type = 'sine', vol = 0.3, delay = 0 }) {
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function hiss(dest, { dur = 0.1, f = 1500, q = 0.8, type = 'bandpass', vol = 0.4, delay = 0, f2 }) {
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.03);
  }

  const GUN = {
    rifle: (d, v) => { hiss(d, { dur: 0.09, f: 1900, q: 0.7, vol: 0.5 * v }); tone(d, { f: 140, f2: 60, dur: 0.07, vol: 0.4 * v }); },
    smg: (d, v) => { hiss(d, { dur: 0.06, f: 2600, q: 0.9, vol: 0.38 * v }); tone(d, { f: 180, f2: 90, dur: 0.05, vol: 0.25 * v }); },
    shotgun: (d, v) => { hiss(d, { dur: 0.28, f: 900, type: 'lowpass', vol: 0.75 * v }); tone(d, { f: 90, f2: 40, dur: 0.18, vol: 0.6 * v }); },
    marksman: (d, v) => { hiss(d, { dur: 0.07, f: 3200, type: 'highpass', vol: 0.5 * v }); hiss(d, { dur: 0.45, f: 500, type: 'lowpass', vol: 0.35 * v }); tone(d, { f: 120, f2: 45, dur: 0.12, vol: 0.45 * v }); tone(d, { f: 1500, dur: 0.025, type: 'square', vol: 0.06 * v, delay: 0.45 }); tone(d, { f: 950, dur: 0.035, type: 'square', vol: 0.06 * v, delay: 0.62 }); },
    pistol: (d, v) => { hiss(d, { dur: 0.07, f: 2200, q: 0.8, vol: 0.4 * v }); tone(d, { f: 170, f2: 70, dur: 0.06, vol: 0.3 * v }); },
    rail: (d, v) => { tone(d, { f: 2200, f2: 160, dur: 0.38, type: 'sawtooth', vol: 0.18 * v }); hiss(d, { dur: 0.25, f: 4000, type: 'highpass', vol: 0.3 * v }); },
    nova: (d, v) => { hiss(d, { dur: 0.35, f: 600, type: 'lowpass', vol: 0.5 * v }); tone(d, { f: 90, f2: 45, dur: 0.3, vol: 0.4 * v }); },
  };

  const sfx = {
    shot(weapon, pos, mine) {
      if (!ctx) return;
      (GUN[weapon] || GUN.rifle)(out(mine ? null : pos), mine ? 0.75 : 1);
    },
    explosion(pos) {
      if (!ctx) return;
      const d = out(pos);
      hiss(d, { dur: 1.1, f: 500, f2: 80, type: 'lowpass', vol: 1 });
      tone(d, { f: 70, f2: 24, dur: 0.6, vol: 0.9 });
      hiss(d, { dur: 0.3, f: 2500, q: 0.6, vol: 0.25, delay: 0.05 });
    },
    hit(head) {
      if (!ctx) return;
      if (head) {
        tone(master, { f: 1900, dur: 0.12, type: 'triangle', vol: 0.2 });
        tone(master, { f: 2850, dur: 0.15, type: 'triangle', vol: 0.12, delay: 0.03 });
      } else tone(master, { f: 1250, f2: 1100, dur: 0.035, type: 'square', vol: 0.06 });
    },
    kill() {
      if (!ctx) return;
      tone(master, { f: 880, dur: 0.12, type: 'triangle', vol: 0.2 });
      tone(master, { f: 1320, dur: 0.22, type: 'triangle', vol: 0.2, delay: 0.08 });
    },
    hurt() {
      if (!ctx) return;
      hiss(master, { dur: 0.15, f: 350, type: 'lowpass', vol: 0.5 });
      tone(master, { f: 110, f2: 70, dur: 0.12, vol: 0.3 });
    },
    die() {
      if (!ctx) return;
      tone(master, { f: 400, f2: 60, dur: 0.7, type: 'sawtooth', vol: 0.15 });
      hiss(master, { dur: 0.5, f: 800, f2: 120, type: 'lowpass', vol: 0.4 });
    },
    step(pos, mine) {
      if (!ctx) return;
      hiss(out(mine ? null : pos), { dur: 0.05, f: mine ? 320 : 420, type: 'lowpass', vol: mine ? 0.12 : 0.35 });
    },
    jump(mine, pos) {
      if (!ctx) return;
      hiss(out(mine ? null : pos), { dur: 0.12, f: 900, f2: 1800, q: 0.6, vol: 0.12 });
    },
    land(mine, pos, k = 1) {
      if (!ctx) return;
      const d = out(mine ? null : pos);
      hiss(d, { dur: 0.1, f: 300, type: 'lowpass', vol: 0.35 * k });
    },
    dash(mine, pos) {
      if (!ctx) return;
      hiss(out(mine ? null : pos), { dur: 0.25, f: 600, f2: 3000, q: 0.8, vol: 0.3 });
    },
    pad(pos) {
      if (!ctx) return;
      tone(out(pos), { f: 180, f2: 900, dur: 0.3, type: 'sine', vol: 0.35 });
    },
    slide() {
      if (!ctx) return;
      hiss(master, { dur: 0.45, f: 1200, q: 1.5, vol: 0.18 });
    },
    reload(weapon) {
      if (!ctx) return;
      tone(master, { f: 900, dur: 0.03, type: 'square', vol: 0.08 });
      tone(master, { f: 600, dur: 0.04, type: 'square', vol: 0.08, delay: weapon === 'marksman' ? 0.9 : 0.6 });
    },
    shell() {
      if (!ctx) return;
      tone(master, { f: 700, dur: 0.03, type: 'square', vol: 0.07 });
    },
    swap() {
      if (!ctx) return;
      tone(master, { f: 500, f2: 800, dur: 0.05, type: 'square', vol: 0.06 });
    },
    dry() {
      if (!ctx) return;
      tone(master, { f: 1500, dur: 0.02, type: 'square', vol: 0.06 });
    },
    pickup(power) {
      if (!ctx) return;
      const notes = power ? [523, 784, 1047, 1568] : [784, 1175];
      notes.forEach((f, i) => tone(master, { f, dur: 0.14, type: 'triangle', vol: 0.15, delay: i * 0.06 }));
    },
    throwNade(pos, mine) {
      if (!ctx) return;
      hiss(out(mine ? null : pos), { dur: 0.15, f: 700, f2: 1500, q: 0.6, vol: 0.2 });
    },
    bounce(pos) {
      if (!ctx) return;
      tone(out(pos), { f: 2400, f2: 1800, dur: 0.05, type: 'triangle', vol: 0.25 });
    },
    melee(hit) {
      if (!ctx) return;
      hiss(master, { dur: 0.12, f: 900, f2: 300, q: 0.7, vol: 0.3 });
      if (hit) tone(master, { f: 140, f2: 60, dur: 0.1, vol: 0.5 });
    },
    heartbeat() {
      if (!ctx) return;
      tone(master, { f: 60, f2: 40, dur: 0.12, vol: 0.45 });
      tone(master, { f: 55, f2: 38, dur: 0.12, vol: 0.35, delay: 0.18 });
    },
    countdown(go) {
      if (!ctx) return;
      tone(master, { f: go ? 1046 : 523, dur: go ? 0.4 : 0.15, type: 'square', vol: 0.12 });
    },
    win() {
      if (!ctx) return;
      [523, 659, 784, 1047].forEach((f, i) => tone(master, { f, dur: 0.3, type: 'triangle', vol: 0.2, delay: i * 0.12 }));
    },
    lose() {
      if (!ctx) return;
      [392, 330, 262].forEach((f, i) => tone(master, { f, dur: 0.35, type: 'triangle', vol: 0.2, delay: i * 0.18 }));
    },
  };

  return { start, setVolume, listener, sfx, suspend: () => ctx?.suspend(), resume: () => ctx?.resume() };
}
