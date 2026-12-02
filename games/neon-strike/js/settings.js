// Saved settings + menu choices (never crashes if storage is blocked)

const KEY = 'neonStrike.settings';
const DEFAULTS = {
  sensitivity: 1,
  fov: 85,
  volume: 0.7,
  quality: 'medium',
  invertY: false,
  showFps: false,
  mode: '2v2',
  difficulty: 'normal',
  style: 'arena',
  loadout: 'rifle',
  bots: 7,
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode — fine */
  }
}
