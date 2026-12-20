// =============================================================
//  AUDIO — every sound is made by code (Web Audio), no files
// =============================================================
//  • engine: two buzzy oscillators + a low hum, pitched by RPM, through
//    a filter that opens with the throttle; a turbo whistle on top and a
//    "pssh" blow-off when you lift at high RPM
//  • tyres: filtered noise that screeches louder the more you slide
//  • scraping (noise) and hits (thumps) against walls, cone knocks
//  • little chimes for drift bank / combo / fail
//  • every vehicle sounds like itself (setCar(sound)): cylinder count
//    (firing pitch), tone (filter), turbo whistle, diesel clatter, and
//    jet cars swap the engine for a turbine whine + roar + afterburner,
//    an electric car (ev) for a clean motor whine
//  • horn (H): a beep, a truck's air horn, or a vehicle's own (sound.horn)
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createAudio() {
  let ctx = null;
  let master = null;
  let on = true;
  let theme = ''; // a themed town: 'tung' = plank roads knock under the tyres, 'xmas' = sleigh bells jingle as you go, 'huss' = panting, 'hall' = crunchy leaves
  let plank = 0;
  let eng = null;
  let lastThrottle = 0;
  let blowT = 0;
  // the vehicle's sound (CARS[id].sound): cyl = firings per turn (cylinders / 2), tone = brightness,
  // turbo = whistle loudness, diesel = clatter + air brakes, jet = turbine pitch (no piston engine), ev = electric motor whine
  let snd = { cyl: 2, tone: 1, turbo: 1 };
  let airT = 0;
  let lastPud = 0; // how deep the tyres were in water last frame (a splash when they hit a puddle)
  let splashT = 0;
  let lastSpeed = 0;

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
    // jet turbine: a whine (two detuned sines), a roar (band-passed noise) and the afterburner (low rumble)
    const jw1 = ctx.createOscillator();
    const jw2 = ctx.createOscillator();
    jw1.type = jw2.type = 'sine';
    const jwg = ctx.createGain();
    jwg.gain.value = 0;
    jw1.connect(jwg);
    jw2.connect(jwg);
    jwg.connect(master);
    jw1.start();
    jw2.start();
    const jr = ctx.createBiquadFilter();
    jr.type = 'bandpass';
    jr.Q.value = 0.8;
    const jrg = ctx.createGain();
    jrg.gain.value = 0;
    loopNoise().connect(jr).connect(jrg).connect(master);
    const jb = ctx.createBiquadFilter();
    jb.type = 'lowpass';
    jb.frequency.value = 260;
    const jbg = ctx.createGain();
    jbg.gain.value = 0;
    loopNoise().connect(jb).connect(jbg).connect(master);
    eng = { filt, g, g2, o1, o2, o3, tw, twg, sqg, bp1, bp2, scg, jw1, jw2, jwg, jr, jrg, jbg };
    setCar(snd);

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

  function setCar(sound) {
    snd = { cyl: 2, tone: 1, turbo: 1, ...sound };
    if (!eng) return;
    const t = ctx.currentTime;
    // (diesel: more of the square wave = a rough clatter)
    eng.g2.gain.setTargetAtTime(snd.diesel ? 0.7 : 0.35, t, 0.05);
    if (snd.jet || snd.ev) {
      eng.g.gain.setTargetAtTime(0, t, 0.05);
      eng.twg.gain.setTargetAtTime(0, t, 0.05);
      if (snd.ev) {
        eng.jrg.gain.setTargetAtTime(0, t, 0.05);
        eng.jbg.gain.setTargetAtTime(0, t, 0.05);
      }
    } else {
      eng.jwg.gain.setTargetAtTime(0, t, 0.05);
      eng.jrg.gain.setTargetAtTime(0, t, 0.05);
      eng.jbg.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  function update(c, dt, scrape = 0) {
    if (!ctx || !eng) return;
    const t = ctx.currentTime;
    const k = 0.06;
    if (snd.ev) {
      // electric motor: a clean whine that climbs with the motor speed (+ a quieter fifth above it), louder on the power
      const rk = c.rpm / Math.max(1, c.T?.redline || 16000);
      const f = 180 + rk * 2600;
      eng.jw1.frequency.setTargetAtTime(f, t, 0.03);
      eng.jw2.frequency.setTargetAtTime(f * 1.5, t, 0.03);
      eng.jwg.gain.setTargetAtTime(0.004 + Math.abs(c.throttle) * 0.014 + rk * 0.006, t, 0.06);
    } else if (snd.jet) {
      // turbine: the whine climbs with the spool, the roar opens up, the afterburner rumbles
      const sp = c.spool || 0;
      const bn = c.burn || 0;
      const p = snd.jet;
      eng.jw1.frequency.setTargetAtTime((900 + sp * 3200) * p, t, 0.08);
      eng.jw2.frequency.setTargetAtTime((900 + sp * 3200) * p * 1.012 + 3, t, 0.08);
      eng.jwg.gain.setTargetAtTime(0.006 + sp * 0.016, t, 0.1);
      eng.jr.frequency.setTargetAtTime((260 + sp * 900) * Math.sqrt(p), t, 0.1);
      eng.jrg.gain.setTargetAtTime(0.03 + sp * 0.16 + bn * 0.06, t, 0.1);
      eng.jbg.gain.setTargetAtTime(bn * 0.55, t, 0.12);
      if (bn > 0.5 && lastThrottle < 0.9 && c.throttle > 0.9) burst({ freq: 180, q: 0.7, gain: 0.35, len: 0.5 }); // the burner lighting: whump
    } else {
      // pistons: the firing pitch = rpm / 60 × firings per turn
      const f = (c.rpm / 60) * snd.cyl;
      eng.o1.frequency.setTargetAtTime(f, t, 0.02);
      eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.02);
      eng.o3.frequency.setTargetAtTime(f * 0.5, t, 0.02);
      const rk = c.rpm / Math.max(1, c.T?.redline || 7800); // how far up the rev range
      eng.filt.frequency.setTargetAtTime((250 + c.throttle * 1500 + rk * 1400) * snd.tone, t, k);
      eng.g.gain.setTargetAtTime(0.06 + c.throttle * 0.09 + rk * 0.05, t, k);
      // turbo spools with throttle × rpm
      const boost = clamp(c.throttle * ((rk - 0.32) / 0.64), 0, 1) * snd.turbo;
      eng.tw.frequency.setTargetAtTime((1800 + rk * 2700) * (snd.diesel ? 0.6 : 1), t, 0.1);
      eng.twg.gain.setTargetAtTime(boost * 0.012, t, 0.25);
      // blow-off when lifting high in the revs
      blowT -= dt;
      if (snd.turbo > 0 && lastThrottle > 0.7 && c.throttle < 0.2 && rk > 0.55 && blowT <= 0) {
        blowOff();
        blowT = 0.8;
      }
      // a big truck's air brakes: a hiss as you brake to a stop
      airT -= dt;
      if (snd.diesel && c.brake > 0.3 && c.speed < 0.6 && lastSpeed >= 0.6 && airT <= 0) {
        burst({ freq: 3000, q: 0.5, type: 'highpass', gain: 0.09, len: 0.7 });
        airT = 3;
      }
    }
    lastThrottle = c.throttle;
    lastSpeed = c.speed;
    // tyres
    const slip = Math.max(c.slipR, c.slipF * 0.8);
    const sk = clamp((slip - 3.5) / 10, 0, 1) * clamp(c.speed / 6, 0, 1);
    eng.sqg.gain.setTargetAtTime(sk * 0.16, t, 0.05);
    eng.bp1.frequency.setTargetAtTime(1300 + sk * 500 + Math.sin(t * 13) * 60, t, 0.05);
    eng.bp2.frequency.setTargetAtTime(2300 + sk * 700, t, 0.05);
    eng.scg.gain.setTargetAtTime(clamp(scrape / 15, 0, 1) * 0.18, t, 0.04);
    // puddles: a splash as the tyres hit one, then a louder wash while they're in it
    const P = c.surf?.pud;
    const pw = P ? (P[0] + P[1] + P[2] + P[3]) / 4 : 0;
    splashT -= dt;
    if (pw > 0.3 && lastPud <= 0.3 && c.speed > 6 && splashT <= 0) {
      const v = clamp(c.speed / 40, 0, 1);
      burst({ freq: 700 + v * 900, q: 0.7, type: 'bandpass', gain: 0.07 + v * 0.16, len: 0.35 + v * 0.3 });
      burst({ freq: 260, q: 0.8, gain: 0.05 + v * 0.1, len: 0.3 });
      splashT = 0.3;
    }
    lastPud = pw;
    // plank roads: a hollow wooden "tung" at every board seam (every 3.2 m), faster as you go
    if (theme === 'tung' && c.speed > 2) {
      plank += c.speed * dt;
      if (plank > 3.2) {
        plank %= 3.2;
        const v = clamp(c.speed / 40, 0, 1);
        tone(150 + v * 60 + Math.random() * 20, 0.07, 0.05 + v * 0.06, 'sine', 0, 0.6);
        burst({ freq: 800 + v * 300, q: 3, type: 'bandpass', gain: 0.03 + v * 0.05, len: 0.04 });
      }
    }
    // Huss Valley: a panting "huss" every few strides, quicker the faster you go
    if (theme === 'huss' && c.speed > 2) {
      plank += c.speed * dt;
      if (plank > 6) {
        plank %= 6;
        const v = clamp(c.speed / 40, 0, 1);
        huss(0, 0.025 + v * 0.03);
      }
    }
    // Pumpkin Hollow: dry leaves crunching under the tyres
    if (theme === 'hall' && c.speed > 2) {
      plank += c.speed * dt;
      if (plank > 2.6) {
        plank %= 2.6;
        const v = clamp(c.speed / 40, 0, 1);
        burst({ freq: 3000 + Math.random() * 2500, q: 1.2, type: 'bandpass', gain: 0.012 + v * 0.025, len: 0.05 + Math.random() * 0.05 });
      }
    }
    // Christmas Town: sleigh bells shake faster the quicker you go (+ a soft crunch of snow)
    if (theme === 'xmas' && c.speed > 2) {
      plank += c.speed * dt;
      if (plank > 4.5) {
        plank %= 4.5;
        const v = clamp(c.speed / 40, 0, 1);
        burst({ freq: 6500 + Math.random() * 1500, q: 3, type: 'bandpass', gain: 0.02 + v * 0.03, len: 0.08 });
        tone(2093 + Math.random() * 60, 0.09, 0.006 + v * 0.008, 'sine');
        burst({ freq: 900, q: 0.6, gain: 0.015 + v * 0.02, len: 0.06 });
      }
    }
    if (rain) {
      const v = clamp(c.speed / 45, 0, 1);
      rain.wg.gain.setTargetAtTime(v * v * 0.07 * (0.3 + 0.7 * rainK) * wetK * (1 + pw * 2.5), t, 0.1);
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
  // one panted "huss": a breathy hiss with a soft voiced 'h' under it
  function huss(at = 0, gain = 0.12) {
    burst({ freq: 1900, q: 1.1, type: 'bandpass', gain, len: 0.17, at });
    burst({ freq: 4200, q: 1.4, type: 'bandpass', gain: gain * 0.6, len: 0.13, at: at + 0.02 });
    tone(150, 0.1, gain * 0.25, 'triangle', at, 0.8);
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
      if (theme === 'huss') {
        for (let i = 0; i < Math.min(mult, 5); i++) huss(i * 0.22, 0.1);
        return;
      }
      if (theme === 'hall') {
        // Pumpkin Hollow: a spooky music-box note per multiplier step, down a minor scale
        const notes = [880, 831, 698, 659, 587];
        for (let i = 0; i < Math.min(mult, 5); i++) {
          tone(notes[i], 0.32, 0.06, 'triangle', i * 0.13);
          tone(notes[i] * 1.5, 0.25, 0.015, 'sine', i * 0.13);
        }
        return;
      }
      if (theme === 'xmas') {
        // Christmas Town: a little bell chime per multiplier step, up the scale
        const notes = [784, 880, 988, 1175, 1319];
        for (let i = 0; i < Math.min(mult, 5); i++) {
          tone(notes[i], 0.22, 0.07, 'triangle', i * 0.1);
          burst({ freq: 7000, q: 2, type: 'bandpass', gain: 0.04, len: 0.08, at: i * 0.1 });
        }
        return;
      }
      if (theme === 'tung') {
        // Tung Tung Town: one wooden knock per multiplier step (×3 = TUNG TUNG TUNG)
        for (let i = 0; i < Math.min(mult, 5); i++) {
          tone(230, 0.1, 0.18, 'sine', i * 0.12, 0.55);
          burst({ freq: 950, q: 4, type: 'bandpass', gain: 0.12, len: 0.05, at: i * 0.12 });
        }
        return;
      }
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
    // the horn (H): a car's two-tone beep, a truck's air horn, or a vehicle's own (sound.horn):
    // 'jingle' = the start of a Christmas tune with sleigh bells, 'tung' = wooden knocks… then "sahur"
    horn(kind) {
      if (kind === 'siren') {
        // a police "whoop-whoop"
        tone(520, 0.32, 0.09, 'sawtooth', 0, 2.4);
        tone(520, 0.32, 0.09, 'sawtooth', 0.36, 2.4);
        return;
      }
      if (kind === 'jingle') {
        const E = 659;
        const notes = [E, E, E, E, E, E, E, 784, 523, 587, E];
        const beats = [1, 1, 2, 1, 1, 2, 1, 1, 1.5, 0.5, 3];
        let at = 0;
        notes.forEach((f, i) => {
          const len = beats[i] * 0.14;
          tone(f, len * 0.95, 0.08, 'triangle', at);
          tone(f * 2, len * 0.6, 0.025, 'sine', at);
          burst({ freq: 7000, q: 2, type: 'bandpass', gain: 0.05, len: 0.09, at });
          at += len;
        });
      } else if (kind === 'tung') {
        for (let i = 0; i < 9; i++) {
          const at = i * 0.13;
          tone(210, 0.1, 0.22, 'sine', at, 0.55);
          burst({ freq: 950, q: 4, type: 'bandpass', gain: 0.14, len: 0.05, at });
        }
        tone(170, 0.22, 0.14, 'triangle', 1.25, 0.9);
        tone(120, 0.38, 0.14, 'triangle', 1.5, 0.75);
      } else if (kind === 'spooky') {
        // a haunted organ chord, then a ghost's "wooOOooo" wail
        for (const f of [147, 175, 220, 294]) tone(f, 1.1, 0.035, 'sawtooth', 0, 0.97);
        for (let i = 0; i < 3; i++) {
          tone(330, 0.5, 0.06, 'sine', 0.5 + i * 0.35, 1.6);
          tone(528, 0.45, 0.05, 'sine', 0.75 + i * 0.35, 0.62);
        }
        burst({ freq: 900, q: 0.8, gain: 0.04, len: 1.4, at: 0.5 });
      } else if (kind === 'huss') {
        // "huss huss huss": three hard breaths out, then a gasp in
        for (let i = 0; i < 3; i++) huss(i * 0.3, 0.16);
        burst({ freq: 3200, q: 1.5, type: 'bandpass', gain: 0.05, len: 0.3, at: 0.95 });
      } else if (kind === 'air') {
        for (const f of [146, 185, 220]) tone(f, 1.1, 0.07, 'sawtooth');
      } else {
        tone(420, 0.32, 0.08, 'square');
        tone(530, 0.32, 0.06, 'square');
      }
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
    eng.jwg.gain.setTargetAtTime(0, t, 0.05);
    eng.jrg.gain.setTargetAtTime(0, t, 0.05);
    eng.jbg.gain.setTargetAtTime(0, t, 0.05);
    rain?.wg.gain.setTargetAtTime(0, t, 0.1);
    sir?.g.gain.setTargetAtTime(0, t, 0.1);
  }
  const setTheme = (th) => (theme = th || '');
  // police sirens (Cop Chase): k = loudness 0..1 (from the nearest cop's distance), yelp = fast warble up close
  let sir = null;
  function setSiren(k, yelp = false) {
    if (!ctx) return;
    if (!sir) {
      if (k <= 0) return;
      const g = ctx.createGain();
      g.gain.value = 0;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2600;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.3;
      const lg = ctx.createGain();
      lg.gain.value = 330;
      lfo.connect(lg);
      const oscs = [0, 7].map((det) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = 960 + det * 9;
        lg.connect(o.frequency);
        o.connect(f);
        o.start();
        return o;
      });
      f.connect(g).connect(master);
      lfo.start();
      sir = { g, lfo, oscs };
    }
    const t = ctx.currentTime;
    sir.g.gain.setTargetAtTime(on ? clamp(k, 0, 1) * 0.07 : 0, t, 0.15);
    sir.lfo.frequency.setTargetAtTime(yelp ? 3.6 : 0.32, t, 0.3);
  }
  return { start, update, sfx, setOn, quiet, setRain, thunder, setCar, setTheme, setSiren };
}
