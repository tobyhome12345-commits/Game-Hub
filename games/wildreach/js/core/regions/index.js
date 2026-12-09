// =============================================================
//  REGIONS — every place you can travel to (Esc → Travel)
// =============================================================
//  This list drives the Travel menu, the title screen and the loading
//  screen. `features` says which systems a region has (main.js only
//  loads those), `sky` is its sky / light / water palette (sky.js).
//
//  HOW TO ADD A REGION
//   1. Make a folder js/core/regions/<id>/ with
//        land.js   world size + heightAt, colorAt, forestDensity, pathMask
//        flora.js  what grows where: tree, grassBand, cell
//        world.js  spawn, waystone, places, camps, villages, herds…
//      (copy frostpeak/ to start)
//   2. List its land in core/terrain.js (LANDS), its flora in core/plants.js
//      (FLORAS) and its world in core/world.js (WORLDS).
//   3. Add an entry below (locked: false to open it up).
//   4. Test it in Node: setRegion('<id>') before createWorld() (see tools/frosttest.mjs),
//      and in the browser with ?test=1&region=<id>.
//  No DOM here.
// =============================================================

export const REGIONS = [
  {
    id: 'hearthmeadow',
    num: 0,
    name: 'Hearthmeadow',
    icon: '🌿',
    tag: 'Where it all began',
    blurb: 'A green meadow with ruins, a fox den and five Sky Shards guarded by the gloom.',
    chapter: 'Chapter 1 · <b>Hearthmeadow</b>',
    title: 'A huge island, and you\'ve only just arrived. Climb anything. Glide anywhere. Find the five <b>Sky Shards</b> hidden around the meadow.',
    loadText: 'Shaping the land…',
    locked: false,
    features: { gloom: true, fox: true, wildlife: true, life: true, camp: true, shards: true, snow: 0 },
    sky: null, // (the default palette in sky.js)
  },
  {
    id: 'frostpeak',
    num: 1,
    name: 'Frostpeak',
    icon: '🏔️',
    tag: 'Test area · snow animals',
    blurb: 'Huge snowy mountains, glaciers and frozen lakes. 13\u00a0km across, with a 1,150\u00a0m summit to climb. Reindeer, mountain goats, snow-white ptarmigan and a shy arctic fox live here.',
    chapter: 'Region 1 · <b>Frostpeak</b> · test area',
    title: 'Huge snowy mountains, glaciers and frozen lakes, far bigger than Hearthmeadow. Explore, climb the <b>Frostpeak</b> and glide down. Reindeer herds roam the valleys, goats hide on the cliffs, ptarmigan peck about in the snow, and a shy arctic fox lives by Arrival Vale…',
    hello: 'Brrr! Reindeer, goats and ptarmigan live up here: sneak (C) to get close. Esc → Travel to go home.',
    loadText: 'Freezing the peaks…',
    locked: false,
    // fox: 'arctic' = your fox comes along in its white winter coat (or a wild arctic fox lives by Arrival Vale)
    features: { gloom: false, fox: 'arctic', wildlife: true, life: false, camp: false, shards: false, snow: 1 },
    sky: {
      zenith: '#6f9fd0',
      horizon: '#d9e6f0',
      ground: '#a9b8c4',
      sun: '#fff4e6',
      sunDir: [0.5, 0.42, 0.5],
      deep: '#173f52',
      hemiSky: '#cfe0ff',
      hemiGround: '#c4d0dc', // snow bounces light back up
      fog: 1.15, // ×fog density (crisp cold air, a little hazier)
      exposure: 0.84,
    },
  },
  {
    id: 'emberwaste',
    num: 2,
    name: 'Emberwaste',
    icon: '🌋',
    tag: 'Coming soon',
    blurb: 'Red dunes, smoking craters and rivers of cooling lava.',
    locked: true,
  },
  {
    id: 'mirefen',
    num: 3,
    name: 'Mirefen',
    icon: '🍄',
    tag: 'Coming soon',
    blurb: 'A misty swamp of giant mushrooms and glowing water.',
    locked: true,
  },
  {
    id: 'stormcrest',
    num: 4,
    name: 'Stormcrest Isles',
    icon: '⛈️',
    tag: 'Coming soon',
    blurb: 'Islands floating in the clouds, wrapped in lightning.',
    locked: true,
  },
];

export const regionById = (id) => REGIONS.find((r) => r.id === id && !r.locked) || REGIONS[0];
