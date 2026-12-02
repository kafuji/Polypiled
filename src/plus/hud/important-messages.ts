/**
 * Polypiled: messages that are easy to miss but matter. They flash as a
 * banner in the middle of the screen and get an icon in the message log.
 * Patterns match the raw English text the core prints.
 */

export type ImportantMessageKind = "deadly" | "danger" | "notice" | "good";

export interface ImportantMessage {
  readonly kind: ImportantMessageKind;
  readonly icon: string;
}

interface Rule {
  readonly pattern: RegExp;
  readonly kind: ImportantMessageKind;
  readonly icon: string;
}

const rules: readonly Rule[] = [
  // Delayed deaths and other deadly conditions
  { pattern: /\byou are slowing down\b/i, kind: "deadly", icon: "🗿" },
  { pattern: /\byour limbs are stiffening\b/i, kind: "deadly", icon: "🗿" },
  { pattern: /\byour limbs have turned to stone\b/i, kind: "deadly", icon: "🗿" },
  { pattern: /\byou have turned to stone\b/i, kind: "deadly", icon: "🗿" },
  { pattern: /\byou feel (?:deathly sick|feverish)\b/i, kind: "deadly", icon: "🤒" },
  { pattern: /\byou feel (?:much|even) worse\b/i, kind: "deadly", icon: "🤒" },
  { pattern: /\bit constricts your throat\b/i, kind: "deadly", icon: "🫁" },
  { pattern: /\byou find it hard to breathe\b/i, kind: "deadly", icon: "🫁" },
  { pattern: /\byou are turning a little green\b/i, kind: "deadly", icon: "🟢" },
  { pattern: /\byour limbs are getting oozy\b/i, kind: "deadly", icon: "🟢" },
  { pattern: /\byour skin begins to peel away\b/i, kind: "deadly", icon: "🟢" },
  { pattern: /\byou are turning into a green slime\b/i, kind: "deadly", icon: "🟢" },
  { pattern: /\bswings itself around you\b/i, kind: "danger", icon: "🐍" },
  { pattern: /\b(?:is|are) (?:pulling|drowning) you\b/i, kind: "deadly", icon: "🌊" },
  { pattern: /\byou are being crushed\b/i, kind: "danger", icon: "🐍" },
  { pattern: /\byou are engulfed\b|\bengulfs you\b/i, kind: "danger", icon: "🫧" },
  { pattern: /\bdigests you\b|\byou are being digested\b/i, kind: "deadly", icon: "🫧" },
  // Lost abilities and resources
  { pattern: /\bgoodbye level\b/i, kind: "danger", icon: "📉" },
  { pattern: /\byou feel (?:very )?weak(?:er)?!/i, kind: "danger", icon: "📉" },
  { pattern: /\byour (?:weapon|armor|cloak|helmet|shield|gloves|boots) (?:rusts|corrodes|rots|burns)\b/i, kind: "notice", icon: "🛡" },
  { pattern: /\bstole\b|\bstole your\b|\bsteals?\b.*\byour\b/i, kind: "danger", icon: "🫳" },
  { pattern: /\byou feel a malignant aura\b/i, kind: "danger", icon: "🕳" },
  { pattern: /\byou feel (?:that|as though) [a-z ]+ is displeased\b/i, kind: "danger", icon: "⚡" },
  { pattern: /\byou feel guilty\b/i, kind: "danger", icon: "⚡" },
  { pattern: /\byou have a feeling of (?:reconciliation|hopefulness)\b/i, kind: "good", icon: "🙏" },
  { pattern: /\byou feel a hopeful feeling\b/i, kind: "good", icon: "🙏" },
  { pattern: /\byou feel that [a-z ]+ is (?:well-pleased|pleased|satisfied)\b/i, kind: "good", icon: "🙏" },
  { pattern: /\byou feel (?:much|a lot) better\b/i, kind: "good", icon: "💚" },
  // Things to notice
  { pattern: /\byou hear the shrieks? of\b/i, kind: "notice", icon: "👂" },
  { pattern: /\bturns to flee\b/i, kind: "notice", icon: "💨" },
  { pattern: /\byou feel more confident in your\b/i, kind: "good", icon: "⚔" },
  { pattern: /\bwelcome to experience level\b/i, kind: "good", icon: "⭐" },
  { pattern: /\byou have a sad feeling for a moment\b/i, kind: "danger", icon: "💔" },
  { pattern: /\byou feel (?:lonely|sad)\b/i, kind: "notice", icon: "💔" },
  { pattern: /\bthe dungeon acoustics noticeably change\b/i, kind: "notice", icon: "👂" },
  { pattern: /\byou hear the footsteps of a guard on patrol\b/i, kind: "notice", icon: "💰" },
  { pattern: /\byou feel (?:a strange vibration|the presence of evil)\b/i, kind: "notice", icon: "🕳" },
  { pattern: /\bthere is a (?:black|amber) flash\b/i, kind: "notice", icon: "✨" },
  { pattern: /\byou (?:are|have been) teleported\b|\byou feel a wrenching sensation\b/i, kind: "notice", icon: "🌀" },
  { pattern: /\byou are beginning to feel hungry\b/i, kind: "notice", icon: "🍽" },
  { pattern: /\byou faint from lack of food\b/i, kind: "deadly", icon: "💫" },
  { pattern: /\byou are beginning to feel weak\b/i, kind: "danger", icon: "🥄" },
  { pattern: /\byou can't move\b|\byou are frozen\b|\byou stiffen\b/i, kind: "danger", icon: "🧍" },
  { pattern: /\byou feel a sudden chill\b|\bthe air around you freezes\b/i, kind: "notice", icon: "❄" },
];

export function classifyImportantMessage(text: string): ImportantMessage | null {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;
  for (const rule of rules) {
    if (rule.pattern.test(trimmed)) return { kind: rule.kind, icon: rule.icon };
  }
  return null;
}
