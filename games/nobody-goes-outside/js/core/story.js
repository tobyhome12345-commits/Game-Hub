// =============================================================
//  STORY — every line, note and goal of Chapter 1 (DOM-free)
// =============================================================
//  Chapter 1 · "Lights Out" (part 1: The Photo)
//    intro  – lights-down. Dad wakes Kit, the Keepers take him.
//    pillow – find Dad's note           (goal: look under your pillow)
//    clock  – find the photo            (goal: look behind the clock)
//    leave  – get out of the flat
//    climb  – the Steward's announcement, then sneak up the Coil past
//             the Keeper to the Shift Gate on Level 86
//    end    – the gate is locked… to be continued
//  main.js runs the scenes; this file only holds the words.
// =============================================================

export const WHO = {
  dad: { name: 'Dad', color: '#ffb46b' },
  kit: { name: 'Kit', color: '#8fd3ff' },
  keeper: { name: 'Keeper', color: '#c9ccd2' },
  keeper2: { name: 'Another Keeper', color: '#a9adb5' },
  steward: { name: 'The Steward (speakers)', color: '#ffd76a' },
  radio: { name: 'Radio', color: '#b9e48a' },
};

export const GOALS = {
  pillow: 'Look under your pillow',
  clock: 'Find what Dad hid: behind the old clock in the kitchen',
  leave: 'Get out of the flat before the Keepers come back',
  climb: 'Climb the Coil to the Shift Gate on Level 86. Stay out of the light!',
  end: '',
};

export const INTRO = {
  title: ['Deep Hold', 'Level 88 · The Works', 'Lights-down'],
  talk: [
    ['dad', 'Kit. Hey, Kit… wake up.'],
    ['kit', "Dad? It's lights-down…"],
    ['dad', 'I know. Shh. Listen. I found something today, inside the old pipe wall on the machine floor.'],
    ['dad', 'Something nobody in the Hold is supposed to have.'],
    ['kit', 'What is it?'],
    ['dad', "I'll show you tomorrow. I've hidden it, just for tonight."],
  ],
  bang: [
    ['keeper', 'KEEPERS. Open this door!'],
    ['dad', 'Stay in bed. Whatever you hear, stay in bed.'],
    ['dad', 'And Kit… if anything happens, look under your pillow.'],
  ],
  taken: [
    ['keeper', 'Ellis Ashby. You are coming with us.'],
    ['dad', "It's an old picture! That's all it is! It's just a—"],
  ],
  look: [
    ['keeper', 'Just the kid. Fast asleep.'],
    ['keeper2', 'Leave it. The Steward wants him up top before first shift.'],
  ],
  later: 'Later…',
  wake: [
    ['kit', 'They took him. They actually took him.'],
    ['kit', 'My pillow… he said look under my pillow.'],
  ],
};

export const NOTES = {
  pillow: {
    kind: 'A folded note, in Dad’s handwriting',
    title: 'Kit,',
    body: [
      "If you're reading this, they came for me. Don't be scared. I'll be all right.",
      'What I found is behind the old clock in the kitchen, where we hide the birthday sweets. Look at it. Then keep it on you, always.',
      "Don't stay in the flat. They'll come back to search it properly.",
      "Go UP the Coil to Aunt Juno in the Greens. She'll know what to do.",
      'And Kit: whatever they show you on the big screen, remember what you see in that picture.',
    ],
    sign: 'Love you to the top and back. Dad',
  },
  poster: {
    kind: 'A poster on the wall',
    title: 'THE RULE',
    body: ['The air outside is death.', 'The Hold keeps us.', 'NOBODY GOES OUTSIDE.', '(by order of the Steward)'],
    sign: '',
  },
  schedule: {
    kind: 'A paper pinned to the wall',
    title: 'KEEPER BEAT · LEVELS 86–87',
    body: [
      '1. Hold at the Shift Gate. Watch the stair.',
      '2. Walk down to 87. Shine the lamp down the Coil.',
      '3. Check Stores 87. EVERY round. Count the crates.',
      '4. Back up to the gate. Repeat until first shift.',
      'Gate stays LOCKED until the Steward says so.',
    ],
    sign: 'K. Morrow, Keeper',
  },
};

// Short looks (Kit thinks out loud)
export const LOOKS = {
  drawing: [['kit', "My drawing of the sun, copied from an old school book. Nobody alive has ever seen it. Dad says it's a lamp nobody has to switch on."]],
  frame: [['kit', 'Me and Dad at the Lantern Fair. I was six. He was laughing at something behind the camera.']],
  lockerDad: [['kit', 'His work locker. They emptied it. They even took his lunch tin.']],
  radio: [['radio', '…shift bells at six. Ration day moves to Thursday. And remember, Hold: nobody goes outside…']],
  crates: [['kit', 'Spare bolts, valve wheels and a LOT of dust.']],
  door86: [['kit', "Locked tight. 'PUMP ROOM 86. KEEPERS ONLY.'"]],
  gateDown: [['kit', "'MACHINE FLOOR CLOSED. LOCKDOWN.' Down's no good. The only way is up."]],
  doorNotYet: [['kit', 'Not yet. Dad hid something in here. I have to find it first.']],
  clockEarly: [['kit', "Something's taped behind the clock…"]],
};

export const PHOTO = {
  after: [
    ['kit', 'Grass. A real sky. And that big light… the SUN?'],
    ['kit', 'They always said outside is all poison and grey dust. This doesn’t look like poison.'],
    ['kit', "They'll be back to search the flat. I have to go. Up the Coil, to Aunt Juno."],
  ],
};

export const ANNOUNCE = [
  ['steward', 'Good morning, Deep Hold. This is your Steward speaking.'],
  ['steward', 'Last night, a worker on Level 88 was taken into care. He was keeping a relic: a lie about the outside.'],
  ['steward', 'Relics spread lies. Lies spread fear. If you find a relic, hand it to a Keeper.'],
  ['steward', 'And remember the Rule: the air outside is death. Nobody goes outside.'],
];

export const CLIMB = [
  ['kit', "'Taken into care.' That's what they call it."],
  ['kit', "A Keeper's lamp, up by the gate. If that light lands on me with this photo…"],
  ['kit', 'Stay in the dark. Stay low. Move when it isn’t looking.'],
];

export const CAUGHT = [
  "Oi! Lockdown means INSIDE, kid.",
  'Got you. Back to your flat. Now.',
  "Where d'you think you're going?",
  'Stop right there!',
];

export const TIPS = [
  'Watch the lamp across the shaft: when the Keeper walks into the Stores on Level 87, that’s your chance.',
  'Crouch (C) in the dark and you’re very hard to see.',
  'Running (Shift) is LOUD. The Keeper hears it from far away.',
  'The eye at the top of the screen fills up when the Keeper is noticing you. Get out of sight!',
  'The Keeper stops on Level 87 to shine its lamp down the stair. Don’t be on those steps when it does.',
];

export const ENDING = {
  talk: [
    ['kit', 'The Shift Gate. Locked.'],
    ['kit', 'This lock runs on power. If the power went out… it would open.'],
    ['kit', "And the power comes from the big generators. Dad's generators. Down on the machine floor."],
  ],
};
