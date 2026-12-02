// =============================================================
//  WEAPONS — every gun's stats live in this one table
// =============================================================
//  interval  = seconds between shots
//  spread    = how inaccurate (radians) from the hip / aiming down sights
//  falloff   = [start m, end m, damage multiplier at the end]
//  recoil    = how far the view kicks up per shot
// =============================================================

export const WEAPONS = {
  rifle: {
    name: 'Pulse Rifle', kind: 'primary', auto: true, interval: 0.11, damage: 7.5, head: 1.8,
    mag: 36, reserve: 216, reload: 1.9, hip: 0.024, ads: 0.0045, bloom: 0.003, bloomMax: 0.028,
    recoil: 0.011, falloff: [35, 80, 0.7], zoom: 1.35, moveMult: 1, color: '#22e5ff',
    desc: 'Full-auto all-rounder. Great at any range.',
  },
  smg: {
    name: 'Viper SMG', kind: 'primary', auto: true, interval: 0.066, damage: 4.5, head: 1.6,
    mag: 50, reserve: 300, reload: 1.6, hip: 0.03, ads: 0.013, bloom: 0.003, bloomMax: 0.04,
    recoil: 0.007, falloff: [14, 40, 0.55], zoom: 1.15, moveMult: 1.08, color: '#3dff9a',
    desc: 'Super fast fire and faster running. Up close and personal.',
  },
  shotgun: {
    name: 'Scatter Gun', kind: 'primary', auto: false, interval: 0.85, damage: 12, head: 1.5,
    pellets: 8, pelletSpread: 0.075, mag: 6, reserve: 36, reload: 0.48, shellReload: true,
    hip: 0.012, ads: 0.006, bloom: 0, bloomMax: 0, recoil: 0.05, falloff: [8, 24, 0.3],
    zoom: 1.1, moveMult: 1, color: '#ffd23f',
    desc: 'Eight pellets of pure close-range power.',
  },
  marksman: {
    name: 'Longshot', kind: 'primary', auto: false, interval: 0.95, damage: 50, head: 2.1,
    mag: 8, reserve: 40, reload: 2.2, hip: 0.045, ads: 0.0007, bloom: 0, bloomMax: 0,
    recoil: 0.035, falloff: [80, 140, 0.85], zoom: 3.2, scope: true, moveMult: 0.94, color: '#a35bff',
    desc: 'Scoped bolt-action. Two body shots or ONE headshot = knockout.',
  },
  pistol: {
    name: 'Volt Pistol', kind: 'sidearm', auto: false, interval: 0.2, damage: 11.5, head: 2,
    mag: 12, reserve: Infinity, reload: 1.25, hip: 0.016, ads: 0.006, bloom: 0.006, bloomMax: 0.03,
    recoil: 0.018, falloff: [25, 55, 0.6], zoom: 1.15, moveMult: 1.04, color: '#ff8a2b',
    desc: 'Trusty sidearm with endless ammo.',
  },
  rail: {
    name: 'Rail Lance', kind: 'power', auto: false, interval: 1.25, damage: 96, head: 1.6,
    mag: 5, reserve: 0, reload: 0, hip: 0.002, ads: 0.0005, bloom: 0, bloomMax: 0, pierce: true,
    recoil: 0.06, falloff: [999, 999, 1], zoom: 2.4, scope: true, moveMult: 0.95, color: '#22e5ff',
    desc: 'Power weapon: a beam that goes through everyone in a line.',
  },
  nova: {
    name: 'Nova Launcher', kind: 'power', auto: false, interval: 0.95, damage: 0, head: 1,
    mag: 4, reserve: 0, reload: 0, hip: 0.004, ads: 0.002, bloom: 0, bloomMax: 0,
    rocket: { speed: 30, radius: 3.8, damage: 105 }, recoil: 0.05, falloff: [999, 999, 1],
    zoom: 1.15, moveMult: 0.95, color: '#ff8a2b',
    desc: 'Power weapon: rockets with a big splash.',
  },
};

export const LOADOUTS = ['rifle', 'smg', 'shotgun', 'marksman'];

export const GRENADE = { fuse: 2.1, radius: 5.2, damage: 100, speed: 17, max: 2, cooldown: 0.9 };
export const MELEE = { damage: 55, range: 2.1, cooldown: 0.75, lunge: 4 };
export const SWITCH_TIME = 0.32;

// A fresh set of guns for someone spawning in
export function createArsenal(primary) {
  const ammo = {};
  for (const id of [primary, 'pistol']) ammo[id] = { mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve };
  return {
    slots: [primary, 'pistol', null], // [primary, sidearm, power weapon]
    ammo,
    current: 0,
    last: 1,
    switching: 0, // seconds until the new gun is ready
    reloading: 0,
    cooldown: 0,
    bloom: 0,
    triggerWasDown: false,
    grenades: 1,
    grenadeCd: 0,
    meleeCd: 0,
    meleeAnim: 0,
  };
}

export const currentId = (a) => a.slots[a.current];
export const currentWeapon = (a) => WEAPONS[a.slots[a.current]];

// how much a hit at distance d is worth
export function falloffMult(w, d) {
  const [s, e, m] = w.falloff;
  if (d <= s) return 1;
  if (d >= e) return m;
  return 1 + ((d - s) / (e - s)) * (m - 1);
}
