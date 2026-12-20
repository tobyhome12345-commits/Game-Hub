// =============================================================
//  GAME MODES — a table, so new modes are just new entries
// =============================================================
//  time:   seconds per run (0 = no timer)
//  count:  3-2-1-GO before the run
//  best:   what "best" means for this mode (stored per mode)
//  kind:   'race' = time trial on a route from races.js (best time per
//          race per vehicle + a drift bonus), 'rush' = Checkpoint Rush,
//          'zones' = Drift Zones (points only count inside the zone),
//          'battle' = tandem Drift Battle vs a rival bot (battle.js)
//  Ideas for later (see ROADMAP.md): ghost cars, AI races, cone challenges.
// =============================================================

export const MODES = {
  free: {
    id: 'free',
    name: 'Free Roam',
    icon: '🌃',
    blurb: 'Cruise and drift anywhere, no timer.',
    time: 0,
    count: false,
    best: 'best', // best single drift chain
    bestLabel: 'Best drift',
  },
  score: {
    id: 'score',
    name: 'Drift Score',
    icon: '🏁',
    blurb: '2 minutes. Chain drifts, bank as many points as you can!',
    time: 120,
    count: true,
    best: 'total', // best total in one run
    bestLabel: 'Best score',
  },
  trial: {
    id: 'trial',
    name: 'Time Trial',
    icon: '⏱',
    blurb: 'Race a route through the city. Fastest time wins, drifts earn bonus points.',
    time: 0,
    count: true,
    kind: 'race',
    best: 'time',
    bestLabel: 'Best time',
  },
  rush: {
    id: 'rush',
    name: 'Checkpoint Rush',
    icon: '⚡',
    blurb: 'Reach each checkpoint before the clock runs out. Every one adds time.',
    time: 0,
    count: true,
    kind: 'rush',
    best: 'n',
    bestLabel: 'Most checkpoints',
  },
  zones: {
    id: 'zones',
    name: 'Drift Zones',
    icon: '🎯',
    blurb: '2½ minutes. Drift points only count inside the glowing zone, and it keeps moving!',
    time: 150,
    count: true,
    kind: 'zones',
    best: 'total',
    bestLabel: 'Best score',
  },
  battle: {
    id: 'battle',
    name: 'Drift Battle',
    icon: '⚔️',
    blurb: 'Tandem battle vs a rival: one run chasing, one leading. Judges score your angle, commitment and how close you chase.',
    time: 0,
    count: true,
    kind: 'battle',
    best: 'wins',
    bestLabel: 'Battles won',
  },
};

export const MODE_LIST = Object.values(MODES);
