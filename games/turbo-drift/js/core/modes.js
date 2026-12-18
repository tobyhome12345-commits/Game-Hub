// =============================================================
//  GAME MODES — a table, so new modes are just new entries
// =============================================================
//  time:   seconds per run (0 = no timer)
//  count:  3-2-1-GO before the run
//  saveKey: what "best" means for this mode (stored per mode)
//  Ideas for later (see ROADMAP.md): time trial + ghost, AI races,
//  zone drifting (score only inside marked areas), cone challenges.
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
};

export const MODE_LIST = Object.values(MODES);
