// =============================================================
//  NEON BAY — the map, as plain data (no DOM)
// =============================================================
//  An original flat night city, about 2.9 × 2.9 km.
//   • a street grid: 25 north–south + 25 east–west streets with
//     varied block sizes; every 4th one is a wide AVENUE, the
//     outermost ones are the RING ROAD
//   • 34 small districts (DISTRICT_MAP / DISTRICTS below), each with
//     its own buildings, colours, lamps, trees and special blocks:
//     squares, night stalls, sports courts, water basins, building
//     sites, fuel stops, grain silos, an arena… Downtown holds Prism
//     Plaza, the Works the Drift Lot, Chrome Heights the Tower Loop
//   • the Quay: a wavy sea wall along the whole north edge
//
//  Solid shapes (collisions):
//   box    { type:'box', x, z, hx, hz, rot, kind, … }   (rot = turn around y, radians)
//   circle { type:'circle', x, z, r, kind }
//  Buildings are boxes with kind 'bldg' + h (height), style, seed,
//  district (the renderer reads these).
//  Blocks (the raised sidewalk squares between streets) are listed in
//  track.blocks; you can drive on sidewalks (the car view rides up).
//  Props (lamps, bins, cones…) can be knocked flying: track.props.
// =============================================================

export const CELL = 20; // broadphase grid cell size
export const HALF = 1440; // centre lines of the ring road (±)
export const WALL = 1468; // inner face of the east / west / south boundary walls
export const SIDEWALK = 5; // m from the curb to the buildings

// the sea wall along the north: z of its inner face at x
export function quayZ(x) {
  return -1484 + 12 * Math.sin(x / 95 + 0.5) + 5 * Math.sin(x / 41 + 1.3);
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---------- street names (original) ----------
const NS_NAMES = ['Kestrel', 'Lumen', 'Harbor', 'Juniper', 'Cobalt', 'Marlow', 'Saffron', 'Orchid', 'Vesper', 'Tidewater', 'Quill', 'Ember', 'Central', 'Nimbus', 'Larkspur', 'Indigo', 'Cypress', 'Halcyon', 'Rook', 'Willow', 'Sable', 'Aster', 'Fennel', 'Granite', 'Beacon'];
const EW_NAMES = ['Harbour', 'Anchor', 'Pier', 'Lantern', 'Copper', 'Silk', 'Neon', 'Comet', 'Velvet', 'Prism', 'Glass', 'Signal', 'Arcade', 'Moon', 'Static', 'Ivy', 'Thunder', 'Coral', 'Falcon', 'Mercury', 'Echo', 'Drift', 'Foundry', 'Rivet', 'Ring'];

// ---------- districts ----------
//  The city is cut into 34 small districts (most are 3–4 blocks across,
//  about 15–20 s of driving), so the look changes all the time.
//  DISTRICT_MAP = one letter per block: rows = j (north → south),
//  columns = i (west → east). Each letter's profile (DISTRICTS) says
//  what gets built there AND how the renderer dresses it:
//   h [lo, hi, pow]    building height = lo + r^pow × (hi − lo)
//   st [glass, apart, office, ware]   style weights
//   split              building width along the street (m; small = many narrow buildings)
//   alley              chance a city block gets an alley (a shortcut)
//   shops              chance a building has lit shop fronts
//   pod                tall glass towers may stand on a podium
//   mix { type: p }    chance a block becomes a special type instead of 'city'
//                      (park, square, stalls, court, basin, site, station,
//                      silos, yard, warehouse, parking)
//   quay               what the blocks on the first row (j = 0, by the sea) become
//   trees, tree        street-tree chance + look (green / teal / blossom / gold / lilac)
//   lamp, lampGap      street-lamp colour ('lantern' = short warm lantern posts), spacing (m)
//   vend, bench        sidewalk prop chances
//   — the look (render/city.js) —
//   pal                facade tints (null = by building style)
//   mood               window light: 0 mixed, 1 warm, 2 cool, 3 neon
//   neon               accent colours (trims, crowns, awnings, corner strips)
//   pave               sidewalk colour
//   sign, awn, shutter, trim, crown, corner, bill, blade, wareNeon   chances
const NE = { cyan: '#22e5ff', pink: '#ff3d9a', violet: '#a35bff', yellow: '#ffd23f', green: '#3dff9a', orange: '#ff8a2b', red: '#ff2a4a', white: '#e8f0ff', blue: '#4a7aff', magenta: '#ff4df0', teal: '#2affd5', gold: '#ffc84a' };
const ALL = [NE.cyan, NE.pink, NE.violet, NE.yellow, NE.green, NE.orange];
const WARE = [0, 0, 0, 1];
const D0 = {
  h: [18, 80, 1.4], st: [0.15, 0.6, 0.25, 0], split: 34, alley: 0.2, shops: 1, pod: true, mix: {}, quay: null,
  trees: 0.6, tree: 'green', lamp: '#eef0ff', lampGap: 36, vend: 0, bench: 0.35,
  pal: null, mood: 0, neon: ALL, pave: '#676a78',
  sign: 0.5, awn: 0.3, shutter: 0.25, trim: 0.5, crown: 0.55, corner: 0.2, bill: 0.22, blade: 0.45, wareNeon: 0.45,
};
const P = (name, color, o) => ({ ...D0, name, color, ...o });
export const DISTRICTS = {
  // ---- the harbour (north, by the sea) ----
  ferry: P('Ferry Point', '#22e5ff', { h: [9, 24, 1], st: [0.35, 0.1, 0.45, 0.1], split: 44, shops: 0.6, mix: { basin: 0.3, square: 0.15, parking: 0.08 }, trees: 0.4, tree: 'teal', lamp: '#bff0ff', mood: 2, neon: [NE.cyan, NE.white, NE.blue], pave: '#5f6c78', sign: 0.35, blade: 0.15, bill: 0.15 }),
  docks: P('Container Docks', '#ffb627', { h: [9, 20, 1], st: WARE, mix: { yard: 0.55, warehouse: 0.25, parking: 0.08 }, quay: 'quay', trees: 0.1, lamp: '#ffb060', mood: 1, neon: [NE.orange, NE.yellow], pave: '#5a5a62', sign: 0.2, trim: 0.1, bill: 0.05, blade: 0 }),
  pier: P('Pier Seven', '#3dffb4', { h: [7, 16, 1], st: [0, 0.5, 0.1, 0.4], split: 20, mix: { stalls: 0.35, warehouse: 0.2, square: 0.1 }, quay: 'stalls', trees: 0.2, tree: 'teal', lamp: '#c8fff0', neon: [NE.teal, NE.cyan, NE.green], pave: '#5e6a6a', sign: 0.7, awn: 0.6, shutter: 0.15, blade: 0.3, vend: 0.3 }),
  ironyard: P('Ironyard', '#ff4a3a', { h: [10, 22, 1], st: WARE, mix: { site: 0.3, yard: 0.3, warehouse: 0.3 }, quay: 'quay', trees: 0.05, lamp: '#ff9a50', mood: 1, neon: [NE.red, NE.orange], pave: '#5a5458', sign: 0.1, trim: 0.1, bill: 0.05, blade: 0 }),
  // ---- the north side ----
  seabreeze: P('Seabreeze', '#ffb08a', { h: [8, 20, 1.2], st: [0, 0.9, 0.1, 0], split: 22, shops: 0.5, mix: { park: 0.08, square: 0.06, court: 0.06 }, trees: 0.9, tree: 'blossom', lamp: '#ffd8a8', mood: 1, pal: ['#f0b8c8', '#b8d8f0', '#f0e0a8', '#c8ecc0', '#f0c8a8', '#d8c8f0'], neon: [NE.pink, NE.cyan, NE.yellow], pave: '#857a80', sign: 0.3, trim: 0.3, blade: 0.1, corner: 0.1, bill: 0.05, awn: 0.5, bench: 0.5 }),
  market: P('Neon Market', '#ff3d9a', { h: [10, 34, 1.6], st: [0, 0.7, 0.3, 0], split: 20, alley: 0.5, mix: { stalls: 0.22, square: 0.05 }, trees: 0.3, tree: 'blossom', lamp: '#ffd0ec', mood: 3, neon: [NE.pink, NE.violet, NE.cyan], pave: '#6e6670', sign: 0.95, trim: 0.9, blade: 1, corner: 0.35, bill: 0.3, shutter: 0.08, awn: 0.5, vend: 0.8 }),
  midtown: P('Midtown', '#8aa8ff', { h: [25, 75, 1.3], st: [0.15, 0.25, 0.6, 0], mix: { parking: 0.08, square: 0.05 }, trees: 0.8, neon: [NE.yellow, NE.white, NE.cyan], bill: 0.25 }),
  glasshouse: P('Glasshouse', '#9af0ff', { h: [12, 42, 1], st: [0.7, 0, 0.3, 0], split: 60, pod: false, shops: 0.5, mix: { square: 0.15, park: 0.12, court: 0.1 }, trees: 0.95, lamp: '#e0fbff', mood: 2, pal: ['#9ad8e8', '#b8e0f0', '#8ac8d8', '#c0e8f0', '#a8d0e0'], neon: [NE.cyan, NE.white], pave: '#7a8088', sign: 0.15, trim: 0.65, blade: 0, corner: 0.5, bill: 0.05, crown: 0.7 }),
  redbrick: P('Redbrick', '#ff7a4a', { h: [12, 32, 1], st: [0, 0.85, 0.15, 0], split: 26, alley: 0.45, trees: 0.4, tree: 'gold', lamp: '#ffb870', mood: 1, pal: ['#b05040', '#9a4434', '#c0603e', '#8a4a3a', '#a85844', '#7e4034'], neon: [NE.orange, NE.yellow, NE.red], pave: '#6a5a58', sign: 0.55, blade: 0.5, trim: 0.25, corner: 0.05, bill: 0.2, awn: 0.4 }),
  railyards: P('Rail Yards', '#d8b070', { h: [9, 18, 1], st: WARE, split: 70, mix: { warehouse: 0.45, yard: 0.35, parking: 0.1 }, trees: 0.05, lamp: '#ffb060', mood: 1, neon: [NE.orange, NE.yellow], pave: '#5a5a5e', sign: 0.1, trim: 0.1, bill: 0.1, blade: 0 }),
  canal: P('Canal Quarter', '#2ad8c8', { h: [14, 40, 1.2], st: [0.1, 0.65, 0.25, 0], split: 28, mix: { basin: 0.3, square: 0.08 }, trees: 0.6, tree: 'teal', lamp: '#c8f0ff', pal: ['#8aa8a8', '#a0b8b0', '#7a98a0', '#98b0b8', '#b0a890'], neon: [NE.teal, NE.cyan, NE.white], pave: '#647078', sign: 0.45, trim: 0.45, blade: 0.3 }),
  paintbox: P('Paintbox', '#c8ff4a', { h: [10, 36, 1.2], st: [0, 0.6, 0.4, 0], split: 24, alley: 0.35, mix: { square: 0.15 }, trees: 0.5, tree: 'lilac', lamp: '#fff0e0', mood: 3, pal: ['#ff7a7a', '#ffc05a', '#f0f060', '#7aff9a', '#5ad0ff', '#c07aff', '#ff7ad8'], neon: ALL, pave: '#706878', sign: 0.6, trim: 0.9, blade: 0.4, corner: 0.45, bill: 0.3, awn: 0.5 }),
  velvet: P('Velvet Row', '#c04bff', { h: [14, 48, 1.3], st: [0.1, 0.45, 0.45, 0], split: 28, alley: 0.3, trees: 0.2, tree: 'lilac', lamp: '#e0c8ff', mood: 3, neon: [NE.violet, NE.pink, NE.magenta], pave: '#5e5668', sign: 0.85, trim: 0.85, blade: 0.95, corner: 0.6, bill: 0.45, shutter: 0.1, vend: 0.6 }),
  newquarter: P('New Quarter', '#ffe14d', { h: [40, 150, 1.2], st: [0.8, 0, 0.2, 0], split: 50, mix: { site: 0.45 }, trees: 0.3, lamp: '#fff6dc', mood: 2, neon: [NE.yellow, NE.white], sign: 0.2, trim: 0.3, blade: 0.1, corner: 0.3, bill: 0.15 }),
  rustyard: P('Rustyard', '#b87a4a', { h: [8, 16, 1], st: WARE, mix: { yard: 0.6, warehouse: 0.3 }, trees: 0, lamp: '#ff9040', lampGap: 72, mood: 1, neon: [NE.orange], pave: '#544c48', sign: 0, trim: 0.05, bill: 0, blade: 0, wareNeon: 0.15 }),
  // ---- the middle ----
  frostline: P('Frostline', '#a8c8ff', { h: [24, 90, 1.2], st: [0.2, 0.8, 0, 0], split: 30, mix: { park: 0.06, court: 0.06 }, trees: 0.6, tree: 'teal', lamp: '#cfe0ff', mood: 2, pal: ['#9ab0c8', '#a8bcd8', '#8aa0c0', '#b8c8e0', '#c0d0e8'], neon: [NE.cyan, NE.blue, NE.white], pave: '#6a7488', sign: 0.4, trim: 0.4, blade: 0.3, corner: 0.3 }),
  oldtown: P('Old Town', '#ffa860', { h: [7, 18, 1], st: [0, 0.9, 0.1, 0], split: 14, alley: 0.6, mix: { square: 0.12 }, trees: 0.7, tree: 'blossom', lamp: 'lantern', mood: 1, pal: ['#d0b080', '#c09870', '#d8b890', '#b08868', '#c8a078'], neon: [NE.orange, NE.yellow, NE.pink], pave: '#7a6a60', sign: 0.6, trim: 0.2, blade: 0.3, corner: 0, awn: 0.7, bench: 0.5, bill: 0.05 }),
  downtown: P('Downtown', '#a35bff', { h: [60, 240, 1.3], st: [0.7, 0, 0.3, 0], split: 55, trees: 0.5, neon: [NE.violet, NE.cyan, NE.pink], trim: 0.65, blade: 0.6, corner: 0.55, bill: 0.3, vend: 0.5 }),
  goldline: P('Goldline', '#ffd23f', { h: [90, 280, 1.1], st: [0.45, 0, 0.55, 0], split: 60, mix: { square: 0.12 }, trees: 0.5, tree: 'gold', lamp: '#ffe0a0', mood: 1, pal: ['#b0985e', '#c0a264', '#94825e', '#c8a864', '#a2926e'], neon: [NE.gold, NE.white], pave: '#6e6a62', sign: 0.15, trim: 0.7, blade: 0.05, corner: 0.35, bill: 0.15, crown: 0.85 }),
  lumen: P('Lumen Heights', '#5aff8a', { h: [45, 120, 1.1], st: [0, 1, 0, 0], split: 32, mix: { park: 0.06, court: 0.06, parking: 0.05 }, trees: 0.8, neon: [NE.green, NE.cyan, NE.yellow], sign: 0.4, trim: 0.4, blade: 0.3, corner: 0.25, crown: 0.7 }),
  sunset: P('Sunset Strip', '#ff7a9a', { h: [40, 130, 1.2], st: [0.5, 0, 0.5, 0], split: 45, mix: { square: 0.08, station: 0.05 }, trees: 0.6, tree: 'blossom', lamp: '#ffc8a0', mood: 1, pal: ['#d0a888', '#d8b090', '#c09878', '#e8c0a0', '#c8a0a0'], neon: [NE.pink, NE.gold, NE.orange], sign: 0.6, trim: 0.7, blade: 0.7, corner: 0.4, bill: 0.5, crown: 0.9 }),
  campus: P('Campus Hill', '#ffd8a0', { h: [12, 30, 1], st: [0, 0.4, 0.6, 0], split: 40, mix: { square: 0.15, court: 0.15, park: 0.1 }, trees: 0.9, tree: 'gold', lamp: '#fff0d8', mood: 1, pal: ['#a86a50', '#b88060', '#9a6450', '#c09070', '#a08070'], neon: [NE.yellow, NE.orange], sign: 0.2, trim: 0.2, blade: 0.1, corner: 0.05, bill: 0.05 }),
  arcadia: P('Arcadia', '#ff4df0', { h: [14, 40, 1.2], st: [0.1, 0.4, 0.5, 0], split: 26, alley: 0.3, mix: { square: 0.06 }, trees: 0.3, lamp: '#ffffff', mood: 3, neon: ALL, sign: 0.9, trim: 0.8, blade: 0.8, corner: 0.5, bill: 0.7, vend: 0.9 }),
  motor: P('Motor Mile', '#ff3a5a', { h: [8, 16, 1], st: [0.8, 0, 0.2, 0], split: 50, shops: 0.9, mix: { station: 0.25, parking: 0.18 }, trees: 0.2, lamp: '#ffffff', mood: 2, neon: [NE.red, NE.white], sign: 0.4, trim: 0.8, blade: 0.2, corner: 0.3, bill: 0.4 }),
  // ---- the south side ----
  park: P('Lantern Park', '#3dff9a', { h: [8, 16, 1], mix: { park: 0.85, square: 0.08, court: 0.07 }, trees: 0.9, lamp: 'lantern', pave: '#646a70', sign: 0.3, bill: 0 }),
  lakeside: P('Lakeside', '#5ad8ff', { h: [8, 18, 1], st: [0.2, 0.6, 0.2, 0], split: 30, mix: { basin: 0.45, park: 0.1, square: 0.1 }, trees: 0.8, tree: 'teal', lamp: '#ffe0b0', mood: 1, neon: [NE.cyan, NE.pink], sign: 0.4, awn: 0.5, bill: 0.05 }),
  hillside: P('Hillside Rows', '#d0b0ff', { h: [7, 14, 1], st: [0, 1, 0, 0], split: 12, shops: 0.15, mix: { park: 0.08, court: 0.05 }, trees: 1, lamp: '#ffd0a0', mood: 1, pal: ['#b89a88', '#a8a8b0', '#c0b098', '#98a8a0', '#b0a0a8', '#a89888'], neon: [NE.yellow, NE.orange], sign: 0.1, trim: 0.05, blade: 0, corner: 0, bill: 0, bench: 0.4 }),
  jade: P('Jade Gardens', '#7dff5a', { h: [10, 26, 1], st: [0, 0.6, 0.4, 0], split: 28, mix: { park: 0.3, square: 0.1 }, trees: 0.9, tree: 'teal', lamp: 'lantern', pal: ['#8ab8a0', '#a0c8b0', '#78a890', '#98c0a8', '#b0c8b8'], neon: [NE.green, NE.teal], sign: 0.35, trim: 0.45, blade: 0.25 }),
  arena: P('Arena Park', '#4ab8ff', { h: [10, 24, 1], st: [0.4, 0, 0.6, 0], split: 40, mix: { parking: 0.2, court: 0.25, square: 0.12 }, trees: 0.4, lamp: '#f0f8ff', mood: 2, neon: [NE.cyan, NE.green], sign: 0.3, trim: 0.4, bill: 0.3 }),
  datahaven: P('Datahaven', '#4a6aff', { h: [14, 30, 1], st: WARE, split: 70, shops: 0, mix: { parking: 0.1 }, trees: 0.2, lamp: '#b0c8ff', mood: 2, pal: ['#3a4458', '#344050', '#404a5e', '#38485a'], neon: [NE.blue, NE.cyan], pave: '#5a6070', sign: 0, trim: 0, bill: 0, blade: 0, wareNeon: 0.95 }),
  chrome: P('Chrome Heights', '#d0d8f0', { h: [30, 90, 1.1], st: [0.2, 0, 0.8, 0], split: 40, trees: 0.6, lamp: '#f4f8ff', mood: 2, pal: ['#b8bcc8', '#c8ccd8', '#a8acb8', '#d0d4e0'], neon: [NE.cyan, NE.white], sign: 0.3, trim: 0.5, blade: 0.2, corner: 0.7 }),
  junction: P('Junction 9', '#ffd84a', { h: [6, 12, 1], st: [0, 0.5, 0.5, 0], split: 30, mix: { station: 0.3, parking: 0.2, yard: 0.08 }, trees: 0.15, lamp: '#ffb060', mood: 1, neon: [NE.red, NE.yellow], sign: 0.8, trim: 0.6, blade: 0.3, bill: 0.6 }),
  silo: P('Silo Flats', '#e8d070', { h: [10, 20, 1], st: WARE, mix: { silos: 0.4, warehouse: 0.35, yard: 0.1 }, trees: 0.05, lamp: '#ffb060', mood: 1, neon: [NE.yellow, NE.orange], pave: '#5e5a56', sign: 0.05, trim: 0.1, bill: 0, blade: 0 }),
  works: P('The Works', '#ff8a2b', { h: [9, 21, 1], st: WARE, mix: { yard: 0.35 }, trees: 0.1, lamp: '#ffd0a0', mood: 1, neon: [NE.orange, NE.yellow, NE.cyan], pave: '#5e5c62', sign: 0.1, trim: 0.1, bill: 0.05, blade: 0 }),
};
const KEY = {
  A: 'ferry', B: 'docks', C: 'pier', D: 'ironyard', E: 'seabreeze', F: 'market', G: 'redbrick', H: 'glasshouse', I: 'lumen', J: 'railyards', K: 'velvet',
  L: 'downtown', M: 'goldline', N: 'jade', O: 'oldtown', P: 'arcadia', Q: 'midtown', R: 'arena', S: 'motor', T: 'frostline', U: 'park', V: 'works',
  W: 'canal', X: 'rustyard', Y: 'campus', Z: 'sunset', a: 'paintbox', b: 'newquarter', c: 'hillside', d: 'datahaven', e: 'chrome', f: 'junction', g: 'silo', h: 'lakeside',
};
// one letter per block (24 × 24); Prism Plaza sits in Downtown (L), the
// Drift Lot in the Works (V), the Tower Loop in Chrome Heights (e)
const DISTRICT_MAP = [
  'AAAAAABBBBBBCCCCCCDDDDDD', // 0  the harbour
  'AAAAAABBBBBBCCCCCCDDDDDD',
  'AAAAAABBBBBBCCCCCCDDDDDD',
  'EEEEFFFFFFQQQQHHHGGGJJJJ', // 3
  'EEEEFFFFFFQQQQHHHGGGJJJJ',
  'EEEEFFFFFFQQQQHHHGGGJJJJ',
  'WWWWaaaKKKbbbbHHHGGGXXXX', // 6
  'WWWWaaaKKKbbbbHHHGGGXXXX',
  'WWWWaaaKKKbbbbHHHGGGXXXX',
  'TTTTOOOKKKLLLLMMMIIIZZZZ', // 9
  'TTTTOOOKKKLLLLMMMIIIZZZZ',
  'TTTTOOOKKKLLLLMMMIIIZZZZ',
  'TTTTOOOKKKLLLLMMMIIIZZZZ',
  'YYYYOOOPPPPPPPMMMIIISSSS', // 13
  'YYYYOOOPPPPPPPMMMIIISSSS',
  'YYYYOOOPPPPPPPMMMIIISSSS',
  'UUUUcccNNNRRRRdddeeeffff', // 16
  'UUUUcccNNNRRRRdddeeeffff',
  'UUUUcccNNNRRRRdddeeeffff',
  'UUUUcccNNNRRRRdddeeeffff',
  'UUUUcccNNNggggdddVVVVVVV', // 20
  'hhhhcccNNNggggdddVVVVVVV',
  'hhhhcccNNNggggdddVVVVVVV',
  'hhhhcccNNNggggdddVVVVVVV',
];
export const districtAt = (i, j) => KEY[DISTRICT_MAP[Math.max(0, Math.min(23, j))][Math.max(0, Math.min(23, i))]];
// street trees: model variant + a colour multiplier
export const TREE_LOOK = { green: [0, null], teal: [0, [0.7, 1.1, 1.6]], blossom: [1, null], gold: [1, [1, 1.5, 0.35]], lilac: [1, [0.75, 0.85, 1.4]] };

// prop kinds: radius (m), mass (kg), drag (1/s)
export const PROPS = {
  cone: { r: 0.28, m: 6, drag: 2.2 },
  bin: { r: 0.34, m: 22, drag: 3 },
  bench: { r: 0.55, m: 45, drag: 4 },
  hydrant: { r: 0.2, m: 45, drag: 5 },
  lamp: { r: 0.18, m: 110, drag: 6 },
  signal: { r: 0.2, m: 140, drag: 6 },
  sign: { r: 0.14, m: 25, drag: 4 },
  vend: { r: 0.6, m: 180, drag: 6 },
  barrel: { r: 0.32, m: 30, drag: 3 },
};

// ---------- the street grid ----------
function makeLines(seed, names, kind) {
  const r = rng(seed);
  const n = 24;
  const gaps = [];
  for (let i = 0; i < n; i++) gaps.push(100 + Math.floor(r() * 5) * 9);
  const sum = gaps.reduce((a, b) => a + b, 0);
  const lines = [];
  let p = -HALF;
  for (let i = 0; i <= n; i++) {
    const avenue = i === 0 || i === n || i % 4 === 0;
    const ring = i === 0 || i === n;
    lines.push({
      at: Math.round(p * 10) / 10,
      w: ring ? 34 : avenue ? 30 : 20,
      avenue,
      ring,
      name: ring ? (kind === 'ns' ? (i === 0 ? 'West Ring Road' : 'East Ring Road') : i === 0 ? 'Harbour Drive' : 'South Ring Road') : names[i] + (avenue ? (kind === 'ns' ? ' Avenue' : ' Boulevard') : kind === 'ns' ? ' Street' : ' Road'),
    });
    if (i < n) p += (gaps[i] / sum) * HALF * 2;
  }
  return lines;
}

function buildTrack() {
  const X = makeLines(11, NS_NAMES, 'ns'); // north–south streets (x = const)
  const Z = makeLines(29, EW_NAMES, 'ew'); // east–west streets (z = const)
  const nx = X.length - 1;
  const nz = Z.length - 1;
  const shapes = [];
  const props = [];
  const blocks = [];
  const R = rng(2024);
  const box = (x, z, hx, hz, kind, rot = 0, extra) => {
    const s = { type: 'box', x, z, hx, hz, rot, kind, ...extra };
    shapes.push(s);
    return s;
  };
  const circle = (x, z, r, kind, extra) => shapes.push({ type: 'circle', x, z, r, kind, ...extra });
  const prop = (kind, x, z, rot = 0, extra) => props.push({ kind, x, z, rot, ...extra });

  // ---- special places (cell indices) ----
  const nearest = (L, v) => L.reduce((b, l, i) => (Math.abs(l.at - v) < Math.abs(L[b].at - v) ? i : b), 0);
  const pk = nearest(X, 0);
  const pj = nearest(Z, -120);
  const plaza = { x: X[pk].at, z: Z[pj].at, r: 24 };
  const isPlaza = (i, j) => (i === pk - 1 || i === pk) && (j === pj - 1 || j === pj);
  const lot = { i0: nx - 4, j0: nz - 4 }; // Drift Lot = 2 × 2 cells
  const isLot = (i, j) => i >= lot.i0 && i <= lot.i0 + 1 && j >= lot.j0 && j <= lot.j0 + 1;
  const tower = { i: nx - 7, j: nz - 6 };
  const arena = { i: 11, j: 17 }; // the big arena in Arena Park

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = X[i].at + X[i].w / 2;
      const x1 = X[i + 1].at - X[i + 1].w / 2;
      const z0 = Z[j].at + Z[j].w / 2;
      const z1 = Z[j + 1].at - Z[j + 1].w / 2;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const hx = (x1 - x0) / 2;
      const hz = (z1 - z0) / 2;
      const district = districtAt(i, j);
      const D = DISTRICTS[district];
      let type = 'city';
      if (isPlaza(i, j)) type = 'plaza';
      else if (isLot(i, j)) type = 'lot';
      else if (i === tower.i && j === tower.j) type = 'tower';
      else if (i === arena.i && j === arena.j) type = 'arena';
      else if (j === 0 && D.quay) type = D.quay;
      else {
        const roll = R();
        let acc = 0;
        for (const t in D.mix) {
          acc += D.mix[t];
          if (roll < acc) {
            type = t;
            break;
          }
        }
      }
      const b = { i, j, x0, x1, z0, z1, cx, cz, hx, hz, type, district, seed: Math.floor(R() * 1e6) };
      blocks.push(b);
      fillBlock(b);
    }
  }

  // ---------- what's in a block ----------
  function fillBlock(b) {
    const r = rng(b.seed);
    const { cx, cz, hx, hz, x0, x1, z0, z1, district, type } = b;
    const D = DISTRICTS[district];
    const ix = hx - SIDEWALK; // building area half sizes
    const iz = hz - SIDEWALK;
    const ix0 = x0 + SIDEWALK, ix1 = x1 - SIDEWALK, iz0 = z0 + SIDEWALK, iz1 = z1 - SIDEWALK;
    if (type === 'city' || type === 'warehouse') {
      // alleys: split the block in two (shortcuts!)
      const alley = type === 'city' && r() < D.alley ? 9 : 0;
      const along = hx > hz ? 'x' : 'z';
      const parts = [];
      if (alley) {
        const k = 0.35 + r() * 0.3;
        if (along === 'x') {
          const a = (ix * 2 - alley) * k;
          const bw = ix * 2 - alley - a;
          parts.push([cx - ix + a / 2, cz, a / 2, iz], [cx + ix - bw / 2, cz, bw / 2, iz]);
          b.alley = { x: cx - ix + a + alley / 2, z: cz, hx: alley / 2, hz: hz, dir: 'z' };
        } else {
          const a = (iz * 2 - alley) * k;
          const bw = iz * 2 - alley - a;
          parts.push([cx, cz - iz + a / 2, ix, a / 2], [cx, cz + iz - bw / 2, ix, bw / 2]);
          b.alley = { x: cx, z: cz - iz + a + alley / 2, hx: hx, hz: alley / 2, dir: 'x' };
        }
      } else parts.push([cx, cz, ix, iz]);
      // each part → a row of 1–4 touching buildings (different heights / looks)
      for (const [px, pz, phx, phz] of parts) {
        const long = phx > phz ? 'x' : 'z';
        const len = (long === 'x' ? phx : phz) * 2;
        const n = type === 'warehouse' ? 1 : Math.max(1, Math.min(D.split < 20 ? 8 : 4, Math.round(len / D.split + (r() - 0.5))));
        const cuts = [0];
        for (let k = 1; k < n; k++) cuts.push(k / n + (r() - 0.5) * (0.5 / n));
        cuts.push(1);
        for (let k = 0; k < n; k++) {
          const a = cuts[k];
          const c = cuts[k + 1];
          let bx, bz, bhx, bhz;
          if (long === 'x') {
            bx = px - phx + (a + c) * phx;
            bz = pz;
            bhx = (c - a) * phx;
            bhz = phz;
          } else {
            bx = px;
            bz = pz - phz + (a + c) * phz;
            bhx = phx;
            bhz = (c - a) * phz;
          }
          box(bx, bz, bhx, bhz, 'bldg', 0, building(district, D, type, r, bhx, bhz));
        }
      }
    } else if (type === 'plaza') {
      // open square (no buildings): the island sits on the crossing between the 4 cells
    } else if (type === 'park') {
      // trees (solid) + a pond + paths; drivable grass
      b.pond = r() < 0.4 ? { x: cx + (r() - 0.5) * hx, z: cz + (r() - 0.5) * hz, r: 9 + r() * 7 } : null;
      if (b.pond) circle(b.pond.x, b.pond.z, b.pond.r, 'pond');
      const n = Math.floor((hx * hz) / 260);
      const placed = [];
      for (let k = 0; k < n; k++) {
        const tx = cx + (r() * 2 - 1) * (hx - 8);
        const tz = cz + (r() * 2 - 1) * (hz - 8);
        if (b.pond && Math.hypot(tx - b.pond.x, tz - b.pond.z) < b.pond.r + 4) continue;
        if (Math.abs(tx - cx) < 4 || Math.abs(tz - cz) < 4) continue; // keep the cross paths clear
        if (placed.some(([px, pz]) => Math.hypot(px - tx, pz - tz) < 7)) continue;
        placed.push([tx, tz]);
        const [tv, tint] = TREE_LOOK[D.tree === 'green' ? 'blossom' : D.tree] || TREE_LOOK.blossom; // parks mix green with the district's colour
        const pv = r() < 0.55;
        circle(tx, tz, 0.45, 'tree', pv ? { variant: tv, tint, s: 0.85 + r() * 0.5 } : { variant: 0, s: 0.85 + r() * 0.5 });
      }
      // lanterns along the paths
      for (let t = -hx + 10; t < hx - 6; t += 22) prop('lamp', cx + t, cz + 2.2, Math.PI / 2, { style: 'lantern' });
      for (let t = -hz + 10; t < hz - 6; t += 22) prop('lamp', cx + 2.2, cz + t, 0, { style: 'lantern' });
    } else if (type === 'lot') {
      // the Drift Lot: everything happens across the 2 × 2 cells (added once below)
    } else if (type === 'tower') {
      circle(cx, cz, Math.min(hx, hz) - 14, 'tower');
      b.tower = Math.min(hx, hz) - 14;
    } else if (type === 'yard' || type === 'quay') {
      // container stacks in rows, with lanes between (great for sliding)
      const cl = 6.1; // half length of a 40 ft box
      const cw = 1.22;
      const lane = 13;
      if (type === 'quay') {
        // cranes on the quay: 4 legs each
        for (let x = cx - hx + 20; x < cx + hx - 20; x += 46) {
          for (const dx of [-6, 6]) for (const dz of [-8, 8]) circle(x + dx, cz + dz, 0.9, 'crane', { cx: x, cz });
        }
      } else {
        const rows = [];
        for (let z = z0 + SIDEWALK + 8; z < z1 - SIDEWALK - 6; z += cw * 2 * 2 + lane) rows.push(z);
        for (const z of rows) {
          for (let x = x0 + SIDEWALK + 10; x < x1 - SIDEWALK - 10; x += cl * 2 + 2.4 + (r() < 0.2 ? 16 : 0)) {
            if (r() < 0.15) continue;
            const stack = 1 + Math.floor(r() * 3);
            const s = box(x + cl, z + cw * 2, cl, cw * 2, 'container', 0, { stack, seed: Math.floor(r() * 1e6), h: stack * 2.6 });
            void s;
          }
        }
      }
    } else if (type === 'square') {
      // an open paved square round a glowing monument (great for donuts)
      const mr = 3 + r() * 1.5;
      circle(cx, cz, mr, 'statue', { h: 8 + r() * 7, hue: Math.floor(r() * 6), shape: Math.floor(r() * 3) });
      const px = ix - 10;
      const pz = iz - 10;
      if (px > mr + 12 && pz > mr + 12) for (const sx of [-1, 1]) for (const sz of [-1, 1]) circle(cx + sx * px, cz + sz * pz, 3.2, 'planter');
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        prop('bench', cx + Math.sin(a) * (mr + 8), cz + Math.cos(a) * (mr + 8), a);
      }
    } else if (type === 'stalls') {
      // a night market: rows of little stalls with lanes between (and a few cross gaps)
      const sw = 1.6; // half width of a stall
      const sd = 1.4; // half depth
      for (let z = iz0 + 5 + sd; z < iz1 - 5 - sd; z += sd * 2 + 8) {
        let k = 0;
        for (let x = ix0 + 4 + sw; x < ix1 - 4 - sw; x += sw * 2 + 0.5) {
          if (++k % 5 === 0) {
            x += 6; // a gap you can drive through
            continue;
          }
          if (r() < 0.1) continue;
          box(x, z, sw, sd, 'stall', 0, { seed: Math.floor(r() * 1e6), hue: Math.floor(r() * 6), h: 2.7 });
        }
      }
    } else if (type === 'court') {
      // sports courts (28 × 15 m) with fences along their long sides
      const ax = ix >= iz; // long side along x?
      const L = ax ? ix : iz;
      const S = ax ? iz : ix;
      const n = Math.max(1, Math.min(3, Math.floor((2 * S) / 20)));
      b.courts = [];
      for (let k = 0; k < n; k++) {
        const off = (k - (n - 1) / 2) * 20;
        const c = ax ? { x: cx, z: cz + off, hx: Math.min(14, L - 3), hz: 7.5, ax } : { x: cx + off, z: cz, hx: 7.5, hz: Math.min(14, L - 3), ax };
        c.hue = Math.floor(r() * 4);
        b.courts.push(c);
        const fl = (ax ? c.hx : c.hz) + 1;
        for (const sd of [-1, 1]) {
          if (ax) box(c.x, c.z + sd * (c.hz + 1.5), fl, 0.08, 'fence', 0, { h: 3.2 });
          else box(c.x + sd * (c.hx + 1.5), c.z, 0.08, fl, 'fence', 0, { h: 3.2 });
        }
        for (const e of [-1, 1]) {
          if (ax) circle(c.x + e * (c.hx + 0.9), c.z, 0.2, 'hoop', { face: -e, ax });
          else circle(c.x, c.z + e * (c.hz + 0.9), 0.2, 'hoop', { face: -e, ax });
        }
      }
    } else if (type === 'basin') {
      // a water basin with a railing; boats moored inside (drawn only)
      const bx = ix - 2.5;
      const bz = iz - 2.5;
      box(cx, cz, bx, bz, 'basin');
      b.basin = { x: cx, z: cz, hx: bx, hz: bz };
      b.boats = [];
      const nb = 3 + Math.floor(r() * 4);
      for (let k = 0; k < nb; k++) {
        const l = 3 + r() * 3; // half length
        const side = Math.floor(r() * 4);
        const t = (r() * 2 - 1) * 0.7;
        if (side < 2) b.boats.push({ x: cx + t * (bx - l), z: cz + (side ? 1 : -1) * (bz - 2.6), rot: Math.PI / 2, l, hue: Math.floor(r() * 6) });
        else b.boats.push({ x: cx + (side === 3 ? 1 : -1) * (bx - 2.6), z: cz + t * (bz - l), rot: 0, l, hue: Math.floor(r() * 6) });
      }
    } else if (type === 'site') {
      // a building site: a concrete frame going up, a tower crane, a works fence
      const fx = ix - 8;
      const fz = iz - 8;
      const floors = 5 + Math.floor(r() * 10);
      box(cx, cz, fx, fz, 'site', 0, { h: floors * 3.6, floors, seed: Math.floor(r() * 1e6) });
      const mx = cx + fx + 4;
      circle(mx, cz - fz * 0.4, 1.0, 'mast', { h: floors * 3.6 + 16, jib: r() * Math.PI * 2 });
      // the fence: low works barriers with a gate on the north side
      const gx = 9;
      for (const sd of [-1, 1]) box(cx + sd * (ix - 0.6), cz, 0.6, iz - 1.2, 'barrier', 0, { works: true });
      box(cx, cz + iz - 0.6, ix, 0.6, 'barrier', 0, { works: true });
      box(cx - (ix + gx) / 2, cz - iz + 0.6, (ix - gx) / 2, 0.6, 'barrier', 0, { works: true });
      box(cx + (ix + gx) / 2, cz - iz + 0.6, (ix - gx) / 2, 0.6, 'barrier', 0, { works: true });
      for (let k = 0; k < 4; k++) prop('cone', cx + (k - 1.5) * 4, cz - iz - 1.2);
    } else if (type === 'station') {
      // a fuel stop: a glowing canopy over pump islands + a little shop at the back
      const chx = Math.min(ix - 6, 22);
      const chz = Math.min(iz - 16, 10);
      const ccz = cz - 4;
      b.canopy = { x: cx, z: ccz, hx: chx, hz: chz };
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) circle(cx + sx * (chx - 2), ccz + sz * (chz - 2), 0.35, 'pillar');
      const ni = Math.max(1, Math.floor((chx * 2 - 6) / 9));
      for (let k = 0; k < ni; k++) box(cx + (k - (ni - 1) / 2) * 9, ccz, 0.6, Math.min(3, chz - 4), 'pump', 0, { h: 1.5 });
      circle(ix0 + 3, iz0 + 3, 0.6, 'pylon', { sign: Math.floor(r() * 32) });
      const shz = 4.5;
      box(cx, iz1 - 1 - shz, Math.min(ix * 0.6, 16), shz, 'bldg', 0, { h: 5, style: 3, shops: true, podium: null, district, seed: Math.floor(r() * 1e6), hue: Math.floor(r() * 6) });
    } else if (type === 'arena') {
      const ar = Math.min(ix, iz) - 4;
      circle(cx, cz, ar, 'arena', { h: 26 });
      b.arena = ar;
    } else if (type === 'silos') {
      // round grain silos in two rows; lanes between them
      const sr = 5 + r() * 1.5;
      const zs = 2 * iz > 4 * sr + 24 ? [iz0 + sr + 4, iz1 - sr - 4] : [cz];
      for (const z of zs)
        for (let x = ix0 + sr + 4; x <= ix1 - sr - 4; x += sr * 2 + 6.5) {
          if (r() < 0.12) continue;
          circle(x, z, sr, 'silo', { h: Math.round(22 + r() * 14), hue: Math.floor(r() * 6) });
        }
    } else if (type === 'parking') {
      // rows of parked cars (solid)
      for (let z = z0 + SIDEWALK + 6; z < z1 - SIDEWALK - 4; z += 16) {
        for (let x = x0 + SIDEWALK + 3; x < x1 - SIDEWALK - 3; x += 2.9) {
          if (r() < 0.35) continue;
          box(x, z, 1.0, 2.25, 'parked', 0, { seed: Math.floor(r() * 1e6), flip: r() < 0.5 });
        }
      }
    }
    if (type !== 'lot' && type !== 'plaza') sidewalkProps(b, r, D);
  }

  // a building's height + look, from its district's profile
  function building(district, D, type, r, bhx, bhz) {
    const big = Math.min(bhx, bhz);
    let h;
    let style;
    if (type === 'warehouse') {
      h = 9 + r() * 12;
      style = 5;
    } else {
      h = D.h[0] + Math.pow(r(), D.h[2]) * (D.h[1] - D.h[0]);
      let w = r() * D.st.reduce((a, b) => a + b, 0);
      style = 5;
      for (const [k, sw] of [[1, D.st[0]], [2, D.st[1]], [3, D.st[2]], [5, D.st[3]]]) {
        if (w < sw) {
          style = k;
          break;
        }
        w -= sw;
      }
      h = Math.min(h, 30 + big * 10); // no needles on tiny footprints
    }
    h = Math.round(h);
    const shops = style !== 5 && r() < D.shops; // ground-floor shop fronts
    // tall towers sit on a wider podium
    const podium = D.pod && style === 1 && h > 90 && big > 14 ? { h: 14 + Math.floor(r() * 3) * 4, inset: 3 + r() * Math.min(8, big * 0.25) } : null;
    return { h, style, shops, podium, district, seed: Math.floor(r() * 1e6), hue: Math.floor(r() * 6) };
  }

  // lamps, trees, bins, benches… along a block's 4 edges
  function sidewalkProps(b, r, D) {
    const { x0, x1, z0, z1, type } = b;
    const trees = D.trees;
    const lantern = D.lamp === 'lantern';
    const gap = D.lampGap;
    const [tv, tint] = TREE_LOOK[D.tree] || TREE_LOOK.green;
    // edges as (start, direction, length, outward normal)
    const edges = [
      [x0, z0, 1, 0, x1 - x0, 0, -1], // north edge, street to the north
      [x1, z0, 0, 1, z1 - z0, 1, 0], // east
      [x1, z1, -1, 0, x1 - x0, 0, 1], // south
      [x0, z1, 0, -1, z1 - z0, -1, 0], // west
    ];
    edges.forEach(([sx, sz, dx, dz, len, ox, oz], e) => {
      const inX = -ox; // inward
      const inZ = -oz;
      const at = (t, d) => [sx + dx * t + inX * d, sz + dz * t + inZ * d];
      const face = Math.atan2(ox, oz); // prop "front" faces the street
      if (b.alley && ((b.alley.dir === 'z' && dz === 0) || (b.alley.dir === 'x' && dx === 0))) {
        // (the alley mouth: leave a gap) — handled by skipping near it below
      }
      const skip = (px, pz) => b.alley && Math.abs(px - b.alley.x) < b.alley.hx + 1.5 && Math.abs(pz - b.alley.z) < b.alley.hz + 1.5;
      const off = (e % 2) * (gap / 2);
      for (let t = 9 + off; t < len - 8; t += gap) {
        const [px, pz] = at(t, 1.0);
        if (!skip(px, pz)) prop('lamp', px, pz, face, lantern ? { style: 'lantern' } : { style: 'street', tone: D.lamp });
        for (let tt = t + 18; tt < t + gap && tt < len - 8; tt += 36) {
          if (!trees || r() >= trees) continue;
          const [tx, tz] = at(tt, 1.3);
          if (!skip(tx, tz)) circle(tx, tz, 0.4, 'tree', { variant: tv, tint, s: 0.8 + r() * 0.35, street: true });
        }
      }
      if (type === 'city' || type === 'park' || type === 'square') {
        if (r() < 0.6) {
          const [px, pz] = at(len * (0.3 + r() * 0.4), 0.9);
          if (!skip(px, pz)) prop('bin', px, pz, face);
        }
        if (r() < D.bench) {
          const [px, pz] = at(len * (0.2 + r() * 0.6), 2.4);
          if (!skip(px, pz)) prop('bench', px, pz, face);
        }
        if (r() < D.vend) {
          const [px, pz] = at(len * (0.15 + r() * 0.7), SIDEWALK - 0.75);
          if (!skip(px, pz)) prop('vend', px, pz, face, { hue: Math.floor(r() * 6) });
        }
      }
      if (e === Math.floor(b.seed % 4) && r() < 0.7) {
        const [px, pz] = at(len * (0.2 + r() * 0.6), 0.7);
        if (!skip(px, pz)) prop('hydrant', px, pz, face);
      }
    });
    // corners: signals at avenue crossings, a street-name sign otherwise
    const corners = [
      [x0, z0, 1, 1, b.i, b.j],
      [x1, z0, -1, 1, b.i + 1, b.j],
      [x1, z1, -1, -1, b.i + 1, b.j + 1],
      [x0, z1, 1, -1, b.i, b.j + 1],
    ];
    for (const [cx, cz, sx, sz, li, lj] of corners) {
      const av = X[li].avenue || Z[lj].avenue;
      if (av) prop('signal', cx + sx * 1.1, cz + sz * 1.1, Math.atan2(-sx, -sz));
      else if (r() < 0.5) prop('sign', cx + sx * 1.0, cz + sz * 1.0, Math.atan2(-sx, -sz), { ns: X[li].name, ew: Z[lj].name });
    }
  }

  // ---- Prism Plaza: island + fountain + planters ----
  circle(plaza.x, plaza.z, plaza.r, 'island');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) circle(plaza.x + sx * 58, plaza.z + sz * 50, 4.5, 'planter');

  // ---- the Drift Lot ----
  const L0 = blocks.find((b) => b.i === lot.i0 && b.j === lot.j0);
  const L1 = blocks.find((b) => b.i === lot.i0 + 1 && b.j === lot.j0 + 1);
  const lotC = { x: (L0.x0 + L1.x1) / 2, z: (L0.z0 + L1.z1) / 2, hx: (L1.x1 - L0.x0) / 2, hz: (L1.z1 - L0.z0) / 2 };
  box(lotC.x - lotC.hx * 0.45, lotC.z + lotC.hz * 0.4, 14, 2.5, 'barrier', Math.PI / 4);
  box(lotC.x + lotC.hx * 0.45, lotC.z - lotC.hz * 0.4, 14, 2.5, 'barrier', -Math.PI / 4);
  for (let x = lotC.x - lotC.hx * 0.7; x <= lotC.x + lotC.hx * 0.7; x += 16) prop('cone', x, lotC.z);
  for (const [cx, cz, rr, n] of [[lotC.x - lotC.hx * 0.45, lotC.z - lotC.hz * 0.45, 12, 14], [lotC.x + lotC.hx * 0.45, lotC.z + lotC.hz * 0.45, 12, 14], [lotC.x, lotC.z, 5, 8]]) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      prop('cone', cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
    }
  }
  // light towers round the lot
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]) prop('lamp', lotC.x + sx * (lotC.hx - 3), lotC.z + sz * (lotC.hz - 3), Math.atan2(-sx, -sz), { style: 'flood' });

  // ---- the Chicane: barriers zig-zag across a Midtown street ----
  const cz = Z[18].at;
  const chicane = { z: cz, x0: X[2].at + 30, x1: X[3].at - 30 };
  for (let x = chicane.x0, k = 0; x < chicane.x1; x += 14, k++) box(x, cz + (k % 2 ? 1 : -1) * (Z[18].w / 2 - 4.5), 0.5, 4.5, 'barrier');

  // ---- road works: cones + a barrier on a few streets ----
  const works = rng(77);
  for (let k = 0; k < 10; k++) {
    const ns = works() < 0.5;
    const L = ns ? X : Z;
    const li = 2 + Math.floor(works() * (L.length - 4));
    if (L[li].avenue) continue;
    const other = ns ? Z : X;
    const oi = 1 + Math.floor(works() * (other.length - 3));
    const t0 = other[oi].at + other[oi].w / 2 + 20;
    const side = works() < 0.5 ? -1 : 1;
    const lane = L[li].at + side * (L[li].w / 4);
    for (let t = 0; t < 40; t += 5) {
      const [px, pz] = ns ? [lane - side * 2.5, t0 + t] : [t0 + t, lane - side * 2.5];
      prop('cone', px, pz);
    }
    const [bx, bz] = ns ? [lane, t0 + 20] : [t0 + 20, lane];
    box(bx, bz, ns ? 1.6 : 14, ns ? 14 : 1.6, 'barrier', 0, { works: true });
  }

  // ---- boundary: east / west / south walls ----
  const W = 3;
  const span = WALL + 2 * W;
  box(WALL + W, 0, W, span, 'wall'); // east
  box(-WALL - W, 0, W, span, 'wall'); // west
  box(0, WALL + W, span, W, 'wall'); // south
  // north: the sea wall, a chain of short segments following quayZ
  const seg = 16;
  for (let x0 = -WALL - 8; x0 < WALL + 8; x0 += seg) {
    const x1 = x0 + seg;
    const z0 = quayZ(x0);
    const z1 = quayZ(x1);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const rot = -Math.atan2(z1 - z0, x1 - x0);
    const nx = (z1 - z0) / len;
    const nz = -(x1 - x0) / len;
    box((x0 + x1) / 2 + nx * W, (z0 + z1) / 2 + nz * W, len / 2 + 0.6, W, 'sea', rot);
  }
  // bollards + lamps along the quay promenade
  for (let x = -WALL + 20; x < WALL - 20; x += 40) {
    let i = 0;
    while (i < nx - 1 && X[i + 1].at < x) i++;
    prop('lamp', x, quayZ(x) + 1.5, 0, { style: 'street', tone: DISTRICTS[districtAt(i, 0)].lamp }); // arm reaches over the road (+z)
  }

  // keep props off solid shapes (trees, containers…) — drop any that overlap
  const T = makeTrack(shapes, [], {});
  const clear = props.filter((p) => !blocked(T, p.x, p.z, PROPS[p.kind].r + 0.05));

  const spawn = { x: X[pk].at, z: Z[pj + 2].at, h: Math.PI };
  return makeTrack(shapes, clear, {
    spawn,
    name: 'Neon Bay',
    X,
    Z,
    blocks,
    plaza,
    lotC,
    chicane,
    tower,
  });
}

// broadphase: a grid of CELL-sized squares → which shapes touch each
export function makeTrack(shapes, props = [], info = {}) {
  const grid = new Map();
  const key = (i, j) => i * 100003 + j;
  shapes.forEach((s, idx) => {
    if (s.type === 'box' && !s.corners) {
      s.ux = Math.cos(s.rot || 0);
      s.uz = -Math.sin(s.rot || 0);
      s.vx = Math.sin(s.rot || 0);
      s.vz = Math.cos(s.rot || 0);
      s.corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]) => [s.x + s.ux * s.hx * a + s.vx * s.hz * b, s.z + s.uz * s.hx * a + s.vz * s.hz * b]);
      s.br = Math.hypot(s.hx, s.hz);
    }
    if (s.type === 'circle') s.br = s.r;
    let x0, x1, z0, z1;
    if (s.type === 'box') {
      const ex = Math.abs(s.ux) * s.hx + Math.abs(s.vx) * s.hz;
      const ez = Math.abs(s.uz) * s.hx + Math.abs(s.vz) * s.hz;
      x0 = s.x - ex;
      x1 = s.x + ex;
      z0 = s.z - ez;
      z1 = s.z + ez;
    } else {
      x0 = s.x - s.r;
      x1 = s.x + s.r;
      z0 = s.z - s.r;
      z1 = s.z + s.r;
    }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(idx);
      }
  });
  const seen = new Uint32Array(shapes.length);
  let stamp = 0;
  const out = [];
  // every shape whose cell overlaps the square (x ± r, z ± r)
  function near(x, z, r) {
    stamp++;
    out.length = 0;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const list = grid.get(key(i, j));
        if (!list) continue;
        for (const idx of list) {
          if (seen[idx] === stamp) continue;
          seen[idx] = stamp;
          out.push(shapes[idx]);
        }
      }
    return out;
  }
  return { shapes, props, cones: props, near, ...info };
}

// is the point (x, z) inside any solid shape (grown by `pad` m)?
export function blocked(track, x, z, pad = 0) {
  for (const s of track.near(x, z, pad + 1)) {
    if (s.type === 'circle') {
      if (Math.hypot(x - s.x, z - s.z) < s.r + pad) return true;
    } else {
      const dx = x - s.x;
      const dz = z - s.z;
      if (Math.abs(dx * s.ux + dz * s.uz) < s.hx + pad && Math.abs(dx * s.vx + dz * s.vz) < s.hz + pad) return true;
    }
  }
  return false;
}

// inside the drivable world (between the walls and the quay)?
export function inBounds(x, z, pad = 0) {
  return Math.abs(x) < WALL - pad && z < WALL - pad && z > quayZ(x) + pad;
}

// which line (index) of L is the street at v on, if any
function lineAt(L, v, pad = 0) {
  let lo = 0;
  let hi = L.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (L[m].at <= v) lo = m;
    else hi = m;
  }
  for (const i of [lo, hi]) if (Math.abs(v - L[i].at) <= L[i].w / 2 + pad) return i;
  return -1;
}
// the block (cell) a point is in, or null when on a street
export function blockAt(track, x, z) {
  const { X, Z } = track;
  if (!X) return null;
  let i = -1;
  for (let k = 0; k < X.length - 1; k++) if (x >= X[k].at && x < X[k + 1].at) i = k;
  let j = -1;
  for (let k = 0; k < Z.length - 1; k++) if (z >= Z[k].at && z < Z[k + 1].at) j = k;
  if (i < 0 || j < 0) return null;
  const b = track.blocks[i * (Z.length - 1) + j];
  if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) return null;
  return b;
}
// ground height under (x, z) for the car view (sidewalks are raised a little)
export const KERB = 0.14;
// block types where only the sidewalk ring is raised (the inside is at road level)
export const RING = new Set(['lot', 'yard', 'quay', 'parking', 'tower', 'stalls', 'court', 'site', 'station', 'arena', 'silos']);
export function heightAt(track, x, z) {
  if (track.heightFn) return track.heightFn(x, z); // (another map, e.g. the mountain: its own road height)
  const b = blockAt(track, x, z);
  if (!b) return 0;
  if (RING.has(b.type)) {
    // only the sidewalk ring is raised
    const d = Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z);
    return d < SIDEWALK && b.type !== 'lot' ? KERB : 0;
  }
  return b.type === 'plaza' || b.type === 'square' ? 0.06 : KERB;
}

const PLACE_NAMES = { plaza: 'Prism Plaza', lot: 'The Drift Lot', park: 'Park', tower: 'Tower Loop', yard: 'Container Yard', quay: 'The Quay', parking: 'Car Park', stalls: 'Night Stalls', court: 'Sports Courts', basin: 'The Basin', site: 'Building Site', station: 'Fuel Stop', arena: 'The Arena', silos: 'Grain Silos' };
// where am I? → { district, street } for the HUD
export function whereIs(track, x, z) {
  if (track.whereFn) return track.whereFn(x, z);
  const { X, Z } = track;
  const i = lineAt(X, x, 2);
  const j = lineAt(Z, z, 2);
  let street = '';
  if (i >= 0 && j >= 0) street = `${X[i].name} & ${Z[j].name}`;
  else if (i >= 0) street = X[i].name;
  else if (j >= 0) street = Z[j].name;
  // district of the nearest block
  let bi = 0;
  for (let k = 0; k < X.length - 1; k++) if (x >= X[k].at) bi = k;
  let bj = 0;
  for (let k = 0; k < Z.length - 1; k++) if (z >= Z[k].at) bj = k;
  const b = track.blocks[bi * (Z.length - 1) + bj];
  const district = b ? b.district : 'downtown';
  const inside = b && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
  if (!street && b && inside) street = b.type === 'square' ? DISTRICTS[b.district].name + ' Square' : PLACE_NAMES[b.type] || '';
  if (!street && z < Z[0].at) street = 'The Quay';
  return { district, street };
}

// a safe place on a street near (x, z), facing along the street (for "R = reset")
export function safeSpot(track, x, z, h = 0, r = 3.5) {
  if (track.spotFn) return track.spotFn(x, z, h, r);
  const { X, Z } = track;
  if (!X) return { ...track.spawn };
  const tries = [];
  const clampT = (v) => Math.max(-HALF, Math.min(HALF, v));
  for (const L of X) tries.push({ x: L.at, z: clampT(z), ns: true });
  for (const L of Z) tries.push({ x: clampT(x), z: L.at, ns: false });
  tries.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  for (const t of tries.slice(0, 8)) {
    for (let k = 0; k < 40; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6;
      const px = t.ns ? t.x : clampT(t.x + off);
      const pz = t.ns ? clampT(t.z + off) : t.z;
      if (!inBounds(px, pz, 4)) continue;
      if (!blocked(track, px, pz, r)) {
        const opts = t.ns ? [0, Math.PI] : [Math.PI / 2, -Math.PI / 2];
        const d = (a) => Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h)));
        return { x: px, z: pz, h: d(opts[0]) < d(opts[1]) ? opts[0] : opts[1] };
      }
    }
  }
  return { ...track.spawn };
}

export const TRACK = buildTrack();
