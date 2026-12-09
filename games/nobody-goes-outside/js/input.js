// =============================================================
//  INPUT — keyboard + mouse look (pointer lock)
// =============================================================
//  WASD / arrows = walk · Shift = run · C = crouch (toggle)
//  Space = jump · E = use · mouse = look · Esc = pause
//  One-shot presses (E, Space, C…) are remembered until the game
//  reads them, so a quick tap is never lost.
// =============================================================

export function createInput(canvas, { onUnlock } = {}) {
  const keys = new Set();
  let lookX = 0, lookY = 0;
  const edges = { use: false, jump: false, crouch: false, confirm: false, click: false };
  const api = { locked: false, enabled: false, test: false };

  api.lock = () => {
    if (document.pointerLockElement === canvas) return;
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => canvas.requestPointerLock());
    } catch {
      canvas.requestPointerLock?.();
    }
  };
  api.unlock = () => document.pointerLockElement && document.exitPointerLock();

  document.addEventListener('pointerlockchange', () => {
    const was = api.locked;
    api.locked = document.pointerLockElement === canvas;
    if (was && !api.locked) {
      keys.clear();
      onUnlock?.();
    }
  });

  addEventListener('mousemove', (e) => {
    if (!api.locked) return;
    if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return; // browsers sometimes send a giant jump after locking
    lookX += e.movementX;
    lookY += e.movementY;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (api.locked && e.button === 0) edges.click = true;
  });

  const GAME = new Set(['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyE', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']);
  addEventListener('keydown', (e) => {
    if (!api.enabled) return;
    if (GAME.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'KeyE') edges.use = true;
    if (e.code === 'Space') edges.jump = edges.confirm = true;
    if (e.code === 'Enter') edges.confirm = true;
    if (e.code === 'KeyC') edges.crouch = true;
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  const has = (...c) => c.some((k) => keys.has(k));

  api.move = () => ({
    mx: (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0),
    mz: (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0),
    run: has('ShiftLeft', 'ShiftRight'),
  });

  // mouse movement since last call
  api.look = () => {
    const l = { x: lookX, y: lookY };
    lookX = lookY = 0;
    return l;
  };

  // take a one-shot press (true once)
  api.take = (name) => {
    const v = edges[name];
    edges[name] = false;
    return v;
  };

  api.clear = () => {
    keys.clear();
    lookX = lookY = 0;
    for (const k in edges) edges[k] = false;
  };

  // test hook: hold keys from Playwright
  api.hold = (code, on) => (on ? keys.add(code) : keys.delete(code));
  return api;
}
