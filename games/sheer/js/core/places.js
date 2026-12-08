// =============================================================
//  PLACES — the hand-made bits of the Sheer (Chapter 1)
// =============================================================
//  Everything else on the wall is made by code (wall.js), but the
//  villages, decks, ladders, houses, people, Post Lines and carvings
//  are placed by hand here.
//
//  Units are metres. x = east (+) / west (-), y = altitude (up = +).
//  Hookhollow's Post Row deck is altitude 0.
//  A deck's y is its walkable top. A person's y is where their feet are.
//
//  DOM-free (Node tests read it too).
// =============================================================

// ---------- the five places ----------
export const PLACES = [
  { id: 'hookhollow', name: 'Hookhollow', x: 0, y: 2, r: 34, blurb: 'Home. The Ledgepost office.' },
  { id: 'swallowcrest', name: 'Swallowcrest', x: 26, y: 132, r: 26, blurb: 'Nest-keepers and ten thousand swallows.' },
  { id: 'mossmouth', name: 'Mossmouth', x: -44, y: -116, r: 26, blurb: 'A damp cave village of mushroom farmers.' },
  { id: 'lampwick', name: 'Lampwick Perch', x: 182, y: 44, r: 20, blurb: 'A lighthouse on a wall. Its light is out.' },
  { id: 'kitemarket', name: 'Kite Market', x: -224, y: 12, r: 28, blurb: 'Stalls, snacks and a sky full of kites.' },
];

// ---------- zones: steer the made-by-code rock ----------
//  Applied in this order (later ones win where they overlap).
//   safe  = good climbing rock, no loose or wet rock (villages)
//   route = fewer smooth slabs (the first trips between villages)
//   slab  = one big smooth slab (can't climb it)
//   wet   = mossy, wet rock (waterfalls)
//   shed  = loose rock + rockfalls ("the Shedding")
//   wind  = gusts
//  f = feather: how many metres the zone fades in over.
export const ZONES = [
  // routes first so villages can override them
  { kind: 'route', x0: -6, x1: 50, y0: 18, y1: 124, f: 6 }, // up to Swallowcrest
  { kind: 'route', x0: -62, x1: 2, y0: -104, y1: -12, f: 6 }, // down to Mossmouth
  { kind: 'route', x0: 18, x1: 172, y0: -8, y1: 56, f: 6 }, // east to Lampwick
  { kind: 'route', x0: -72, x1: -32, y0: -8, y1: 28, f: 5 }, // west to the Glass Mile

  { kind: 'wet', x0: -76, x1: -54, y0: -152, y1: -30, f: 5 },
  { kind: 'wet', x0: -60, x1: -20, y0: -150, y1: -100, f: 6 },
  { kind: 'shed', x0: -14, x1: 62, y0: 148, y1: 270, f: 8 },
  { kind: 'wind', x0: -262, x1: -186, y0: -24, y1: 64, f: 10 },

  { kind: 'safe', x0: -42, x1: 50, y0: -16, y1: 28, f: 5 }, // Hookhollow
  { kind: 'slab', x0: -30, x1: -20, y0: -14, y1: 24, f: 0.6 }, // Fen's slab (rope-swing practice)
  { kind: 'safe', x0: 2, x1: 50, y0: 118, y1: 148, f: 5 }, // Swallowcrest
  { kind: 'safe', x0: -72, x1: -16, y0: -136, y1: -100, f: 5 }, // Mossmouth
  { kind: 'safe', x0: 166, x1: 200, y0: 30, y1: 66, f: 5 }, // Lampwick Perch
  { kind: 'slab', x0: -196, x1: -64, y0: -72, y1: 92, f: 1.2 }, // the Glass Mile
  { kind: 'safe', x0: -254, x1: -197, y0: -8, y1: 36, f: 4 }, // Kite Market
];

// ---------- decks (walkable shelves) ----------
//  kind: wood (village decks), stone, iron, rock (natural ledge)
export const DECKS = [
  // Hookhollow
  { id: 'postrow', x0: -16, x1: 19, y: 0, kind: 'wood', name: 'Post Row' },
  { id: 'tallyshelf', x0: -4, x1: 14, y: 10, kind: 'wood', name: "Tally's Shelf" },
  { id: 'nook', x0: -18.5, x1: -5, y: -9, kind: 'wood', name: 'Hammock Nook' },
  { id: 'nibnook', x0: 19, x1: 26, y: 17, kind: 'rock' },
  { id: 'fenledge', x0: -39, x1: -30.6, y: 8, kind: 'rock' },
  { id: 'crestation', x0: 40, x1: 47.5, y: 12, kind: 'wood', name: 'Swallowcrest Line' },
  { id: 'milestation', x0: -69, x1: -58, y: 10, kind: 'wood', name: 'Glass Mile Station' },
  // Swallowcrest
  { id: 'gallery', x0: 6, x1: 46.5, y: 130, kind: 'wood', name: 'Nest Gallery' },
  { id: 'perch', x0: 16, x1: 30, y: 139, kind: 'rock' },
  // Mossmouth
  { id: 'cavefloor', x0: -57, x1: -27, y: -121, kind: 'stone', name: 'Cave Floor' },
  { id: 'mushshelf', x0: -50, x1: -36, y: -112, kind: 'rock' },
  // Lampwick Perch
  { id: 'lampplat', x0: 169.5, x1: 194, y: 40, kind: 'stone' },
  { id: 'lampgallery', x0: 177, x1: 188, y: 50.5, kind: 'iron' },
  // Glass Mile west end + Kite Market
  { id: 'milewest', x0: -201, x1: -192, y: 10, kind: 'wood' },
  { id: 'market', x0: -247, x1: -199, y: 8, kind: 'wood', name: 'Market Deck' },
  { id: 'kiteloft', x0: -238, x1: -213.5, y: 18, kind: 'wood' },
];

// ---------- ladders (climb with no grip used) ----------
export const LADDERS = [
  { x: -7, y0: -9, y1: 0 },
  { x: 12.5, y0: 0, y1: 10 },
  { x: 17, y0: 130, y1: 139 },
  { x: -38, y0: -121, y1: -112 },
  { x: 186.5, y0: 40, y1: 50.5 },
  { x: -216, y0: 8, y1: 18 },
];

// ---------- houses ----------
//  x = centre, y = floor (deck top), w/h = size in metres.
//  style picks the drawing; door = door offset from centre.
export const HOUSES = [
  { id: 'postoffice', x: -9.5, y: 0, w: 7.6, h: 4.6, style: 'post', door: 1.6, roof: '#c0463a', wall: '#e9d2a8', sign: 'LEDGEPOST' },
  { id: 'bakery', x: 7.5, y: 0, w: 5, h: 3.6, style: 'bakery', door: -1, roof: '#7f5a3c', wall: '#f0c99a', sign: 'BRIN' },
  { id: 'home', x: -12.5, y: -9, w: 4.4, h: 3.2, style: 'home', door: 0.9, roof: '#3d7f86', wall: '#e8d8b8' },
  { id: 'outfitters', x: 5.5, y: 10, w: 6.2, h: 3.9, style: 'shop', door: 1.4, roof: '#4f6b3a', wall: '#dcc39a', sign: "TALLY'S" },
  { id: 'nibhut', x: 23.6, y: 17, w: 3.2, h: 2.8, style: 'hut', door: -0.5, roof: '#d98a2b', wall: '#efd9b0' },
  { id: 'fenshack', x: -35.2, y: 8, w: 3.8, h: 3, style: 'shack', door: 0.6, roof: '#6c6a7a', wall: '#c9b79a' },
  { id: 'amaroost', x: 35, y: 130, w: 5.2, h: 3.8, style: 'roost', door: -1, roof: '#caa44f', wall: '#ead7ad' },
  { id: 'pellhut', x: 10.5, y: 130, w: 3.4, h: 2.9, style: 'hut', door: 0.4, roof: '#8e5fa8', wall: '#efdcbc' },
  { id: 'grummhut', x: -31.5, y: -121, w: 4.6, h: 3.4, style: 'mushroom', door: -0.6, roof: '#b2483a', wall: '#e3d2b4' },
  { id: 'twinshut', x: -52.5, y: -121, w: 4.2, h: 3.1, style: 'cave', door: 0.8, roof: '#5d7a4c', wall: '#cdbb98' },
  { id: 'solcottage', x: 174.2, y: 40, w: 4.2, h: 3.2, style: 'cottage', door: 0.8, roof: '#3b5d8a', wall: '#e6d6b6' },
  { id: 'kiteshop', x: -226, y: 18, w: 6.2, h: 3.9, style: 'kiteshop', door: 1.6, roof: '#d2504e', wall: '#f3dfb8', sign: 'MIRA KITES' },
  { id: 'bramstall', x: -236.5, y: 8, w: 4.6, h: 3, style: 'stall', door: 0, roof: '#e2a23b', wall: '#e9d3a6', sign: 'ODDS & ENDS' },
  { id: 'snackstall', x: -209.5, y: 8, w: 4.2, h: 2.9, style: 'stall', door: 0, roof: '#46a37a', wall: '#ecdcb8', sign: 'SNACKS' },
];

// ---------- the lamp at Lampwick Perch (drawn specially) ----------
export const LAMP = { x: 182.5, y: 50.5, top: 58.5 };

// ---------- caves (dark recesses drawn on the wall) ----------
export const CAVES = [{ x: -42, y: -112, rx: 18, ry: 10.5 }];

// ---------- waterfalls ----------
export const WATERFALLS = [{ x: -64.5, y0: -156, y1: -32, w: 2.2 }];

// ---------- people ----------
//  look: colours + hat/extra, used by render/npc.js
export const NPCS = [
  { id: 'odette', name: 'Odette', role: 'Postmistress', place: 'hookhollow', x: -5.4, y: 0,
    look: { body: '#b45c4a', skin: '#f2cfae', hat: 'bun', hair: '#e8e4f0', extra: 'glasses' } },
  { id: 'brin', name: 'Brin', role: 'Baker', place: 'hookhollow', x: 10.6, y: 0,
    look: { body: '#f1ede2', skin: '#e7b48e', hat: 'chef', hair: '#6b4a2f', extra: 'apron' } },
  { id: 'tally', name: 'Tally', role: 'Outfitter', place: 'hookhollow', x: 9.4, y: 10,
    look: { body: '#4f6b3a', skin: '#d9a57c', hat: 'cap', hair: '#2e2a26', extra: 'rope' } },
  { id: 'nib', name: 'Nib', role: 'Kid', place: 'hookhollow', x: 21.2, y: 17, small: true,
    look: { body: '#e0703a', skin: '#f6d2b0', hat: 'propeller', hair: '#9c5b2e' } },
  { id: 'fen', name: 'Old Fen', role: 'Hermit', place: 'hookhollow', x: -32.4, y: 8,
    look: { body: '#6c6a7a', skin: '#e6c4a6', hat: 'hood', hood: '#5f5c70', hair: '#d8d8d8', extra: 'beard' } },
  { id: 'ama', name: 'Keeper Ama', role: 'Nest-keeper', place: 'swallowcrest', x: 30.4, y: 130,
    look: { body: '#caa44f', skin: '#c98b62', hat: 'feather', hair: '#2b2320' } },
  { id: 'pell', name: 'Pell', role: 'Kid', place: 'swallowcrest', x: 13.6, y: 130, small: true,
    look: { body: '#8e5fa8', skin: '#e9c09a', hat: 'goggles', hair: '#3a2a1f' } },
  { id: 'grumm', name: 'Grumm', role: 'Mushroom farmer', place: 'mossmouth', x: -35.6, y: -121,
    look: { body: '#5d7a4c', skin: '#d8b392', hat: 'mushroom', hair: '#7d7468', extra: 'beard' } },
  { id: 'wick', name: 'Wick & Wisp', role: 'Twins', place: 'mossmouth', x: -48.6, y: -121, small: true, twin: true,
    look: { body: '#3f8f8a', skin: '#efcfb0', hat: 'beanie', hair: '#c46b3a' } },
  { id: 'sol', name: 'Sol', role: 'Lamplighter', place: 'lampwick', x: 178.4, y: 40,
    look: { body: '#3b5d8a', skin: '#e0b088', hat: 'lampcap', hair: '#f0e6c8', extra: 'beard' } },
  { id: 'mira', name: 'Mira', role: 'Kite maker', place: 'kitemarket', x: -221.4, y: 18,
    look: { body: '#d2504e', skin: '#e8bf98', hat: 'scarf', hair: '#1f1b2b' } },
  { id: 'bram', name: 'Bram', role: 'Trader', place: 'kitemarket', x: -232.8, y: 8,
    look: { body: '#e2a23b', skin: '#c98d66', hat: 'tophat', hair: '#3b2b22', extra: 'apron' } },
  { id: 'juno', name: 'Juno', role: 'Snack seller', place: 'kitemarket', x: -205.6, y: 8,
    look: { body: '#46a37a', skin: '#f0cba8', hat: 'bandana', hair: '#e6a04a' } },
];

// ---------- the Post Lines (public fixed ropes between villages) ----------
//  posts = iron posts the rope is tied to. One stretch is broken
//  (`broken` = index of the post where the missing rope starts).
//  The far village fixes it once you've delivered there (`fixBy`), except
//  the Glass Mile, which you splice yourself (story).
export const POST_LINES = [
  {
    id: 'crestline', name: 'Swallowcrest Line', fixBy: 'swallowcrest', broken: 5,
    posts: [[44.5, 13.4], [44.5, 33], [44.5, 53], [44.5, 73], [44.5, 93], [44.5, 112], [44.5, 131.4]],
  },
  {
    id: 'mossline', name: 'Mossmouth Line', fixBy: 'mossmouth', broken: 5,
    posts: [[-18.4, -7.6], [-22, -27], [-26, -47], [-30, -67], [-34, -87], [-38, -102], [-42, -110.6]],
  },
  {
    id: 'lampline', name: 'Lampwick Line', fixBy: 'lampwick', broken: 6,
    posts: [[18.4, 1.4], [42, 6], [66, 11], [90, 16], [114, 22], [138, 28], [160, 34], [171.2, 41.4]],
  },
  {
    id: 'mileline', name: 'Glass Mile Line', fixBy: 'splice', broken: 2,
    posts: [[-62.5, 11.4], [-85, 11.4], [-107.5, 11.4], [-130, 11.4], [-152.5, 11.4], [-175, 11.4], [-196.5, 11.4]],
  },
];

// ---------- carvings (lore to find) ----------
export const CARVINGS = [
  { id: 'watcher', x: -2.5, y: 14.6, kind: 'ancient', title: 'The Watcher',
    text: 'A face as big as a house, carved before anyone can remember. Its stone eyes look up. Always up. Odette says it was smiling once.' },
  { id: 'restnote', x: 14, y: 64, kind: 'marrow', title: 'Scratched note',
    text: '"Good ledge a little way up. Rest your fingers, runner. — M."' },
  { id: 'rivet', x: 40, y: 157, kind: 'ancient', title: 'The Great Rivet',
    text: 'A metal bolt as wide as a house, half buried in the rock. Rust runs down from it like tears. Who could have hammered it in?' },
  { id: 'glyphs', x: -47.5, y: -107.6, kind: 'ancient', title: 'Glowing glyphs',
    text: 'Faint green glyphs: a long line of tiny people holding one rope. They are all climbing DOWN.' },
  { id: 'sideways', x: 104, y: 25, kind: 'marrow', title: 'Scratched note',
    text: '"Went 4000 m sideways once. Still no edge. Turned back for supper. — M."' },
  { id: 'lampmark', x: 191, y: 55.5, kind: 'ancient', title: "Lamp-maker's mark",
    text: 'A circle with one line through it, stamped into the old iron. The very same mark is on every Mile Post.' },
  { id: 'milenote', x: -107.5, y: 13.6, kind: 'marrow', title: 'Scratched on a Mile Post',
    text: '"The wind sings down below the clouds. I am going to find out what is singing. — M."' },
  { id: 'lastnote', x: -46, y: -158, kind: 'marrow', title: "Marrow's last note",
    text: '"If you are reading this, you came looking. I am fine. Tell Odette not to worry. Going down. — M."' },
];

// ---------- little decorations ----------
//  lantern: hanging lamp · bunting: flags between two points · plant: pot
//  sign: wooden sign · nests: a cluster of swallow nests · shrooms: glowing mushrooms
//  laundry: washing line · crate/barrel: stuff · mailbox: post box · kite: flying kite
export const PROPS = [
  // Hookhollow
  { kind: 'sign', x: 1.6, y: 0, text: 'HOOKHOLLOW', sub: 'alt. 0 m' },
  { kind: 'lantern', x: -15.2, y: 2.6 }, { kind: 'lantern', x: -1.6, y: 2.6 }, { kind: 'lantern', x: 17.8, y: 2.6 },
  { kind: 'lantern', x: -3.2, y: 12.6 }, { kind: 'lantern', x: 13.2, y: 12.6 },
  { kind: 'lantern', x: -17.6, y: -6.4 }, { kind: 'lantern', x: -5.8, y: -6.4 },
  { kind: 'bunting', x0: -5.6, y0: 4.6, x1: 5, y1: 3.6 },
  { kind: 'bunting', x0: 8.6, y0: 13.6, x1: 13.8, y1: 13 },
  { kind: 'laundry', x0: -18, y0: -6.6, x1: -15, y1: -6.9 },
  { kind: 'plant', x: -14.6, y: 0 }, { kind: 'plant', x: 3.4, y: 0 }, { kind: 'plant', x: -2.6, y: 10 },
  { kind: 'plant', x: -9.8, y: -9 }, { kind: 'plant', x: 25.2, y: 17 },
  { kind: 'crate', x: 15.8, y: 0 }, { kind: 'barrel', x: 16.9, y: 0 }, { kind: 'crate', x: 1.4, y: 10 },
  { kind: 'hammock', x0: -9.4, x1: -6.2, y: -7.4 },
  { kind: 'sign', x: -60.5, y: 10, text: 'GLASS MILE', sub: 'Post Line' },
  { kind: 'sign', x: 42, y: 12, text: 'SWALLOWCREST', sub: '↑ 118 m' },
  { kind: 'lantern', x: -67.8, y: 12.4 }, { kind: 'lantern', x: 46.8, y: 14.4 },
  // Swallowcrest
  { kind: 'sign', x: 22, y: 130, text: 'SWALLOWCREST', sub: 'alt. 130 m' },
  { kind: 'nests', x0: 4, x1: 48, y0: 118, y1: 150, n: 46 },
  { kind: 'lantern', x: 7, y: 132.6 }, { kind: 'lantern', x: 26, y: 132.6 }, { kind: 'lantern', x: 45.6, y: 132.6 },
  { kind: 'bunting', x0: 12.4, y0: 133.2, x1: 32.4, y1: 133.8 },
  { kind: 'plant', x: 20, y: 130 }, { kind: 'crate', x: 40.4, y: 130 },
  // Mossmouth
  { kind: 'sign', x: -42, y: -121, text: 'MOSSMOUTH', sub: 'alt. −121 m' },
  { kind: 'shrooms', x0: -56, x1: -28, y: -121, n: 14 },
  { kind: 'shrooms', x0: -50, x1: -36, y: -112, n: 8 },
  { kind: 'lantern', x: -55.6, y: -118.4 }, { kind: 'lantern', x: -28.2, y: -118.4 }, { kind: 'lantern', x: -44, y: -109.6 },
  { kind: 'barrel', x: -45.4, y: -121 },
  // Lampwick Perch
  { kind: 'sign', x: 190.6, y: 40, text: 'LAMPWICK', sub: 'alt. 40 m' },
  { kind: 'crate', x: 192.6, y: 40 }, { kind: 'plant', x: 171.2, y: 40 },
  // Kite Market
  { kind: 'sign', x: -201.6, y: 8, text: 'KITE MARKET', sub: 'alt. 8 m' },
  { kind: 'bunting', x0: -246, y0: 11.6, x1: -229, y1: 11 }, { kind: 'bunting', x0: -229, y0: 11, x1: -212, y1: 11.6 },
  { kind: 'bunting', x0: -237, y0: 21.6, x1: -215, y1: 21.2 },
  { kind: 'lantern', x: -246.2, y: 10.6 }, { kind: 'lantern', x: -224, y: 10.6 }, { kind: 'lantern', x: -213, y: 20.6 },
  { kind: 'crate', x: -244.2, y: 8 }, { kind: 'barrel', x: -243, y: 8 }, { kind: 'crate', x: -218.6, y: 8 },
  { kind: 'kite', x: -236, y: 30, c: '#e0504e', c2: '#f6d365' },
  { kind: 'kite', x: -219, y: 34, c: '#3f8fd2', c2: '#ffffff' },
  { kind: 'kite', x: -205, y: 27, c: '#f2a33b', c2: '#7a3fa0' },
  { kind: 'kite', x: -247, y: 24, c: '#46a37a', c2: '#f3e6c4' },
];

// ---------- where you start (your front door) ----------
export const SPAWN = { x: -11.4, y: -9 };

// mailbox spots for the NPCs (deliver by talking to them; mailboxes are decoration + markers)
export const MAILBOXES = HOUSES.filter((h) => h.style !== 'stall').map((h) => ({
  id: h.id,
  x: h.x - Math.sign(h.door || 1) * (h.w / 2 + 0.35),
  y: h.y,
}));

export const npcById = (id) => NPCS.find((n) => n.id === id);
export const placeById = (id) => PLACES.find((p) => p.id === id);
