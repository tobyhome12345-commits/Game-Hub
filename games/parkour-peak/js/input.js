// =============================================================
//  INPUT — keyboard + mouse, touch screen and gamepad, merged
// =============================================================
//  read() returns {
//    x, y          – run stick: x = right, y = forward (−1..1), camera-relative
//    jump, crouch  – held
//    jumpP, crouchP – pressed since the last physics step (call clearPresses() after each step)
//  }
//  takeLook() returns the look movement since last call { dx, dy } in radians.
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// pointer capture can throw (pointer already gone) — never let that break a button
const capture = (el, id) => {
  try {
    el.setPointerCapture(id);
  } catch {
    /* fine */
  }
};

export function createInput({ canvas, onPause, onRespawn, onMute } = {}) {
  const keys = new Set();
  const state = { x: 0, y: 0, jump: false, crouch: false, jumpP: false, crouchP: false };
  const look = { dx: 0, dy: 0 };
  const touch = { x: 0, y: 0, jump: false, crouch: false };
  const pad = { jump: false, crouch: false };
  let enabled = false;

  const JUMP = ['Space'];
  const CROUCH = ['ShiftLeft', 'ShiftRight', 'KeyC', 'ControlLeft'];
  const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

  addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.code) && enabled) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (!enabled) return;
    if (JUMP.includes(e.code)) state.jumpP = true;
    if (CROUCH.includes(e.code)) state.crouchP = true;
    if (e.code === 'KeyP' || (e.code === 'Escape' && !document.pointerLockElement)) onPause?.();
    if (e.code === 'KeyR') onRespawn?.();
    if (e.code === 'KeyM') onMute?.();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ---------- mouse look (pointer lock, or drag as a fallback) ----------
  const SENS = 0.0024;
  let dragging = false;
  canvas.addEventListener('mousedown', (e) => {
    if (!enabled || api.isTouch) return;
    if (!document.pointerLockElement) {
      canvas.requestPointerLock?.()?.catch?.(() => {});
      dragging = true;
    }
    e.preventDefault();
  });
  addEventListener('mouseup', () => (dragging = false));
  addEventListener('mousemove', (e) => {
    if (!enabled || api.isTouch) return;
    if (document.pointerLockElement === canvas || dragging) {
      look.dx += e.movementX * SENS;
      look.dy += e.movementY * SENS;
    }
  });
  document.addEventListener('pointerlockchange', () => {
    api.onLockChange?.(document.pointerLockElement === canvas);
  });

  // ---------- touch: run stick ----------
  const stick = document.getElementById('stick');
  const knob = document.getElementById('stick-knob');
  let stickId = null;
  function moveStick(e) {
    const r = stick.getBoundingClientRect();
    const radius = r.width / 2;
    let x = (e.clientX - (r.left + radius)) / radius;
    let y = (e.clientY - (r.top + radius)) / radius;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    knob.style.transform = `translate(${x * radius * 0.6}px, ${y * radius * 0.6}px)`;
    const l = Math.hypot(x, y);
    const k = l < 0.12 ? 0 : Math.min(1, (l - 0.12) / 0.7) / (l || 1);
    touch.x = x * k;
    touch.y = -y * k;
  }
  function releaseStick() {
    stickId = null;
    touch.x = touch.y = 0;
    knob.style.transform = '';
  }
  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    capture(stick, e.pointerId);
    moveStick(e);
    e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => e.pointerId === stickId && moveStick(e));
  stick.addEventListener('pointerup', (e) => e.pointerId === stickId && releaseStick());
  stick.addEventListener('pointercancel', (e) => e.pointerId === stickId && releaseStick());

  // ---------- touch: drag to look ----------
  const zone = document.getElementById('look-zone');
  const drags = new Map();
  zone.addEventListener('pointerdown', (e) => {
    capture(zone, e.pointerId);
    drags.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.preventDefault();
  });
  zone.addEventListener('pointermove', (e) => {
    const d = drags.get(e.pointerId);
    if (!d) return;
    look.dx += (e.clientX - d.x) * 0.0065;
    look.dy += (e.clientY - d.y) * 0.0065;
    d.x = e.clientX;
    d.y = e.clientY;
    api.lastTouchLook = performance.now();
  });
  const endDrag = (e) => drags.delete(e.pointerId);
  zone.addEventListener('pointerup', endDrag);
  zone.addEventListener('pointercancel', endDrag);

  // ---------- touch: buttons ----------
  function holdButton(id, key, pressKey) {
    const b = document.getElementById(id);
    const set = (on) => {
      if (on && !touch[key]) state[pressKey] = true;
      touch[key] = on;
      b.classList.toggle('held', on);
    };
    b.addEventListener('pointerdown', (e) => {
      capture(b, e.pointerId);
      set(true);
      e.preventDefault();
    });
    b.addEventListener('pointerup', () => set(false));
    b.addEventListener('pointercancel', () => set(false));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return set;
  }
  const setJump = holdButton('t-jump', 'jump', 'jumpP');
  const setSlide = holdButton('t-slide', 'crouch', 'crouchP');

  // ---------- gamepad ----------
  let padStart = false;
  function pollPad(dt) {
    const gp = navigator.getGamepads?.().find((g) => g && g.connected);
    if (!gp) return null;
    const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
    const btn = (i) => !!gp.buttons[i]?.pressed;
    const j = btn(0);
    const c = btn(1) || btn(7) || btn(4) || btn(10);
    if (enabled) {
      if (j && !pad.jump) state.jumpP = true;
      if (c && !pad.crouch) state.crouchP = true;
    }
    pad.jump = j;
    pad.crouch = c;
    const start = btn(9);
    if (start && !padStart && enabled) onPause?.();
    padStart = start;
    look.dx += dz(gp.axes[2] || 0) * 3.2 * dt;
    look.dy += dz(gp.axes[3] || 0) * 2.2 * dt;
    const lx = dz(gp.axes[0] || 0);
    const ly = dz(gp.axes[1] || 0);
    if (lx || ly || j || c) api.lastPad = performance.now();
    return { x: lx, y: -ly };
  }

  const has = (...codes) => codes.some((c) => keys.has(c));

  function read(dt = 1 / 60) {
    const g = pollPad(dt);
    const kx = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
    const ky = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    let x = kx + touch.x + (g?.x || 0);
    let y = ky + touch.y + (g?.y || 0);
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    state.x = clamp(x, -1, 1);
    state.y = clamp(y, -1, 1);
    state.jump = has(...JUMP) || touch.jump || pad.jump;
    state.crouch = has(...CROUCH) || touch.crouch || pad.crouch;
    return state;
  }
  function clearPresses() {
    state.jumpP = state.crouchP = false;
  }
  function takeLook() {
    const out = { dx: look.dx, dy: look.dy };
    look.dx = look.dy = 0;
    return out;
  }
  function reset() {
    keys.clear();
    releaseStick();
    setJump(false);
    setSlide(false);
    drags.clear();
    clearPresses();
    look.dx = look.dy = 0;
  }

  // Phones/tablets get on-screen controls. Touchscreen laptops switch
  // to them only after you actually touch the screen, and switch back
  // as soon as you press a key.
  const api = {
    read,
    clearPresses,
    takeLook,
    reset,
    isTouch: matchMedia('(pointer: coarse)').matches,
    onModeChange: null,
    onLockChange: null,
    lastTouchLook: 0,
    lastPad: 0,
    set enabled(v) {
      enabled = v;
      if (!v) reset();
    },
    get enabled() {
      return enabled;
    },
  };
  const setMode = (touchMode) => {
    if (api.isTouch === touchMode) return;
    api.isTouch = touchMode;
    api.onModeChange?.(touchMode);
  };
  addEventListener('touchstart', () => setMode(true), { passive: true });
  addEventListener('keydown', () => setMode(false));
  return api;
}
