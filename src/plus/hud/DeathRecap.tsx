import { useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { presentGameMessage } from "../../i18n/message-presentation";
import { translateDeathText } from "../../i18n/report-text";
import { useGameStore } from "../../state/gameStore";
import { collectRecapLines, recapStateText, RECAP_TURNS } from "./death-recap";
import { askAdvisor, describeApiError } from "../agent/agent-brain";
import { loadAdvisorSettings } from "../agent/AgentPanel";
import { plusStrings } from "../../ui/app/shared/translations";

const d = plusStrings.hud.deathRecap;

/**
 * Polypiled: the death recap (死亡時の振り返り), under the tombstone. The
 * messages of the hero's last turns with the damage they took, and, for a
 * player who has set an API key for the in-game agent, Claude's comment on
 * where the game could have been turned around. Everything is known by
 * now: the game is over.
 */

const REVIEW_QUESTION =
  "My character has just died; the state above is the end of the game. Looking at the last turns, " +
  "where could the game have been turned around, and what should I do differently next time? " +
  "Name the one or two decisive moments and the concrete options I had then (items, prayer, retreat, Elbereth...). " +
  "Keep it short: a few sentences or a short list.";

export function DeathRecap({ enabled }: { readonly enabled: boolean }) {
  const { locale } = useI18n();
  const messages = useGameStore((state) => state.gameMessages);
  const turns = useGameStore((state) => state.gameMessageTurns);
  const damage = useGameStore((state) => state.gameMessageDamage);
  const gameOver = useGameStore((state) => state.gameOver);
  const stats = useGameStore((state) => state.playerStats);
  const [review, setReview] = useState<{ status: "running" | "done" | "error"; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const lines = useMemo(() => collectRecapLines(messages, turns, damage), [messages, turns, damage]);
  if (!enabled || !gameOver.active) return null;
  const totalTaken = lines.reduce((sum, line) => sum + line.taken, 0);
  const advisor = loadAdvisorSettings(locale);

  const runReview = async (): Promise<void> => {
    if (!advisor || review?.status === "running") return;
    abort.current?.abort();
    abort.current = new AbortController();
    setReview({ status: "running", text: "" });
    const state = recapStateText(lines, gameOver.deathMessage, gameOver.tombstoneLines ?? [], stats);
    try {
      const { answer } = await askAdvisor(
        advisor,
        [],
        REVIEW_QUESTION,
        state,
        (delta) => setReview((current) => (current ? { ...current, text: current.text + delta } : current)),
        abort.current.signal,
      );
      setReview({ status: "done", text: answer });
    } catch (error) {
      setReview({ status: "error", text: describeApiError(error) });
    }
  };

  return (
    <div className="nh3d-death-recap">
      <div className="nh3d-death-recap-title">
        {d.lastTurns(RECAP_TURNS)}
        {totalTaken > 0 ? (
          <span className="nh3d-death-recap-sum">{d.damageTaken(totalTaken)}</span>
        ) : null}
      </div>
      {gameOver.deathMessage ? <div className="nh3d-death-recap-cause">☠ {translateDeathText(gameOver.deathMessage, locale)}</div> : null}
      <ol className="nh3d-death-recap-lines">
        {lines.map((line, index) => (
          <li key={index} className={line.taken > 0 ? "is-hurt" : undefined}>
            <span className="nh3d-death-recap-turn">{line.turn !== null ? (d.turn(line.turn)) : ""}</span>
            <span>{presentGameMessage(line.text, locale).text}</span>
            {line.taken > 0 ? <span className="nh3d-death-recap-damage">−{line.taken}</span> : null}
          </li>
        ))}
      </ol>
      {advisor ? (
        <div className="nh3d-death-recap-ai">
          {review === null ? (
            <button type="button" className="nh3d-menu-action-button" onClick={() => void runReview()}>
              🤖 {d.askReview}
            </button>
          ) : (
            <div className={`nh3d-death-recap-review is-${review.status}`}>
              {review.text || (d.thinking)}
              {/* Polypiled: a failed review can be asked again. */}
              {review.status === "error" ? (
                <div>
                  <button type="button" className="nh3d-menu-action-button" onClick={() => void runReview()}>
                    🤖 {d.retryReview}
                  </button>
                </div>
              ) : null}
            </div>
          )}
          {review === null ? (
            <div className="nh3d-death-recap-note">
              {d.reviewNote}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
