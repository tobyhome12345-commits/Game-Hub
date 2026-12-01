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

// ---------- what happens when you click a game ----------
function openGame(game) {
  if (isPlayable(game) && game.url) {
    // each game is its own page, e.g. /Game-Hub/games/bike-rush/
    window.location.href = import.meta.env.BASE_URL + game.url;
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
      el('span', { class: 'eyebrow' }, '★ Featured'),
      el('h1', {}, game.title),
      el('p', { class: 'hero-tagline' }, game.tagline),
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
      'aria-label': `${game.title} — ${isPlayable(game) ? 'play' : 'coming soon'}`,
      style: { '--i': index },
      onclick: () => openGame(game),
    },
    el(
      'div',
      { class: 'card-art', style: { '--c1': game.colors[0], '--c2': game.colors[1] } },
      el('span', { class: isPlayable(game) ? 'badge play' : 'badge' }, isPlayable(game) ? '▶ Play now' : '🔒 Coming soon'),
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

// ---------- filter + search ----------
const filtersBox = document.getElementById('filters');
const searchInput = document.getElementById('search');
const countLabel = document.getElementById('game-count');
const emptyMsg = document.getElementById('empty');
let activeGenre = 'All';

const genres = ['All', ...new Set(games.map((g) => g.genre))];
for (const genre of genres) {
  filtersBox.append(
    el(
      'button',
      {
        class: 'chip' + (genre === activeGenre ? ' active' : ''),
        type: 'button',
        'aria-pressed': String(genre === activeGenre),
        'data-genre': genre,
        onclick: () => {
          activeGenre = genre;
          for (const chip of filtersBox.children) {
            const on = chip.dataset.genre === genre;
            chip.classList.toggle('active', on);
            chip.setAttribute('aria-pressed', String(on));
          }
          applyFilters();
        },
      },
      genre,
    ),
  );
}

function applyFilters() {
  const q = searchInput.value.trim().toLowerCase();
  let shown = 0;
  for (const { game, node } of cards) {
    const genreOk = activeGenre === 'All' || game.genre === activeGenre;
    const text = `${game.title} ${game.genre} ${game.tagline}`.toLowerCase();
    const visible = genreOk && (!q || text.includes(q));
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
