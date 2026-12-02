// =============================================================
//  GAME LIST — this one list drives the whole hub!
// =============================================================
//
//  Every object below becomes a card on the home page.
//
//  Cards with status 'coming-soon' only show a "coming soon" message.
//  Cards with status 'playable' open their game page.
//
//  HOW TO TURN A PLACEHOLDER INTO A REAL GAME:
//    1. Build the game as its own page: games/<id>/index.html
//       (see games/bike-rush/ for an example)
//    2. Add that page to the `input` list in vite.config.js
//    3. Here, set status: 'playable' and url: 'games/<id>/'
//
//  Fields:
//    id       – short unique name, no spaces
//    title    – name shown on the card
//    genre    – used by the filter buttons at the top
//    tagline  – one short line under the title
//    icon     – an emoji shown on the card art
//    colors   – two colors for the card's gradient art
//    status   – 'coming-soon' or 'playable'
//    url      – where the game lives (playable games only)
//    featured – show it in the big banner at the top
//    touch    – true  = works on phones/tablets (has on-screen controls)
//               false = needs a keyboard & mouse
//               leave it out = not decided yet (coming-soon games)
// =============================================================

export const games = [
  {
    id: 'neon-strike',
    title: 'Neon Strike',
    genre: 'Shooter',
    tagline: 'Neon arena shooter vs smart bots. 1v1, 2v2 and Chaos!',
    icon: '🎯',
    colors: ['#ff3d71', '#7b2ff7'],
    status: 'playable',
    url: 'games/neon-strike/',
    featured: true,
    touch: false, // mouse-look + keyboard, no on-screen controls
  },
  {
    id: 'bike-rush',
    title: 'Bike Rush',
    genre: 'Racing',
    tagline: 'Bomb down a brand-new mountain trail every run. Flip it, spin it, send it!',
    icon: '🚵',
    colors: ['#ffb02e', '#ff5e3a'],
    status: 'playable',
    url: 'games/bike-rush/',
    touch: true, // on-screen joystick + jump button
  },
  {
    id: 'turbo-drift',
    title: 'Turbo Drift',
    genre: 'Racing',
    tagline: 'Slide around corners at max speed.',
    icon: '🏎️',
    colors: ['#00d4ff', '#0066ff'],
    status: 'coming-soon',
  },
  {
    id: 'sky-raiders',
    title: 'Sky Raiders',
    genre: 'Action',
    tagline: 'Dogfight through the clouds.',
    icon: '✈️',
    colors: ['#5ee7df', '#3a7bd5'],
    status: 'coming-soon',
  },
  {
    id: 'zombie-outpost',
    title: 'Zombie Outpost',
    genre: 'Shooter',
    tagline: 'Hold the base. Survive the night.',
    icon: '🧟',
    colors: ['#7ed957', '#1e6b3a'],
    status: 'coming-soon',
  },
  {
    id: 'parkour-peak',
    title: 'Parkour Peak',
    genre: 'Adventure',
    tagline: 'Run, wall-jump and climb to the top.',
    icon: '🧗',
    colors: ['#f093fb', '#f5576c'],
    status: 'coming-soon',
  },
  {
    id: 'tank-arena',
    title: 'Tank Arena',
    genre: 'Action',
    tagline: 'Last tank rolling wins.',
    icon: '💥',
    colors: ['#c79a5b', '#6b4b2a'],
    status: 'coming-soon',
  },
  {
    id: 'galaxy-run',
    title: 'Galaxy Run',
    genre: 'Adventure',
    tagline: 'Dodge asteroids in an endless space race.',
    icon: '🚀',
    colors: ['#8e7dff', '#24135f'],
    status: 'coming-soon',
  },
];
