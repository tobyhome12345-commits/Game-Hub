// =============================================================
//  AUDIO — every sound is made by code (Web Audio), no files
// =============================================================
//  • engine: two buzzy oscillators + a low hum, pitched by RPM, through
//    a filter that opens with the throttle; a turbo whistle on top and a
//    "pssh" blow-off when you lift at high RPM
//  • tyres: filtered noise that screeches louder the more you slide
//  • scraping (noise) and hits (thumps) against walls, cone knocks
//  • little chimes for drift bank / combo / fail
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createAudio() {
  let ctx = null;
  let master = null;
  let on = true;
  let eng = null;
  let lastThrottle = 0;
  let blowT = 0;

  function noiseBuffer(secs = 2) {
    const b = ctx.createBuffer(1, ctx.sampleRate * secs, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function loopNoise() {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.start();
    return s;
  }
  let noise = null;
  let rain = null;
  let rainK = 1;
  let wetK = 1; // 0 on a dry sunny day: no tyre hiss on wet tarmac
  function setRain(k, wet = true) {
    rainK = k;
    wetK = wet ? 1 : 0;
    if (!rain) return;
    const t = ctx.currentTime;
    rain.r1g.gain.setTargetAtTime(0.045 * k, t, 0.5);
    rain.r2g.gain.setTargetAtTime(0.05 * k, t, 0.5);
  }

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = on ? 0.6 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    master.connect(comp).connect(ctx.destination);
    noise = noiseBuffer();

    // ---- engine ----
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 3;
    const g = ctx.createGain();
    g.gain.value = 0;
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    const g3 = ctx.createGain();
    g3.gain.value = 0.8;
    o1.connect(filt);
    o2.connect(g2).connect(filt);
    o3.connect(g3).connect(g);
    filt.connect(g).connect(master);
    o1.start();
    o2.start();
    o3.start();
    // turbo whistle
    const tw = ctx.createOscillator();
    tw.type = 'sine';
    const twg = ctx.createGain();
    twg.gain.value = 0;
    tw.connect(twg).connect(master);
    tw.start();
    // tyre screech: noise → two band-passes
    const sq = loopNoise();
    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.value = 1500;
    bp1.Q.value = 9;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.value = 2600;
    bp2.Q.value = 12;
    const sqg = ctx.createGain();
    sqg.gain.value = 0;
    sq.connect(bp1).connect(sqg);
    sq.connect(bp2).connect(sqg);
    sqg.connect(master);
    // wall scrape
    const sc = loopNoise();
    const scf = ctx.createBiquadFilter();
    scf.type = 'bandpass';
    scf.frequency.value = 3400;
    scf.Q.value = 1.2;
    const scg = ctx.createGain();
    scg.gain.value = 0;
    sc.connect(scf).connect(scg).connect(master);
    eng = { filt, g, o1, o2, o3, tw, twg, sqg, bp1, bp2, scg };

    // ---- rain: a hiss (drops) + a soft roar (on roofs and cars) ----
    const r1 = ctx.createBiquadFilter();
    r1.type = 'bandpass';
    r1.frequency.value = 3600;
    r1.Q.value = 0.4;
    const r1g = ctx.createGain();
    r1g.gain.value = 0;
    loopNoise().connect(r1).connect(r1g).connect(master);
    const r2 = ctx.createBiquadFilter();
    r2.type = 'lowpass';
    r2.frequency.value = 700;
    const r2g = ctx.createGain();
    r2g.gain.value = 0;
    loopNoise().connect(r2).connect(r2g).connect(master);
    // tyres on a wet road: a hiss that grows with speed
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 1800;
    wf.Q.value = 0.6;
    const wg = ctx.createGain();
    wg.gain.value = 0;
    loopNoise().connect(wf).connect(wg).connect(master);
    rain = { r1g, r2g, wf, wg };
    setRain(rainK);
  }

  function update(c, dt, scrape = 0) {
    if (!ctx || !eng) return;
    const t = ctx.currentTime;
    const k = 0.06;
    const f = c.rpm / 30; // 4 cylinders: 2 bangs per turn
    eng.o1.frequency.setTargetAtTime(f, t, 0.02);
    eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.02);
    eng.o3.frequency.setTargetAtTime(f * 0.5, t, 0.02);
    eng.filt.frequency.setTargetAtTime(250 + c.throttle * 1500 + c.rpm * 0.18, t, k);
    eng.g.gain.setTargetAtTime(0.06 + c.throttle * 0.09 + (c.rpm / 8000) * 0.05, t, k);
    // turbo spools with throttle × rpm
    const boost = clamp(c.throttle * ((c.rpm - 2500) / 5000), 0, 1);
    eng.tw.frequency.setTargetAtTime(1800 + c.rpm * 0.35, t, 0.1);
    eng.twg.gain.setTargetAtTime(boost * 0.012, t, 0.25);
    // blow-off when lifting at high rpm
    blowT -= dt;
    if (lastThrottle > 0.7 && c.throttle < 0.2 && c.rpm > 4200 && blowT <= 0) {
      blowOff();
      blowT = 0.8;
    }
    lastThrottle = c.throttle;
    // tyres
    const slip = Math.max(c.slipR, c.slipF * 0.8);
    const sk = clamp((slip - 3.5) / 10, 0, 1) * clamp(c.speed / 6, 0, 1);
    eng.sqg.gain.setTargetAtTime(sk * 0.16, t, 0.05);
    eng.bp1.frequency.setTargetAtTime(1300 + sk * 500 + Math.sin(t * 13) * 60, t, 0.05);
    eng.bp2.frequency.setTargetAtTime(2300 + sk * 700, t, 0.05);
    eng.scg.gain.setTargetAtTime(clamp(scrape / 15, 0, 1) * 0.18, t, 0.04);
    if (rain) {
      const v = clamp(c.speed / 45, 0, 1);
      rain.wg.gain.setTargetAtTime(v * v * 0.07 * (0.3 + 0.7 * rainK) * wetK, t, 0.1);
      rain.wf.frequency.setTargetAtTime(1200 + v * 1600, t, 0.1);
    }
  }
  // a lightning strike `delay` s ago (sound travels slower than light): crack + long rumble
  function thunder(delay = 2) {
    if (!ctx || !on) return;
    const near = clamp(1.4 - delay / 3, 0.3, 1);
    burst({ freq: 2200, q: 0.5, type: 'highpass', gain: 0.12 * near * near, len: 0.35, at: delay });
    burst({ freq: 140, q: 0.7, gain: 0.55 * near, len: 3.6 + Math.random() * 1.5, at: delay + 0.05 });
    burst({ freq: 320, q: 0.9, gain: 0.25 * near, len: 1.6, at: delay + 0.35 + Math.random() * 0.4 });
    burst({ freq: 90, q: 0.6, gain: 0.4 * near, len: 4.5, at: delay + 0.9 + Math.random() * 0.6 });
  }

  function burst({ freq = 200, q = 1, type = 'lowpass', gain = 0.3, len = 0.25, at = 0 }) {
    if (!ctx || !on) return;
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true; // long rumbles outlast the 2 s noise buffer
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random());
    s.stop(t + len + 0.05);
  }
  function tone(freq, len = 0.15, gain = 0.12, type = 'sine', at = 0, slide = 0) {
    if (!ctx || !on) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  function blowOff() {
    burst({ freq: 2500, q: 0.7, type: 'highpass', gain: 0.07, len: 0.35 });
  }

  const sfx = {
    impact(speed) {
      const k = clamp(speed / 15, 0.2, 1);
      burst({ freq: 140, q: 0.8, gain: 0.5 * k, len: 0.35 });
      burst({ freq: 900, q: 1, type: 'bandpass', gain: 0.18 * k, len: 0.12 });
    },
    cone() {
      tone(420, 0.08, 0.08, 'triangle', 0, 0.6);
      burst({ freq: 1200, q: 2, type: 'bandpass', gain: 0.06, len: 0.08 });
    },
    bank(pts) {
      const big = pts > 5000;
      [660, 880, 1320].forEach((f, i) => tone(f, 0.18, 0.09, 'triangle', i * 0.07));
      if (big) tone(1760, 0.3, 0.07, 'triangle', 0.22);
    },
    link(mult) {
      tone(500 + mult * 120, 0.12, 0.08, 'square', 0, 1.3);
    },
    fail() {
      tone(300, 0.35, 0.1, 'sawtooth', 0, 0.5);
    },
    close() {
      tone(1400, 0.06, 0.05, 'sine');
    },
    transition() {
      tone(900, 0.1, 0.07, 'triangle', 0, 1.5);
    },
    count(go) {
      tone(go ? 1046 : 523, go ? 0.4 : 0.18, 0.12, 'square');
    },
  };

  function setOn(v) {
    on = v;
    if (master) master.gain.setTargetAtTime(on ? 0.6 : 0, ctx.currentTime, 0.05);
  }
  function quiet() {
    // paused / menu: engine idles down
    if (!ctx || !eng) return;
    const t = ctx.currentTime;
    eng.g.gain.setTargetAtTime(0, t, 0.1);
    eng.sqg.gain.setTargetAtTime(0, t, 0.05);
    eng.scg.gain.setTargetAtTime(0, t, 0.05);
    eng.twg.gain.setTargetAtTime(0, t, 0.05);
    rain?.wg.gain.setTargetAtTime(0, t, 0.1);
  }
  return { start, update, sfx, setOn, quiet, setRain, thunder };
}
