import { KnowledgeTerrain } from "../../runtime/knowledge";

/**
 * Polypiled: first-time hints (はじめてのヒント). One line the first time
 * the hero comes across something new: a fountain they have seen, a shop
 * they walked into, a door that would not open. Triggers are only what the
 * hero saw: remembered terrain and the game's own messages. Each hint is
 * shown once per browser.
 */

export interface FirstHint {
  readonly id: string;
  readonly icon: string;
  readonly en: string;
  readonly ja: string;
}

export const TERRAIN_HINTS: ReadonlyArray<{ readonly terrain: number; readonly hint: FirstHint }> = [
  {
    terrain: KnowledgeTerrain.fountain,
    hint: {
      id: "fountain",
      icon: "⛲",
      en: "A fountain: you can #quaff from it or #dip things in it, but both are a gamble (water moccasins, water demons...).",
      ja: "泉です。#quaff で飲んだり #dip で物を浸したりできますが、どちらも賭けです（毒蛇や水の悪魔が出ることも）。",
    },
  },
  {
    terrain: KnowledgeTerrain.altar,
    hint: {
      id: "altar",
      icon: "⛩",
      en: "An altar: drop items on it to learn whether they are blessed or cursed. Stand on it and #pray or sacrifice fresh corpses with #offer.",
      ja: "祭壇です。上に物を落とすと祝福・呪いが分かります。祭壇の上で死にたての死体を #offer で捧げることもできます。",
    },
  },
  {
    terrain: KnowledgeTerrain.throne,
    hint: {
      id: "throne",
      icon: "👑",
      en: "A throne: #sit on it for a random effect, good or bad — a wish, a genie, or an electric shock.",
      ja: "玉座です。#sit で座ると良くも悪くも何かが起きます（願い、精霊、感電など）。",
    },
  },
  {
    terrain: KnowledgeTerrain.sink,
    hint: {
      id: "sink",
      icon: "🚰",
      en: "A sink: kick it for a chance at a ring or a pudding, and drop a ring into it to learn something about the ring.",
      ja: "流し台です。蹴ると指輪やプディングが出ることがあり、指輪を落とすとその効果の手がかりが得られます。",
    },
  },
  {
    terrain: KnowledgeTerrain.grave,
    hint: {
      id: "grave",
      icon: "🪦",
      en: "A grave: digging it up may turn up treasure — and its owner.",
      ja: "墓です。掘り返すと宝が出ることがありますが、持ち主も起きてきます。",
    },
  },
];

export const MESSAGE_HINTS: ReadonlyArray<{ readonly pattern: RegExp; readonly hint: FirstHint }> = [
  {
    pattern: /\bWelcome(?: again)? to .+'s /,
    hint: {
      id: "shop",
      icon: "🏪",
      en: "A shop: pick things up to see their price and pay with p. #chat with the shopkeeper to have goods identified or repaired. Leaving with unpaid goods angers the shopkeeper.",
      ja: "店です。物を拾うと値段が分かり、p で支払います。店主に #chat で話しかけると識別や修理を頼めます。代金を払わずに出ると店主が怒ります。未識別品の値段は📜冒険記録の値段メモにたまります。",
    },
  },
  {
    pattern: /^This door is locked\.$/,
    hint: {
      id: "locked-door",
      icon: "🚪",
      en: "A locked door: kick it open (Ctrl-D), or use an unlocking tool with #force or apply. Kicking a shop door angers the shopkeeper.",
      ja: "鍵のかかった扉です。蹴って開けるか（Ctrl-D）、鍵開けの道具を使います。店の扉を蹴ると店主が怒ります。",
    },
  },
  {
    pattern: /^You are beginning to feel hungry\.$/,
    hint: {
      id: "hungry",
      icon: "🍖",
      en: "Hungry: eat something soon (e). Fresh corpses of safe monsters are food too.",
      ja: "空腹です。早めに何か食べましょう（e）。安全な怪物の死にたての死体も食べられます。",
    },
  },
  {
    pattern: /^You have a little trouble lifting /,
    hint: {
      id: "burdened",
      icon: "🎒",
      en: "Burdened: you are carrying too much and move more slowly. Drop or stash something heavy.",
      ja: "荷物が重く、動きが遅くなっています。重い物を置いていきましょう。",
    },
  },
  {
    pattern: /^You try to move the boulder, but in vain\.$/,
    hint: {
      id: "boulder",
      icon: "🪨",
      en: "The boulder will not move: something is behind it. Try another side, or break it with force bolt or a pick.",
      ja: "岩が動きません。向こう側に何かあります。別の方向から押すか、ほかの手段で壊しましょう。",
    },
  },
  {
    pattern: /^You are slowing down\.$|^Your limbs are stiffening\.$/,
    hint: {
      id: "stoning",
      icon: "🗿",
      en: "You are turning to stone! Eat a lizard corpse or an acidic corpse, or pray — right now.",
      ja: "石になりかけています！ すぐにトカゲか酸性の死体を食べるか、祈ってください。",
    },
  },
  {
    pattern: /^You feel deathly sick\.$/,
    hint: {
      id: "food-poisoning",
      icon: "🤢",
      en: "Deadly food poisoning: pray, or apply a unicorn horn, before it kills you.",
      ja: "致命的な食中毒です。死ぬ前に祈るか、ユニコーンの角を使ってください。",
    },
  },
  {
    pattern: /^You feel feverish\.$/,
    hint: {
      id: "lycanthropy",
      icon: "🐺",
      en: "Feverish: you have caught lycanthropy. Prayer, holy water or a sprig of wolfsbane can cure it.",
      ja: "熱っぽいのは獣化病にかかったしるしです。祈り、聖水、トリカブトの小枝で治せます。",
    },
  },
  {
    pattern: /footsteps of a guard on patrol/,
    hint: {
      id: "vault",
      icon: "💰",
      en: "There is a closed vault full of gold on this level. If you get inside, a guard will come and ask your name.",
      ja: "この階には金貨のつまった隠し部屋があります。中に入ると衛兵が名前を聞きに来ます。",
    },
  },
];

const STORAGE_KEY = "polypiled.hints.v1";

export function loadSeenHints(): Set<string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveSeenHints(seen: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...seen]));
  } catch {
    // Blocked storage: the hints may repeat next time.
  }
}

export function resolveMessageHint(text: string): FirstHint | null {
  const trimmed = String(text || "").trim();
  return MESSAGE_HINTS.find((entry) => entry.pattern.test(trimmed))?.hint ?? null;
}
