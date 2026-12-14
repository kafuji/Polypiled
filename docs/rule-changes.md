# Rule changes

Where Polypiled's rules differ from NetHack 5.0. Each change in the C source
is marked with a `Polypiled:` comment.

Many of them are checked against the real core by
`scripts/headless/rules.test.mjs` (`npm run test:rules`, also run in CI and on
every core build): hunger, worn armor weight, overeating, food spoilage, power
regeneration, spell memory, identification by engraving, bag of holding safety,
polypiling, pet orders, pet loyalty, Sokoban, the thieves' den and the midway
level.

## Food spoilage

Spoilage no longer comes down to a die roll at the moment of eating, and the
hero notices it before the first bite.

- **Corpses rot at a fixed pace.** Each corpse decays one stage every 25 to 44
  turns, a pace fixed for that corpse (vanilla re-rolls 10 to 29 on every
  bite). A corpse is rotten from stage 4 and tainted from stage 6, so no
  corpse is rotten before 100 turns or tainted before 150 (vanilla: 40 and
  60). Blessed and soon-to-rise corpses still count 2 stages younger and 5
  older. (`ROT_PACE_MIN`, `ROT_PACE_SPREAD` in `hack.h`;
  `corpse_rot_stage()` in `eat.c`)
- **A fresh kill is never rotten.** Vanilla gave every corpse a 1 in 7 chance
  of a "rotten" first bite whatever its age.
- **Zombies, vampires and graves leave old corpses**, rotten from the start;
  they may be tainted. (`ROTTEN_CORPSE_AGE`)
- **Mummies leave dried meat.** Their corpses start 100 turns fresher than a
  kill instead of old. (`MUMMY_CURE_AGE`)
- **Other food keeps.** Only cursed food, or food already found rotten, is
  spoiled. Vanilla gave any non-corpse food older than 30 turns a 1 in 7
  chance of being rotten.
- **The smell gives it away.** Before eating spoiled food the hero is told
  that it smells rotten, putrid (tainted) or a bit off, and is asked whether
  to eat it anyway. Stale eggs are included; tins are not, since their
  contents are seen when opened. (`food_spoilage_declined()` in `eat.c`)
- **Cursed food deceives.** A cursed corpse rots twice as fast (12 to 22
  turns a stage; vanilla counts it 2 stages older), and cursed food gives no
  warning when it has spoiled: it "looks so delicious" instead, until the
  hero has once found it rotten. Blessed food detection still sees through
  it.

## Hunger

Hunger gives more warning before it turns dangerous. The hero is Hungry at
400 nutrition or less and Weak at 100 or less (vanilla: 150 and 50), so at
one nutrition a turn Hungry lasts about 300 turns and Weak about 100 before
fainting begins (vanilla: 100 and 50). Fainting and starvation, the nutrition
limits for satiation and choking, and the nutrition of food are unchanged.
(`HUNGRY_NUTRITION`, `WEAK_NUTRITION` in `hack.h`)

## Sokoban

Nothing that stays put is generated in Sokoban, since one could settle on the
only square a boulder can pass and leave the puzzle unsolvable: no monsters
of speed 0 (molds, jellies and the like), no mimics, and no hiders such as
piercers and trappers (`stays_put()` in `makemon.c`). The two giant mimics
posing as boulders that vanilla places at random on the top level are gone
too (`soko1-*.lua`).

## Experience levels

Levels come on one smooth curve. The experience needed grows by x2.00 from
XL2 to XL3 and the growth falls steadily to about x1.28 by XL30, where
vanilla doubles every level up to XL20 and then adds 10,000,000 a level. The
early levels are a little quicker than vanilla (XL10 at 3,210 instead of
5,120), and the gap widens from there:

| Level | Polypiled | Vanilla |
|---|---|---|
| XL10 | 3,210 | 5,120 |
| XL14 (quest entry) | 27,300 | 80,000 |
| XL20 | 412,000 | 5,120,000 |
| XL30 | 10,000,000 | 100,000,000 |

Experience from kills and other sources is unchanged, and so is the quest's
XL14 entry level. Since the strongest monsters a level can generate depend
on the hero's level as well as the depth, they also turn up a little sooner.
(`uexp_table` in `exper.c`, mirrored in
`src/ui/app/status/character-fields.tsx`)

## Worn armor weight

Armor the hero has on counts for half its weight (rounded up) in the load:
body armor, cloak, helmet, gloves, boots and shirt. A shield is held and
counts in full. Armor being put on counts in full until it is on; armor
being taken off counts as worn until it is off. The object's own weight is
unchanged, so throwing, kicking and containers behave as before, and the
inventory screen shows only the weight that counts now.
(`carried_obj_weight()` in `hack.c`)

## Pets' food

Plant eaters such as horses no longer starve for want of apples and carrots.

- **Any fruit or greens is a treat** to a plant eater, as apples and carrots
  were: oranges, pears, melons, bananas, kelp fronds and eucalyptus leaves.
  Throwing one at a wild horse tames it like an apple. (`dogfood()` in
  `dog.c`)
- **Vegetarian fare is eaten when hungry.** Food rations, cram, lembas,
  pancakes and other non-meat food now count as acceptable food for plant
  eaters, as they already did for meat eaters; vanilla had plant eaters
  touch them only when starving. A food ration keeps a horse about 3,200
  turns.
- **Food underfoot is eaten when hungry.** A pet standing on acceptable food
  eats it once hungry, as it already did when stepping onto it; vanilla
  waited until it was starving. A ridden steed only ever eats what is under
  it, so dropping food while riding now feeds it in time. (`dog_invent()` in
  `dogmove.c`)

## Missiles

Arrows and other missiles that hit break about half as often, so a quiver
lasts into the middle of the game. Of the missiles that hit, these break,
by enchantment less erosion:

| Enchantment | Polypiled | Vanilla |
|---|---|---|
| -2 or worse | 2 in 3 | 4 in 5 or more |
| -1 | 1 in 2 | 3 in 4 |
| +0 | 1 in 3 | 2 in 3 |
| +1 | 1 in 4 | 1 in 2 |
| +2 | 1 in 6 | 1 in 4 |
| +3 or better | 1 in 8 | 1 in 4 |

A blessed missile survives 1 in 4 of its breaks whatever the luck (vanilla:
depending on luck for the hero, 1 in 3 for monsters). Flint and hard gems
still survive half of theirs, and missiles that miss never break. Monsters'
missiles follow the same rule, so more of them are left to pick up.
(`should_mulch_missile()` in `dothrow.c`)

## Weapon skill families

Skill with one weapon carries over to the rest of its family. A weapon is
used at one level below the best skill in its family when that is higher
than its own skill, though never above the weapon's own role limit. For a
weapon the role cannot train, that limit is Basic. #enhance lists a
restricted weapon whose family raises it to Basic, and shows the family
level next to the weapon's own. Practice still goes only to the weapon
actually used. Multishot, polearm reach and jousting still use the weapon's
own skill.

| Family | Skills |
|---|---|
| Short blades | dagger, knife |
| Swords | short sword, broadsword, long sword, two-handed sword, saber |
| Axes | axe, pick-axe |
| Blunt | club, mace, morning star, flail, hammer, quarterstaff |
| Pole weapons | polearms, spear, trident, lance |
| Bows | bow, crossbow |
| Thrown | dart, shuriken, boomerang |

Sling, whip and unicorn horn have no family. (`skill_family`,
`family_weapon_skill()` and `effective_weapon_skill()` in `weapon.c`)

## Lowered characteristics recover

A characteristic below its peak, lowered by poison, a mind flayer or the
like, comes back on its own one point at a time.

- **How fast.** Each turn a point returns with odds of 1 in (600 - 20 x Con),
  at best 1 in 50. That is about one point every 400 turns at Con 10 and
  every 240 at Con 18. Poison resistance halves the wait.
- **What heals.** Only the gap between the current value and the peak
  heals. A peak that was itself lowered stays down.
- **Sustain ability.** It does not stop the recovery, just as it does not
  stop restore ability.

(`recover_lowered_attrib()` in `attrib.c`)

## Artifacts as the secondary weapon

An artifact may be held in the off hand for two-weapon combat; vanilla
refused it as the secondary weapon. The exception is two intelligent
artifacts of different alignments, such as Excalibur and Stormbringer: they
"refuse to fight side by side", and two-weapon combat does not start, or
ends at the next attack. (`artifacts_feud()` in `artifact.c`,
`can_twoweapon()` in `wield.c`)

## Shops

- **No mimics.** Shops never generate mimics among their stock, and a random
  monster that would be placed inside a shop is rerolled if it is a mimic.
- **The shopkeeper protects customers.** A peaceful shopkeeper fights
  hostile monsters that trouble the hero inside the shop ("Nobody bothers my
  customers!"). While the hero owes money, it strikes only at what comes
  within reach and stays at the door. (`shk_defend_customer()` in `shk.c`)
- **Shops restock.** Coming back to a level after 1,000 or more turns
  refills some empty shelves with the shop's kind of goods: 15% per spot per
  1,000 turns, up to 50%. Shops with an angry or absent shopkeeper, and the
  black market, do not restock. (`restock_shops()` in `shknam.c`)
- **Shop services.** Chatting with a peaceful shopkeeper from inside the
  shop opens a menu: identify an item, repair an item, or just chat (the
  vanilla small talk, bill and credit reminders). Both services take only
  the kinds of goods the shop deals in, and the shopkeeper says so when the
  hero carries nothing that qualifies. General stores charge 1.5 times the
  fee and the black market twice. (`shk_services()` in `shk.c`)
  - *Identification*: the fee is the item's list price, at least 50. Only
    the item's kind is learned: not its blessed/cursed status, enchantment
    or charges.
  - *Repair*: removes rust, corrosion, burns and rot. The fee is half the
    item's list price, at least 25, for each level of damage.
- **Pets don't shoplift.** A pet that picks up unpaid goods inside the shop
  is stopped at the door, and the shopkeeper takes them back and puts them
  back on the shelves ("That stays in the shop!"). The goods are marked when
  picked up (`LOST_SHOPGOODS`), so goods a pet brought in from outside are
  not affected. (`shk_reclaim_from_pet()` in `shk.c`)
- **Pick-axes and steeds are welcome.** Only an invisible hero is turned
  away at the door. Digging out of a shop is already handled: the
  shopkeeper grabs the hero's pack or bills for the wall, and a wand of
  digging was never refused. (`u_entered_shop()` in `shk.c`)

## Mid-dungeon set pieces

Every game has a "midway" level at depth 13 to 16, with one of three set
pieces (`dungeon.lua`, `midway-*.lua`):

- **The battlefield.** An elven host and an orcish horde fight over open
  ground between two palisaded camps, and each camp has a war chest. The
  side of the hero's own kind is peaceful: the orcs for an orcish hero, the
  elves for everyone else. The level flag `warzone` makes elves and orcs
  attack each other on sight and march on the nearest enemy soldier within
  20 squares.
- **The giants' dining hall.** Twenty-one giants lie around a lava hearth
  amid the leftovers of a feast; three of them are awake and the rest
  asleep. There is a locked strongroom with gems.
- **The adventurers' mausoleum.** Rows of graves with epitaphs and buried
  relics, with undead about, and a haunted, locked tomb with a chest at its
  centre.

## The thieves' den

Every game has the thieves' den on the level just above Medusa. A trapped
maze surrounds a guard hall and a black market (`FENCESHOP`).

- **Prices.** It buys anything at the usual rate and sells at twice the
  usual price.
- **What it stocks.** The stock leans towards what this game has held back.
  - Kinds the hero has never seen weigh x4. Kinds seen but never carried
    weigh x2. Only magical or valuable kinds (list price 100 or more) get
    this boost.
  - Harmful kinds weigh a sixth of normal, and cheap mundane goods much
    less.
  - It never stocks dragon armor or the shield of reflection.
  - A magic lamp, a magic whistle and a unicorn horn are always stocked
    while the hero has never seen or carried that kind.
  - One second-hand wand of wishing is always on sale. It has been
    recharged once and has one charge left.
  - Some squares hold an artifact that is still unclaimed.
- **Condition of goods.** Goods are never cursed, often blessed, and never
  negatively enchanted or eroded. Weapons are mostly enchanted, by +1 to +3
  and sometimes up to +5.
- **The fence.** It goes by an alias. It is level 25 with 220 or more HP,
  and carries wands of death, sleep and lightning, healing potions and good
  armor.
- **The guards.** The guards it has bribed, captains and watchmen with
  attack wands, answer the alarm instead of the Keystone Kops. Crossing a
  guard angers the fence as well.

## Fountains

Each fountain holds one kind of water, chosen when it is made, and has one
wonder to give in its life (`fountain.c`).

- **Water.** The water is cool (40%), tepid (35%), foul (15%) or poisoned
  (10%). Drinking always gives that water's effect:
  - cool water feeds a little and heals 2d4 HP
  - tepid water feeds a little
  - foul water makes the hero vomit
  - poisoned water saps strength or hurts

  Dipping a non-cursed unicorn horn into a poisoned fountain purifies it.
- **The wonder.** Each drink or dip has a 1 in 3 chance of giving the
  fountain's one wonder. The wonder is one of:
  - self-knowledge, see invisible or monster detection
  - a gem or coins
  - a water demon, a water nymph or snakes
  - cursing, a gush, or scaring monsters

  A magic fountain's wonder is the ability boost, given with non-negative
  luck.
- **Lifting curses.** Dipping lifts a curse 4 times in 30.
- **Drying up.** A drink or dip dries the fountain 1 time in 6. A fountain
  lasts about six uses, and three in four give their wonder first. Fire and
  gremlins still dry it 1 time in 3.

## Sinks

- **The tap.** Drinking from a sink always gives a sip of tap water that
  feeds a little. About one sink in four has a tap that only runs scalding
  hot and burns for 1d6 without fire resistance.
- **Up the drain.** One drink in four also brings something up the drain:
  - a sewer rat, a potion, a ring or a water elemental
  - awful water (+1 experience)
  - sewage (vomiting) or toxic waste (polymorph)
  - a stench

  A drink breaks the pipes 1 time in 20, as before.
- **Lost rings come back.** A ring dropped down the drain is not destroyed.
  It lies under the sink, and the next time the drain backs up, the ring
  that went down first comes back. The drain backs up from kicking, from a
  potion of levitation, or from the ring result when drinking.
- **Kicking.** Kicking a sink does something 1 time in 2 (vanilla: 1 in 5).
- **New fountains.** A fountain made by breaking a sink, or by pouring
  polymorph down it, is a fresh one with its own water and an unspent
  wonder.

## Interface-side core changes

Some core changes serve Polypiled's own interface.

- **Left click.** A plain left click always moves the hero, or attacks a
  hostile monster in the way, and travels when the target is farther away.
  It never picks a context action such as "Throw something" or "Ride".
  (`cmd.c`)
- **Stepping onto objects.** Stepping onto objects the hero can see prints
  nothing; the floor panel lists the terrain, traps, engravings and objects
  there. `:` and feeling around while blind are unchanged. (`invent.c`)
- **Inventory screen.** It can drop several objects in one action, ready an
  object as the alternate weapon, and sort, giving the letters out again in
  the new order. (`win/shim/nh3d_knowledge.c`)
- **One key layout.** The core always uses the number pad layout: digits
  move, `n` prefixes a count, and `h`, `j`, `k`, `l` and `u` are help, jump,
  kick, loot and untrap. The `number_pad` option is accepted but ignored and
  is not offered in the `O` menu, so the interface never has to follow a
  mode. (`initoptions_finish()` and `optfn_number_pad()` in `options.c`)
- **Autopickup rules.** The interface's autopickup dialog replaces the
  `autopickup`, `pickup_thrown` and `pickup_types` options and the
  autopickup exceptions in one step, without taking a turn. It can also set
  a weight limit: autopickup leaves anything heavier behind (gold is never
  held back), unless an exception names it. The limit is not saved with the
  game; the interface sends the rules again at the start of every game.
  (`autopick_testobj()` in `pickup.c`, `win/shim/nh3d_knowledge.c`)
- **What the hero can tell of a monster.** For the hover label, the core
  reports for each monster the hero sees whether it is fleeing and whether
  its kind is faster than the hero, and for a monster in reach the chance
  that a melee blow lands and its damage range. The estimate uses only what
  the hero knows: the kind's base armor class rather than worn armor, no
  Luck, no unknown enchantment or blessing, no ring of increase accuracy.
  It is a forecast; the real roll does not change. (`win/shim/nh3d_knowledge.c`)
- **Level names.** The knowledge frames name more special levels (the
  Oracle, Minetown, the Mines' end, the big room, Sokoban's top, the rogue
  level, the mid-dungeon set pieces, the thieves' den, the quest goal, the
  Wizard's fake towers and the demon lairs) for the interface's level title
  cards. (`win/shim/nh3d_knowledge.c`)
- **The adventure log.** The core sends the chronicle as `#chronicle`
  shows it during play (no spoiler events), the conduct counters, and the
  achievements, so the interface can show them during play. Vanilla hides
  achievements until the game ends because some give things away; here only
  those are held back: the Mines' End luckstone and the Sokoban prize (until
  the game ends), and the Amulet of Yendor (until its type is known; the
  chronicle entry for it likewise). (`win/shim/nh3d_knowledge.c`)
- **Identify by price.** For an unidentified scroll, potion, ring, wand,
  amulet or spellbook with a shop price, the core lists the not yet
  identified types of its class that the price fits, worked out as a player
  would: from the hero's Charisma, a touristy look, the shop being a black
  market and the shopkeeper's surcharge, trying both ways what the hero
  cannot tell (the one-in-four surcharge on unidentified goods, an
  unidentified conical hat that may be a dunce cap). It changes no price.
  (`win/shim/nh3d_knowledge.c`)

## Overeating

Choking to death on food is gone. Eating past full (2,000 nutrition) puts
the hero into a food coma, helpless for 10 to 20 turns with no early waking.
The meal stops there, and what is left stays partly eaten. Breathless
heroes, and heroes with the Hunger property, still vomit instead, as
before. Swallowing an amulet of strangulation still chokes. (`choke()` in
`eat.c`)

## No mysterious force

Climbing out of Gehennom with the Amulet no longer sends the hero back down
at random. (`goto_level()` in `do.c`)

## Power regeneration

Pw comes back about half again as fast at low level, and about the same at
the top. A point returns every (38 - XL) x 4 / 12 + 3 turns, or
(38 - XL) x 3 / 12 + 3 for Wizards:

| XL | Polypiled | Vanilla | Wizard, Polypiled | Wizard, vanilla |
|---|---|---|---|---|
| 1 | 15 | 24 | 12 | 18 |
| 14 | 11 | 16 | 9 | 12 |
| 30 | 5 | 5 | 5 | 4 |

The amount restored each time is unchanged. (`regen_pw()` in `allmain.c`)

## Spell memory

A spell fades if it is not used, and settles the more it is used. Each known
spell has a memory stage, and the stage sets how many turns it is kept
without use (vanilla: 20,000 turns for every spell, with use making no
difference):

| Stage | Kept unused for | Starts here |
|---|---|---|
| Fresh | 1,500 turns | a spell learned from a book or a god |
| Familiar | 3,000 turns | |
| Practiced | 6,000 turns | the role's starting spells |
| Seasoned | 12,000 turns | |
| Mastered | never forgotten | |

- **Use keeps it.** Casting the spell, successfully or not, or rereading its
  book fills its memory back up to the stage's span.
- **Spaced use settles it.** A cast or reading at least a tenth of the
  stage's span after the previous one that counted (150, 300, 600 or 1,200
  turns) is a review; two reviews move the spell up a stage ("Your grasp of
  ... grows firmer.", "You have mastered ..."). Casting it again sooner keeps
  it in mind but does not count, so a spell takes at least about 4,500 turns
  of regular use to master.
- **Fading.** In the last fifth of its span a spell gets harder to cast, down
  to half the success chance just before it is forgotten; the vanilla
  messages about a fading spell come in the same stretch.
- **Forgotten.** A spell that runs out drops back to the first stage and
  can't be cast at all ("You can't recall how to cast that spell.", no time
  taken; vanilla lets the hero try and suffer a backfire of confusion and
  stun). Rereading its book brings it back.
- **Amnesia** forgets a spell and moves it down a stage; a mastered spell is
  kept.
- **The spell menu** shows the stage before the retention, for example
  `practiced 51%-75%`, and only the stage for a mastered spell.

The stage, the reviews and the time until the next review counts are new
fields of `struct spell`, which makes this savefile revision 1
(`SAVEFILE_REVISION_LEVEL` in `patchlevel.h`). Saves from before still load:
their spells are read in the old layout (`struct spell_rev0` in
`revision.h`) and a remembered spell starts out practiced
(`uplift_spell_rev0_to_spell()`). The save check accepts the old size of
`struct spell` only from a revision 0 file, and decides the uplift from each
file it checks (`compare_critical_bytes()` in `version.c`). The core build
workflow checks this with a Wizard's save from the shipped core.
(`age_spells()`, `spell_memory_review()`, `spelleffects_check()`,
`percent_success()` in `spell.c`)

## Item destruction

Fire, cold and lightning destroy about half as much of what the hero or a
monster carries:

- one stack at risk per 10 HP of the attack's damage (vanilla: 5)
- 1 in 6 of each stack lost (vanilla: 1 in 3)

(`destroy_items()` and `maybe_destroy_item()` in `zap.c`)

## Bag of holding safety

Putting something into a bag of holding asks first when the hero can tell
that it would blow the bag up. Both the bag and the item must be
identified. The item can be:

- a bag of holding
- a wand of cancellation or bag of tricks that may have charges
- a container the hero has looked into that holds one of these

Unknown items still blow the bag up without asking. (`mbag_danger_known()`
in `pickup.c`)

## Monsters at a glance

The game shows what anyone can tell by looking at a monster:

- **Farlook.** Farlook says how hurt a monster the hero actually sees looks:
  - uninjured
  - wounded: at least half its HP
  - badly wounded: at least 15%
  - nearly dead

  (`mon_looks_hurt()` in `pager.c`)
- **Hover label.** When the pointer rests on such a monster on the map, the
  shell shows its name and the same health word. The core sends the list
  of monsters the hero sees as the notification `shim_monster_glance`
  (`nh3d_knowledge.c`). The label is in `src/plus/monster-glance/`.

Some monsters are not described: those sensed by telepathy, warning or
detection, disguised mimics, hiders, and anything seen while hallucinating.

The hover label also tells what the hero knows of the square, top to
bottom as things stack on it:

- the top object the hero remembers there, named as farlook names it
- a trap the hero has found
- a dungeon feature: stairs, ladder, altar (with its alignment), grave,
  throne, sink or fountain
- the ground: floor, corridor, doorway, door, wall, water, lava, ice and
  so on

Only squares the hero has seen or mapped are described, and naming a
square never teaches the hero anything: no object becomes seen up close
and no artifact is discovered. While hallucinating, objects and traps are
left out. The core sends this as the notification `shim_square_glance`
(`nh3d_knowledge.c`). The label hides while the pause menu is open.
A stethoscope still gives exact figures.

## Identification by obvious effect

- **Engraving.** Engraving with a wand identifies it when no other wand has
  the same effect (`engrave.c`):
  - striking ("fights your attempt to write")
  - slow monster and speed monster
  - magic missile and cold
  - polymorph, when it rewrites an existing engraving
- **See invisible.** A potion of see invisible is identified when it shows
  the hero an invisible monster in view. (`peffect_see_invisible()` in
  `potion.c`)

## Priests read blessings

Chat with a peaceful temple priest while carrying items whose blessed or
cursed state is unknown, and the priest offers to read them all. The fee
is 20 zorkmids per such item (a stack counts once), at least 50. Accepting
tells the blessed/cursed state of everything carried, but not of container
contents. Declining goes on to the usual donation.
(`priest_reads_blessings()` in `priest.c`)

## Gehennom

- **Fewer mazes.** Half the filler levels are one of the two open cavern
  styles; the other half are one of the five maze styles. Vanilla picked
  among all seven equally. (`hellfill.lua`)
- **Mapped on arrival.** The first time the hero arrives at a filler level,
  they take in its layout at a glance, as magic mapping would. Traps,
  objects and monsters stay unknown. (`goto_level()` in `do.c`)

## Polypiling

A polymorph zap (wand or spell) changes the objects on a square together.
Coins, boulders, statues, containers and objects that resist polymorph get
the usual handling. (`polypile_mix()` in `zap.c`)

### Mixing piles

- **One object alone** changes at random, as in vanilla.
- **Two or more objects**, counting a stack's quantity, mix:
  - **Golems.** First the pile may rise as a golem of its main material.
    The chance is mass / 40 percent, at most 50%.
    - The golem is the heaviest one of that material the mass can make, so
      a bigger pile makes a stronger golem.
    - The golem takes its weight out of the pile; the rest is left
      unchanged.
  - **Taking shape.** Otherwise the class with the most objects takes shape,
    if it makes up at least half the pile. Every three objects of it become
    one, rounded up. Each new object is the dearest of several draws from
    the class:
    - 1 draw, plus one more for every doubling of the class's count
    - two more if it is all the same kind, or one more if it is all the
      same material
    - at most 9 draws

    A big pile of one kind can turn out far more valuable than it went in.
  - **Junk.** Objects of the other classes fall to junk, or the whole pile
    does when no class is half of it. So does the mass the class loses in
    fusing. Junk is rocks (80% of its mass, one rock per 10 weight) and
    worthless glass (the rest, one per weight).
- **Dead ends.** Rocks and worthless glass no longer polymorph. They mark a
  pile that has been polypiled to the end.

### Containers

A container with something in it is polymorphed on its own:

- **It becomes another container.** It keeps its contents.
- **It becomes anything else.** It trembles for a while, then bursts. The
  delay depends on the blessed/cursed state of the wand or of the potion
  dipped into; a spell counts as uncursed:

  | Source | Hero's turns before it bursts |
  |---|---|
  | Cursed | 0 to 1 |
  | Uncursed | 1 to 2 |
  | Blessed | 2 to 3 |

  Taking the contents out in time disarms it. A pet may also pick it up
  and bring it over.

When it bursts, the contents are ground to dust and the container becomes
something else of its class. The contents' real mass counts, so a packed
bag of holding makes a far bigger blast than its weight suggests. Half the
mass becomes the blast and half becomes fragments.

#### The blast

- **Spread.** The force starts on the square of the burst and the adjacent
  squares, then halves at each ring outward until nothing is left. With
  contents of 100 it is 50, 25, 12, 6, 3 and 1.
- **Damage.** Each creature it reaches takes the force as physical damage,
  so half physical damage halves it.
- **Fragile things.** A force of 10 or more breaks exposed fragile things:
  ones on the floor or carried, but not worn and not in containers. That
  covers potions, eggs, mirrors and crystal balls, but not glass wands or
  gems.
- **Obstacles.** Closed doors break at 10, boulders at 20 (into rocks), and
  diggable walls and rock at 30. Breaking one uses up that much force, and
  the rest goes on, halving as usual. An obstacle that holds stops the
  blast behind it; undiggable walls and trees always hold.
- **Crowds.** A creature passes on only half of what it would have, so a
  crowd shields what is behind it.

#### The fragments

- **Number.** 80% of the fragment mass flies out as rocks, one per 10
  weight; the rest flies out as glass shards, one per weight. Each goes in
  a random direction.
- **Damage.** A rock starts at 50 damage and a shard at 10. Each loses 1
  for every square it flies and drops when it reaches 0. A rock can cross
  most of the map; shards act as buckshot near the blast.
- **Hitting.** A fragment rolls to hit against AC like a thrown rock: it
  hits if 1d25 is under 15 + AC. A worn shield blocks one in four fragments
  that reach the hero.
- **Passing through.** A fragment passes through the first creature it
  hits. It stops in the second, which takes half damage.
- **Obstacles.** Walls, closed doors and boulders stop fragments without
  breaking.
- **Landing.** Fragments drop as worthless rocks and glass where they stop.

#### Responsibility

The hero answers for everything a burst does:

- kills, and the alignment and luck that follow from them
- angering peacefuls, shopkeepers and priests included
- shop walls and doors, billed as for digging
- shop goods destroyed inside a container on the shop floor

The burst is handled by `container_burst()`, a new object timer
(`CONTAINER_BURST`).

## Pet orders

Chat with a pet the hero can see, and after its usual noise a menu of
orders opens (`pet_orders()` in `dog.c`). It has three groups: how the pet
moves, how it fights, and other orders. The heading of each of the first
two tells what the pet was last told ("Moving: following you", "Fighting:
guarding you"). The orders are kept in spare bits of `struct edog`, so the
save layout is unchanged.

### Moving

- **Do as you please** (the default). The pet moves about as in vanilla.
- **Stay here.** The pet holds its square and still fights whatever comes
  next to it. It goes after nothing else, whatever its combat order. It is
  left behind when the hero changes level.
- **Follow me.** The pet heads straight for the hero and keeps to the
  squares next to the hero, as if just whistled for. It stops for no food
  or object on the way unless it is hungry, and goes after foes only within
  two squares of the hero. When the hero changes level, it comes
  along from anywhere on the level, not only from beside the hero, if it
  finds the way:
  - dogs always
  - cats half the time
  - horses and other u-class monsters 40% of the time
  - other pets 75% of the time

  Trapped or eating pets still stay behind.

### Fighting

In vanilla a pet bites what happens to be next to it and otherwise ignores
fights, even when the hero is being beaten next to it. Now it goes after
foes by its orders (`pet_order_target()` in `dogmove.c`):

- **Guard me** (the default). The pet goes for whatever attacked the hero
  in the last 5 turns and for hostiles next to the hero, within 8 squares
  of the hero. It takes on such a foe even at or above the level it would
  otherwise balk at, unless it has lost half its hit points. It leaves a
  meal it is eating when something next to the hero attacks ("The little
  dog leaves its meal."). Monsters that attack the hero are remembered for
  this outside the save (`note_hero_attacker()`, called from
  `mattacku()`), so after a restore pets start with a clean slate.
- **Go after enemies.** As on guard, and the pet also hunts down any
  hostile it sees within 8 squares of the hero that it dares take on.
- **Attack anyone you like.** As when told to go after enemies, and
  peaceful monsters too (see below).

On every order the pet still keeps away from what vanilla pets shun: other
pets, a floating eye it can see, a gelatinous cube, a cockatrice, a foe
whose passive attack would kill it, and peaceful quest guardians and
leaders. Below a quarter of its hit points, when fleeing, confused, leashed
or ridden, it goes after nothing. Conflict sets it on everyone as before.

- **Peaceful monsters.** Unless told to attack anyone, a pet no longer
  attacks peaceful monsters (shopkeepers, watchmen, priests, peaceful
  gnomes and the like), neither in melee nor with breath or spit. In
  vanilla it bites them whenever it feels strong enough. Told to attack
  anyone, it does; told to guard the hero or go after enemies, it stops.
  Conflict still sets a pet on everyone. A pet told to attack anyone in a
  save from before the combat orders keeps that order.
  (`spares_peaceful()` in `dogmove.c`)
  - **The owner answers for it.** A pet that goes for a peaceful monster on
    this order does so at the hero's bidding ("The little dog goes for the
    watchman at your bidding!"), and the monster reacts as if the hero had
    struck: it turns hostile and the hero loses alignment, onlookers react
    (the town watch arrests the hero), a shopkeeper gives chase, and a
    temple priest's god strikes. If the pet then kills it, by bite, breath,
    spit or thrown missile, the hero takes the penalties of the kill too:
    murder, lost luck, a slain priest or quest guardian, and the alignment
    change. A peaceful bystander caught in the pet's breath counts the same,
    as it would in the hero's own ray. The hero gets no experience for it.
    (`ordered_attack()` in `dogmove.c`; `set_ordered_attacker()` and
    `mondied()` in `mon.c`. A pet's attack, ranged ones included, lands
    within its turn, so the attack in progress is noted only while it is
    carried out. The victim is marked by a spare bit of `struct monst`.)

### Other orders

- **Fetch things for me / Stop fetching things.** While fetching, the pet
  picks things up and brings them to the hero as a well-trained pet does. It
  counts as having an apport of at least 12.
- **Take this.** This is offered only for pets that have hands and are
  neither animals nor mindless. The hero hands over an item. The pet puts
  it on if it can wear it; otherwise it keeps it and may wield it on its
  own turn. Worn items must be taken off first.

## Pet loyalty

How long a pet remembers the hero, and how it behaves, depends on what it
is. The state is kept in more spare bits of `struct edog`, so the save
layout is unchanged.

### Remembering the hero

In vanilla a pet left on another level loses one point of tameness for
every 150 turns apart, then turns wild or hostile
(`mon_catchup_elapsed_time()` in `dog.c`). Now the span depends on the pet
(`pet_memory_span()`):

| Pet | Turns apart per point of tameness |
| --- | --- |
| The starting pet | never forgets |
| A dog (domestic `d`) that has been named | never forgets |
| A horse or pony (domestic `u`) | 1,500 |
| Any other pet | 450 |

A pet that never forgets doesn't go wild from hunger either. It waits,
hungry, and starts to starve 50 turns after the hero comes back, so there is
time to feed it.

Abuse still works as in vanilla: a pet the hero keeps hurting can still
turn on the hero.

### Dogs, cats and horses met in the dungeon

A dog, cat or horse (any domestic animal) that the game picks at random,
when a level is made or a monster turns up later, is peaceful 80% of the
time, hostile 15% of the time and already tame 5% of the time (`makemon()`
in `makemon.c`). In vanilla it is peaceful only by the usual alignment
chances. The starting pet, figurines, monsters placed by special levels and
ones made by name in debug mode are not affected.

### Cats go off on their own

A tame cat (domestic `f`) that is not on a leash now and then wanders off on
its own (`pet_quirks()`, about once in 1,500 of its moves). It is then only
peaceful, for 100 to 400 turns, and comes back as tame as it was. Food
thrown to it brings it back at once. A cat left on another level while it is
away is tame again when the hero comes back, so a starting kitten is never
lost this way. Attacking it while it is away ends that: it stays angry.

### The jealous foocubus

This applies to a tame amorous demon of the opposite sex to the hero.
Demons can't be tamed unless the hero is one too, so such a pet usually
comes from a pet that was polymorphed.

- **Caresses.** Now and then, when it stands next to the hero, it starts the
  usual seduction: it asks to take off one piece of armor a turn (always
  asking, unless the hero is deaf), and when the armor is off the hero
  feels refreshed and gets back some hit points. Saying no, or walking
  away, only makes it pout. There is no bad outcome and no charge.
- **Growing attached.** Each caress, and time spent together, deepens the
  bond. Past a point it turns jealous (`foocubus_bond()`). It stops
  caressing, and the hero may notice two or three warning signs: a strangely
  fixed look, something glinting behind its back, or it whispering the
  hero's name over and over. The pet's description shows nothing of this.
- **The deadly embrace.** After that it starts a caress that looks the same
  as the others. One piece of armor comes off each turn; then it holds the
  hero tight for a turn, and then it stabs the hero through the heart. That
  kills the hero ("killed by the embrace of a jealous succubus"). If the
  hero moves away, it is at the hero's side again on its next turn. If the
  hero leaves the level, it follows from anywhere on the level.
- **Getting out.** The embrace ends only when the foocubus is put out of
  action: killed, turned to stone, or polymorphed into something else (it
  stays a pet in its new form). An amulet of life saving works as usual;
  then the foocubus dies and the embrace ends.
- **Backing out.** Saying no to a piece of armor, attacking it without
  putting it out of action, or putting it to sleep or paralysing it all
  count as backing out (`foocubus_scorn()`). It turns hostile, follows the
  hero to other levels from anywhere on the level, and no longer seduces:
  it only glares. Only a blessed scroll of taming can tame it again, even
  though it is a demon, and the scroll can still be resisted. It then
  starts again with a tameness of 1.
