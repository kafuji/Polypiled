import { CONDITIONS_SHOWN_AS_LINES } from "./important-messages";

/**
 * Polypiled: icons and short explanations for the status badges (hunger,
 * load and condition bits). Cures are general knowledge only: what usually
 * helps, never anything the hero could not know about their own state.
 */

export interface ConditionHelp {
  readonly icon: string;
  readonly en: { readonly what: string; readonly cure: string };
  readonly ja: { readonly what: string; readonly cure: string };
}

const h = (icon: string, enWhat: string, enCure: string, jaWhat: string, jaCure: string): ConditionHelp => ({
  icon,
  en: { what: enWhat, cure: enCure },
  ja: { what: jaWhat, cure: jaCure },
});

const conditionHelp: Readonly<Record<string, ConditionHelp>> = {
  // Hunger
  "hunger:satiated": h("🍖", "Full. Eating more may put you in a food coma.", "Wait before eating again.",
    "満腹。これ以上食べると食後の昏睡に陥ることがある。", "しばらく食べずに待つ。"),
  "hunger:hungry": h("🍽", "Hungry. Nothing bad happens yet.", "Eat something soon.",
    "空腹。まだ害はない。", "早めに何か食べる。"),
  "hunger:weak": h("🥄", "Weak from hunger: Strength is lowered and fainting is near.", "Eat now; praying also helps when it is safe.",
    "空腹で衰弱。腕力が下がり、気絶が近い。", "すぐ食べる。安全なら祈りでも治る。"),
  "hunger:fainting": h("💫", "Fainting from hunger: you pass out at random.", "Eat at once, or pray.",
    "空腹で気絶しかけている。ときどき意識を失う。", "ただちに食べるか祈る。"),
  "hunger:fainted": h("💫", "Passed out from hunger.", "Eat at once, or pray.",
    "空腹で気を失っている。", "ただちに食べるか祈る。"),
  // Load
  "load:burdened": h("🎒", "Burdened: you move a little slower.", "Drop or stash heavy things.",
    "重荷。移動が少し遅くなる。", "重い物を置くか袋にしまう（重さは変わらない物もある）。"),
  "load:stressed": h("🎒", "Stressed: slow, and you cannot regain HP while moving.", "Drop heavy things.",
    "圧迫。遅くなり、動いている間は HP が回復しない。", "重い物を置く。"),
  "load:strained": h("🏋", "Strained: very slow; fighting and climbing stairs are hard.", "Drop heavy things now.",
    "限界。とても遅く、戦闘や階段も苦しい。", "すぐ重い物を置く。"),
  "load:overtaxed": h("🏋", "Overtaxed: you can barely move.", "Drop heavy things now.",
    "過負荷。ほとんど動けない。", "すぐ重い物を置く。"),
  "load:overloaded": h("🏋", "Overloaded: you cannot move at all.", "Drop heavy things now.",
    "超過。まったく動けない。", "すぐ重い物を置く。"),
  // Conditions (NetHack 5.0 BL_MASK bits)
  "cond:1": h("✊", "Bare-handed: no weapon wielded.", "Wield a weapon with w.",
    "素手。武器を持っていない。", "w で武器を構える。"),
  "cond:2": h("🙈", "Blind: you cannot see, and learn things by touch.", "Wait, or take off a blindfold; a unicorn horn often helps.",
    "盲目。目が見えず、手探りで知る。", "時間が経つのを待つか目隠しを外す。ユニコーンの角がよく効く。"),
  "cond:4": h("⏳", "Busy with a multi-turn action.", "It ends by itself; a key press may interrupt it.",
    "数ターンかかる動作の最中。", "自然に終わる。キーで中断できることもある。"),
  "cond:8": h("😵", "Confused: you may move the wrong way, and scrolls act oddly.", "Wait; a unicorn horn often helps.",
    "混乱。移動の向きが狂い、巻物の効果も変わる。", "待つ。ユニコーンの角がよく効く。"),
  "cond:16": h("🔇", "Deaf: you hear nothing.", "Wait; a unicorn horn often helps.",
    "聴覚を失っている。音が聞こえない。", "待つ。ユニコーンの角がよく効く。"),
  "cond:32": h("⛓", "Chained to an iron ball.", "Remove the curse, or carry the ball.",
    "鉄球につながれている。", "解呪するか、鉄球を持ち歩く。"),
  "cond:64": h("🕊", "Flying: you pass over water, lava and traps on the floor.", "",
    "飛行中。水・溶岩・床の罠の上を越えられる。", ""),
  "cond:128": h("☠", "Food poisoning: fatal unless cured soon.", "Pray, apply a unicorn horn, or use a cure such as a potion of healing.",
    "食中毒。すぐ治さないと死ぬ。", "祈る、ユニコーンの角を使う、治癒の薬などで治す。"),
  "cond:256": h("✨", "Glowing hands: your next melee hit confuses the target.", "",
    "手が光っている。次に素手や武器で当てた相手を混乱させる。", ""),
  "cond:512": h("🫳", "Grabbed by a monster.", "Kill it or get it to let go.",
    "モンスターにつかまれている。", "倒すか、放させる。"),
  "cond:1024": h("🌈", "Hallucinating: monsters and objects look like something else.", "Wait; a unicorn horn often helps.",
    "幻覚。モンスターや物が別の物に見える。", "待つ。ユニコーンの角がよく効く。"),
  "cond:2048": h("🫳", "Held by a monster.", "Kill it, or escape by teleporting.",
    "モンスターに捕まっている。", "倒すか、テレポートで逃げる。"),
  "cond:4096": h("🧊", "Standing on ice: you may slip.", "Step off the ice.",
    "氷の上。滑ることがある。", "氷から降りる。"),
  "cond:8192": h("🔥", "In lava: deadly without fire resistance.", "Get out at once.",
    "溶岩の中。耐火がなければ命取り。", "ただちに出る。"),
  "cond:16384": h("🎈", "Levitating: you float, and cannot pick up things or use stairs.", "Wait, or remove the levitation item if it is not cursed.",
    "浮遊中。物を拾えず、階段も使えない。", "待つか、呪われていなければ浮遊の装備を外す。"),
  "cond:32768": h("🧍", "Paralyzed: you cannot act.", "Nothing to do but wait; free action prevents it.",
    "麻痺。行動できない。", "待つしかない。自由行動で防げる。"),
  "cond:65536": h("🐎", "Riding a steed.", "",
    "騎乗中。", ""),
  "cond:131072": h("💤", "Asleep: you cannot act.", "Wait; sleep resistance prevents it.",
    "眠っている。行動できない。", "待つ。睡眠耐性で防げる。"),
  "cond:262144": h("🟢", "Turning into green slime: fatal unless cured.", "Burn it off with fire, or pray; act fast.",
    "スライム化が進んでいる。治さないと死ぬ。", "火で焼く、祈るなど、急いで治す。"),
  "cond:524288": h("🫧", "Slippery fingers: you may drop what you wield.", "Wait.",
    "指が滑る。構えた物を落とすことがある。", "待つ。"),
  "cond:1048576": h("🗿", "Turning to stone: fatal in a few turns.", "Eat a lizard corpse or acidic food, or pray; act at once.",
    "石化が進んでいる。数ターンで死ぬ。", "トカゲの死体か酸性の物を食べるか祈る。ただちに。"),
  "cond:2097152": h("🫁", "Being strangled: fatal in a few turns.", "Remove what is strangling you, or pray.",
    "首が絞まっている。数ターンで死ぬ。", "首を絞めている物を外すか祈る。"),
  "cond:4194304": h("💫", "Stunned: you stagger in random directions.", "Wait; a unicorn horn often helps.",
    "朦朧。でたらめな方向へよろめく。", "待つ。ユニコーンの角がよく効く。"),
  "cond:8388608": h("🌊", "Underwater.", "Get out of the water.",
    "水中にいる。", "水から出る。"),
  "cond:16777216": h("🤒", "Terminally ill: fatal unless cured.", "Pray, apply a unicorn horn, or drink a potion of healing.",
    "不治の病。治さないと死ぬ。", "祈る、ユニコーンの角を使う、治癒の薬などで治す。"),
  "cond:33554432": h("🪢", "Tethered to something.", "Free yourself.",
    "何かにつながれている。", "ほどく。"),
  "cond:67108864": h("🪤", "Trapped: you are stuck for a while.", "Keep trying to move out.",
    "罠にかかって動けない。", "抜け出すまで移動を試み続ける。"),
  "cond:134217728": h("😶", "Unconscious: you cannot act.", "Wait.",
    "意識がない。行動できない。", "待つ。"),
  "cond:268435456": h("🦵", "Wounded legs: you cannot kick or ride well, and carry less.", "Wait, or quaff healing.",
    "脚を痛めている。蹴りや騎乗がうまくできず、運べる量も減る。", "待つか、治癒の薬を飲む。"),
  "cond:536870912": h("🤝", "Holding a monster.", "Let it go or kill it.",
    "モンスターをつかんでいる。", "放すか倒す。"),
};

export function resolveConditionHelp(key: string | undefined): ConditionHelp | null {
  if (!key) return null;
  return Object.prototype.hasOwnProperty.call(conditionHelp, key) ? conditionHelp[key] : null;
}

/**
 * Badges that the hero should notice the moment they appear. While the
 * centre feed draws banners (Options: HUD banners), the deadly countdowns
 * are left to their messages, shown as banners with the cure underneath
 * (important-messages.ts).
 */
export function isConditionWorthANotice(key: string | undefined, { bannersShown = true }: { bannersShown?: boolean } = {}): boolean {
  if (!key || (bannersShown && CONDITIONS_SHOWN_AS_LINES.has(key))) return false;
  return key !== "cond:1" && key !== "cond:4" && key !== "cond:65536" && key !== "load:unencumbered" && key !== "hunger:satiated";
}
