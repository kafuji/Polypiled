import { type CSSProperties, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import { translateSquareName } from "../../i18n/game-ground";
import { translateMonsterName } from "../../i18n/game-monsters";
import type { GlancedMonster, MonsterHealth } from "../../runtime/monster-glance";
import { useMonsterGlance } from "./store";
import "./monster-glance.css";

const healthLabels: Record<MonsterHealth, [string, string]> = {
  uninjured: ["Uninjured", "無傷"],
  wounded: ["Wounded", "負傷"],
  "badly wounded": ["Badly wounded", "重傷"],
  "nearly dead": ["Nearly dead", "瀕死"],
};

const pointerGapPx = 14;
/** Gap above a chosen square: about half a tile at the usual zoom. */
const selectedGapPx = 28;
const menuGapPx = 6;
/** Room the label needs below a menu before it goes above it instead. */
const labelRoomPx = 96;

interface MenuBox {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Where the open tile menu is, followed each frame while `active` (the menu
 * animates in and can move); null when there is none.
 */
function useOpenTileMenu(active: boolean): MenuBox | null {
  const [box, setBox] = useState<MenuBox | null>(null);
  useEffect(() => {
    if (!active) {
      setBox(null);
      return;
    }
    let frame = 0;
    const read = (): void => {
      const menu = document.querySelector(".nh3d-context-menu");
      const rect = menu?.getBoundingClientRect();
      const next = rect && rect.width > 0 ? { left: Math.round(rect.left), top: Math.round(rect.top), bottom: Math.round(rect.bottom) } : null;
      setBox((old) =>
        old === next || (old && next && old.left === next.left && old.top === next.top && old.bottom === next.bottom) ? old : next,
      );
      frame = requestAnimationFrame(read);
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return box;
}

/** Where the label goes: beside the pointer, or for a chosen square, next to its menu or above the square. */
function labelPlacement(glance: { clientX: number; clientY: number; selected?: boolean }, menu: MenuBox | null): CSSProperties {
  if (glance.selected && menu) {
    const left = Math.max(8, Math.min(menu.left, window.innerWidth - 260));
    return menu.bottom + menuGapPx + labelRoomPx <= window.innerHeight
      ? { left, top: menu.bottom + menuGapPx }
      : { left, bottom: window.innerHeight - menu.top + menuGapPx };
  }
  const placeLeft = glance.clientX > window.innerWidth - 260;
  return {
    // A chosen square with no menu (a position cursor) keeps its label above it.
    ...(glance.selected
      ? { bottom: window.innerHeight - glance.clientY + selectedGapPx }
      : { top: glance.clientY + pointerGapPx }),
    ...(placeLeft
      ? { right: window.innerWidth - glance.clientX + pointerGapPx }
      : { left: glance.clientX + pointerGapPx }),
  };
}

function monsterTitle(monster: GlancedMonster, ja: boolean): string {
  const attitude = monster.tame ? "tame " : monster.peaceful ? "peaceful " : "";
  if (!ja) return `${attitude}${monster.name}`;
  // "little dog called Hachi": the kind is translated, the given name kept.
  const called = /^(.+?) (?:called|named) (.+)$/.exec(monster.name);
  const kind = called ? called[1] : monster.name;
  // translateMonsterName needs an article; an untranslated name stays English.
  const translated = translateMonsterName(`the ${attitude}${kind}`, "ja");
  const shown = translated === `the ${attitude}${kind}` ? `${attitude}${kind}` : translated;
  return called ? `${called[2]}という${shown}` : shown;
}

/** Polypiled: what the hero can tell of the map square under the pointer. */
export function MonsterGlanceLabel({ hidden = false }: { readonly hidden?: boolean }): JSX.Element | null {
  const { locale } = useI18n();
  const glance = useMonsterGlance();
  const menu = useOpenTileMenu(!hidden && glance?.selected === true);
  if (!glance || hidden) return null;
  const ja = locale === "ja";
  const { monster, square } = glance;
  const name = (text: string): string => translateSquareName(text, locale);
  // Top to bottom as they stack on the square: monster, object, trap, feature, ground.
  const things = square
    ? [square.object, square.trap, square.feature].filter((text): text is string => !!text)
    : [];
  return createPortal(
    <div className="nh3d-monster-glance" role="tooltip" style={labelPlacement(glance, menu)}>
      {monster && (
        <div className={`nh3d-monster-glance-row is-${monster.health.replace(/ /g, "-")}`}>
          <span className="nh3d-monster-glance-name">{monsterTitle(monster, ja)}</span>
          <span className="nh3d-monster-glance-health">{healthLabels[monster.health][ja ? 1 : 0]}</span>
        </div>
      )}
      {monster && (monster.flee || monster.fast) && (
        <div className="nh3d-monster-glance-row is-traits">
          {monster.flee && <span className="nh3d-monster-glance-trait is-flee">{ja ? "💨 逃走中" : "💨 Fleeing"}</span>}
          {monster.fast && <span className="nh3d-monster-glance-trait is-fast">{ja ? "≫ 自分より速い" : "≫ Faster than you"}</span>}
        </div>
      )}
      {monster?.hit && (
        <div className="nh3d-monster-glance-row is-hit">
          <span>{ja ? "命中" : "Hit"} {monster.hit.chance}%</span>
          <span className="nh3d-monster-glance-damage">
            {ja ? "ダメージ" : "Damage"} {monster.hit.min === monster.hit.max ? monster.hit.min : `${monster.hit.min}–${monster.hit.max}`}
          </span>
        </div>
      )}
      {things.map((text) => (
        <div key={text} className="nh3d-monster-glance-row">
          {name(text)}
        </div>
      ))}
      {square?.ground && <div className="nh3d-monster-glance-row is-ground">{name(square.ground)}</div>}
    </div>,
    document.body,
  );
}
