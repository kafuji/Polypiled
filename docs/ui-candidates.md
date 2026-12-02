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

To be looked at again once the accepted ideas above have shipped.

- **Identify by price.** Narrow down what an unidentified item can be from
  the prices the hero has seen in shops.
- **Intrinsics log.** Record messages that grant an intrinsic ("You feel
  full of hot air") and list them on the character screen as "fire
  resistance (likely)".
- **Achievements and conducts.** 5.0's achievements and #conduct as an
  illustrated list, with a notice when one is earned.
- **Chronicle.** The core's chronicle as a timeline that can be opened during
  play; the score screen already has a timeline.
- **Death recap with the AI agent.** After death, show the last 20 or so
  turns of messages and the cause, and let the built-in AI agent comment on
  where the game could have been turned around.
- **First-time hints.** A one-line hint the first time the hero meets a
  fountain, altar, shop and so on; can be turned off.
- **Daily seed.** Everyone plays the same seed for the day and compares
  results through a share code.
- **Shared bones.** Bones files from other players, online.

## Not taken

- A hero face on the status bar that changes with HP, hunger and
  conditions.
