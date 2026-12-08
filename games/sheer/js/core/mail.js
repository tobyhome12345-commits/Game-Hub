// =============================================================
//  MAIL — parcels in your satchel + the Ledgepost Job Board
// =============================================================
//  kinds:
//   letter  — light and easy
//   heavy   — grip drains faster while you carry it
//   fragile — breaks if you land hard (or a rope catches you hard)
//   urgent  — a bonus if you get there before the timer runs out
//   live    — something alive! (it chirps)
//
//  DOM-free. Randomness from a seed, so the board is the same for
//  the same seed (tests).
// =============================================================

import { NPCS, npcById, placeById } from './places.js';
import { mulberry32 } from './noise.js';

export const KINDS = {
  letter: { icon: '✉️', name: 'Letter' },
  heavy: { icon: '📦', name: 'Heavy' },
  fragile: { icon: '🫙', name: 'Fragile' },
  urgent: { icon: '⏱️', name: 'Urgent' },
  live: { icon: '🐣', name: 'Alive!' },
};

let nextId = 1;
export function makeParcel(o) {
  return {
    id: o.id || 'm' + Date.now().toString(36) + (nextId++),
    kind: o.kind || 'letter',
    to: o.to,
    from: o.from || 'odette',
    title: o.title || 'A letter',
    pay: o.pay || 0,
    story: !!o.story,
    time: o.time ?? null, // seconds left (urgent)
    bonus: o.bonus || 0,
  };
}

const TITLES = {
  letter: ['Birthday card', 'Knitting pattern', 'Postcard from far away', 'Love letter (smells of roses)', 'Shopping list', 'Secret recipe', 'Seed packets', 'A drawing of a cat', 'Overdue library notice', 'Thank-you note'],
  heavy: ['Box of bolts', 'Sack of flour', 'Cast-iron kettle', 'Crate of chalk', 'Bag of spare rope', 'Stack of books'],
  fragile: ['Jar of pickled clouds', 'Glass bird', 'Box of eggs', 'Spare spectacles', 'Teapot', 'Bottled thunder'],
  urgent: ['Medicine', 'Hot pie (eat it warm!)', 'Exam results', 'Ticket for tonight’s kite show', 'Ice cream (melting)'],
};

// how far (wall metres) between two people
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// the Job Board: a few deliveries from where you are to places you've been
//  open = Set of place ids you can be sent to
export function makeJobs(seed, fromPlace, open, count = 4) {
  const r = mulberry32(seed >>> 0);
  const here = placeById(fromPlace) || placeById('hookhollow');
  const people = NPCS.filter((n) => n.place !== fromPlace && open.has(n.place));
  const jobs = [];
  if (!people.length) return jobs;
  const used = new Set();
  for (let i = 0; i < count; i++) {
    const n = people[Math.floor(r() * people.length)];
    const roll = r();
    const kind = roll < 0.45 ? 'letter' : roll < 0.65 ? 'heavy' : roll < 0.85 ? 'fragile' : 'urgent';
    const list = TITLES[kind];
    let title = list[Math.floor(r() * list.length)];
    if (used.has(title + n.id)) title = list[(list.indexOf(title) + 1) % list.length];
    used.add(title + n.id);
    const d = distance(here, n);
    const mul = kind === 'letter' ? 1 : kind === 'urgent' ? 1.1 : 1.35;
    const pay = Math.round((5 + d / 9) * mul);
    jobs.push(makeParcel({
      id: `job${seed}-${i}`,
      kind,
      to: n.id,
      from: 'odette',
      title,
      pay,
      time: kind === 'urgent' ? Math.round(35 + d / 2.4) : null,
      bonus: kind === 'urgent' ? Math.round(pay * 0.8) : 0,
    }));
  }
  return jobs;
}

// who's it for, nicely
export function addressOf(parcel) {
  const n = npcById(parcel.to);
  if (!n) return parcel.to;
  const pl = placeById(n.place);
  return `${n.name}, ${pl ? pl.name : ''}`;
}

// pay when you hand it over (urgent: bonus only if the timer hasn't run out)
export function payOf(parcel) {
  if (parcel.broken) return 0;
  return parcel.pay + (parcel.kind === 'urgent' && parcel.time > 0 ? parcel.bonus : 0);
}
