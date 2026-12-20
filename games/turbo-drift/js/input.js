// =============================================================
//  INPUT — keyboard, gamepad and touch buttons, merged into one
// =============================================================
//  read(dt) returns { throttle 0..1, brake 0..1, steer -1 (left) .. +1 (right), handbrake }
//  Keyboard steering eases in and out (a key is all-or-nothing, a
//  real steering wheel isn't) and eases back faster than it turns in.
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createInput({ onPause, onReset, onMute, onMap, onTime, onHorn } = {}) {
  const keys = new Set();
  const touch = { left: false, right: false, gas: false, brake: false, hb: false };
  const state = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  let kSteer = 0;
  const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

  addEventListener('keydown', (e) => {
    if (e.target?.tagName === 'INPUT') return; // (typing a race number / side text in the garage)
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Escape' || e.code === 'KeyP') onPause?.();
    if (e.code === 'KeyR') onReset?.();
    if (e.code === 'KeyM') onMute?.();
    if (e.code === 'Tab') onMap?.();
    if (e.code === 'KeyN') onTime?.();
    if (e.code === 'KeyH') onHorn?.();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ---------- touch buttons (hold) ----------
  for (const [id, key] of [['t-left', 'left'], ['t-right', 'right'], ['t-gas', 'gas'], ['t-brake', 'brake'], ['t-hb', 'hb']]) {
    const el = document.getElementById(id);
    if (!el) continue;
    const set = (on) => {
      touch[key] = on;
      el.classList.toggle('held', on);
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      set(true);
      e.preventDefault();
    });
    el.addEventListener('pointerup', () => set(false));
    el.addEventListener('pointercancel', () => set(false));
    el.addEventListener('lostpointercapture', () => set(false));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- gamepad ----------
  let padPause = false;
  let padReset = false;
  let padMap = false;
  function pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const b = (i) => (p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0);
      const x = p.axes[0] || 0;
      const steer = Math.abs(x) < 0.12 ? 0 : (x - Math.sign(x) * 0.12) / 0.88;
      const start = b(9) > 0.5;
      if (start && !padPause) onPause?.();
      padPause = start;
      const y = b(3) > 0.5; // Y / triangle = reset
      if (y && !padReset) onReset?.();
      padReset = y;
      const back = b(8) > 0.5; // Back / select = map
      if (back && !padMap) onMap?.();
      padMap = back;
      return { throttle: b(7), brake: b(6), steer, handbrake: b(0) > 0.5 || b(5) > 0.5 || b(1) > 0.5 };
    }
    return null;
  }

  const has = (...codes) => codes.some((c) => keys.has(c));

  function read(dt = 1 / 60) {
    const left = has('KeyA', 'ArrowLeft') || touch.left ? 1 : 0;
    const right = has('KeyD', 'ArrowRight') || touch.right ? 1 : 0;
    const want = right - left;
    // ease toward the key (turning in 4.5/s, coming back 7/s)
    const rate = want === 0 || Math.sign(want) !== Math.sign(kSteer) ? 7 : 4.5;
    kSteer += clamp(want - kSteer, -rate * dt, rate * dt);
    const p = pad();
    state.steer = clamp(kSteer + (p ? p.steer : 0), -1, 1);
    state.throttle = Math.max(has('KeyW', 'ArrowUp') || touch.gas ? 1 : 0, p ? p.throttle : 0);
    state.brake = Math.max(has('KeyS', 'ArrowDown') || touch.brake ? 1 : 0, p ? p.brake : 0);
    state.handbrake = has('Space', 'ShiftLeft', 'ShiftRight') || touch.hb || !!p?.handbrake;
    return state;
  }

  function reset() {
    keys.clear();
    kSteer = 0;
    for (const k in touch) touch[k] = false;
    document.querySelectorAll('.touch .held').forEach((el) => el.classList.remove('held'));
  }

  const api = { read, reset, isTouch: matchMedia('(pointer: coarse)').matches, onModeChange: null };
  const setMode = (t) => {
    if (api.isTouch === t) return;
    api.isTouch = t;
    api.onModeChange?.(t);
  };
  addEventListener('touchstart', () => setMode(true), { passive: true });
  addEventListener('keydown', () => setMode(false));
  return api;
}
