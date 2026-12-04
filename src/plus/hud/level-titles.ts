import type { KnowledgeLevel, KnowledgeSpecialLevel } from "../../runtime/knowledge";
import type { SupportedLocale } from "../../i18n/core";
import { translateGameLocation } from "../../i18n/game-location";

/**
 * Polypiled: names for the level title cards (src/plus/hud/LevelTitleCard).
 * Only levels the core says the hero can recognize get a special name.
 */

const specialNames: Readonly<Record<KnowledgeSpecialLevel, { en: string; ja: string; sub?: { en: string; ja: string } }>> = {
  medusa: { en: "Medusa's Island", ja: "メデューサの島" },
  castle: { en: "The Castle", ja: "城" },
  valley: { en: "The Valley of the Dead", ja: "死者の谷", sub: { en: "The gates of Gehennom", ja: "ゲヘナの門" } },
  sanctum: { en: "Moloch's Sanctum", ja: "モロクの聖域" },
  ludios: { en: "Fort Ludios", ja: "ルディオス砦" },
  "vlad-tower": { en: "Vlad's Tower", ja: "ヴラドの塔" },
  "wizard-tower": { en: "The Wizard's Tower", ja: "魔法使いの塔" },
  "quest-home": { en: "The Quest Home", ja: "クエストの故郷" },
  earth: { en: "The Plane of Earth", ja: "地の界" },
  air: { en: "The Plane of Air", ja: "風の界" },
  fire: { en: "The Plane of Fire", ja: "火の界" },
  water: { en: "The Plane of Water", ja: "水の界" },
  astral: { en: "The Astral Plane", ja: "アストラル界" },
  oracle: { en: "The Oracle of Delphi", ja: "デルファイの神託所" },
  minetown: { en: "Minetown", ja: "鉱山の町" },
  "mines-end": { en: "Mines' End", ja: "鉱山の果て" },
  bigroom: { en: "The Big Room", ja: "大広間" },
  "sokoban-top": { en: "The Top of Sokoban", ja: "倉庫番の頂上" },
  rogue: { en: "A Primitive Area", ja: "原始の階" },
  battlefield: { en: "The Battlefield", ja: "戦場", sub: { en: "Elves and orcs at war", ja: "エルフとオークの戦い" } },
  "dining-hall": { en: "The Giants' Dining Hall", ja: "巨人の食堂" },
  mausoleum: { en: "The Adventurers' Mausoleum", ja: "冒険者の霊廟" },
  "thieves-den": { en: "The Thieves' Den", ja: "盗賊の巣窟", sub: { en: "A black market", ja: "闇市" } },
  "quest-goal": { en: "The Quest Goal", ja: "クエストの最深部" },
  fakewiz: { en: "A Lonely Tower", ja: "孤立した塔" },
  baalz: { en: "Baalzebub's Lair", ja: "バールゼブブの巣" },
  juiblex: { en: "Juiblex's Swamp", ja: "ジュイブレックスの沼" },
  orcus: { en: "Orcus Town", ja: "オルクスの町" },
  asmodeus: { en: "Asmodeus' Lair", ja: "アスモデウスの巣" },
};

/** The name of a special level, as the title cards show it (one table for the whole HUD). */
export function specialLevelName(level: KnowledgeSpecialLevel, locale: SupportedLocale): string {
  return specialNames[level][locale === "ja" ? "ja" : "en"];
}

export interface LevelTitle {
  readonly title: string;
  readonly subtitle: string;
  readonly special: boolean;
}

/** The branch as the level's flags tell it; the status line's name as a fallback. */
function branchName(level: KnowledgeLevel, dungeon: string): string {
  if (level.mines) return "Gnomish Mines";
  if (level.sokoban) return "Sokoban";
  if (level.gehennom) return "Gehennom";
  if (level.quest) return "Quest";
  if (level.endgame) return "Elemental Planes";
  if (level.dnum === 0) return "Dungeons of Doom";
  return String(dungeon || "").trim().replace(/^the\s+/i, "").replace(/[,:]?\s*(?:level\s+)?-?\d+\s*$/i, "");
}

export function resolveLevelTitle(
  level: KnowledgeLevel,
  dungeon: string,
  locale: SupportedLocale,
): LevelTitle {
  const lang = locale === "ja" ? "ja" : "en";
  const branch = translateGameLocation(branchName(level, dungeon), locale);
  const depth = locale === "ja" ? `地下 ${level.depth} 階` : `Dlvl ${level.depth}`;
  const special = level.specialLevel ? specialNames[level.specialLevel] : undefined;
  if (special) {
    return {
      title: special[lang],
      subtitle: special.sub ? `${special.sub[lang]} — ${depth}` : `${branch} — ${depth}`,
      special: true,
    };
  }
  return { title: branch || depth, subtitle: branch ? depth : "", special: false };
}

/** Key of a level within one game. */
export function levelKey(level: KnowledgeLevel): string {
  return `${level.dnum}:${level.dlevel}`;
}
