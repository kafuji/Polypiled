import { useI18n } from "../../i18n";
import { useGameStore } from "../../state/gameStore";
import { fixedProcedure } from "../../game/engine/ui/inventory-procedures";
import { AUTOPICKUP_CLASSES, autopickupOperation, isExceptionLine, type AutopickupRules } from "./autopickup-rules";
import { commitAutopickupDraft, editAutopickupDraft, exceptionLinesOf, useAutopickupDraft } from "./autopickup-draft";
import type { Nethack3DEngineController } from "../../game/ui-types";
import { plusStrings } from "../../ui/app/shared/translations";

const a = plusStrings.hud.autopickup;

/** Sends saved rules to the game in progress, or null when there is none to send them to. */
export function autopickupApplier(
  controller: Nethack3DEngineController | null,
  gameActive: boolean,
): ((rules: AutopickupRules) => void) | null {
  if (!gameActive || !controller) return null;
  return (rules) => controller.runInventoryProcedure(fixedProcedure(a.procedure, [autopickupOperation(rules)]));
}

/**
 * Polypiled: the autopickup rules, edited as checkboxes instead of option
 * strings: which kinds of things to pick up, a weight limit, always picking
 * up what you threw, and name patterns to always or never pick up. Saved
 * for every game and applied to the game in progress, by the button here or
 * when the options are confirmed; closing the options without confirming
 * drops the changes (autopickup-draft.ts).
 */
export function AutopickupRulesSettings({ gameActive }: { readonly gameActive: boolean }): JSX.Element {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const controller = useGameStore((state) => state.engineController);
  const draft = useAutopickupDraft();
  const rules = draft.rules;

  const update = (patch: Partial<AutopickupRules>): void => editAutopickupDraft({ rules: { ...rules, ...patch } });
  const toggleClass = (symbol: string): void => {
    const types = rules.types.includes(symbol) ? rules.types.replace(symbol, "") : rules.types + symbol;
    update({ types });
  };
  const badLines = exceptionLinesOf(draft.exceptionsText).filter((line) => !isExceptionLine(line));
  const status = draft.dirty
    ? a.unsaved
    : draft.status === "appliedNow"
      ? a.appliedNow
      : draft.status === "appliesNext"
        ? a.appliesNext
        : draft.saved
          ? ""
          : a.notSet;

  return (
    <div className="nh3d-autopickup-rules">
      <div className="nh3d-options-group-title">{a.title}</div>
      <div className="nh3d-options-panel-description">{a.description}</div>
      <label className="nh3d-autopickup-check">
        <input type="checkbox" checked={rules.on} onChange={(event) => update({ on: event.currentTarget.checked })} />
        {a.enabled}
      </label>
      <label className="nh3d-autopickup-check">
        <input type="checkbox" checked={rules.thrown} onChange={(event) => update({ thrown: event.currentTarget.checked })} />
        {a.thrown}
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
        {a.weight}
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
        {a.exceptions}
        <textarea
          rows={4}
          spellCheck={false}
          placeholder={"<.*dagger\n>.*corpse"}
          value={draft.exceptionsText}
          onChange={(event) => editAutopickupDraft({ exceptionsText: event.currentTarget.value })}
        />
      </label>
      {badLines.length > 0 ? (
        <div className="nh3d-options-panel-description" role="alert">
          {a.ignoredLines}
          {badLines.join(", ")}
        </div>
      ) : null}
      <div className="nh3d-autopickup-actions">
        <button className="nh3d-menu-action-button" type="button" onClick={() => commitAutopickupDraft(autopickupApplier(controller, gameActive))}>
          {a.saveApply}
        </button>
        <span className="nh3d-options-panel-description" role="status">
          {status}
        </span>
      </div>
    </div>
  );
}
