// =============================================================
//  BODY SHOP — body kits + decals (no DOM)
// =============================================================
//  Looks only: nothing here touches the physics (a GT wing doesn't
//  add downforce), so every car drives exactly the same with any look.
//  Everything is free and unlocked from the start (owner request).
//  A look (saved per car in the `looks` store):
//    { kit: { wing, front, skirt, arch, hood, roof, exhaust },
//      livery, color, color2, number, text, stickers }
//  KIT    = the bolt-on part slots and their choices (render/kit.js
//           fits each part to the car's real shape)
//  LIVERIES = the decal patterns (render/decals.js paints them)
//  cleanLook() turns any saved / typed look into a safe one.
// =============================================================

export const KIT = [
  { id: 'wing', name: 'Spoiler', opts: [['stock', 'Stock'], ['duck', 'Ducktail'], ['gt', 'GT wing'], ['swan', 'Swan neck'], ['mega', 'Mega wing']] },
  { id: 'front', name: 'Front', opts: [['stock', 'Stock'], ['lip', 'Lip'], ['splitter', 'Splitter'], ['canards', 'Canards']] },
  { id: 'skirt', name: 'Side skirts', opts: [['stock', 'Stock'], ['skirts', 'Skirts'], ['blades', 'Aero blades']] },
  { id: 'arch', name: 'Arches', opts: [['stock', 'Stock'], ['flares', 'Bolt-on flares'], ['wide', 'Widebody']] },
  { id: 'hood', name: 'Bonnet', opts: [['stock', 'Stock'], ['scoop', 'Scoop'], ['vents', 'Vents'], ['carbon', 'Carbon']] },
  { id: 'roof', name: 'Roof', opts: [['stock', 'Stock'], ['scoop', 'Roof scoop'], ['fin', 'Shark fin'], ['bar', 'Light bar'], ['rack', 'Roof rack']] },
  { id: 'exhaust', name: 'Exhaust', opts: [['stock', 'Stock'], ['cannon', 'Cannon'], ['quad', 'Quad'], ['side', 'Side pipes']] },
];
export const KIT_BY_ID = Object.fromEntries(KIT.map((k) => [k.id, k]));

export const LIVERIES = [
  ['none', 'None'],
  ['stripes', 'Racing stripes'],
  ['side', 'Side stripe'],
  ['flames', 'Flames'],
  ['bolt', 'Lightning'],
  ['checker', 'Checkered'],
  ['tiger', 'Tiger'],
  ['camo', 'Camo'],
  ['splat', 'Paint splat'],
  ['stars', 'Stars'],
  ['circuit', 'Neon circuit'],
  ['retro', 'Retro bands'],
  ['split', 'Two-tone'],
  ['sakura', 'Petals'],
];
export const LIVERY_IDS = new Set(LIVERIES.map((l) => l[0]));

// decal colours (the second colour = outlines / two-colour patterns)
export const DECAL_COLORS = [
  { id: 'white', name: 'White', hex: '#f4f6fb' },
  { id: 'black', name: 'Black', hex: '#101116' },
  { id: 'red', name: 'Red', hex: '#e8202e' },
  { id: 'orange', name: 'Orange', hex: '#ff7a1a' },
  { id: 'yellow', name: 'Yellow', hex: '#ffd21f' },
  { id: 'lime', name: 'Lime', hex: '#8cf02a' },
  { id: 'cyan', name: 'Cyan', hex: '#22e5ff' },
  { id: 'blue', name: 'Blue', hex: '#2a5cff' },
  { id: 'pink', name: 'Pink', hex: '#ff3d9a' },
  { id: 'violet', name: 'Violet', hex: '#9b4dff' },
  { id: 'gold', name: 'Gold', hex: '#d9a63a' },
  { id: 'silver', name: 'Silver', hex: '#a9b0bd' },
];
const HEXES = new Set(DECAL_COLORS.map((c) => c.hex));

// made-up sponsors for the sticker pack
export const SPONSORS = ['NITRO NOODLE', 'VOLTA', 'SKIDCO', 'BAY FM', 'GLOW COLA', 'TURBO TOAST', 'KOI TYRES', 'NEON OIL'];

export const STOCK_KIT = Object.fromEntries(KIT.map((k) => [k.id, 'stock']));
export const STOCK_LOOK = { kit: STOCK_KIT, livery: 'none', color: '#f4f6fb', color2: '#101116', number: '', text: '', stickers: false };

// quick looks (kit + decals); the paint stays yours
export const LOOK_PRESETS = {
  stock: { name: 'Stock', look: STOCK_LOOK },
  street: { name: 'Street', look: { kit: { ...STOCK_KIT, front: 'lip', skirt: 'skirts', wing: 'duck', exhaust: 'cannon' }, livery: 'side', color: '#f4f6fb', color2: '#101116', number: '', text: '', stickers: false } },
  attack: { name: 'Time attack', look: { kit: { ...STOCK_KIT, front: 'canards', skirt: 'blades', arch: 'flares', hood: 'vents', roof: 'fin', wing: 'gt', exhaust: 'quad' }, livery: 'stripes', color: '#ffd21f', color2: '#101116', number: '7', text: '', stickers: true } },
  drift: { name: 'Drift missile', look: { kit: { ...STOCK_KIT, front: 'splitter', skirt: 'skirts', arch: 'wide', hood: 'carbon', roof: 'bar', wing: 'swan', exhaust: 'side' }, livery: 'tiger', color: '#ff3d9a', color2: '#101116', number: '86', text: 'SIDEWAYS', stickers: true } },
  show: { name: 'Show car', look: { kit: { ...STOCK_KIT, front: 'lip', arch: 'wide', hood: 'scoop', roof: 'scoop', wing: 'mega', exhaust: 'quad' }, livery: 'flames', color: '#ff7a1a', color2: '#ffd21f', number: '', text: '', stickers: false } },
};

const pick = (list, v, d) => (list.includes(v) ? v : d);
// any look (from the save, a preset or the UI) → a safe, complete one
export function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const kit = {};
  for (const k of KIT) kit[k.id] = pick(k.opts.map((o) => o[0]), l.kit?.[k.id], 'stock');
  const num = String(l.number ?? '').replace(/\D/g, '').slice(0, 2);
  const text = String(l.text ?? '').toUpperCase().replace(/[^A-Z0-9 !?.\-#&*]/g, '').slice(0, 12);
  return {
    kit,
    livery: LIVERY_IDS.has(l.livery) ? l.livery : 'none',
    color: HEXES.has(l.color) ? l.color : STOCK_LOOK.color,
    color2: HEXES.has(l.color2) ? l.color2 : STOCK_LOOK.color2,
    number: num,
    text: text.trim() ? text : '',
    stickers: !!l.stickers,
  };
}
export const isStockLook = (l) => {
  const c = cleanLook(l);
  return KIT.every((k) => c.kit[k.id] === 'stock') && c.livery === 'none' && !c.number && !c.text && !c.stickers;
};
// a key that changes whenever anything visible changes (rebuild only when needed)
export const kitKey = (l) => KIT.map((k) => l.kit[k.id]).join('|');
export const decalKey = (l) => [l.livery, l.color, l.color2, l.number, l.text, l.stickers ? 1 : 0].join('|');

// 🎲: a random look (rnd = a 0..1 function)
export function randomLook(rnd = Math.random) {
  const one = (a) => a[Math.floor(rnd() * a.length)];
  const kit = {};
  for (const k of KIT) kit[k.id] = rnd() < 0.3 ? 'stock' : one(k.opts)[0];
  const c1 = one(DECAL_COLORS).hex;
  let c2 = one(DECAL_COLORS).hex;
  if (c2 === c1) c2 = c1 === '#101116' ? '#f4f6fb' : '#101116';
  return cleanLook({
    kit,
    livery: one(LIVERIES.slice(1))[0],
    color: c1,
    color2: c2,
    number: rnd() < 0.5 ? String(Math.floor(rnd() * 99) + 1) : '',
    text: '',
    stickers: rnd() < 0.5,
  });
}
