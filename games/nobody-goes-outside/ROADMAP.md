# Nobody Goes Outside — roadmap

A first-person stealth story in **Deep Hold**, a giant underground silo with one endless spiral stair (the Coil).
The rule is simple: *nobody goes outside*. Then Kit's dad finds a photo of the outside, and the Keepers take him away.

The story is **linear**: it's built a chapter at a time, and the hub card says *Early build* (`early: true` in `src/games.js`).
**After the story is finished, Deep Hold opens up into an open world** you can roam freely (see the end of this file).

## Chapter 1 — *Lights-Down* ✅ (playable)
- [x] Intro cutscene: Dad wakes Kit in the night, banging on the door, the Keepers take Dad, a Keeper's lamp looks in (pretend to sleep!)
- [x] Kit's flat on Level 88 (Kit's room, Dad's room, kitchen), things to look at with E
- [x] Clue 1: Dad's note under the pillow
- [x] Clue 2: the photo of the outside behind the kitchen clock (turn it over for the message on the back)
- [x] The Coil: a spiral stair made by code, with bridges out to a door on every level, rails, pipes, windows, the glowing machine floor far below
- [x] The Steward's announcement over the speakers: *"Nobody goes outside."*
- [x] A Keeper with a flashlight (real light + beam + shadows) patrolling Level 86 → 87
  - It only knows where you are if it SEES you (line of sight, light, crouching, moving); noises only give it a guess
  - An eye meter that fills as it notices you, "?" when it's suspicious, caught when it's full (you restart outside the flat)
- [x] Sneak up past it to the Shift Gate on Level 86 → it's locked, and the lock runs on power… (Chapter 2 hook)
- [x] Sound made by code (hum, footsteps on metal and floors, voices under the subtitles, heartbeat when you're nearly seen)
- [x] Pause menu (sound, quality, mouse speed), saving the intro + settings
- [x] Test bot: `tools/sneaktest.mjs` (route, careless walker, runner, sneaker, fuzz) → NOBODY GOES OUTSIDE OK

## Chapter 2 — *The Works* (the machine floor)
- Go DOWN the Coil to the Works: generators, steam, catwalks, Dad's workbench
- More Keepers with different beats; hide in lockers and behind machines; throw things to make a noise somewhere else
- Find Dad's tools and his logbook (more clues about the photo)
- Cut the power: the whole Hold goes dark, the Shift Gate opens… and the Keepers get torches

## Chapter 3 — *The Greens* (the farms, middle levels)
- Grow-lamp floors full of crops: crouch in the rows to hide
- Aunt Juno, who knows more than she says
- A secret floor that isn't on any map

## Chapter 4 — *The Crown* (the wealthy top levels)
- Clean, bright, rich levels: much harder to hide in
- The Steward and the BIG SCREEN that shows the "outside" to everyone — what's really on it?
- Find where Dad was taken

## The ending
- The last door. It opens onto green hills, a path and a tree, just like in Dad's photo.

## After the story: open world
- Deep Hold becomes free-roam: go to any level, any time
- Side jobs for the people of the Hold, hidden rooms, collectibles (old photos from before)
- Go outside and explore

## Stretch ideas
- A speed-run timer
- Mobile / touch controls
- Voice acting
- More photos and notes to collect on every level
