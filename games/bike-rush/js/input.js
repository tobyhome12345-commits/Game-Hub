// =============================================================
//  INPUT — keyboard + touch screen, merged into one simple state
// =============================================================
//  read() returns { steer, throttle, brake, jump }
//    steer:   -1 (left) .. +1 (right)
//    throttle/brake: 0..1   (in the air these do front/back flips)
//    jump:    true while held
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createInput({ onPause, onRespawn, onMute } = {}) {
  const keys = new Set();
  const touch = { x: 0, y: 0, jump: false };
  const state = { steer: 0, throttle: 0, brake: 0, jump: false };

  const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Escape' || e.code === 'KeyP') onPause?.();
    if (e.code === 'KeyR') onRespawn?.();
    if (e.code === 'KeyM') onMute?.();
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
    // small dead zone so resting your thumb doesn't steer
    const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
    touch.x = dz(x);
    touch.y = dz(y);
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

  // ---------- touch jump button ----------
  const jumpBtn = document.getElementById('jump-btn');
  const setJump = (on) => {
    touch.jump = on;
    jumpBtn.classList.toggle('held', on);
  };
  jumpBtn.addEventListener('pointerdown', (e) => {
    jumpBtn.setPointerCapture(e.pointerId);
    setJump(true);
    e.preventDefault();
  });
  jumpBtn.addEventListener('pointerup', () => setJump(false));
  jumpBtn.addEventListener('pointercancel', () => setJump(false));
  jumpBtn.addEventListener('contextmenu', (e) => e.preventDefault());

  const has = (...codes) => codes.some((c) => keys.has(c));

  function read() {
    const left = has('KeyA', 'ArrowLeft') ? 1 : 0;
    const right = has('KeyD', 'ArrowRight') ? 1 : 0;
    state.steer = clamp(right - left + touch.x, -1, 1);
    state.throttle = has('KeyW', 'ArrowUp') ? 1 : clamp(-touch.y, 0, 1);
    state.brake = has('KeyS', 'ArrowDown') ? 1 : clamp(touch.y, 0, 1);
    state.jump = has('Space') || touch.jump;
    return state;
  }

  function reset() {
    keys.clear();
    releaseStick();
    setJump(false);
  }

  // Phones/tablets get on-screen controls. Touchscreen laptops switch
  // to them only after you actually touch the screen, and switch back
  // as soon as you press a key.
  const api = { read, reset, isTouch: matchMedia('(pointer: coarse)').matches, onModeChange: null };
  const setMode = (touchMode) => {
    if (api.isTouch === touchMode) return;
    api.isTouch = touchMode;
    api.onModeChange?.(touchMode);
  };
  addEventListener('touchstart', () => setMode(true), { passive: true });
  addEventListener('keydown', () => setMode(false));
  return api;
}
