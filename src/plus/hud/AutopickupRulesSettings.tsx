import { useState } from "react";
import { useI18n } from "../../i18n";
import { useGameStore } from "../../state/gameStore";
import { fixedProcedure } from "../../game/engine/ui/inventory-procedures";
import {
  AUTOPICKUP_CLASSES,
  autopickupOperation,
  defaultAutopickupRules,
  isExceptionLine,
  loadAutopickupRules,
  saveAutopickupRules,
  type AutopickupRules,
} from "./autopickup-rules";

/**
 * Polypiled: the autopickup rules, edited as checkboxes instead of option
 * strings: which kinds of things to pick up, a weight limit, always picking
 * up what you threw, and name patterns to always or never pick up. Saved
 * for every game; applied to the game in progress at once.
 */
export function AutopickupRulesSettings({ gameActive }: { readonly gameActive: boolean }): JSX.Element {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const controller = useGameStore((state) => state.engineController);
  const saved = loadAutopickupRules();
  const [rules, setRules] = useState<AutopickupRules>(saved ?? defaultAutopickupRules);
  const [exceptionsText, setExceptionsText] = useState(() => (saved ?? defaultAutopickupRules).exceptions.join("\n"));
  const [status, setStatus] = useState(saved ? "" : ja ? "未設定（ゲーム本来の設定を使用中）" : "Not set (the game's own options apply)");

  const update = (patch: Partial<AutopickupRules>): void => {
    setRules((current) => ({ ...current, ...patch }));
    setStatus("");
  };
  const toggleClass = (symbol: string): void => {
    const types = rules.types.includes(symbol) ? rules.types.replace(symbol, "") : rules.types + symbol;
    update({ types });
  };
  const exceptionLines = exceptionsText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const badLines = exceptionLines.filter((line) => !isExceptionLine(line));

  const apply = (): void => {
    const next: AutopickupRules = { ...rules, exceptions: exceptionLines.filter(isExceptionLine) };
    saveAutopickupRules(next);
    setRules(next);
    if (gameActive && controller) {
      controller.runInventoryProcedure(
        fixedProcedure(ja ? "自動拾いルールを適用" : "Apply autopickup rules", [autopickupOperation(next)]),
      );
      setStatus(ja ? "保存して、いまのゲームに適用しました" : "Saved and applied to this game");
    } else {
      setStatus(ja ? "保存しました。次のゲームから適用されます" : "Saved; applies from the next game");
    }
  };

  return (
    <div className="nh3d-autopickup-rules">
      <div className="nh3d-options-group-title">{ja ? "自動拾いルール" : "Autopickup rules"}</div>
      <div className="nh3d-options-panel-description">
        {ja
          ? "歩いて乗ったときに自動で拾う物を決めます。保存するとゲーム本来の autopickup 設定を置き換えます。"
          : "Choose what you pick up by walking over it. Saving replaces the game's own autopickup options."}
      </div>
      <label className="nh3d-autopickup-check">
        <input type="checkbox" checked={rules.on} onChange={(event) => update({ on: event.currentTarget.checked })} />
        {ja ? "自動で拾う" : "Pick things up automatically"}
      </label>
      <label className="nh3d-autopickup-check">
        <input type="checkbox" checked={rules.thrown} onChange={(event) => update({ thrown: event.currentTarget.checked })} />
        {ja ? "自分が投げた・撃った物は必ず拾う" : "Always pick up what you threw or fired"}
      </label>
      <div className="nh3d-autopickup-classes" aria-disabled={!rules.on}>
        {AUTOPICKUP_CLASSES.map((entry) => (
          <label key={entry.symbol} className="nh3d-autopickup-check is-class">
            <input
              type="checkbox"
              disabled={!rules.on}
              checked={rules.types.includes(entry.symbol)}
              onChange={() => toggleClass(entry.symbol)}
            />
            <code>{entry.symbol}</code> {ja ? entry.ja : entry.en}
          </label>
        ))}
      </div>
      <label className="nh3d-autopickup-weight">
        {ja ? "これより重い物は拾わない（0 で制限なし）" : "Leave things heavier than (0: no limit)"}
        <input
          type="number"
          min={0}
          max={99999}
          value={rules.maxWeight}
          disabled={!rules.on}
          onChange={(event) => update({ maxWeight: Math.max(0, Math.trunc(Number(event.currentTarget.value) || 0)) })}
        />
      </label>
      <label className="nh3d-autopickup-exceptions">
        {ja
          ? "例外（1 行に 1 つ。<名前 は必ず拾う、>名前 は拾わない。正規表現）"
          : "Exceptions (one per line: <name always picks up, >name never does; regular expressions)"}
        <textarea
          rows={4}
          spellCheck={false}
          placeholder={"<.*dagger\n>.*corpse"}
          value={exceptionsText}
          onChange={(event) => {
            setExceptionsText(event.currentTarget.value);
            setStatus("");
          }}
        />
      </label>
      {badLines.length > 0 ? (
        <div className="nh3d-options-panel-description" role="alert">
          {ja ? "< か > で始まらない行は無視されます: " : "Lines not starting with < or > are ignored: "}
          {badLines.join(", ")}
        </div>
      ) : null}
      <div className="nh3d-autopickup-actions">
        <button className="nh3d-menu-action-button" type="button" onClick={apply}>
          {ja ? "保存して適用" : "Save and apply"}
        </button>
        <span className="nh3d-options-panel-description" role="status">
          {status}
        </span>
      </div>
    </div>
  );
}
