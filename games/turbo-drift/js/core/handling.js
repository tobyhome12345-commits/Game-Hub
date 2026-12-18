// =============================================================
//  HANDLING OPTIONS — the feel settings the player can tweak
// =============================================================
//  Like the graphics panel: Arcade and Sim are PRESETS (a pick for
//  every option below), and changing any one option makes it "Custom".
//  Each option writes a few fields of a HANDLING object (car.js has
//  every field explained). makeHandling(picks) builds the object the
//  car drives with. DOM-free, so the drive tests can use it.
//
//  Rule: building the Arcade / Sim picks through the options must drive
//  EXACTLY like HANDLING.arcade / HANDLING.sim (drivetest checks it).
// =============================================================

import { HANDLING } from './car.js';

// [value, button label, fields it sets]
export const OPTIONS = [
  {
    key: 'hAssist', label: 'Drift assist', hint: 'Holds the angle you pick with the gas + steering, so slides don\'t die or spin',
    choices: [['off', 'Off', { hold: 0 }], ['light', 'Light', { hold: 0.5 }], ['full', 'Full', { hold: 1 }]],
  },
  {
    key: 'hCarve', label: 'Carve', hint: 'Bends the slide round the corner. Off = drifts go straighter, more like ice',
    choices: [['off', 'Off', { line: 0 }], ['light', 'Light', { line: 0.5 }], ['full', 'Full', { line: 1 }], ['extra', 'Extra', { line: 1.4 }]],
  },
  {
    key: 'hKeep', label: 'Keep speed', hint: 'Drifts hold their speed. Off = sliding scrubs speed off (and flooring it can launch you)',
    choices: [['off', 'Off', { keep: 0 }], ['on', 'On', { keep: 1 }]],
  },
  {
    key: 'hCounter', label: 'Auto countersteer', hint: 'The front wheels turn into the slide for you. "Let go" = only when you\'re not steering',
    choices: [
      ['off', 'Off', { countersteer: 0, selfAlign: false, counterCap: null }],
      ['letgo', 'Let go', { countersteer: 0.75, selfAlign: true, counterCap: null }],
      ['always', 'Always', { countersteer: 0.75, selfAlign: false, counterCap: 0.2 }],
    ],
  },
  {
    key: 'hGrip', label: 'Sliding grip', hint: 'How much the tyres still grip while sideways. Higher = tighter, slower slides',
    choices: [['low', 'Low', { slideGrip: 0.74 }], ['medium', 'Medium', { slideGrip: 0.82 }], ['high', 'High', { slideGrip: 0.9 }], ['max', 'Max', { slideGrip: 0.96 }]],
  },
  {
    key: 'hBite', label: 'Front bite', hint: 'How hard the front tyres pull the car round in a drift',
    choices: [['normal', 'Normal', { frontBite: 1 }], ['strong', 'Strong', { frontBite: 1.18 }], ['max', 'Max', { frontBite: 1.35 }]],
  },
  {
    key: 'hAngle', label: 'Max angle', hint: 'The car eases back before it slides past this',
    choices: [
      ['45', '45°', { maxAngle: 0.79, angleSpring: 26 }],
      ['57', '57°', { maxAngle: 1, angleSpring: 26 }],
      ['70', '70°', { maxAngle: 1.22, angleSpring: 26 }],
      ['none', 'No limit', { maxAngle: 9, angleSpring: 0 }],
    ],
  },
  {
    key: 'hSpin', label: 'Wheelspin', hint: 'How easily the gas kicks the tail out',
    choices: [['low', 'Low', { powerSlide: 0.7 }], ['medium', 'Medium', { powerSlide: 0.85 }], ['high', 'High', { powerSlide: 1 }]],
  },
  {
    key: 'hLock', label: 'Drift lock', hint: 'Extra steering angle while sliding, for bigger angles',
    choices: [['normal', 'Normal', { driftSteer: 0.32 }], ['extra', 'Extra', { driftSteer: 0.5 }]],
  },
  {
    key: 'hHands', label: 'Steering in slides', hint: 'How fast the wheels turn while sliding. Calm = smooth, Quick = twitchy but sharp',
    choices: [['calm', 'Calm', { slideSteerRate: 0.3 }], ['quick', 'Quick', { slideSteerRate: 1 }]],
  },
  {
    key: 'hBrake', label: 'Handbrake', hint: 'Easy = lets go smoothly and helps you swing round at low speed. Raw = straight on / off',
    choices: [['easy', 'Easy', { hbRelease: 3, lowSpeedSpin: 0.5 }], ['raw', 'Raw', { hbRelease: 6, lowSpeedSpin: 0 }]],
  },
];
export const OPTION_KEYS = OPTIONS.map((o) => o.key);

// the presets = one pick per option
export const PICKS = {
  arcade: { hAssist: 'full', hCarve: 'full', hKeep: 'on', hCounter: 'always', hGrip: 'high', hBite: 'strong', hAngle: '57', hSpin: 'medium', hLock: 'extra', hHands: 'calm', hBrake: 'easy' },
  sim: { hAssist: 'off', hCarve: 'off', hKeep: 'off', hCounter: 'letgo', hGrip: 'medium', hBite: 'normal', hAngle: 'none', hSpin: 'high', hLock: 'normal', hHands: 'quick', hBrake: 'raw' },
};
export const PRESET_NAMES = [['arcade', 'Arcade'], ['sim', 'Sim']];

const choice = (o, v) => o.choices.find((c) => c[0] === v) || o.choices.find((c) => c[0] === PICKS.arcade[o.key]);

// which preset these picks are ('custom' if none)
export function matchPicks(p) {
  for (const [id] of PRESET_NAMES) if (OPTION_KEYS.every((k) => PICKS[id][k] === p[k])) return id;
  return 'custom';
}

// drift points × this: less help = harder = worth more (Arcade ×1, Sim ×1.25)
export function scoreFor(p) {
  const help = [
    { off: 0, light: 0.5, full: 1 }[p.hAssist] ?? 1,
    { off: 0, light: 0.5, full: 1, extra: 1 }[p.hCarve] ?? 1,
    p.hKeep === 'off' ? 0 : 1,
    p.hCounter === 'always' ? 1 : 0,
  ];
  const k = help.reduce((a, b) => a + b, 0) / help.length;
  return Math.round((1 + 0.25 * (1 - k)) * 20) / 20;
}

// the HANDLING object for these picks. A preset returns its own object from
// car.js; custom starts from Arcade's fine-tuning numbers (only switched on
// where the picks use them) and lays every pick on top.
export function makeHandling(p, force = false) {
  const id = matchPicks(p);
  if (!force && id !== 'custom') return HANDLING[id];
  const H = { ...HANDLING.arcade };
  for (const o of OPTIONS) Object.assign(H, choice(o, p[o.key])[2]);
  // the drift "flow" memory is part of the help: only when some help is on
  if (H.hold || H.line || H.keep) H.flowFade = HANDLING.arcade.flowFade;
  else delete H.flowFade;
  H.score = scoreFor(p);
  return H;
}
