# UI candidates

Interface ideas that were discussed and kept for later. Rule changes live in
`rule-candidates.md`. None of these is started until it is picked. Ideas
marked "core" need a report or other change in the C source as well.

Throughout, the interface shows only what the hero could know: nothing here
may reveal hidden information such as an unknown curse or a monster's
unseen state.

## Done

Shipped on the `claude/uiux-improvement-ideas` branch. Each effect can be
turned off in the options (Display, Combat and Sound tabs).

### Information on screen

- **Status icons with explanations.** Icons on the status bar; hovering
  explains the condition and common cures; a newly gained condition pops a
  notice at the right edge. (`src/plus/hud/condition-help.ts`, `StatusBadge.tsx`)
- **Banners for important messages.** Center banners and log icons.
  (`src/plus/hud/important-messages.ts`)
- **Hit preview (core).** In the hover label for a monster in reach: chance
  to hit and damage range, from known information only.
- **Dungeon overview map.** The 🗺 button at the right edge: every level
  visited, grouped by branch, with altars, fountains, thrones, sinks and
  graves found; the remembered map of the chosen level. Shown as a list per
  branch rather than connected nodes. Shop kinds and altar alignments are
  not shown yet. (`src/plus/hud/DungeonOverview.tsx`, `level-atlas.ts`)
- **Notes on the map.** "Pin a note" in the tile menu, or click a square on
  the overview map; pins float over the square in 3D. Kept per hero name in
  the browser. Independent of #annotate.
- **Fast monster marker.** "≫" over a seen monster whose kind is faster
  than the hero.

### Controls

- **Line-of-fire preview.** For `t`, `f`, `z` and `Z`.
- **Autopickup rules in a dialog.** Options → Controls. (core)
- **One-button altar check.** A button while standing on an altar.
- **Why the hero stopped.** After a click-travel that stops short.
- **Hold to search.** Hold `s`.

### Graphics and effects

- **Level title cards.**
- **Color grading and air particles by place.**
- **Altar and prayer effects.** From the messages alone; no core change was
  needed. (`src/game/engine/effects/holy-light.ts`)
- **Impact feel.** Hit-stop, shake, low-HP pulse.
- **Monster mood icons.** Fleeing, peaceful and faster than the hero. Pets
  keep their existing heart; a hungry-pet color was dropped because the
  hero cannot see a pet's hunger.
- **Small animations.** Doors swing; dropping something raises a puff of
  dust. Chest lids and thrown arcs are not done (see below).
- **Level-up and skill notices.**

### Sound

- **Footsteps by ground.** Stone, earth (the Mines, graves), gravel
  (corridors), wood (doors, drawbridges), water, ice.
- **Ambient sound.** Fountains, sinks, throne rooms, vaults, beehives, zoos,
  barracks, swamps, the Oracle, shops and graveyards, from "You hear"
  messages, until the hero leaves the level.

### Adventure log, hints and the death recap

Shipped on the `claude/on-hold-ideas` branch.

- **Adventure log (冒険記録).** The 📜 button under the overview's: the
  chronicle as a timeline (core), achievements and conducts (core, with a
  notice when an achievement is earned; achievements that would give an
  item away are held back), intrinsic clues and price notes.
  (`src/plus/hud/Journal.tsx`, `journal-store.ts`)
- **Intrinsic clues.** Messages that come with an intrinsic ("You feel full
  of hot air." → cold resistance) are kept per hero and summed up as
  "likely" or "possibly lost"; the character screen lists the likely ones.
- **Identify by price (core).** For unidentified goods priced in a shop, the
  types the price fits; the notes narrow down as more prices are seen.
- **First-time hints.** A one-line hint the first time the hero sees a
  fountain, altar, throne, sink or grave, walks into a shop, meets a locked
  door, or gets hungry, stoned, sick and so on; once per browser, can be
  turned off. (`src/plus/hud/first-hints.ts`)
- **Death recap.** Under the tombstone: the last 20 turns' messages with the
  damage taken, and, with the in-game agent's API key, Claude's comment on
  where the game could have been turned around. (`src/plus/hud/DeathRecap.tsx`)

## Accepted, not done

- **Thrown objects in an arc.** The game already prints each square of a
  flight; an arc drawn on top would show the object twice. Needs the core to
  report a flight as a whole.
- **Chest lids.** Containers are billboards, not models.
- **Overview extras.** Shop kinds and altar alignments on the overview map.

### Kept from before

- **Act from the bottom panel.** Clicking an object listed in the bottom
  panel (where the hero stands and what lies there) picks it up, and clicking
  an engraving reads it. The panel ignores the pointer today
  (`pointer-events: none`), so this needs a decision on how it takes clicks
  without getting in the way of clicks on the map.

## On hold

Looked at again after the first round shipped, and still on hold.

- **Daily seed.** Everyone plays the same seed for the day and compares
  results through a share code. NetHack's random numbers drift apart with
  every action and levels are made when first entered, so the same seed
  only gives the same first level and starting kit; a fair race needs the
  core's random number use reworked.
- **Shared bones.** Bones files from other players, online. Needs a server,
  cheat and abuse handling; far beyond a game that runs in the browser.

## Not taken

- A hero face on the status bar that changes with HP, hunger and
  conditions.
