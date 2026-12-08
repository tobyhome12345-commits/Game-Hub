// =============================================================
//  INPUT — keyboard + touch screen, merged into one state
// =============================================================
//  read() -> { ax, ay, jump, use }        (held, -1..1)
//  Presses (jumpP, pitonP, unclipP, useP) are remembered until the
//  next physics step uses them, so a quick tap is never missed.
//  Menu keys (map, pause, ...) go straight to callbacks.
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createInput(cb = {}) {
  const keys = new Set();
  const touch = { x: 0, y: 0, jump: false, use: false };
  const press = { jumpP: false, pitonP: false, unclipP: false, useP: false };
  const state = { ax: 0, ay: 0, jump: false, use: false, jumpP: false, pitonP: false, unclipP: false, useP: false };
  let enabled = true;

  const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

  addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    switch (e.code) {
      case 'Space':
        press.jumpP = true;
        cb.onAdvance?.();
        break;
      case 'KeyF':
      case 'KeyJ':
        press.pitonP = true;
        break;
      case 'KeyR':
        press.unclipP = true;
        break;
      case 'KeyE':
      case 'Enter':
        press.useP = true;
        cb.onUse?.();
        break;
      case 'KeyM':
      case 'Tab':
        cb.onMap?.();
        break;
      case 'Escape':
      case 'KeyP':
        cb.onPause?.();
        break;
      default:
        break;
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ---------- touch joystick ----------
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
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    touch.x = dz(x);
    touch.y = dz(-y);
  }
  function releaseStick() {
    stickId = null;
    touch.x = touch.y = 0;
    knob.style.transform = '';
  }
  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
    e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => e.pointerId === stickId && moveStick(e));
  stick.addEventListener('pointerup', (e) => e.pointerId === stickId && releaseStick());
  stick.addEventListener('pointercancel', (e) => e.pointerId === stickId && releaseStick());

  // ---------- touch buttons ----------
  function button(id, down, up) {
    const b = document.getElementById(id);
    if (!b) return;
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      b.classList.add('held');
      down();
      e.preventDefault();
    });
    const end = () => {
      b.classList.remove('held');
      up?.();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  button(
    'btn-jump',
    () => {
      touch.jump = true;
      press.jumpP = true;
      cb.onAdvance?.();
    },
    () => (touch.jump = false),
  );
  button('btn-rope', () => (press.pitonP = true));
  button('btn-unclip', () => (press.unclipP = true));
  button(
    'btn-use',
    () => {
      touch.use = true;
      press.useP = true;
      cb.onUse?.();
    },
    () => (touch.use = false),
  );

  const has = (...codes) => codes.some((c) => keys.has(c));

  // continuous state (call every frame)
  function read() {
    if (!enabled) {
      state.ax = state.ay = 0;
      state.jump = state.use = false;
      return state;
    }
    const l = has('KeyA', 'ArrowLeft') ? 1 : 0;
    const r = has('KeyD', 'ArrowRight') ? 1 : 0;
    const u = has('KeyW', 'ArrowUp') ? 1 : 0;
    const d = has('KeyS', 'ArrowDown') ? 1 : 0;
    state.ax = clamp(r - l + touch.x, -1, 1);
    state.ay = clamp(u - d + touch.y, -1, 1);
    state.jump = has('Space') || touch.jump;
    state.use = has('KeyE', 'Enter') || touch.use;
    return state;
  }

  // presses for one physics step (then forgotten)
  function take() {
    read();
    state.jumpP = enabled && press.jumpP;
    state.pitonP = enabled && press.pitonP;
    state.unclipP = enabled && press.unclipP;
    state.useP = enabled && press.useP;
    press.jumpP = press.pitonP = press.unclipP = press.useP = false;
    return state;
  }

  function clearPresses() {
    press.jumpP = press.pitonP = press.unclipP = press.useP = false;
  }

  function reset() {
    keys.clear();
    releaseStick();
    touch.jump = touch.use = false;
    clearPresses();
  }

  const api = {
    read,
    take,
    reset,
    clearPresses,
    setEnabled(v) {
      enabled = v;
      if (!v) clearPresses();
    },
    isTouch: matchMedia('(pointer: coarse)').matches,
    onModeChange: null,
  };
  const setMode = (m) => {
    if (api.isTouch === m) return;
    api.isTouch = m;
    api.onModeChange?.(m);
  };
  addEventListener('touchstart', () => setMode(true), { passive: true });
  addEventListener('keydown', () => setMode(false));
  return api;
}
