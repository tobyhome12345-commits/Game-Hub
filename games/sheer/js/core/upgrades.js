// =============================================================
//  UPGRADES — gear you buy with Glints
// =============================================================
//  Tally's Outfitters (Hookhollow) sells most of it. Mira (Kite
//  Market) sells the Wingcloak. `needs` = buy that first.
//  `step` = only for sale once the story has reached that step.
//
//  DOM-free.
// =============================================================

import { baseStats } from './player.js';

export const SHOP = [
  { id: 'chalk1', seller: 'tally', icon: '🧴', name: 'Chalk Pouch I', desc: 'Dry hands hold on longer. +25 grip.', cost: 25 },
  { id: 'chalk2', seller: 'tally', icon: '🧴', name: 'Chalk Pouch II', desc: 'Even more chalk. +25 grip.', cost: 60, needs: 'chalk1' },
  { id: 'chalk3', seller: 'tally', icon: '🧴', name: 'Chalk Pouch III', desc: 'Climber-grade chalk. +30 grip.', cost: 120, needs: 'chalk2' },
  { id: 'rope2', seller: 'tally', icon: '🪢', name: 'Longer Rope', desc: 'Your rope goes from 12 m to 18 m. Bigger swings!', cost: 40 },
  { id: 'rope3', seller: 'tally', icon: '🪢', name: 'Long Rope', desc: '26 m of rope. Huge swings, long lines.', cost: 100, needs: 'rope2' },
  { id: 'rack2', seller: 'tally', icon: '📌', name: 'Piton Rack', desc: 'Carry 5 pitons instead of 3.', cost: 35 },
  { id: 'rack3', seller: 'tally', icon: '📌', name: 'Big Piton Rack', desc: 'Carry 8 pitons.', cost: 90, needs: 'rack2' },
  { id: 'satchel2', seller: 'tally', icon: '👜', name: 'Bigger Satchel', desc: 'Carry 3 parcels at once.', cost: 30 },
  { id: 'satchel3', seller: 'tally', icon: '🎒', name: 'Runner’s Satchel', desc: 'Carry 4 parcels at once.', cost: 80, needs: 'satchel2' },
  { id: 'gloves', seller: 'tally', icon: '🦎', name: 'Gecko Gloves', desc: 'Catch the rock when falling faster, and moss drains grip less.', cost: 110, step: 2 },
  { id: 'boots', seller: 'tally', icon: '👢', name: 'Spring Boots', desc: 'Lunges and jumps go further.', cost: 85, step: 2 },
  { id: 'portaledge', seller: 'tally', icon: '⛺', name: 'Portaledge', desc: 'A hanging tent. Pitch camp anywhere on the wall: rest, save, and the moths bring you back here.', cost: 50, step: 1 },
  { id: 'cloak', seller: 'mira', icon: '🪽', name: 'Wingcloak', desc: 'Hold JUMP while falling to glide. Made of kite silk.', cost: 120 },
];

export const shopItem = (id) => SHOP.find((s) => s.id === id);

// what your gear adds up to
export function statsFrom(owned) {
  const st = baseStats();
  if (owned.has('chalk1')) st.gripMax += 25;
  if (owned.has('chalk2')) st.gripMax += 25;
  if (owned.has('chalk3')) st.gripMax += 30;
  if (owned.has('rope2')) st.ropeMax = 18;
  if (owned.has('rope3')) st.ropeMax = 26;
  if (owned.has('rack2')) st.rack = 5;
  if (owned.has('rack3')) st.rack = 8;
  if (owned.has('satchel2')) st.satchel = 3;
  if (owned.has('satchel3')) st.satchel = 4;
  st.gloves = owned.has('gloves');
  st.boots = owned.has('boots');
  st.cloak = owned.has('cloak');
  st.portaledge = owned.has('portaledge');
  return st;
}

// for a shop list: 'owned' | 'locked' (needs something first) | 'later' (story) | 'buy'
export function itemState(item, owned, step) {
  if (owned.has(item.id)) return 'owned';
  if (item.needs && !owned.has(item.needs)) return 'locked';
  if (item.step !== undefined && step < item.step) return 'later';
  return 'buy';
}
