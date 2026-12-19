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
//    early    – true = playable, but only the first part is built so far (shows "Early build")
//    featured – show it in the big banner at the top
//    touch    – true  = works on phones/tablets (has on-screen controls)
//               false = needs a keyboard & mouse
//               leave it out = not decided yet (coming-soon games)
// =============================================================

export const games = [
  {
    id: 'nobody-goes-outside',
    title: 'Nobody Goes Outside',
    genre: 'Stealth',
    tagline: "Dad found a photo of the outside. Now he's gone. Sneak up the endless spiral stair and find out the truth.",
    icon: '🌀',
    colors: ['#ffb35c', '#1d1a2e'],
    status: 'playable',
    url: 'games/nobody-goes-outside/',
    early: true, // only the very start of the story so far
    touch: false, // mouse-look + keyboard, no on-screen controls (yet)
  },
  {
    id: 'sheer',
    title: 'Sheer',
    genre: 'Adventure',
    tagline: "Deliver the mail on a cliff with no top and no bottom. Swing on ropes, pitch camp anywhere, don't look down.",
    icon: '📮',
    colors: ['#f2a65a', '#2e4a7d'],
    status: 'playable',
    url: 'games/sheer/',
    early: true, // Chapter 1 is being built a piece at a time
    touch: true, // on-screen stick + buttons on phones and tablets
  },
  {
    id: 'wildreach',
    title: 'Wildreach',
    genre: 'Open World',
    tagline: 'A MASSIVE world to explore. Climb anything, glide anywhere, tame dragons and uncover ancient ruins.',
    icon: '🐉',
    colors: ['#3ddc97', '#1b3a8c'],
    status: 'playable',
    url: 'games/wildreach/',
    early: true, // only Chapter 1 (Hearthmeadow) so far: more of the island comes later
    touch: false, // mouse-look + keyboard, no on-screen controls
  },
  {
    id: 'neon-strike',
    title: 'Neon Strike',
    genre: 'Shooter',
    tagline: 'Neon arena shooter vs smart bots. 1v1, 2v2 and Chaos!',
    icon: '🎯',
    colors: ['#ff3d71', '#7b2ff7'],
    status: 'playable',
    url: 'games/neon-strike/',
    early: true, // still being built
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
    early: true, // still being built
    touch: true, // on-screen joystick + jump button
  },
  {
    id: 'turbo-drift',
    title: 'Turbo Drift',
    genre: 'Racing',
    tagline: 'Slide a coupe through a neon night city — or a sunny one.',
    icon: '🏎️',
    colors: ['#00d4ff', '#0066ff'],
    status: 'playable',
    url: 'games/turbo-drift/',
    touch: true, // on-screen steer, gas, brake and drift buttons
    early: true, // driving + drifting first; more modes and cars later
  },
  {
    id: 'parkour-peak',
    title: 'Parkour Peak',
    genre: 'Adventure',
    tagline: 'Run, vault, slide, wall-run and wall-jump your way to the summit.',
    icon: '🧗',
    colors: ['#f093fb', '#f5576c'],
    status: 'playable',
    url: 'games/parkour-peak/',
    early: true, // Level 0 tutorial + Level 1 The Spire (a 200 m tower); more levels to come
    touch: true, // on-screen stick, look-drag, jump + slide buttons
  },
  // ---- coming soon ----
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
  {
    id: 'dicey-depths',
    title: 'Dicey Depths',
    genre: 'Roguelike',
    tagline: 'Roll dice to battle monsters and grab loot. Every dungeon is brand new!',
    icon: '🎲',
    colors: ['#ff7a59', '#4a1942'],
    status: 'coming-soon',
  },
  {
    id: 'turret-town',
    title: 'Turret Town',
    genre: 'Strategy',
    tagline: 'Build and upgrade towers to hold back 100 waves of goo monsters.',
    icon: '🏰',
    colors: ['#8fb3c9', '#2c3e50'],
    status: 'coming-soon',
  },
  {
    id: 'snack-empire',
    title: 'Snack Empire',
    genre: 'Tycoon',
    tagline: 'Start with one tiny food truck. End up feeding the whole galaxy.',
    icon: '🍔',
    colors: ['#fde047', '#f59e0b'],
    status: 'coming-soon',
  },
  {
    id: 'blob-brawl',
    title: 'Blob Brawl',
    genre: 'Arcade',
    tagline: 'Gobble smaller blobs, dodge bigger ones, become the biggest in the arena.',
    icon: '🦠',
    colors: ['#84fab0', '#00a2c7'],
    status: 'coming-soon',
  },
  {
    id: 'reel-deep',
    title: 'Reel Deep',
    genre: 'Fishing',
    tagline: 'Catch 100+ weird fish, upgrade your boat and dive deeper.',
    icon: '🎣',
    colors: ['#38bdf8', '#0c2461'],
    status: 'coming-soon',
  },
  {
    id: 'castaway-cove',
    title: 'Castaway Cove',
    genre: 'Survival',
    tagline: 'Washed up on a tiny island. Craft tools, build a base, sail home.',
    icon: '🏝️',
    colors: ['#ffe29f', '#2a9d8f'],
    status: 'coming-soon',
  },
  {
    id: 'putt-panic',
    title: 'Putt Panic',
    genre: 'Sports',
    tagline: 'Mini-golf on spinning, bouncing, totally bonkers courses.',
    icon: '⛳',
    colors: ['#d4fc79', '#2f9e44'],
    status: 'coming-soon',
  },
  {
    id: 'goal-rush',
    title: 'Goal Rush',
    genre: 'Sports',
    tagline: 'Fast 3v3 soccer with power-ups vs bots. First to 5 wins!',
    icon: '⚽',
    colors: ['#ff512f', '#c2185b'],
    status: 'coming-soon',
  },
];
