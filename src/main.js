import { games } from './games.js';

// ---------- tiny DOM helper ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'style') {
      // setProperty also works for CSS variables like --c1
      for (const [prop, v] of Object.entries(value)) node.style.setProperty(prop, v);
    }
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const isPlayable = (game) => game.status === 'playable';

// ---------- touch-friendly icon ----------
// A little phone with a coloured dot: ✓ works on touch, ✕ needs keyboard & mouse, ? not decided.
const TOUCH = {
  yes: { label: 'Touch friendly', long: 'Works on phones & tablets', mark: '<path d="m5.2 8.2 1.9 1.9 3.7-3.9"/>' },
  no: { label: 'Keyboard & mouse', long: 'Needs a keyboard & mouse', mark: '<path d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8"/>' },
  tbd: { label: 'Touch: TBD', long: 'Touch support not decided yet', mark: '<path d="M6.3 6.4a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.5-.7 1"/><circle cx="8" cy="11" r=".4"/>' },
};
const touchState = (game) => (game.touch === true ? 'yes' : game.touch === false ? 'no' : 'tbd');

function phoneSvg(state) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML =
    // the phone
    '<rect class="ph" x="4.5" y="1.5" width="12" height="20" rx="3"/><path class="ph" d="M9 4.5h3"/>' +
    // the status dot (bottom-right), with a tick / cross / question mark inside
    `<g transform="translate(9 9)"><circle class="dot" cx="8" cy="8" r="6.5"/><g class="mark">${TOUCH[state].mark}</g></g>`;
  return svg;
}

// small round icon for the corner of a card
function touchIcon(game) {
  const state = touchState(game);
  return el('span', { class: `touch-icon ${state}`, title: TOUCH[state].long }, phoneSvg(state));
}

// icon + words, for the featured banner and the legend
function touchPill(state, text = TOUCH[state].label) {
  return el('span', { class: `touch-pill ${state}` }, el('span', { class: `touch-icon ${state}` }, phoneSvg(state)), text);
}

// ---------- pop-up messages ----------
const toastBox = document.getElementById('toasts');

function toast(message) {
  const t = el('div', { class: 'toast' }, message);
  toastBox.append(t);
  // keep at most 3 on screen
  while (toastBox.children.length > 3) toastBox.firstElementChild.remove();
  setTimeout(() => {
    t.classList.add('leaving');
    t.addEventListener('animationend', () => t.remove(), { once: true });
  }, 2400);
}

// ---------- "needs a keyboard" pop-up (touch screens only) ----------
// Phones & tablets have a "coarse" pointer (a finger). Touchscreen laptops
// count as "fine" (they have a mouse/trackpad + keyboard), so they're not nagged.
const onTouchScreen = () => matchMedia('(pointer: coarse)').matches;

// each game is its own page, e.g. /Game-Hub/games/bike-rush/
const goTo = (game) => (window.location.href = import.meta.env.BASE_URL + game.url);

function warnNoTouch(game) {
  // suggest a game that DOES work on touch, if there is one
  const alt = games.find((g) => g.touch === true && isPlayable(g) && g.url);
  const close = () => dialog.close();

  const dialog = el(
    'dialog',
    { class: 'modal', 'aria-labelledby': 'modal-title' },
    el(
      'div',
      { class: 'modal-box' },
      el('button', { class: 'modal-close', type: 'button', 'aria-label': 'Close', onclick: close }, '✕'),
      el('div', { class: 'modal-emoji', 'aria-hidden': 'true' }, '⌨️🖱️'),
      el('h2', { id: 'modal-title' }, 'Heads up!'),
      el(
        'p',
        {},
        el('strong', {}, game.title),
        " needs a keyboard & mouse, so it won't really work on a touch screen.",
      ),
      el(
        'div',
        { class: 'modal-actions' },
        el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => goTo(game) }, 'Play anyway'),
        alt
          ? el(
              'button',
              {
                class: 'btn btn-primary',
                type: 'button',
                autofocus: '',
                style: { '--c1': alt.colors[0], '--c2': alt.colors[1] },
                onclick: () => goTo(alt),
              },
              `${alt.icon} Try ${alt.title}`,
            )
          : el('button', { class: 'btn btn-primary', type: 'button', autofocus: '', onclick: close }, 'Got it'),
      ),
    ),
  );

  // tap the dark area outside the box to close it
  dialog.addEventListener('click', (e) => e.target === dialog && close());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- what happens when you click a game ----------
function openGame(game) {
  if (isPlayable(game) && game.url) {
    if (game.touch === false && onTouchScreen()) warnNoTouch(game);
    else goTo(game);
    return;
  }
  // placeholders: nothing opens yet, just a heads-up
  toast(`🚧 ${game.title} is coming soon!`);
}

// ---------- featured banner ----------
function renderHero() {
  const game = games.find((g) => g.featured) ?? games[0];
  const hero = document.getElementById('hero');
  hero.style.setProperty('--c1', game.colors[0]);
  hero.style.setProperty('--c2', game.colors[1]);

  hero.append(
    el(
      'div',
      { class: 'hero-text' },
      el('span', { class: 'eyebrow' }, game.early && isPlayable(game) ? '★ Featured · Early build' : '★ Featured'),
      el('h1', {}, game.title),
      el('p', { class: 'hero-tagline' }, game.tagline),
      touchPill(touchState(game), TOUCH[touchState(game)].long),
      el(
        'div',
        { class: 'hero-actions' },
        el(
          'button',
          { class: 'btn btn-primary', type: 'button', onclick: () => openGame(game) },
          isPlayable(game) ? '▶ Play now' : '🔒 Coming soon',
        ),
        el(
          'button',
          {
            class: 'btn btn-ghost',
            type: 'button',
            onclick: () =>
              document.getElementById('library-title').scrollIntoView({ behavior: 'smooth' }),
          },
          'Browse games',
        ),
      ),
    ),
    el(
      'div',
      { class: 'hero-art', 'aria-hidden': 'true' },
      el('span', { class: 'hero-icon' }, game.icon),
    ),
  );
}

// ---------- game cards ----------
const grid = document.getElementById('game-grid');

function makeCard(game, index) {
  return el(
    'button',
    {
      class: 'card',
      type: 'button',
      'data-genre': game.genre,
      'aria-label': `${game.title} — ${isPlayable(game) ? 'play' : 'coming soon'} — ${TOUCH[touchState(game)].long}`,
      style: { '--i': index },
      onclick: () => openGame(game),
    },
    el(
      'div',
      { class: 'card-art', style: { '--c1': game.colors[0], '--c2': game.colors[1] } },
      el('span', { class: isPlayable(game) ? 'badge play' : 'badge' }, isPlayable(game) ? (game.early ? '▶ Early build' : '▶ Play now') : '🔒 Coming soon'),
      touchIcon(game),
      el('span', { class: 'card-icon', 'aria-hidden': 'true' }, game.icon),
    ),
    el(
      'div',
      { class: 'card-body' },
      el(
        'div',
        { class: 'card-title-row' },
        el('h3', {}, game.title),
        el('span', { class: 'genre' }, game.genre),
      ),
      el('p', { class: 'tagline' }, game.tagline),
    ),
  );
}

const cards = games.map((game, i) => ({ game, node: makeCard(game, i) }));
grid.append(...cards.map((c) => c.node));

// legend so the icons make sense on phones too (no hover tooltips there)
document
  .getElementById('touch-key')
  .append(touchPill('yes', 'Touch friendly'), touchPill('no', 'Keyboard & mouse'), touchPill('tbd', 'Not decided yet'));

// ---------- search ----------
const searchInput = document.getElementById('search');
const countLabel = document.getElementById('game-count');
const emptyMsg = document.getElementById('empty');

function applyFilters() {
  const q = searchInput.value.trim().toLowerCase();
  let shown = 0;
  for (const { game, node } of cards) {
    // typing "touch" or "mobile" finds the touch-friendly games
    const text = `${game.title} ${game.genre} ${game.tagline} ${game.touch ? 'touch mobile' : ''}`.toLowerCase();
    const visible = !q || text.includes(q);
    node.hidden = !visible;
    if (visible) shown++;
  }
  countLabel.textContent = shown;
  emptyMsg.hidden = shown > 0;
}

searchInput.addEventListener('input', applyFilters);
applyFilters();

// ---------- go! ----------
renderHero();

// Load the 3D engine *after* the page is on screen, so the hub appears instantly.
import('./background.js').then(({ startBackground }) => {
  startBackground(document.getElementById('bg'));
});
