// Polypiled's rule changes (docs/rule-changes.md), checked against the real
// core. Each test sets up its scene in debug mode where it needs to and
// tells the change from vanilla's behaviour.
//   node --test scripts/headless/rules.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startHeadlessGame } from './game-client.mjs';

const valkyrie = { role: 'valkyrie', race: 'human', gender: 'female', align: 'neutral' };

async function debugGame(t, options = {}) {
  const { game, observation } = await startHeadlessGame({ seed: 5, playmode: 'debug', ...valkyrie, ...options });
  t.after(() => game.close());
  return { game, observation };
}

const texts = result => result.messages.map(message => message.text);
const item = async (game, pattern) => (await game.inventory()).items.find(entry => pattern.test(entry.name));
const menuItem = (result, pattern) => result.prompt.items.find(entry => entry.isSelectable && pattern.test(entry.text));

/** Run a command that asks which item, and choose it. */
async function useItem(game, keys, pattern) {
  let result = await game.act({ keys });
  if (result.prompt.kind === 'yn' && /here/.test(result.prompt.text)) result = await game.act({ answer: 'n' }); // not the floor
  assert.equal(result.prompt.kind, 'menu', `${keys} should ask which item`);
  return game.act({ select: [{ index: menuItem(result, pattern).index }] });
}

async function wait(game, turns) {
  for (let left = turns; left > 0; left -= 20) await game.act({ keys: ['n', ...String(Math.min(20, left)), 's'] });
}

/** Wait until the game turn reaches `turn`; a monster coming into view cuts each wait short. */
async function waitUntil(game, turn) {
  for (let i = 0; i < 1000; i++) {
    const now = (await game.observe({ map: false })).turn;
    if (now >= turn) return now;
    const result = await game.act({ keys: ['n', ...String(Math.min(20, turn - now)), 's'] });
    if (result.prompt.kind !== 'command') await game.act({ dismiss: true });
    // Next to a monster it has found, the hero searches only with the m prefix.
    else if (texts(result).some(text => /Use 'm' prefix/.test(text))) await game.act({ keys: ['m', 's'] });
  }
  throw new Error(`turn ${turn} not reached (at ${(await game.observe({ map: false })).turn})`);
}

/** Like waitUntil, but the hero fights off whatever comes to attack. */
async function waitFighting(game, turn) {
  for (let i = 0; i < 3000; i++) {
    const { turn: now, hero, monsters } = await game.observe({ map: false });
    if (now >= turn) return now;
    const foe = monsters.find(monster => !monster.pet && !monster.peaceful && steps[`${monster.x - hero.x},${monster.y - hero.y}`]);
    let result;
    if (foe) {
      await game.act({ keys: ['F'] });
      result = await game.act({ move: steps[`${foe.x - hero.x},${foe.y - hero.y}`] });
    } else {
      result = await game.act({ keys: ['n', ...String(Math.min(20, turn - now)), 's'] });
    }
    if (result.prompt.kind !== 'command') await game.act({ dismiss: true });
  }
  throw new Error(`turn ${turn} not reached (at ${(await game.observe({ map: false })).turn})`);
}

/** Wish for something and return it (a wished-for item may not be identified). */
async function wishFor(game, text) {
  const before = new Set((await game.inventory()).items.map(entry => entry.id));
  await game.wish(text);
  return (await game.inventory()).items.find(entry => !before.has(entry.id));
}

/** Put on a ring of slow digestion, so long waits don't starve the hero. */
async function slowDigestion(game) {
  const ring = await wishFor(game, 'blessed ring of slow digestion');
  let result = await game.act({ inventory: { op: 'puton', item: ring.letter, hand: 'left' } });
  for (let i = 0; i < 5 && result.prompt.kind !== 'command'; i++) result = await game.act({ dismiss: true });
}

const steps = { '-1,-1': 'nw', '0,-1': 'n', '1,-1': 'ne', '-1,0': 'w', '1,0': 'e', '-1,1': 'sw', '0,1': 's', '1,1': 'se' };

/** Give the pet named by `name` the order matching `order`, waiting for it to come next to the hero. */
async function orderPet(game, name, order) {
  for (let i = 0; i < 40; i++) {
    const { hero, monsters } = await game.observe({ map: false });
    const pet = monsters.find(monster => monster.pet && name.test(monster.name ?? ''));
    const step = pet && steps[`${pet.x - hero.x},${pet.y - hero.y}`];
    if (step) {
      await game.act({ extended: 'chat' });
      const orders = await game.act({ move: step });
      if (orders.prompt.kind === 'menu') {
        return game.act({ select: [{ index: menuItem(orders, order).index }] });
      }
      if (orders.prompt.kind !== 'command') await game.act({ dismiss: true });
    } else {
      await game.act({ keys: ['s'] });
    }
  }
  throw new Error(`could not give ${name} the order ${order}`);
}

/** Open the cast menu and return the row of the spell. */
async function spellRow(game, pattern) {
  const menu = await game.act({ keys: ['Z'] });
  assert.equal(menu.prompt.kind, 'menu', 'Z lists the spells');
  return { menu, row: menuItem(menu, pattern) };
}

/** Cast force bolt upward; return everything said. */
async function castForceBolt(game) {
  const { row } = await spellRow(game, /force bolt/);
  let result = await game.act({ select: [{ index: row.index }] });
  const said = texts(result);
  if (result.prompt.kind === 'direction') result = await game.act({ move: 'up' });
  said.push(...texts(result));
  for (let i = 0; i < 5 && result.prompt.kind !== 'command'; i++) {
    result = await game.act({ dismiss: true });
    said.push(...texts(result));
  }
  return said;
}

describe('rule changes', { concurrency: true }, () => {
  test('Hunger: Hungry starts at 400 nutrition (vanilla 150)', async t => {
    const { game } = await debugGame(t);
    let hungry = null;
    for (let i = 0; i < 60 && !hungry; i++) {
      const result = await game.act({ keys: ['n', '2', '0', 's'] });
      if (result.statusChanges.hunger?.to === 'Hungry') hungry = result;
    }
    assert.ok(hungry, 'the hero gets hungry');
    const { nutrition } = (await game.reveal()).hero;
    assert.ok(nutrition <= 400 && nutrition > 380, `Hungry at ${nutrition}`);
  });

  test('Worn armor weight: armor on counts half its weight', async t => {
    const { game } = await debugGame(t);
    await game.wish('ring mail');
    const before = await game.inventory();
    const mail = before.items.find(entry => /ring mail/.test(entry.name));
    assert.equal(mail.weight, 250);
    let result = await game.act({ inventory: { op: 'wear', item: mail.letter } });
    for (let i = 0; i < 10 && result.prompt.kind !== 'command'; i++) result = await game.act({ dismiss: true });
    await wait(game, 5); // ring mail takes 5 turns to put on
    const after = await game.inventory();
    assert.equal(after.items.find(entry => entry.id === mail.id).weight, 125);
    assert.equal(after.weight, before.weight - 125);
  });

  test('Overeating: a food coma instead of choking to death', async t => {
    const { game } = await debugGame(t);
    await game.wish('3 food rations');
    const said = [];
    for (let meal = 0; meal < 2; meal++) {
      let result = await useItem(game, ['e'], /food ration/);
      for (let i = 0; i < 12 && result.prompt.kind !== 'command'; i++) {
        said.push(...texts(result));
        result = await game.act(result.prompt.kind === 'yn' ? { answer: 'y' } : { dismiss: true });
      }
      said.push(...texts(result));
    }
    assert.ok(said.includes('You pass out from overeating.'), said.join(' / '));
    assert.ok(said.includes('You come out of your food coma.'), said.join(' / '));
    assert.equal((await game.observe({ map: false })).gameOver, null, 'the hero lives');
    assert.ok((await game.reveal()).hero.nutrition > 1900, 'the meal went past full (2,000), less the turns of the coma');
  });

  test('Food spoilage: a fresh corpse is fine; an old one smells putrid before the first bite', async t => {
    const { game } = await debugGame(t);
    await game.wish('newt corpse');
    const fresh = await useItem(game, ['e'], /newt corpse/);
    assert.ok(texts(fresh).includes('This newt corpse tastes okay.'));

    await game.wish('newt corpse');
    await wait(game, 200);
    const old = await useItem(game, ['e'], /newt corpse/);
    assert.deepEqual(old.prompt, { kind: 'yn', text: 'The corpse smells putrid.  Eat it anyway?', choices: 'yn', default: 'n' });
    assert.equal((await game.act({ answer: 'n' })).prompt.kind, 'command');
    assert.ok(await item(game, /newt corpse/), 'declining leaves the corpse uneaten');
  });

  test('Food spoilage: other food keeps', async t => {
    const { game } = await debugGame(t);
    await game.wish('5 uncursed apples');
    await wait(game, 200);
    for (let apple = 0; apple < 5; apple++) {
      const result = await useItem(game, ['e'], /apple/);
      assert.equal(result.prompt.kind, 'command', 'no smell warning');
      assert.ok(!texts(result).some(text => /rotten|Blecch/.test(text)), texts(result).join(' / '));
    }
  });

  test('Power regeneration: a Wizard at XL1 regains Pw every 12 turns (vanilla 18)', async t => {
    const { game } = await debugGame(t, { role: 'wizard', race: 'human', gender: 'male', align: 'neutral' });
    let result = await game.act({ keys: ['Z'] });
    result = await game.act({ select: [{ index: menuItem(result, /force bolt/).index }] });
    if (result.prompt.kind === 'direction') result = await game.act({ move: 'up' });
    assert.ok(result.statusChanges.ene, 'casting costs Pw');
    const gains = [];
    for (let turn = 0; turn < 40; turn++) {
      const searched = await game.act({ keys: ['m', 's'] }); // m: a monster in view doesn't stop the search
      if (searched.statusChanges.ene) gains.push(Number(searched.statusChanges.time.to));
    }
    assert.ok(gains.length >= 3, `Pw came back at turns ${gains}`);
    for (let i = 1; i < gains.length; i++) assert.equal(gains[i] - gains[i - 1], 12);
  });

  test('Spell memory: a newly learned spell is forgotten after 1,500 turns unused, and then not cast at all', async t => {
    const { game } = await debugGame(t);
    await slowDigestion(game);
    const book = await wishFor(game, 'blessed spellbook of force bolt');
    let result = await useItem(game, ['r'], new RegExp(book.name.replace(/^an? /, '')));
    for (let i = 0; i < 20 && result.prompt.kind !== 'command'; i++) result = await game.act({ dismiss: true });
    await waitUntil(game, (await game.observe({ map: false })).turn + 5);

    let { row } = await spellRow(game, /force bolt/);
    assert.match(row.text, /fresh \d+%/);
    await game.act({ dismiss: true });

    await waitUntil(game, (await game.observe({ map: false })).turn + 1500);
    ({ row } = await spellRow(game, /force bolt/));
    assert.match(row.text, /\(gone\)/);
    const before = (await game.observe({ map: false })).turn;
    result = await game.act({ select: [{ index: row.index }] });
    assert.ok(texts(result).includes("You can't recall how to cast that spell."), texts(result).join(' / '));
    assert.equal((await game.observe({ map: false })).turn, before, 'no time passes');
  });

  test('Spell memory: spaced casts settle a spell a stage further', async t => {
    const { game } = await debugGame(t, { role: 'wizard', race: 'human', gender: 'male', align: 'neutral' });
    await slowDigestion(game);
    let { row } = await spellRow(game, /force bolt/);
    assert.match(row.text, /practiced 100%/, 'a starting spell begins practiced');
    await game.act({ dismiss: true });

    // A review counts a tenth of the practiced span (6,000) after the last.
    const said = [];
    for (let cast = 0; cast < 2; cast++) {
      await waitUntil(game, (await game.observe({ map: false })).turn + 610);
      said.push(...await castForceBolt(game));
    }
    assert.ok(said.includes('Your grasp of force bolt grows firmer.'), said.join(' / '));
    ({ row } = await spellRow(game, /force bolt/));
    assert.match(row.text, /seasoned 100%/);
  });

  test('Identification by obvious effect: engraving with a wand of striking names it', async t => {
    const { game } = await debugGame(t);
    await game.wish('wand of striking');
    const wand = await item(game, /wand/);
    assert.doesNotMatch(wand.name, /striking/, 'not known yet');
    let result = await useItem(game, ['E'], new RegExp(wand.name.replace(/^an? /, '')));
    const said = [];
    for (let i = 0; i < 6 && result.prompt.kind !== 'command'; i++) {
      said.push(...texts(result));
      result = await game.act(result.prompt.kind === 'yn' ? { answer: 'n' } : result.prompt.kind === 'text' ? { text: 'x' } : { dismiss: true });
    }
    said.push(...texts(result));
    assert.ok(said.includes('The wand unsuccessfully fights your attempt to write!'), said.join(' / '));
    assert.match((await game.inventory()).items.find(entry => entry.id === wand.id).name, /wand of striking/);
  });

  test('Bag of holding safety: putting a known bag of holding in one asks first', async t => {
    const { game } = await debugGame(t);
    await game.wish('bag of holding');
    await game.wish('bag of holding');
    await game.wish('blessed scroll of identify');
    const read = await useItem(game, ['r'], /scroll/);
    assert.ok(texts(read).some(text => /bag of holding/.test(text)), 'the bags are identified');
    const bags = (await game.inventory()).items.filter(entry => /bag of holding/.test(entry.name));
    assert.equal(bags.length, 2);
    const asked = await game.act({ inventory: { op: 'loot', container: bags[0].id, out: [], in: [bags[1].id] } });
    assert.equal(asked.prompt.kind, 'yn');
    assert.match(asked.prompt.text, /^Putting that inside will blow up the bag of holding\.  Do it anyway\?$/);
    await game.act({ answer: 'n' });
    assert.equal((await game.inventory()).items.filter(entry => /bag of holding/.test(entry.name)).length, 2, 'nothing blew up');
  });

  test('Polypiling: a pile fuses into a third as many objects of its class; rocks stay rocks', async t => {
    const { game } = await debugGame(t);
    await game.wish('wand of polymorph');
    await game.wish('9 daggers');
    const zapDown = async () => {
      let result = await useItem(game, ['z'], /wand/);
      if (result.prompt.kind === 'direction') result = await game.act({ move: 'down' });
      for (let i = 0; i < 6 && result.prompt.kind !== 'command'; i++) result = await game.act({ dismiss: true });
      return result;
    };
    const daggers = (await game.inventory()).items.filter(entry => /dagger/.test(entry.name)).sort((a, b) => b.quantity - a.quantity)[0];
    assert.equal(daggers.quantity, 10, 'the wished daggers join the starting one');
    await game.act({ inventory: { op: 'drop', items: [{ id: daggers.id }] } });
    const fused = await zapDown();
    assert.ok(texts(fused).includes('The pile shimmers and fuses!'));
    const here = (await game.reveal()).objects.filter(object => object.x === fused.hero.x && object.y === fused.hero.y);
    assert.equal(here.reduce((sum, object) => sum + object.quan, 0), 4, `10 daggers make 4 objects: ${here.map(object => object.name)}`);

    for (const object of (await game.inventory()).floor) await game.act({ inventory: { op: 'pickup', items: [{ id: object.id }] } });
    await game.wish('20 rocks');
    await game.act({ inventory: { op: 'drop', items: [{ id: (await item(game, /rocks/)).id }] } });
    await zapDown();
    assert.deepEqual((await game.inventory()).floor.map(object => object.name), ['20 rocks']);
  });

  test('Shop services: chatting with the shopkeeper in the shop offers identification and repairs', async t => {
    const { game } = await debugGame(t);
    await game.levelTeleport(2); // seed 5: a hardware store
    const { monsters } = await game.reveal();
    const shk = monsters.find(monster => monster.name === 'shopkeeper');
    let step;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      let result = await game.teleport(shk.x + dx, shk.y + dy);
      while (result.prompt.kind !== 'command') result = await game.act({ dismiss: true });
      const { hero } = await game.observe({ map: false });
      if (hero.x === shk.x + dx && hero.y === shk.y + dy) { step = steps[`${-dx},${-dy}`]; break; }
    }
    assert.ok(step, 'the hero stands next to the shopkeeper, inside the shop');
    await game.wish('2000 gold pieces');
    // The shopkeeper steps about by the door, so look for it before each chat.
    const chat = async () => {
      const { hero, monsters } = await game.observe({ map: false });
      const keeper = monsters.find(monster => monster.peaceful && steps[`${monster.x - hero.x},${monster.y - hero.y}`]);
      await game.act({ extended: 'chat' });
      return game.act({ move: steps[`${keeper.x - hero.x},${keeper.y - hero.y}`] });
    };
    const service = async (index, pattern) => {
      const menu = await chat();
      assert.deepEqual(menu.prompt.items.map(entry => entry.text), ['Identify an item.', 'Repair an item.', 'Just chat.']);
      const picked = await game.act({ select: [{ index: menu.prompt.items[index].index }] });
      return picked.prompt.items ? game.act({ select: [{ index: menuItem(picked, pattern).index }] }) : picked;
    };
    // Nothing to work on: the shopkeeper says so instead of staying silent.
    let result = await service(1, /./);
    assert.ok(texts(result).some(text => /nothing of yours to repair/.test(text)), texts(result).join(' / '));

    const whistle = await wishFor(game, 'uncursed magic whistle');
    result = await service(0, /whistle/);
    assert.equal(result.prompt.kind, 'yn');
    result = await game.act({ answer: 'y' });
    assert.ok(texts(result).some(text => /magic whistle/.test(text)), texts(result).join(' / '));

    await wishFor(game, 'very rusty pick-axe');
    result = await service(1, /rusty pick-axe/);
    assert.match(result.prompt.text, /^Repairing that costs 50 zorkmids/);
    result = await game.act({ answer: 'y' });
    assert.ok(!/rusty/.test((await item(game, /pick-axe/)).name), 'the rust is gone');
  });

  test('Pet orders: chatting with a pet opens its orders', async t => {
    const { game, observation } = await debugGame(t);
    const pet = observation.monsters.find(monster => monster.pet);
    const step = { '-1,-1': 'nw', '0,-1': 'n', '1,-1': 'ne', '-1,0': 'w', '1,0': 'e', '-1,1': 'sw', '0,1': 's', '1,1': 'se' }[`${pet.x - observation.hero.x},${pet.y - observation.hero.y}`];
    assert.ok(step, 'the pet starts next to the hero');
    assert.equal((await game.act({ extended: 'chat' })).prompt.kind, 'direction');
    const orders = await game.act({ move: step });
    assert.equal(orders.prompt.kind, 'menu');
    assert.equal(orders.prompt.text, 'What do you tell the little dog?');
    assert.deepEqual(orders.prompt.items.filter(entry => entry.isSelectable).map(entry => entry.text),
      ['Stay here.', 'Follow me.', 'Do as you please.', 'Guard me.', 'Go after enemies.', 'Attack anyone you like.', 'Fetch things for me.']);
    // The headings tell what the pet was last told: by default it moves as it pleases and guards the hero.
    assert.deepEqual(orders.prompt.items.filter(entry => !entry.isSelectable).map(entry => entry.text),
      ['Moving: as it pleases', 'Fighting: guarding you', 'Other orders']);
  });

  test('Pet orders: a pet guarding the hero takes on a bigger foe that attacks the hero (vanilla: it balks at foes of its level or more)', async t => {
    const { game } = await debugGame(t);
    await slowDigestion(game);
    // A fresh coyote (level 1) would balk at a brown pudding (level 5); its bite only rots leather.
    // From the middle of the small first room, both turn up inside it, not in its door.
    await game.teleport(38, 3);
    await game.createMonster('tame coyote');
    await game.createMonster('brown pudding');
    const said = [];
    const fought = () => said.some(text => /(little dog|coyote) (bites|misses) the brown pudding/.test(text));
    for (let i = 0; i < 150 && !fought(); i++) {
      let result = await game.act({ keys: ['m', 's'] });
      said.push(...texts(result));
      while (result.prompt.kind !== 'command') said.push(...texts(result = await game.act({ dismiss: true })));
    }
    assert.ok(fought(), 'a pet went for the pudding attacking the hero: ' + said.slice(-12).join(' / '));
  });

  test('Pet orders: a pet told to follow stays next to the hero (vanilla: it wanders off around the room)', async t => {
    const { game } = await debugGame(t);
    await slowDigestion(game);
    await orderPet(game, /little dog/, /Follow me/);
    let beside = 0;
    for (let i = 0; i < 40; i++) {
      await game.act({ keys: ['m', 's'] });
      const { hero, monsters } = await game.observe({ map: false });
      const dog = monsters.find(monster => monster.pet);
      if (dog && Math.max(Math.abs(dog.x - hero.x), Math.abs(dog.y - hero.y)) <= 1) beside++;
    }
    assert.ok(beside >= 36, `the dog was next to the hero on ${beside} of 40 turns`);
  });

  test('Pet orders: a pet told to go after enemies hunts down a hostile it sees', async t => {
    const { game } = await debugGame(t);
    await slowDigestion(game);
    const said = texts(await orderPet(game, /little dog/, /Go after enemies/));
    assert.ok(said.includes('The little dog looks eager for a fight.'), said.join(' / '));
    await game.createMonster('newt');
    const alive = async () => (await game.reveal()).monsters.some(monster => /newt/.test(monster.name ?? ''));
    for (let i = 0; i < 60 && await alive(); i++) {
      const result = await game.act({ keys: ['m', 's'] });
      if (result.prompt.kind !== 'command') await game.act({ dismiss: true });
    }
    assert.ok(!(await alive()), 'the dog hunted the newt down');
  });

  test("Pet orders: a pet leaves peaceful monsters alone until told it may attack them, on the hero's account (vanilla: it bites them)", async t => {
    const { game } = await debugGame(t);
    await game.createMonster('peaceful newt');
    const newtAlive = async () => (await game.reveal()).monsters.some(monster => /newt/.test(monster.name ?? '') && monster.peaceful);
    await waitUntil(game, (await game.observe({ map: false })).turn + 300);
    assert.ok(await newtAlive(), 'the dog spared the peaceful newt');
    // The first newt may have wandered out of sight; bring another one in view.
    await game.createMonster('peaceful newt');
    const said = texts(await orderPet(game, /little dog/, /Attack anyone you like/));
    const bidding = () => said.some(text => /goes for the newt at your bidding/.test(text));
    for (let i = 0; i < 300 && !bidding(); i++) {
      let result = await game.act({ keys: ['m', 's'] });
      said.push(...texts(result));
      while (result.prompt.kind !== 'command') said.push(...texts(result = await game.act({ dismiss: true })));
    }
    assert.ok(bidding(), 'told it may, the dog goes for a newt, on the hero: ' + said.join(' / '));
  });

  test('Loyalty: pets left on another level for 1,650 turns are still tame (vanilla: wild after 1,500 at most)', async t => {
    const { game, observation } = await debugGame(t);
    await slowDigestion(game);
    await game.createMonster('tame jackal');
    // Bring both pets down a level, tell them to stay there, and go back up.
    for (const name of [/little dog/, /jackal/]) await orderPet(game, name, /Follow me/);
    await game.levelTeleport(2);
    for (const name of [/little dog/, /jackal/]) await orderPet(game, name, /Stay here/);
    await game.levelTeleport(1);
    await game.teleport(observation.hero.x, observation.hero.y); // not into a vault
    await waitFighting(game, (await game.observe({ map: false })).turn + 1650);
    await game.levelTeleport(2);
    const { monsters } = await game.reveal();
    const dog = monsters.find(monster => /dog/.test(monster.name));
    const jackal = monsters.find(monster => /jackal/.test(monster.name) && monster.tame);
    assert.ok(dog?.tame, 'the starting pet never forgets');
    assert.ok(jackal, 'a jackal loses a point only every 450 turns');
  });

  test('Damage in the log: the hit carries what the hero dealt, the blow what the hero took', async t => {
    const { game } = await debugGame(t);
    const steps = { '-1,-1': 'nw', '0,-1': 'n', '1,-1': 'ne', '-1,0': 'w', '1,0': 'e', '-1,1': 'sw', '0,1': 's', '1,1': 'se' };
    const lines = [];
    let result = await game.createMonster('hill orc');
    for (let i = 0; i < 80 && !(lines.some(line => line.dealt) && lines.some(line => line.taken)); i++) {
      if (result.prompt.kind === 'game_over') break;
      const { hero, monsters } = await game.observe({ map: false });
      const orc = monsters.find(monster => !monster.pet && /orc/.test(monster.name ?? ''));
      const step = orc && steps[`${orc.x - hero.x},${orc.y - hero.y}`];
      if (!orc) result = await game.createMonster('hill orc');
      // Strike only now and then, so the orc gets its blows in too.
      else result = await game.act(step && i % 3 === 0 ? { move: step } : { keys: step ? ['m', 's'] : ['s'] });
      lines.push(...result.messages);
      while (result.prompt.kind !== 'command' && result.prompt.kind !== 'game_over') {
        result = await game.act({ dismiss: true });
        lines.push(...result.messages);
      }
    }
    const dealt = lines.filter(line => line.dealt);
    const taken = lines.filter(line => line.taken);
    assert.ok(dealt.length && taken.length, lines.map(line => line.text).join(' / '));
    for (const line of dealt) assert.match(line.text, /^You (hit|kill|smite|destroy)/, `dealt ${line.dealt}: ${line.text}`);
    for (const line of taken) assert.match(line.text, /orc/, `taken ${line.taken}: ${line.text}`);
    for (const line of lines.filter(line => /\bmiss/.test(line.text))) assert.ok(!line.dealt && !line.taken, line.text);
  });

  test('Sokoban: nothing that stays put, and no mimics, in any seed', async t => {
    const staysPut = /\b(mold|blue jelly|spotted jelly|mimic|piercer|trapper|lurker above)\b/;
    await Promise.all([1, 2, 3, 4].map(async seed => {
      const { game } = await debugGame(t, { seed });
      for (const level of ['soko4', 'soko3', 'soko2', 'soko1']) {
        await game.levelTeleport(level);
        const { monsters } = await game.reveal();
        const bad = monsters.filter(monster => monster.mimic || staysPut.test(monster.name));
        assert.deepEqual(bad.map(monster => monster.name), [], `seed ${seed} ${level}`);
      }
    }));
  });

  test("The thieves' den: just above Medusa, with a wand of wishing and the held-back tools", async t => {
    const { game } = await debugGame(t);
    await game.levelTeleport('thieves');
    const den = await game.reveal();
    await game.levelTeleport('medusa');
    assert.equal((await game.reveal()).level.dlevel, den.level.dlevel + 1);
    const names = den.objects.map(object => object.name);
    for (const name of ['wishing', 'magic lamp', 'magic whistle', 'unicorn horn']) assert.ok(names.includes(name), `stocks ${name}`);
    assert.ok(den.monsters.some(monster => monster.name === 'shopkeeper' && monster.peaceful));
    assert.ok(den.monsters.filter(monster => /^watch/.test(monster.name)).length >= 4, 'the bribed guards');
  });

  test('Mid-dungeon set pieces: a midway level at depth 13-16 holds one of the three', async t => {
    await Promise.all([5, 6, 7].map(async seed => {
      const { game } = await debugGame(t, { seed });
      const moved = await game.levelTeleport('midway');
      const depth = Number(/Dlvl:(\d+)/.exec(moved.statusChanges.leveldesc.to)[1]);
      assert.ok(depth >= 13 && depth <= 16, `depth ${depth}`);
      const { monsters, objects } = await game.reveal();
      const count = pattern => monsters.filter(monster => pattern.test(monster.name)).length;
      const battlefield = count(/elf|Elvenking/) >= 5 && count(/orc|Uruk-hai/) >= 5;
      const giantsHall = count(/giant|titan|ettin|cyclops/i) >= 15;
      const mausoleum = count(/zombie|mummy|wraith|ghost|wight|vampire|lich/) >= 5 && objects.some(object => object.name === 'chest');
      assert.ok(battlefield || giantsHall || mausoleum, `seed ${seed}: ${monsters.map(monster => monster.name)}`);
    }));
  });
});
