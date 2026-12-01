// =============================================================
//  GAME LIST — this one list drives the whole hub!
// =============================================================
//
//  Every object below becomes a card on the home page.
//
//  Right now every game is a placeholder (status: 'coming-soon'),
//  so clicking a card only shows a "coming soon" message.
//
//  HOW TO TURN A PLACEHOLDER INTO A REAL GAME LATER:
//    1. Build the game in its own folder, e.g. src/games/bike-rush/
//    2. Change its status to 'playable'
//    3. Add a `play` function that loads it, for example:
//         play: () => import('./games/bike-rush/index.js'),
//       (Using import() means the game's code is only downloaded
//        when someone actually clicks Play — keeps the hub fast!)
//
//  Fields:
//    id       – short unique name, no spaces
//    title    – name shown on the card
//    genre    – used by the filter buttons at the top
//    tagline  – one short line under the title
//    icon     – an emoji shown on the card art
//    colors   – two colors for the card's gradient art
//    status   – 'coming-soon' or 'playable'
// =============================================================

export const games = [
  {
    id: 'neon-strike',
    title: 'Neon Strike',
    genre: 'Shooter',
    tagline: 'Fast arena FPS in a glowing city.',
    icon: '🎯',
    colors: ['#ff3d71', '#7b2ff7'],
    status: 'coming-soon',
    featured: true,
  },
  {
    id: 'bike-rush',
    title: 'Bike Rush',
    genre: 'Racing',
    tagline: 'Hit the dirt trails and pull off sick jumps.',
    icon: '🚵',
    colors: ['#ffb02e', '#ff5e3a'],
    status: 'coming-soon',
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
