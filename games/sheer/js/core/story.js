// =============================================================
//  STORY — Chapter 1 "First Post"
// =============================================================
//  S = { step, flags: {} }. Talking to someone calls talk(S, id, api)
//  which returns { lines, choices } and may change things through
//  `api` (main.js gives it to us, so this file stays DOM-free):
//    api.room()            free satchel slots
//    api.carrying(id)      do you carry a parcel with this id?
//    api.give(spec)        put a parcel in your satchel
//    api.fix(lineId)       mend a Post Line
//    api.lamp()            light the Lampwick lamp
//    api.letter(o)         show a letter { kind, title, body, sign }
//    api.banner(a, b)      big text across the screen
//    api.visit(placeId)    mark a place visited (Job Board can send you there)
//
//  Delivering happens first (main.js), and onDeliver() adds the
//  person's reaction.
// =============================================================

import { npcById, POST_LINES } from './places.js';

export const STEP = { FIRST: 0, REPORT: 1, CREST: 2, MOSS: 3, LAMP: 4, MILE: 5, HOME: 6, FREE: 7 };

export function createStory() {
  return { step: 0, flags: {} };
}

const MILE = POST_LINES.find((l) => l.id === 'mileline');
export const SPLICE_AT = { x: MILE.posts[MILE.broken][0], y: MILE.posts[MILE.broken][1] };

// ---------- the goal shown on the HUD (+ where the arrow points) ----------
//  carrying = list of parcels in the satchel
export function goalOf(S, carrying) {
  const to = (id) => {
    const n = npcById(id);
    return n ? { x: n.x, y: n.y + 0.6 } : null;
  };
  const story = carrying.filter((c) => c.story);
  const first = story[0] && to(story[0].to);
  switch (S.step) {
    case STEP.FIRST:
      if (!S.flags.gotFirst) return { text: 'Climb up to the Post Office and talk to Odette', at: to('odette') };
      return { text: 'Deliver to Brin (bakery) and Old Fen (across the slab, west)', at: first || to('odette') };
    case STEP.REPORT:
      return { text: 'Report back to Odette', at: to('odette') };
    case STEP.CREST:
      if (!S.flags.gotSwallow) return { text: 'Take Odette’s letter up to Keeper Ama at Swallowcrest (130 m up). Nib wants a word too!', at: to('nib') };
      return { text: 'Climb to Swallowcrest (130 m up) and find Keeper Ama', at: first || to('ama') };
    case STEP.MOSS:
      if (!S.flags.gotHoney) return { text: 'Pick up the cloud-honey from Brin in Hookhollow', at: to('brin') };
      return { text: 'Carry the FRAGILE honey down to Grumm in Mossmouth (120 m down)', at: first || to('grumm') };
    case STEP.LAMP: {
      const lens = S.flags.gaveLens || carrying.some((c) => c.id === 'lens');
      const oil = S.flags.gaveOil || carrying.some((c) => c.id === 'oil');
      if (!lens) return { text: 'Get the new lens from Wick & Wisp in Mossmouth', at: to('wick') };
      if (!oil) return { text: 'Get lamp oil from Tally in Hookhollow', at: to('tally') };
      return { text: 'Bring the lens and the oil to Sol at Lampwick Perch (180 m east)', at: to('sol') };
    }
    case STEP.MILE:
      if (!S.flags.spliced) return { text: 'Ride the Glass Mile Line west and splice the broken gap', at: SPLICE_AT };
      return { text: 'Cross the Glass Mile to Kite Market and find Mira', at: to('mira') };
    case STEP.HOME:
      return { text: 'Head home and tell Odette about Kite Market', at: to('odette') };
    default:
      return { text: 'Chapter 1 complete! Job Board, carvings, glints… and whatever is below.', at: null };
  }
}

// ---------- what people say when you hand them their post ----------
export function onDeliver(S, parcel, api) {
  const lines = [];
  const say = (t) => lines.push(t);
  switch (parcel.id) {
    case 'first-brin':
      say('A letter? For me? Oh, it’s from my sister up in Swallowcrest!');
      say('Thank you, runner. Here, take a warm bun. Climbing on an empty tummy is how people fall off things.');
      break;
    case 'first-fen':
      say('Hmph. Visitors. Nobody visits… Oh. Post.');
      say('Nobody’s brought me post since Marrow. The runner before you. Went down below the Cloudsea and never came back.');
      say('Mind the bottom, kid. Folk say there isn’t one.');
      break;
    case 'crest-ama':
      say('From Odette! Bless her.');
      say('It’s been a hard season up here. The wall above Swallowcrest is shedding: rocks tumble down every few minutes. Something up there is breaking loose.');
      say('Watch for the dust trickling down. That means a rock is coming!');
      say('My crew will splice the Post Line down to Hookhollow tonight. Ride it home any time.');
      api.fix('crestline');
      break;
    case 'crest-swallow':
      say('PIP! Little Pip! Nib found her? Oh, you wonderful runner.');
      say('Swallows carry the wall’s news, you know. Up, down, sideways. Some of them fly down below the clouds… and come back.');
      break;
    case 'honey':
      say('Cloud-honey! In one piece! My mushrooms go wild for it.');
      say('You’re the new runner? The old one, Marrow, sat right there on that stool.');
      say('Said he could hear a voice singing down in the clouds. Then one morning he took his rope and went down after it. “Following a voice in the clouds,” he said.');
      say('The Mossmouth folk will mend the Post Line up to Hookhollow. And — oh! The twins have been waiting for a runner. Something for Lampwick Perch.');
      api.fix('mossline');
      break;
    case 'lens':
      say('A new lens! The old one cracked in the cold. Wick and Wisp do fine work.');
      break;
    case 'oil':
      say('Lamp oil! Heavy, wasn’t it? Your fingers must be jelly.');
      break;
    default:
      break;
  }
  if (parcel.id === 'lens') S.flags.gaveLens = true;
  if (parcel.id === 'oil') S.flags.gaveOil = true;
  if (parcel.id === 'first-brin') S.flags.brin = true;
  if (parcel.id === 'first-fen') S.flags.fen = true;
  if (S.step === STEP.FIRST && S.flags.brin && S.flags.fen) S.step = STEP.REPORT;
  if (parcel.id === 'crest-ama') {
    S.step = STEP.MOSS;
    api.visit('swallowcrest');
    say('Oh, and a swallow brought word from Odette: Brin has a jar of cloud-honey for Mossmouth. Off you go!');
  }
  if (parcel.id === 'honey') {
    S.step = STEP.LAMP;
    api.visit('mossmouth');
  }
  if (S.step === STEP.LAMP && S.flags.gaveLens && S.flags.gaveOil && !S.flags.lit) {
    S.flags.lit = true;
    say('Right! Stand back, runner…');
    say('…');
    say('THERE! Look at her shine! Every climber for a mile will see the Lampwick lamp tonight.');
    say('Now, a favour. Kite Market, far to the west across the Glass Mile: its Post Line snapped right in the middle of the slab. Nobody can cross.');
    say('Here’s my splice kit. Ride the line out across the Mile, find the broken end, and splice it (E). Then Kite Market is open again!');
    api.lamp();
    api.fix('lampline');
    api.visit('lampwick');
    S.step = STEP.MILE;
  }
  return lines;
}

// ---------- conversations ----------
const IDLE = {
  odette: ['The Ledgepost has run for three hundred years. Rain, wind or rockfall.', 'Mind you don’t look down. Actually, do. It’s lovely.', 'Marrow used to sort the post on that very bench.'],
  brin: ['Fresh buns! Well, fresh-ish. Things go stale fast in the wind.', 'My oven is bolted to the wall with seven pitons. Seven!', 'Ever wonder where the flour comes from? Me neither. It just… comes up.'],
  tally: ['Need gear? I’ve got gear.', 'A piton a day keeps the Cloudsea away.', 'Smooth slabs can’t be climbed. Swing across them on your rope!'],
  nib: ['When I grow up I’m gonna climb to the TOP.', 'Bet you can’t lunge as far as me. (I can’t lunge at all yet.)', 'Did you know glints grow back? Mum says they don’t. They DO.'],
  fen: ['Hmph.', 'I knew Marrow. Stubborn as a stuck piton.', 'The slab outside my door is called Fen’s Slab. Named it myself.'],
  ama: ['Ten thousand swallows, and I know every one by name. Nearly.', 'Watch the dust trickles above. A rock follows.', 'The swallows have been nervous. They fly down, not up, these days.'],
  pell: ['I’m Pell! I’m in charge of the nests. Well, the small ones.', 'My goggles let me see in the wind. Mostly they make me look cool.'],
  grumm: ['Mushrooms like the dark and the damp. So do I.', 'Moss is slippery, runner. Don’t hang about on it.', 'The waterfall’s been louder lately.'],
  wick: ['We blow glass! (Wick)', 'We blow BUBBLES. (Wisp)', 'Twins. Yes. Everyone asks.'],
  sol: ['A lighthouse on a wall? Course! Climbers need a light to come home to.', 'The old lamp-makers stamped their mark on everything. Circles with lines.'],
  mira: ['Every kite in the market is mine. Well, I made them.', 'The wind here is wild. Perfect for kites, terrible for hats.'],
  bram: ['Buying? Selling? Swapping stories?', 'I once traded a rope for a rope that was slightly longer. Best day ever.'],
  juno: ['Snacks! Cloud-puffs, moss-chips, roasted wall-nuts!', 'Don’t eat the blue moss-chips. Trust me.'],
};

export function talk(S, id, api) {
  const lines = [];
  const choices = [];
  const say = (t) => t && lines.push(t);
  const st = S.step;
  const f = S.flags;
  const n = npcById(id);
  if (!n) return { lines, choices };

  switch (id) {
    case 'odette':
      if (st === STEP.FIRST && !f.gotFirst) {
        if (api.room() < 2) {
          say('Your satchel is full, runner! Deliver something first.');
          break;
        }
        say('There you are! Welcome to the Ledgepost, runner.');
        say('Every letter on the Sheer goes through this office. And now, through you.');
        say('Two to start. One for Brin at the bakery, just along Post Row.');
        say('And one for Old Fen. He lives across the big pale slab to the west. Nobody can climb that slab. You’ll need your rope.');
        say('Climb up beside the slab and hammer in a piton (F). Drop off, then SWING with left and right. Let go (JUMP) at the top of the swing to fling yourself across!');
        api.give({ id: 'first-brin', to: 'brin', kind: 'letter', title: 'Letter from Swallowcrest', pay: 4, story: true });
        api.give({ id: 'first-fen', to: 'fen', kind: 'letter', title: 'A very old-looking letter', pay: 6, story: true });
        f.gotFirst = true;
      } else if (st === STEP.FIRST) {
        say('Brin is along the Row. Fen is across the slab, to the west. Swing, runner, swing!');
      } else if (st === STEP.REPORT) {
        if (api.room() < 1) {
          say('Well done! But empty that satchel before I give you more.');
          break;
        }
        say('Brin AND Fen! And not a scratch on you. You’re a natural.');
        say('Now a proper run. Keeper Ama at Swallowcrest needs this letter. That’s 130 metres UP.');
        say('Follow the old Post Line posts up the east side. The line is broken near the top, so you’ll have to climb some of it.');
        say('Pop up to Tally’s Outfitters on the shelf above us, too. Glints buy gear! And the Job Board is open for you now: ask me any time.');
        api.give({ id: 'crest-ama', to: 'ama', kind: 'letter', title: 'Letter for Keeper Ama', pay: 14, story: true });
        S.step = STEP.CREST;
      } else if (st === STEP.HOME) {
        say('Kite Market! You crossed the Glass Mile! Nobody’s done that in a season.');
        say('And… this came for you. It was in the box this morning. It’s damp. It smells of clouds.');
        say('Runner… it’s Marrow’s handwriting.');
        api.letter({
          kind: 'A letter from below the Cloudsea',
          title: 'Dear new runner,',
          body: 'If this reaches you, then the swallows still fly down here, and I was right to trust them.\n\nThere IS a bottom. There are people down here, more than you’d ever believe, and they have never seen the sun.\n\nAnd someone is cutting the Long Rope.\n\nI can’t climb back up alone. Come down when you can. Bring rope. Lots of rope.',
          sign: '— Marrow',
        });
        S.step = STEP.FREE;
        f.chapterDone = true;
      } else {
        say(pick(IDLE.odette, api));
      }
      if (st >= STEP.CREST && !lines.length) say(pick(IDLE.odette, api));
      if (S.step >= STEP.CREST) choices.push({ label: '📋 Job Board', id: 'board' });
      break;

    case 'brin':
      if (st === STEP.MOSS && !f.gotHoney) {
        if (api.room() < 1) {
          say('Oh, your satchel’s stuffed. Make room for the honey jar!');
          break;
        }
        say('The honey for Grumm! It’s cloud-honey: the bees fly right up into the clouds for it.');
        say('It’s in a glass jar, so it’s FRAGILE. No big falls, no hard landings! If your rope catches you hard, it’ll smash.');
        api.give({ id: 'honey', to: 'grumm', kind: 'fragile', title: 'Jar of cloud-honey', pay: 18, story: true });
        f.gotHoney = true;
      } else say(pick(IDLE.brin, api));
      break;

    case 'tally':
      if (st === STEP.LAMP && !f.gotOil && !f.gaveOil) {
        if (api.room() < 1) {
          say('Lamp oil for Sol? Sure, once you’ve got room in that satchel.');
          break;
        }
        say('Lamp oil for Sol? Here. It’s HEAVY: your grip will drain faster while you carry it.');
        say('Tip: rest on ledges, or hang on your rope. Hanging on a rope doesn’t cost grip.');
        api.give({ id: 'oil', to: 'sol', kind: 'heavy', title: 'Can of lamp oil', pay: 16, story: true });
        f.gotOil = true;
      } else if (!f.metTally) {
        f.metTally = true;
        say('The new runner! I’m Tally. I sell everything a climber needs.');
        say('Glints grow out of the rock all over the Sheer. Pick them up and spend them here. The hard-to-reach ones are worth more!');
      } else say(pick(IDLE.tally, api));
      choices.push({ label: '🛒 Shop', id: 'shop' });
      break;

    case 'nib':
      if (st === STEP.CREST && !f.gotSwallow) {
        if (api.room() < 1) {
          say('Oh no, your satchel is full! Come back when there’s room. She’s very small, she doesn’t need much!');
          break;
        }
        say('You’re going to SWALLOWCREST?! Please, please take her!');
        say('I found this baby swallow on my ledge. She can’t fly yet. Keeper Ama will know her nest!');
        api.give({ id: 'crest-swallow', to: 'ama', kind: 'live', title: 'Baby swallow (Pip)', pay: 8, story: true });
        f.gotSwallow = true;
      } else say(pick(IDLE.nib, api));
      break;

    case 'wick':
      if (st === STEP.LAMP && !f.gotLens && !f.gaveLens) {
        if (api.room() < 1) {
          say('The lens won’t fit! Make some room first. (Wick) It’s VERY big. (Wisp)');
          break;
        }
        say('You’re the runner! (Wick) We made a new lens for Sol’s lamp. (Wisp)');
        say('It’s glass. (Wick) Don’t drop it. (Wisp) We MEAN it. (Both)');
        api.give({ id: 'lens', to: 'sol', kind: 'fragile', title: 'Lamp lens', pay: 16, story: true });
        f.gotLens = true;
      } else say(pick(IDLE.wick, api));
      break;

    case 'mira':
      if (st === STEP.MILE && f.spliced) {
        say('A runner! From the EAST! Nobody has crossed the Glass Mile in a whole season.');
        say('You spliced the line? Then Kite Market is open for post again! Wait till Bram hears.');
        say('You know… kite silk makes a wonderful cloak. Hold JUMP while you fall and you’ll glide like a kite. I could sell you one.');
        api.visit('kitemarket');
        api.banner('Place found', 'Kite Market');
        S.step = STEP.HOME;
      } else say(pick(IDLE.mira, api));
      choices.push({ label: '🪽 Shop', id: 'shop' });
      break;

    case 'sol':
      if (st === STEP.LAMP && !f.gaveLens && !f.gaveOil) say('The lamp’s gone dark. I need a new lens and some oil, but I can’t leave the lamp.');
      else if (st === STEP.LAMP) say('Got the other bit? I need both the lens AND the oil.');
      else say(pick(IDLE.sol, api));
      break;

    case 'fen':
      if (st === STEP.FIRST && !api.carrying('first-fen')) say(pick(['Hmph. You again.'], api));
      else say(pick(IDLE.fen, api));
      break;

    default:
      say(pick(IDLE[id] || ['Hello, runner!'], api));
  }
  return { lines, choices };
}

let pickN = 0;
function pick(list, api) {
  if (api.justDelivered) return null; // they've just said thanks: no small talk
  pickN++;
  return list[pickN % list.length];
}
