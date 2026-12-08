// =============================================================
//  INPUT — keyboard + mouse (mouse is locked to the game while playing)
// =============================================================
//  Mouse buttons count as keys called 'Mouse0' (left) and 'Mouse2'
//  (right), only while the mouse is locked: the click that locks it
//  never swings the staff.
// =============================================================

export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set(); // keys pressed since the last poll
  const st = { dx: 0, dy: 0, wheel: 0, locked: false };
  const listeners = { lock: [], unlock: [], key: [] };

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'text') return; // (typing a name)
    keys.add(e.code);
    pressed.add(e.code);
    for (const f of listeners.key) f(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  document.addEventListener('mousemove', (e) => {
    if (!st.locked) return;
    // ignore the odd giant jump some browsers send right after locking
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    st.dx += e.movementX;
    st.dy += e.movementY;
  });
  document.addEventListener('mousedown', (e) => {
    if (!st.locked || e.button > 2) return;
    const code = `Mouse${e.button}`;
    keys.add(code);
    pressed.add(code);
  });
  document.addEventListener('mouseup', (e) => keys.delete(`Mouse${e.button}`));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    st.wheel += Math.sign(e.deltaY);
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('pointerlockchange', () => {
    const was = st.locked;
    st.locked = document.pointerLockElement === canvas;
    if (st.locked && !was) for (const f of listeners.lock) f();
    if (!st.locked && was) {
      keys.clear();
      for (const f of listeners.unlock) f();
    }
  });

  const down = (...codes) => codes.some((c) => keys.has(c));
  return {
    st,
    keys,
    lock() {
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {});
    },
    unlock() {
      if (document.pointerLockElement) document.exitPointerLock();
    },
    on(type, f) {
      listeners[type].push(f);
    },
    // move axes: x = right, y = forward
    axes() {
      const x = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
      const y = (down('KeyW', 'ArrowUp') ? 1 : 0) - (down('KeyS', 'ArrowDown') ? 1 : 0);
      return { x, y };
    },
    sprint: () => down('ShiftLeft', 'ShiftRight'),
    down,
    // one-shot presses since last call
    took(code) {
      if (!pressed.has(code)) return false;
      pressed.delete(code);
      return true;
    },
    clearPresses() {
      pressed.clear();
    },
    mouse() {
      const r = { dx: st.dx, dy: st.dy, wheel: st.wheel };
      st.dx = st.dy = st.wheel = 0;
      return r;
    },
  };
}
