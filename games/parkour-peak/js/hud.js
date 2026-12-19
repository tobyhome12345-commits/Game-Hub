// =============================================================
//  HUD — timer, stage dots, stage banner, move pop-ups
// =============================================================

const $ = (id) => document.getElementById(id);

export const fmtTime = (s) => {
  if (s == null || !Number.isFinite(s)) return '—';
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(2)}`;
};

// what the state chip says
const STATE_NAME = {
  ground: 'RUN',
  slide: 'SLIDE',
  air: 'AIR',
  wallrun: 'WALL RUN',
  climb: 'CLIMB',
  hang: 'HANG',
  mantle: 'CLIMB UP',
  roll: 'ROLL',
  stun: 'OOF',
};
// pop-ups for moves (only the fun ones)
const POP = {
  vault: 'VAULT',
  walljump: 'WALL JUMP',
  wallrun: 'WALL RUN',
  climb: 'WALL CLIMB',
  longjump: 'LONG JUMP',
  roll: 'ROLL!',
  slide: 'SLIDE',
  pad: 'LAUNCH!',
  grab: 'GRAB',
};

export function createHud(course) {
  const el = {
    hud: $('hud'),
    time: $('time'),
    timerBox: document.querySelector('.timer-box'),
    stage: $('stage-chip'),
    best: $('best-chip'),
    dots: $('stage-dots'),
    banner: $('banner'),
    bannerK: $('banner-k'),
    bannerName: $('banner-name'),
    bannerTip: $('banner-tip'),
    popups: $('popups'),
    speed: $('speed'),
    stateChip: $('state-chip'),
  };
  const n = course.stages.length;
  el.dots.innerHTML = '';
  for (let i = 0; i <= n; i++) {
    const d = document.createElement('i');
    if (i === n) d.className = 'top';
    el.dots.append(d);
  }
  let bannerT = 0;
  let chain = 0;
  let chainT = 0;

  function setStage(cp) {
    el.stage.textContent = cp >= n ? 'SUMMIT' : `STAGE ${cp + 1}/${n}`;
    [...el.dots.children].forEach((d, i) => {
      d.classList.toggle('done', i < cp);
      d.classList.toggle('now', i === cp);
    });
  }
  function showBanner(cp) {
    const c = course.checkpoints[cp];
    el.bannerK.textContent = c.finish ? 'THE TOP' : `STAGE ${cp + 1}`;
    el.bannerName.textContent = c.name;
    el.bannerTip.textContent = c.tip;
    el.banner.hidden = false;
    el.banner.classList.remove('out');
    // restart the animation
    el.banner.style.animation = 'none';
    void el.banner.offsetWidth;
    el.banner.style.animation = '';
    bannerT = 6;
  }
  function popup(text, big = false) {
    const d = document.createElement('div');
    d.className = 'popup' + (big ? ' big' : '');
    d.textContent = text;
    el.popups.append(d);
    while (el.popups.children.length > 3) el.popups.firstChild.remove();
    setTimeout(() => d.remove(), 950);
  }
  // moves in a row without touching the ground = a flow chain
  function onEvent(e, p) {
    const t = POP[e.type];
    if (t && e.type !== 'grab' && e.type !== 'slide') {
      chain = p.state === 'ground' ? 0 : chain + 1;
      chainT = 1.2;
      popup(chain >= 3 ? `${t} ×${chain}` : t, chain >= 3);
    }
    if (e.type === 'land' || e.type === 'stun' || e.type === 'respawn') chain = 0;
  }

  function update(dt, p, time, practice) {
    el.time.textContent = fmtTime(time);
    el.timerBox.classList.toggle('practice', practice);
    el.speed.textContent = Math.hypot(p.vx, p.vz).toFixed(1);
    el.stateChip.textContent = STATE_NAME[p.state] || '';
    if (bannerT > 0) {
      bannerT -= dt;
      if (bannerT < 0.7) el.banner.classList.add('out');
      if (bannerT <= 0) el.banner.hidden = true;
    }
    if (chainT > 0 && (chainT -= dt) <= 0 && p.state === 'ground') chain = 0;
  }

  return { el, setStage, showBanner, popup, onEvent, update, setBest: (b) => (el.best.textContent = `BEST ${fmtTime(b)}`) };
}
