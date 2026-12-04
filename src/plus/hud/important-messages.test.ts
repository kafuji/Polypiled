import { describe, expect, it } from "vitest";
import { classifyImportantMessage } from "./important-messages";

// Real lines the core prints (file:line in core/NetHack/src) and where they must end up.
const important: ReadonlyArray<readonly [string, string, string?]> = [
  ["You are slowing down.", "line", "cond:1048576"], // timeout.c:129
  ["Your extremities are stiffening.", "line", "cond:1048576"], // timeout.c:145 (no limbs)
  ["You feel deathly sick.", "line", "cond:16777216"], // potion.c:154
  ["Your sickness is severe.", "line", "cond:16777216"], // timeout.c:318
  ["You are at Death's door.", "line", "cond:16777216"], // timeout.c:319
  ["You feel feverish.", "line"], // uhitm.c:4287, lycanthropy: not a delayed death
  ["Your amulet begins constricting your throat!", "line", "cond:2097152"], // polyself.c:206
  ["You're gasping for air.", "line", "cond:2097152"], // timeout.c:280
  ["Your neck is becoming constricted.", "line", "cond:2097152"], // timeout.c:287
  ["You are turning a little sky blue-pink.", "line", "cond:262144"], // timeout.c:381, hallucinating
  ["You are turning into an Archon.", "line", "cond:262144"], // timeout.c:416, hallucinating
  ["The purple worm swallows you whole!", "line"], // mhitu.c:1345
  ["The trapper folds itself around you!", "line"], // mhitu.c:1346
  ["The giant eel drowns you...", "line"], // uhitm.c:3401
  ["Sayonara level 7.", "line"], // role.c:2149
  ["You suddenly feel weaker!", "line"], // mcastu.c:475
  ["Your gloves rust!", "line"], // trap.c:288
  ["Your cloak smoulders!", "line"], // trap.c:177
  ["The water nymph stole a +0 leather armor.", "line"], // steal.c
  ["The monkey steals a lichen corpse!", "line"], // steal.c:762
  ["Your purse feels lighter.", "line"], // steal.c:110
  ["You feel that Chih Sung-tzu is displeased.", "line"], // pray.c, hyphenated god
  ["You have a hopeful feeling.", "line"], // pray.c:2076
  ["You feel much, much better!", "line"], // sit.c:84
  ["You have a strangely sad feeling for a moment, then it passes.", "line"], // uhitm.c:3085
  ["There is an amber flash as a long sword hits the altar.", "line"], // do.c:380
  ["You materialize on a different level!", "line"], // teleport.c:1433
  ["The jackal turns to flee.", "log"], // monmove.c:518
  ["You feel more confident in your weapon skills.", "enhance"], // weapon.c
  ["Welcome back to experience level 5.", "levelup"], // exper.c:363
  ["You are beginning to feel hungry.", "condition", "hunger:"], // eat.c
  ["You feel hungry.", "condition", "hunger:"], // eat.c:3548
  ["Wizard needs food, badly!", "condition", "hunger:"], // eat.c:3561
  ["You feel weak.", "condition", "hunger:"], // eat.c:3567
  ["Your feet are frozen to the floor!", "condition", "cond:32768"], // potion.c:907
];

// Real lines that mean nothing urgent.
const plain: readonly string[] = [
  "You can't move diagonally out of an intact doorway.", // hack.c:1212
  "You can't move diagonally into an intact doorway.", // hack.c:1147
  "You can't move your leg!", // dokick.c:1306
  "You stiffen momentarily.", // potion.c:900, free action resisted
  "You stole 120 zorkmids worth of merchandise.", // shk.c:722, the hero shoplifting
  "The water nymph tries to steal your cloak but gives up.", // steal.c:476
  "You feel a malignant aura surround the magic-absorbing blade.", // sit.c:577
  "You feel lonely.", // potion.c:960, monster detection found nothing
  '"Somebody stole my Mojo!"', // read.c:415, a T-shirt slogan
  '"I couldn\'t afford this T-shirt so I stole it!"', // read.c:415
  "You feel guilty.", // read.c:1985, escaped punishment
  "You feel a wrenching sensation.", // teleport.c:1511, the teleport was resisted
  "The soldier ant is slowing down.", // worn.c:552, a monster
  "It's a wall.",
];

describe("important messages", () => {
  it.each(important.map(([text, route, condition]) => ({ text, route, condition })))("$text → $route", ({ text, route, condition }) => {
    const result = classifyImportantMessage(text);
    expect(result?.route).toBe(route);
    expect(result?.condition).toBe(condition);
  });

  it.each(plain)("%s is not important", (text) => {
    expect(classifyImportantMessage(text)).toBeNull();
  });
});
