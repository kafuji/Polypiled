/**
 * Polypiled: messages that are easy to miss but matter. They get an icon in
 * the message log, and most of them stand out as a banner line in the centre
 * feed (center-feed.ts). Patterns match the raw English text the core prints;
 * important-messages.test.ts holds the real lines (with their C source) each
 * rule must and must not match.
 */

export type ImportantMessageKind = "deadly" | "danger" | "notice" | "good";

/**
 * Where the message is shown besides the log; each event has one place.
 * - line: a banner line in the centre feed.
 * - log: only the icon in the log (another HUD part already shows it,
 *   such as the mood icon over a fleeing monster); a plain centre line.
 * - levelup / enhance: the level-up burst or the skills button says it, so
 *   the centre feed leaves the line out.
 * - condition: the condition notice says it; the line gives way to the
 *   notice when one is posted with it, and is a banner line otherwise.
 */
export type ImportantMessageRoute = "line" | "log" | "levelup" | "enhance" | "condition";

export interface ImportantMessage {
  readonly kind: ImportantMessageKind;
  readonly icon: string;
  readonly route: ImportantMessageRoute;
  /**
   * The status badge this line is about (condition-help.ts key, or a key
   * prefix such as "hunger:"). For a banner line its cure goes underneath;
   * for a "condition" line, it names the notice the line gives way to.
   */
  readonly condition?: string;
}

interface Rule {
  readonly pattern: RegExp;
  readonly kind: ImportantMessageKind;
  readonly icon: string;
  readonly route?: ImportantMessageRoute;
  readonly condition?: string;
}

/** Status badges whose messages already say everything as banner lines (no separate notice). */
export const CONDITIONS_SHOWN_AS_LINES: ReadonlySet<string> = new Set([
  "cond:128", // food poisoning
  "cond:262144", // slime
  "cond:1048576", // stone
  "cond:2097152", // strangled
  "cond:16777216", // terminally ill
]);

const STONE = "cond:1048576";
const SLIME = "cond:262144";
const STRANGLED = "cond:2097152";
const ILL = "cond:16777216";

const rules: readonly Rule[] = [
  // Delayed deaths and other deadly conditions (timeout.c dialogues)
  { pattern: /\byou are slowing down\b/i, kind: "deadly", icon: "🗿", condition: STONE },
  { pattern: /\byour (?:limbs|extremities) (?:are stiffening|have turned to stone)\b/i, kind: "deadly", icon: "🗿", condition: STONE },
  { pattern: /\byou have turned to stone\b/i, kind: "deadly", icon: "🗿", condition: STONE },
  { pattern: /\byou feel deathly sick\b|\byou feel (?:much|even) worse\b/i, kind: "deadly", icon: "🤒", condition: ILL },
  { pattern: /\byour (?:illness|sickness) (?:feels worse|is severe)\b|\byou are at death's door\b/i, kind: "deadly", icon: "🤒", condition: ILL },
  { pattern: /\byou feel feverish\b/i, kind: "danger", icon: "🐺" },
  { pattern: /\bit constricts your throat\b|\b(?:begins constricting|still constricts) your\b/i, kind: "deadly", icon: "🫁", condition: STRANGLED },
  {
    pattern: /\byou find it hard to breathe\b|\byou're gasping for air\b|\byou can no longer breathe\b|\byour [a-z]+ is becoming constricted\b|\byour blood is having trouble reaching\b|\bthe pressure on your [a-z]+ increases\b|\byour consciousness is fading\b/i,
    kind: "deadly",
    icon: "🫁",
    condition: STRANGLED,
  },
  { pattern: /\byou are turning a little [a-z -]+\./i, kind: "deadly", icon: "🟢", condition: SLIME },
  { pattern: /\byour (?:limbs|extremities) are getting oozy\b|\byour skin begins to peel away\b/i, kind: "deadly", icon: "🟢", condition: SLIME },
  { pattern: /\byou are turning into an? [a-z' -]+\./i, kind: "deadly", icon: "🟢", condition: SLIME },
  { pattern: /\bswings itself around you\b/i, kind: "danger", icon: "🐍" },
  { pattern: /\b(?:is|are) (?:pulling|drowning) you\b|\bdrowns you\b/i, kind: "deadly", icon: "🌊" },
  { pattern: /\byou are being (?:crushed|choked)\b/i, kind: "danger", icon: "🐍" },
  { pattern: /\bdigests you\b|\bswallows you whole\b/i, kind: "deadly", icon: "🫧" },
  { pattern: /\bengulfs you\b|\bfolds itself around you\b|\bforward and plucks you off\b/i, kind: "danger", icon: "🫧" },
  // Lost abilities and resources
  { pattern: /^(?:goodbye|fare thee well|sayonara|aloha|farvel) level \d+\./i, kind: "danger", icon: "📉" },
  { pattern: /\byou (?:suddenly )?feel (?:very )?weak!|\byou (?:suddenly )?feel (?:innately )?weaker[.!]/i, kind: "danger", icon: "📉" },
  { pattern: /^your .+? (?:rusts?|corrodes?|rots?|smoulders?|burns?)(?: (?:further|completely))?!/i, kind: "notice", icon: "🛡" },
  // Not "You stole ..." (shoplifting) nor a T-shirt slogan read aloud ("...").
  { pattern: /^(?!you\b|["'])[^"]+? (?:stole|steals) (?!.* from )/i, kind: "danger", icon: "🫳" },
  { pattern: /\byour purse feels lighter\b|\bquickly snatches some gold from\b|\bsnatches your\b/i, kind: "danger", icon: "🫳" },
  { pattern: /\byou feel a malignant aura surround you\b/i, kind: "danger", icon: "🕳" },
  { pattern: /\byou feel (?:that|as though) [a-z' -]+ is (?:displeased|bummed)\b/i, kind: "danger", icon: "⚡" },
  { pattern: /\byou have a (?:feeling of reconciliation|hopeful feeling)\b|\byou feel partially absolved\b/i, kind: "good", icon: "🙏" },
  { pattern: /\byou feel that [a-z' -]+ is (?:well-pleased|pleased|satisfied|ticklish|full)\b/i, kind: "good", icon: "🙏" },
  { pattern: /\byou feel (?:much(?:, much)?|a lot) better\b|\byou feel completely healed\b|\byou feel restored to health\b/i, kind: "good", icon: "💚" },
  // Things to notice
  { pattern: /\byou hear the shrieks? of\b|^(?:the |an? )?[a-z' -]+ shrieks\.$/i, kind: "notice", icon: "👂" },
  { pattern: /\bturns to flee\b|\bflees from the painful light\b/i, kind: "notice", icon: "💨", route: "log" },
  { pattern: /\byou feel more confident in your\b/i, kind: "good", icon: "⚔", route: "enhance" },
  { pattern: /\bwelcome (?:back )?to experience level\b/i, kind: "good", icon: "⭐", route: "levelup" },
  { pattern: /\byou have a (?:(?:peculiarly |strangely )?sad|melancholy) feeling for a moment\b/i, kind: "danger", icon: "💔" },
  { pattern: /\byou feel (?:sad|bummed) for a moment\b|\byour leash (?:goes|falls) slack\b/i, kind: "notice", icon: "💔" },
  { pattern: /\bthe dungeon acoustics noticeably change\b|\byou feel more claustrophobic than before\b/i, kind: "notice", icon: "👂" },
  { pattern: /\bhear (?:the footsteps of a guard on patrol|someone counting (?:gold coins|money)|someone searching)\b/i, kind: "notice", icon: "💰" },
  { pattern: /\byou (?:feel|see) a strange vibration\b|\byou feel the presence of evil\b/i, kind: "notice", icon: "🕳" },
  { pattern: /\bthere is an? [a-z -]+ flash as\b/i, kind: "notice", icon: "✨" },
  { pattern: /\byou materialize (?:in|on) a different (?:location|level)\b/i, kind: "notice", icon: "🌀" },
  { pattern: /\byou (?:are beginning to )?feel hungry\.|\byou are getting the munchies\b/i, kind: "notice", icon: "🍽", route: "condition", condition: "hunger:" },
  { pattern: /\byou faint from lack of food\b/i, kind: "deadly", icon: "💫", route: "condition", condition: "hunger:" },
  { pattern: /\byou (?:are beginning to )?feel weak\.|\bneeds food, badly!|\bthe munchies are interfering with your motor capabilities\b/i, kind: "danger", icon: "🥄", route: "condition", condition: "hunger:" },
  {
    pattern: /\byou are frozen\b|\byour [a-z ]+ are frozen to the\b|\byou are motionlessly suspended\b|\bseems to be holding you\b|\byou've frozen yourself\b/i,
    kind: "danger",
    icon: "🧍",
    route: "condition",
    condition: "cond:32768",
  },
  { pattern: /\byou feel a sudden chill\b/i, kind: "notice", icon: "❄" },
];

export function classifyImportantMessage(text: string): ImportantMessage | null {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;
  for (const rule of rules) {
    if (rule.pattern.test(trimmed)) {
      return { kind: rule.kind, icon: rule.icon, route: rule.route ?? "line", ...(rule.condition ? { condition: rule.condition } : {}) };
    }
  }
  return null;
}
