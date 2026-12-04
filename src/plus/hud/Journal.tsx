import { useEffect, useMemo, useRef, useState } from "react";
import { PlusModal } from "../ui/PlusModal";
import { amendNotification, notify } from "./notification-host";
import { useHudStore } from "./hud-bus";
import { specialLevelName } from "./level-titles";
import { translateGameLocation } from "../../i18n/game-location";
import { useI18n } from "../../i18n";
import type { SupportedLocale } from "../../i18n/core";
import { presentGameMessage } from "../../i18n/message-presentation";
import { translateChronicleEvent } from "../../i18n/report-text";
import { translateInventoryItem } from "../../i18n/inventory-text";
import { translatePlayerRank } from "../../i18n/player-title";
import {
  INTRINSIC_LABELS,
  LL_MAJOR_FLAGS,
  PRICE_CLASS_LABEL,
  PRICE_CLASS_PREFIX,
  removePriceNote,
  setJournalOpen,
  setJournalTab,
  summarizeClues,
  useJournalStore,
  type JournalAchievement,
  type JournalConduct,
  type JournalTab,
  type PriceNote,
} from "./journal-store";

/**
 * Polypiled: the adventure log (冒険記録) and the notice for a new
 * achievement. Opened from the 📜 button under the dungeon overview's.
 */

// ---------------------------------------------------------------------------
// Achievements

const ACHIEVEMENTS: Readonly<Record<number, { icon: string; en: string; ja: string }>> = {
  1: { icon: "🔔", en: "Acquired the Bell of Opening", ja: "開門の鐘を手に入れた" },
  2: { icon: "🔥", en: "Entered Gehennom", ja: `${translateGameLocation("Gehennom", "ja")}に入った` },
  3: { icon: "🕯", en: "Acquired the Candelabrum of Invocation", ja: "招来の燭台を手に入れた" },
  4: { icon: "📕", en: "Acquired the Book of the Dead", ja: "死者の書を手に入れた" },
  5: { icon: "✴", en: "Performed the invocation", ja: "儀式を執り行った" },
  6: { icon: "📿", en: "Acquired the Amulet of Yendor", ja: "イェンダーの魔除けを手に入れた" },
  7: { icon: "🌪", en: "Entered the Elemental Planes", ja: `${translateGameLocation("Elemental Planes", "ja")}に入った` },
  8: { icon: "✨", en: "Entered the Astral Plane", ja: `${specialLevelName("astral", "ja")}に入った` },
  9: { icon: "👑", en: "Ascended", ja: "昇天した" },
  12: { icon: "🐍", en: "Killed Medusa", ja: "メデューサを倒した" },
  15: { icon: "⛏", en: "Entered the Gnomish Mines", ja: `${translateGameLocation("Gnomish Mines", "ja")}に入った` },
  16: { icon: "🏘", en: `Reached ${specialLevelName("minetown", "en")}`, ja: `${specialLevelName("minetown", "ja")}に着いた` },
  17: { icon: "🏪", en: "Entered a shop", ja: "店に入った" },
  18: { icon: "⛪", en: "Entered a temple", ja: "神殿に入った" },
  19: { icon: "🔮", en: "Consulted the Oracle", ja: "神託を受けた" },
  20: { icon: "📖", en: "Read a Discworld novel", ja: "ディスクワールドの小説を読んだ" },
  21: { icon: "📦", en: "Entered Sokoban", ja: `${translateGameLocation("Sokoban", "ja")}に入った` },
  22: { icon: "🏟", en: "Entered the Big Room", ja: `${specialLevelName("bigroom", "ja")}に入った` },
  31: { icon: "🎵", en: "Learned the castle drawbridge's tune", ja: "城の跳ね橋の調べを知った" },
};

/** Achievements for reaching a level: they join that level's title card. */
const PLACE_ACHIEVEMENTS: ReadonlySet<number> = new Set([2, 7, 8, 15, 16, 21, 22]);

const isRankAchievement = (id: number): boolean => id >= 23 && id <= 30;

const RANK_LEVELS = [3, 6, 10, 14, 18, 22, 26, 30];

export function achievementText(achievement: JournalAchievement, locale: SupportedLocale): { icon: string; text: string } | null {
  const ja = locale === "ja";
  if (achievement.id >= 23 && achievement.id <= 30) {
    const level = RANK_LEVELS[achievement.id - 23];
    const rank = achievement.rank ?? "";
    return {
      icon: "🎖",
      text: ja
        ? `${translatePlayerRank(rank, locale)}の称号を得た（レベル${level}）`
        : `Attained the rank of ${rank} (level ${level})`,
    };
  }
  const entry = ACHIEVEMENTS[achievement.id];
  if (!entry) return null;
  return { icon: entry.icon, text: ja ? entry.ja : entry.en };
}

// ---------------------------------------------------------------------------
// Conducts

const CONDUCTS: ReadonlyArray<{
  readonly key: Exclude<keyof JournalConduct, "blind" | "nudist">;
  readonly en: string;
  readonly ja: string;
  readonly brokenEn: string;
  readonly brokenJa: string;
}> = [
  { key: "food", en: "Foodless", ja: "断食", brokenEn: "ate", brokenJa: "食べた" },
  { key: "unvegan", en: "Vegan", ja: "完全菜食", brokenEn: "ate animal products", brokenJa: "動物性の物を食べた" },
  { key: "unvegetarian", en: "Vegetarian", ja: "菜食", brokenEn: "ate meat", brokenJa: "肉を食べた" },
  { key: "gnostic", en: "Atheist", ja: "無神論", brokenEn: "dealt with the gods", brokenJa: "神と関わった" },
  { key: "weaphit", en: "Never hit with a wielded weapon", ja: "武器で攻撃しない", brokenEn: "hit with a weapon", brokenJa: "武器で攻撃した" },
  { key: "killer", en: "Pacifist", ja: "平和主義", brokenEn: "killed", brokenJa: "殺した" },
  { key: "literate", en: "Illiterate", ja: "文盲", brokenEn: "read", brokenJa: "読んだ" },
  { key: "polypiles", en: "Never polymorphed an object", ja: "物を変化させない", brokenEn: "polymorphed objects", brokenJa: "物を変化させた" },
  { key: "polyselfs", en: "Never changed form", ja: "自分を変化させない", brokenEn: "changed form", brokenJa: "変化した" },
  { key: "wishes", en: "Wishless", ja: "願わない", brokenEn: "wished", brokenJa: "願った" },
  { key: "wisharti", en: "Never wished for an artifact", ja: "アーティファクトを願わない", brokenEn: "wished for artifacts", brokenJa: "アーティファクトを願った" },
  { key: "genocides", en: "Genocideless", ja: "抹殺しない", brokenEn: "genocided", brokenJa: "抹殺した" },
  { key: "pets", en: "Petless", ja: "ペットを持たない", brokenEn: "had pets", brokenJa: "ペットを得た" },
  { key: "sokocheat", en: "Kept Sokoban's rules", ja: "倉庫番の決まりを守る", brokenEn: "broke Sokoban's rules", brokenJa: "倉庫番の決まりを破った" },
];

// ---------------------------------------------------------------------------
// Price notes

function appearanceName(note: PriceNote): string {
  switch (note.objectClass) {
    case 4:
      return `${note.look} ring`;
    case 5:
      return `${note.look} amulet`;
    case 8:
      return `${note.look} potion`;
    case 9:
      return `scroll labeled ${note.look}`;
    case 10:
      return `${note.look} spellbook`;
    case 11:
      return `${note.look} wand`;
    default:
      return note.look;
  }
}

function typeName(objectClass: number, name: string): string {
  return `${PRICE_CLASS_PREFIX[objectClass] ?? ""}${name}`;
}

// ---------------------------------------------------------------------------

export function JournalButton() {
  const { locale } = useI18n();
  const hasCore = useJournalStore((state) => state.core !== null || state.clues.length > 0);
  if (!hasCore) return null;
  return (
    <button
      className="nh3d-hud-journal-button"
      type="button"
      title={locale === "ja" ? "冒険記録" : "Adventure log"}
      onClick={() => setJournalOpen(true)}
    >
      📜
    </button>
  );
}

const TABS: ReadonlyArray<{ tab: JournalTab; en: string; ja: string }> = [
  { tab: "chronicle", en: "Chronicle", ja: "年代記" },
  { tab: "achievements", en: "Achievements & conducts", ja: "実績とコンダクト" },
  { tab: "intrinsics", en: "Intrinsic clues", ja: "能力の手がかり" },
  { tab: "prices", en: "Price notes", ja: "値段メモ" },
];

export function JournalDialog() {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const open = useJournalStore((state) => state.open);
  const tab = useJournalStore((state) => state.tab);

  if (!open) return null;
  return (
    <PlusModal id="journal" label={ja ? "冒険記録" : "Adventure log"} onClose={() => setJournalOpen(false)}>
      <div className="nh3d-overview nh3d-journal">
        <div className="nh3d-overview-header">
          <span>📜 {ja ? "冒険記録" : "Adventure log"}</span>
          <button type="button" className="nh3d-overview-close" onClick={() => setJournalOpen(false)}>
            ✕
          </button>
        </div>
        <div className="nh3d-journal-tabs" role="tablist">
          {TABS.map((entry) => (
            <button
              key={entry.tab}
              type="button"
              role="tab"
              aria-selected={tab === entry.tab}
              className={`nh3d-journal-tab${tab === entry.tab ? " is-selected" : ""}`}
              onClick={() => setJournalTab(entry.tab)}
            >
              {ja ? entry.ja : entry.en}
            </button>
          ))}
        </div>
        <div className="nh3d-journal-body">
          {tab === "chronicle" ? <ChronicleTab locale={locale} /> : null}
          {tab === "achievements" ? <AchievementsTab locale={locale} /> : null}
          {tab === "intrinsics" ? <IntrinsicsTab locale={locale} /> : null}
          {tab === "prices" ? <PricesTab locale={locale} /> : null}
        </div>
      </div>
    </PlusModal>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="nh3d-journal-empty">{text}</div>;
}

function ChronicleTab({ locale }: { locale: SupportedLocale }) {
  const ja = locale === "ja";
  const events = useJournalStore((state) => state.core?.events ?? null);
  const [majorOnly, setMajorOnly] = useState(false);
  if (events === null) return <Empty text={ja ? "この版のゲーム本体は年代記を送ってきません。" : "This game core does not send its chronicle."} />;
  const shown = majorOnly ? events.filter((event) => (event.flags & LL_MAJOR_FLAGS) !== 0) : events;
  return (
    <>
      <label className="nh3d-journal-filter">
        <input type="checkbox" checked={majorOnly} onChange={(event) => setMajorOnly(event.target.checked)} />{" "}
        {ja ? "主な出来事だけ" : "Major events only"}
      </label>
      {shown.length === 0 ? (
        <Empty text={ja ? "まだ記録はありません。" : "Nothing recorded yet."} />
      ) : (
        <ol className="nh3d-journal-timeline">
          {[...shown].reverse().map((event, index) => {
            const major = (event.flags & LL_MAJOR_FLAGS) !== 0;
            const text = ja ? translateChronicleEvent(event.text, locale) ?? event.text : event.text;
            return (
              <li key={`${event.turn}-${index}`} className={major ? "is-major" : undefined}>
                <span className="nh3d-journal-turn">{ja ? `${event.turn}ターン` : `T${event.turn}`}</span>
                <span>{text}</span>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function AchievementsTab({ locale }: { locale: SupportedLocale }) {
  const ja = locale === "ja";
  const core = useJournalStore((state) => state.core);
  if (!core) return <Empty text={ja ? "この版のゲーム本体は実績を送ってきません。" : "This game core does not send achievements."} />;
  const achievements = core.achievements
    .map((achievement) => achievementText(achievement, locale))
    .filter((entry): entry is { icon: string; text: string } => entry !== null);
  const conduct = core.conduct;
  return (
    <div className="nh3d-journal-columns">
      <section>
        <h3>{ja ? "実績" : "Achievements"}</h3>
        {achievements.length === 0 ? (
          <Empty text={ja ? "まだありません。" : "None yet."} />
        ) : (
          <ul className="nh3d-journal-list">
            {achievements.map((entry, index) => (
              <li key={index}>
                <span className="nh3d-journal-icon" aria-hidden="true">{entry.icon}</span> {entry.text}
              </li>
            ))}
          </ul>
        )}
        <div className="nh3d-journal-note">
          {ja
            ? "品物の正体が分かってしまう実績（鉱山の宝、倉庫番の賞品など）は、ゲームが終わるまで表示しません。"
            : "Achievements that would give away what an item is (the Mines' prize, Sokoban's prize) are shown when the game ends."}
        </div>
      </section>
      <section>
        <h3>{ja ? "守っているコンダクト" : "Conducts"}</h3>
        <ul className="nh3d-journal-list">
          {CONDUCTS.map((entry) => {
            const count = conduct[entry.key];
            const kept = count === 0;
            return (
              <li key={entry.key} className={kept ? "is-kept" : "is-broken"}>
                <span className="nh3d-journal-icon" aria-hidden="true">{kept ? "✔" : "✘"}</span> {ja ? entry.ja : entry.en}
                {!kept ? (
                  <span className="nh3d-journal-detail">
                    {" "}
                    — {ja ? `${entry.brokenJa}（${count}回）` : `${entry.brokenEn} (${count}×)`}
                  </span>
                ) : null}
              </li>
            );
          })}
          {conduct.blind ? <li className="is-kept">✔ {ja ? "盲目で生まれた" : "Blind from birth"}</li> : null}
          {conduct.nudist ? <li className="is-kept">✔ {ja ? "裸で生まれた" : "Nudist"}</li> : null}
        </ul>
      </section>
    </div>
  );
}

function IntrinsicsTab({ locale }: { locale: SupportedLocale }) {
  const ja = locale === "ja";
  const clues = useJournalStore((state) => state.clues);
  const summary = useMemo(() => summarizeClues(clues), [clues]);
  if (clues.length === 0) {
    return (
      <Empty
        text={
          ja
            ? "まだ手がかりはありません。死体を食べたときなどの「〜な気がする」というメッセージから、身についた能力を推し量ります。"
            : "No clues yet. Messages such as \"You feel full of hot air.\" after eating a corpse hint at intrinsics gained."
        }
      />
    );
  }
  return (
    <div className="nh3d-journal-columns">
      <section>
        <h3>{ja ? "身についていそうな能力" : "Likely intrinsics"}</h3>
        <ul className="nh3d-journal-list">
          {summary.map((entry) => {
            const label = INTRINSIC_LABELS[entry.key];
            return (
              <li key={entry.key} className={entry.likely ? "is-kept" : "is-broken"}>
                <span className="nh3d-journal-icon" aria-hidden="true">{label.icon}</span> {ja ? label.ja : label.en}
                <span className="nh3d-journal-detail">
                  {" "}
                  — {entry.likely ? (ja ? "おそらくあり" : "likely") : ja ? "失った可能性" : "possibly lost"}
                  {ja ? `（${entry.turn}ターン）` : ` (T${entry.turn})`}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="nh3d-journal-note">
          {ja
            ? "メッセージから推し量った目安です。指輪や鎧など装備から得ている能力は含みません。"
            : "An estimate from messages; abilities from worn items are not included."}
        </div>
      </section>
      <section>
        <h3>{ja ? "手がかりになったメッセージ" : "Messages"}</h3>
        <ol className="nh3d-journal-timeline">
          {[...clues].reverse().map((clue, index) => (
            <li key={index}>
              <span className="nh3d-journal-turn">{ja ? `${clue.turn}ターン` : `T${clue.turn}`}</span>
              <span>{presentGameMessage(clue.message, locale).text}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function PricesTab({ locale }: { locale: SupportedLocale }) {
  const ja = locale === "ja";
  const prices = useJournalStore((state) => state.prices);
  const notes = useMemo(
    () => Object.values(prices).sort((a, b) => a.objectClass - b.objectClass || a.look.localeCompare(b.look)),
    [prices],
  );
  if (notes.length === 0) {
    return (
      <Empty
        text={
          ja
            ? "まだメモはありません。店で未識別の巻物・ポーション・指輪・杖・護符・魔法書を拾うか、その上に立つと、値段から正体の候補を書き留めます。"
            : "No notes yet. Pick up or stand on an unidentified scroll, potion, ring, wand, amulet or spellbook in a shop, and its price narrows down what it can be."
        }
      />
    );
  }
  return (
    <>
      <div className="nh3d-journal-note">
        {ja
          ? "候補は、主人公に見えること（魅力、観光客らしい格好、店の種類、店主の怒り）から計算しています。未識別品に時々つく割増しも考えに入れています。"
          : "Worked out from what the hero can see (Charisma, a touristy look, the kind of shop, an angry shopkeeper), allowing for the surcharge unidentified goods sometimes carry."}
      </div>
      <table className="nh3d-journal-table">
        <thead>
          <tr>
            <th>{ja ? "見た目" : "Appearance"}</th>
            <th>{ja ? "値段（1個）" : "Price (each)"}</th>
            <th>{ja ? "候補" : "Could be"}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {notes.map((note) => (
            <tr key={note.key}>
              <td>
                <span className="nh3d-journal-detail">{(ja ? PRICE_CLASS_LABEL[note.objectClass]?.ja : PRICE_CLASS_LABEL[note.objectClass]?.en) ?? ""}</span>{" "}
                {translateInventoryItem(appearanceName(note), locale)}
              </td>
              <td>{note.units.join(", ")}</td>
              <td>
                {note.candidates.length === 0
                  ? ja
                    ? "（当てはまるものなし）"
                    : "(nothing fits)"
                  : note.candidates.map((name) => translateInventoryItem(typeName(note.objectClass, name), locale)).join(ja ? "、" : ", ")}
                {note.candidates.length === 1 ? <strong>{ja ? " ← 確定" : " ← certain"}</strong> : null}
              </td>
              <td>
                <button type="button" className="nh3d-overview-close" title={ja ? "消す" : "Remove"} onClick={() => removePriceNote(note.key)}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

// ---------------------------------------------------------------------------

/**
 * Each achievement earned while playing, said once: a rank goes under the
 * level-up burst, a place joins the title card of the level it names, the
 * rest wait their turn in the top lane. With `shown` off (an option) only
 * the rank still reaches the level-up burst.
 */
export function AchievementNotices({ shown }: { readonly shown: boolean }) {
  const { locale } = useI18n();
  const achievements = useJournalStore((state) => state.core?.achievements ?? null);
  const known = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (achievements === null) {
      known.current = null; // a new game: its first journal is the baseline
      return;
    }
    const ids = new Set(achievements.map((achievement) => achievement.id));
    const before = known.current;
    known.current = ids;
    if (!before) return;
    const fresh = achievements.filter((achievement) => !before.has(achievement.id));
    for (const achievement of fresh) {
      const entry = achievementText(achievement, locale);
      if (!entry) continue;
      if (isRankAchievement(achievement.id)) {
        useHudStore.getState().setRankTitle(entry.text);
        continue;
      }
      if (!shown) continue;
      if (
        PLACE_ACHIEVEMENTS.has(achievement.id) &&
        amendNotification(
          "level-title",
          () => (
            <>
              <span aria-hidden="true">🏆</span> {entry.icon} {entry.text}
            </>
          ),
          3200,
        )
      ) {
        continue;
      }
      notify({
        lane: "top",
        key: `achievement:${achievement.id}`,
        ttlMs: 4200,
        className: "nh3d-hud-achievement",
        render: () => (
          <>
            <span className="nh3d-hud-achievement-icon" aria-hidden="true">🏆</span>
            <span>
              <span className="nh3d-hud-achievement-label">{locale === "ja" ? "実績" : "Achievement"}</span>
              <span>
                {entry.icon} {entry.text}
              </span>
            </span>
          </>
        ),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [achievements]);
  return null;
}

/** For the character screen: the intrinsics the clues so far point to. */
export function IntrinsicCluesPanel({ onOpenJournal }: { readonly onOpenJournal?: () => void } = {}) {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const clues = useJournalStore((state) => state.clues);
  const summary = useMemo(() => summarizeClues(clues).filter((entry) => entry.likely), [clues]);
  if (summary.length === 0) return null;
  return (
    <section className="nh3d-character-panel">
      <div className="nh3d-character-panel-title">{ja ? "能力の手がかり（推定）" : "Intrinsic clues (likely)"}</div>
      <div className="nh3d-character-line-stack">
        {summary.map((entry) => {
          const label = INTRINSIC_LABELS[entry.key];
          return (
            <div className="nh3d-character-line" key={entry.key}>
              {label.icon} {ja ? label.ja : label.en}
            </div>
          );
        })}
        <button type="button" className="nh3d-character-action-button" onClick={() => {
            // Close the character sheet first, so the log is the only dialog.
            onOpenJournal?.();
            setJournalOpen(true, "intrinsics");
          }}>
          📜 {ja ? "冒険記録で詳しく見る" : "Details in the adventure log"}
        </button>
      </div>
    </section>
  );
}
