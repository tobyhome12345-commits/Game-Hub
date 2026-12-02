// =============================================================
//  INPUT — keyboard + mouse (with pointer lock)
// =============================================================
//  The mouse turns your view every frame (instant, no lag).
//  Button presses like "jump" are remembered until the next
//  physics step uses them, so a quick tap is never lost.
// =============================================================

export function createInput(canvas, { onUnlock } = {}) {
  const keys = new Set();
  let fire = false;
  let aim = false;
  let lookX = 0;
  let lookY = 0;
  let locked = false;
  const edges = { jump: false, dash: false, reload: false, grenade: false, melee: false, last: false, slot: -1, next: 0 };
  const api = { locked: false, scoreboard: false, lookDX: 0, lookDY: 0, enabled: false };

  function lock() {
    if (document.pointerLockElement === canvas) return;
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => canvas.requestPointerLock());
    } catch {
      canvas.requestPointerLock();
    }
  }
  api.lock = lock;
  api.unlock = () => document.pointerLockElement && document.exitPointerLock();

  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    api.locked = locked;
    if (!locked) {
      fire = aim = false;
      keys.clear();
      onUnlock?.();
    }
  });

  addEventListener('mousemove', (e) => {
    if (!locked) return;
    // ignore the giant jumps some browsers send right after locking
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    lookX += e.movementX;
    lookY += e.movementY;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!locked) return;
    if (e.button === 0) fire = true;
    if (e.button === 2) aim = true;
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 0) fire = false;
    if (e.button === 2) aim = false;
  });
  addEventListener('contextmenu', (e) => {
    if (locked) e.preventDefault();
  });
  addEventListener(
    'wheel',
    (e) => {
      if (!locked) return;
      edges.next = e.deltaY > 0 ? 1 : -1;
    },
    { passive: true },
  );

  const GAME_KEYS = new Set(['Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ControlLeft', 'KeyQ', 'KeyE', 'KeyR', 'KeyG', 'KeyV', 'KeyC']);
  addEventListener('keydown', (e) => {
    if (!api.enabled) return;
    if (GAME_KEYS.has(e.code) || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code === 'Tab') api.scoreboard = true;
    if (e.repeat) return;
    keys.add(e.code);
    switch (e.code) {
      case 'Space': edges.jump = true; break;
      case 'KeyE': edges.dash = true; break;
      case 'KeyR': edges.reload = true; break;
      case 'KeyG': edges.grenade = true; break;
      case 'KeyV': case 'KeyF': edges.melee = true; break;
      case 'KeyQ': edges.last = true; break;
      case 'Digit1': edges.slot = 0; break;
      case 'Digit2': edges.slot = 1; break;
      case 'Digit3': edges.slot = 2; break;
    }
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'Tab') api.scoreboard = false;
  });
  addEventListener('blur', () => {
    keys.clear();
    fire = aim = false;
    api.scoreboard = false;
  });

  const has = (...c) => c.some((k) => keys.has(k));

  // Called every frame: turn the view, then fill the actor's input
  api.apply = (actor, settings, zoom = 1) => {
    api.lookDX = lookX;
    api.lookDY = lookY;
    const sens = settings.sensitivity * 0.0022 / zoom;
    actor.m.yaw -= lookX * sens;
    actor.m.pitch -= lookY * sens * (settings.invertY ? -1 : 1);
    actor.m.pitch = Math.max(-1.52, Math.min(1.52, actor.m.pitch));
    lookX = lookY = 0;

    const inp = actor.input;
    inp.mx = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
    inp.mz = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    inp.sprint = has('ShiftLeft', 'ShiftRight');
    inp.crouch = has('KeyC', 'ControlLeft', 'ControlRight');
    inp.fire = fire;
    inp.aim = aim;
    // one-shot presses: hand them over (the sim clears them once used)
    if (edges.jump) inp.jump = true;
    if (edges.dash) inp.dash = true;
    if (edges.reload) inp.reload = true;
    if (edges.grenade) inp.grenade = true;
    if (edges.melee) inp.melee = true;
    if (edges.last) inp.last = true;
    if (edges.slot >= 0) inp.slot = edges.slot;
    if (edges.next) inp.next = edges.next;
    edges.jump = edges.dash = edges.reload = edges.grenade = edges.melee = edges.last = false;
    edges.slot = -1;
    edges.next = 0;
  };

  api.clear = () => {
    keys.clear();
    fire = aim = false;
    lookX = lookY = 0;
  };

  return api;
}
