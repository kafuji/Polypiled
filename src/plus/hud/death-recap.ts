import type { GameMessageDamage, PlayerStatsSnapshot } from "../../game/ui-types";

/** Polypiled: what the death recap (DeathRecap.tsx) shows and sends to the advisor. */

/** How many turns before the end the recap covers. */
export const RECAP_TURNS = 20;
const RECAP_MAX_MESSAGES = 40;

export interface RecapLine {
  readonly turn: number | null;
  readonly text: string;
  readonly taken: number;
  readonly dealt: number;
}

/** The last turns' messages, oldest first, from the log (newest first). */
export function collectRecapLines(
  messages: readonly string[],
  turns: readonly (number | null)[],
  damage: readonly (GameMessageDamage | null)[],
): RecapLine[] {
  const lastTurn = turns.find((turn): turn is number => typeof turn === "number") ?? null;
  const lines: RecapLine[] = [];
  for (let i = 0; i < messages.length && lines.length < RECAP_MAX_MESSAGES; i++) {
    const turn = turns[i] ?? null;
    if (lastTurn !== null && turn !== null && turn < lastTurn - RECAP_TURNS) break;
    const text = String(messages[i] ?? "").trim();
    if (!text) continue;
    lines.push({ turn, text, taken: damage[i]?.taken ?? 0, dealt: damage[i]?.dealt ?? 0 });
  }
  return lines.reverse();
}

export function recapStateText(
  lines: readonly RecapLine[],
  deathMessage: string | null,
  tombstone: readonly string[],
  stats: PlayerStatsSnapshot,
): string {
  const out: string[] = [];
  out.push(`Character: ${stats.name}, experience level ${stats.level}, max HP ${stats.maxHp}, AC ${stats.armor}, alignment ${stats.alignment}`);
  out.push(`Where: ${stats.dungeon}, level ${stats.dlevel}; turn ${stats.time}; hunger "${stats.hunger || "Not Hungry"}"`);
  if (deathMessage) out.push(`Cause of death: ${deathMessage}`);
  if (tombstone.length > 0) out.push(`Tombstone:\n${tombstone.join("\n")}`);
  out.push(`The messages of the last ${RECAP_TURNS} turns, oldest first:`);
  for (const line of lines) {
    const damage = [line.taken ? `took ${line.taken}` : "", line.dealt ? `dealt ${line.dealt}` : ""].filter(Boolean).join(", ");
    out.push(`${line.turn !== null ? `T${line.turn}` : "T?"}: ${line.text}${damage ? ` [${damage}]` : ""}`);
  }
  return out.join("\n");
}

