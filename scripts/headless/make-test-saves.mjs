// Makes the test saves in test-saves/: each scenario plays a wizard-mode
// game headlessly to a point worth trying things from, saves it with the
// core's own save command, and writes the save in the app's import format
// (Options > Saves > Import). See test-saves/README.md.
//
//   node scripts/headless/make-test-saves.mjs            all scenarios
//   node scripts/headless/make-test-saves.mjs shop pets  only these
//
// Make them again after a core change that breaks old saves.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startHeadlessGame } from "./game-client.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = join(root, "test-saves");

/** The app's save compat tag (vite.config.mts), which an import must match. */
function compatTag() {
  const match = /const wasm5CompatTag = "([^"]+)"/.exec(readFileSync(join(root, "vite.config.mts"), "utf8"));
  if (!match) throw new Error("wasm5CompatTag not found in vite.config.mts");
  return match[1];
}

const VALKYRIE = { role: "valkyrie", race: "human", gender: "female", align: "lawful" };

/** Dismiss --More-- and information windows. */
async function settle(game, result) {
  for (let i = 0; i < 30 && ["more", "info"].includes(result.prompt.kind); i++) result = await game.act({ dismiss: true });
  return result;
}

async function expectCommand(game, result, what) {
  result = await settle(game, result);
  if (result.prompt.kind !== "command") {
    throw new Error(`${what}: the game waits for ${result.prompt.kind} (${result.prompt.text ?? ""})`);
  }
  return result;
}

/** Level-teleport by a name from the ^V menu ("minetn", "oracle", "soko1" ...). */
async function goTo(game, name) {
  let result = await game.act({ keys: ["^v"] });
  result = await game.act({ text: "?" });
  const item = result.prompt.items?.find(entry => entry.isSelectable && entry.text.trim().startsWith(`${name}:`));
  if (!item) {
    await game.act({ dismiss: true });
    throw new Error(`No level "${name}" in the level teleport menu`);
  }
  result = await game.act({ select: [{ index: item.index }] });
  return expectCommand(game, result, `teleport to ${name}`);
}

async function wish(game, ...texts) {
  for (const text of texts) {
    const result = await game.wish(text);
    if (!result.messages.some(message => /^[a-zA-Z$] - |^\w - /.test(message.text) || /drops? to the floor|at your feet/i.test(message.text))) {
      throw new Error(`Wish "${text}" gave: ${result.messages.map(message => message.text).join(" / ") || "nothing"}`);
    }
    await expectCommand(game, result, `wish ${text}`);
  }
}

async function createMonsters(game, ...texts) {
  for (const text of texts) await expectCommand(game, await game.createMonster(text), `create ${text}`);
}

/** Set the experience level with #levelchange. */
async function setLevel(game, level) {
  let result = await game.act({ extended: "levelchange" });
  if (result.prompt.kind === "text") result = await game.act({ text: String(level) });
  await expectCommand(game, result, "levelchange");
}

const ARMOR = 3, RING = 4, AMULET = 5;

/** Put on every armor, ring and amulet not yet worn. */
async function wearAll(game) {
  let hand = "left";
  for (const item of (await game.inventory()).items) {
    if (item.worn || ![ARMOR, RING, AMULET].includes(item.class)) continue;
    const op = item.class === ARMOR ? "wear" : "puton";
    const action = { op, item: item.letter, ...(item.class === RING ? { hand } : {}) };
    if (item.class === RING) hand = "right";
    await expectCommand(game, await game.act({ inventory: action }), `${op} ${item.name}`);
  }
}

/** Drop items in a shop and sell them all to the shopkeeper. */
async function sellAll(game, ids) {
  let result = await game.act({ inventory: { op: "drop", items: ids.map(id => ({ id })) } });
  for (let i = 0; i < 64 && result.prompt.kind !== "command"; i++) {
    result = result.prompt.kind === "yn" ? await game.act({ answer: "y" }) : await game.act({ dismiss: true });
  }
  return expectCommand(game, result, "sell");
}

async function idsOf(game, classes) {
  return (await game.inventory()).items.filter(item => classes.includes(item.class)).map(item => item.id);
}

const SCROLL = 9, POTION = 8, SPELLBOOK = 10, WAND = 11;

/** A strong late-game kit. */
async function heroKit(game, level) {
  await setLevel(game, level);
  await wish(game,
    "blessed +3 gray dragon scale mail", "blessed +2 speed boots", "blessed +2 gauntlets of power",
    "blessed +2 helm of brilliance", "blessed +2 cloak of magic resistance",
    "blessed rustproof +3 long sword", "blessed amulet of life saving", "blessed ring of free action",
    "blessed bag of holding", "wand of striking", "wand of digging",
    "wand of cold", "blessed unicorn horn", "3 blessed scrolls of remove curse", "5 food rations",
    "2000 gold pieces");
  // The long sword goes in the right hand, in place of the spear.
  const sword = (await game.inventory()).items.find(item => /long sword/.test(item.name));
  if (sword) await expectCommand(game, await game.act({ inventory: { op: "wield", item: sword.letter } }), "wield");
  await wearAll(game);
}

const scenarios = {
  shop: {
    title: "Minetown: in the general store with unidentified goods",
    note: "Price notes (pick items up, or stand on them, and open the 📜 log), selling and buying, the temple, the fountains, Minetown's first-time hints.",
    async play(game) {
      await goTo(game, "minetn");
      const reveal = await game.reveal();
      const keepers = reveal.monsters.filter(monster => monster.name === "shopkeeper");
      // The general store: the shop with armor or weapons for sale.
      const keeper = keepers.find(candidate => reveal.objects.some(object =>
        Math.abs(object.x - candidate.x) <= 4 && Math.abs(object.y - candidate.y) <= 2 && /mail|sword|cloak|glass|axe|dagger/.test(object.name)));
      if (!keeper) throw new Error("No general store in Minetown");
      // Stand on its stock next to the shopkeeper, inside the room.
      const spot = reveal.objects
        .filter(object => Math.abs(object.x - keeper.x) <= 4 && Math.abs(object.y - keeper.y) <= 2 && !(object.x === keeper.x && object.y === keeper.y))
        .sort((a, b) => Math.abs(a.x - keeper.x) + Math.abs(a.y - keeper.y) - Math.abs(b.x - keeper.x) - Math.abs(b.y - keeper.y))[1];
      await expectCommand(game, await game.teleport(spot.x, spot.y), "teleport into the shop");
      await wish(game, "scroll", "scroll", "scroll", "2 scrolls", "scroll", "scroll", "potion", "potion", "2 potions", "potion",
        "ring", "ring", "ring", "wand", "wand", "wand", "amulet", "amulet", "spellbook", "spellbook");
      await sellAll(game, await idsOf(game, [RING, AMULET, POTION, SCROLL, SPELLBOOK, WAND]));
      await wish(game, "3000 gold pieces");
    },
  },
  sokoban: {
    title: "Sokoban: the first (entry) level",
    note: "Pushing boulders, the Sokoban rules and achievements.",
    async play(game) {
      let result = await game.act({ keys: ["^v"] });
      result = await game.act({ text: "?" });
      const levels = result.prompt.items.filter(entry => entry.isSelectable && /^\s*soko\d+:/.test(entry.text));
      await game.act({ dismiss: true });
      // The entry level is the deepest one.
      const entry = levels.map(level => ({ name: level.text.trim().split(":")[0], depth: Number(/:\s*(\d+)/.exec(level.text)[1]) }))
        .sort((a, b) => b.depth - a.depth)[0];
      if (!entry) throw new Error("No Sokoban levels in the menu");
      await goTo(game, entry.name);
    },
  },
  oracle: {
    title: "The Oracle's level, with gold for a consultation",
    note: "Fountains, centaurs, #chat with the Oracle (minor and major consultations).",
    async play(game) {
      await goTo(game, "oracle");
      await wish(game, "1500 gold pieces");
    },
  },
  "last-stand": {
    title: "A level 1 Valkyrie surrounded by soldier ants",
    note: "Hard fighting and dying: the death recap under the tombstone (answer y to \"Die?\" in wizard mode).",
    async play(game) {
      await expectCommand(game, await game.levelTeleport("4"), "teleport to level 4");
      await createMonsters(game, "soldier ant", "soldier ant", "soldier ant", "soldier ant");
    },
  },
  pets: {
    title: "A party of pets on level 3, with monsters to fight",
    note: "Pet behaviour, orders and memory; pets fighting and eating.",
    async play(game) {
      await expectCommand(game, await game.levelTeleport("3"), "teleport to level 3");
      await createMonsters(game, "tame kitten", "tame large dog", "tame pony", "tame gnome lord");
      await createMonsters(game, "jackal", "jackal", "newt", "gnome", "hill orc");
      await wish(game, "3 tripe rations", "blessed figurine of a winter wolf cub", "magic whistle");
    },
  },
  castle: {
    title: "The Castle, as a level 20 Valkyrie in late-game gear",
    note: "The drawbridge (the tune is in the ^V menu), soldiers, the wand of wishing in the tower, then the trapdoors to Gehennom.",
    async play(game) {
      await heroKit(game, 20);
      await goTo(game, "castle");
      // Arrival is anywhere on the edges; start on the west side, facing the
      // drawbridge: the open floor nearest the middle row in the first columns.
      const { terrain } = await game.reveal();
      const spots = [];
      terrain.forEach((row, y) => [...row].forEach((cell, x) => { if (cell === "." && x >= 2 && x <= 6) spots.push({ x, y }); }));
      spots.sort((a, b) => Math.abs(a.y - 10) - Math.abs(b.y - 10) || b.x - a.x);
      if (!spots.length) throw new Error("No floor on the Castle's west side");
      await expectCommand(game, await game.teleport(spots[0].x, spots[0].y), "teleport west of the Castle");
    },
  },
  "corpse-feast": {
    title: "Level 1 with corpses that grant intrinsics",
    note: "Eating for resistances and telepathy: the intrinsic clues in the log and on the character screen.",
    async play(game) {
      await wish(game, "2 floating eye corpses", "red mold corpse", "blue jelly corpse", "killer bee corpse",
        "2 tengu corpses", "fire ant corpse", "wraith corpse", "blessed unicorn horn");
    },
  },
};

async function saveArchive(game, name) {
  let result = await game.act({ keys: ["S"] });
  if (result.prompt.kind === "yn") result = await game.act({ answer: "y" });
  if (!result.messages.some(message => /Be seeing you|Saving/.test(message.text))) {
    throw new Error(`The save did not happen: ${result.messages.map(message => message.text).join(" / ")}`);
  }
  const files = (await game.saveFiles()).filter(file => /^\/save\/\d+wizard$/.test(file.path));
  if (files.length !== 1) throw new Error(`Expected one save file, found ${files.map(file => file.path).join(", ") || "none"}`);
  const timestamp = new Date().toISOString();
  return {
    format: "nh3d-save", version: 1, runtimeVersion: "5.0",
    compatTag: compatTag(), dbName: `/save-${compatTag()}`,
    name: "wizard", category: "manual", displayName: "wizard",
    playMode: "debug", initOptions: ["playmode:debug"],
    files: files.map(file => ({ key: file.path, timestamp, contents: file.contents })),
    // Not read by the app: what this save is, for people looking at the file.
    polypiledTestSave: name,
  };
}

export { goTo, wish, createMonsters, setLevel, wearAll, sellAll, settle, expectCommand, saveArchive, scenarios, VALKYRIE, outDir };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wanted = process.argv.slice(2);
  const names = wanted.length ? wanted : Object.keys(scenarios);
  mkdirSync(outDir, { recursive: true });
  for (const name of names) {
    if (!scenarios[name]) throw new Error(`Unknown scenario "${name}"; known: ${Object.keys(scenarios).join(", ")}`);
    const { game } = await startHeadlessGame({ seed: 7, playmode: "debug", ...VALKYRIE });
    try {
      await scenarios[name].play(game);
      const observation = await game.observe({ map: false });
      const archive = await saveArchive(game, name);
      writeFileSync(join(outDir, `${name}.nh3dsave`), `${JSON.stringify(archive)}\n`);
      console.log(`${name}: turn ${observation.turn}, ${observation.status?.leveldesc ?? ""}, ${archive.files[0].contents.length} bytes (base64)`);
    } finally {
      await game.close();
    }
  }
}
