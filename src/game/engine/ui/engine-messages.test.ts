import { describe, expect, it, vi } from "vitest";
import { EngineMessages, type EngineMessagesDependencies } from "./engine-messages";

vi.mock("../../../logging", () => ({ isLoggingEnabled: () => false, logWithOriginal: () => {}, setLoggingEnabled: () => false }));

function fixture() {
  const setGameMessages = vi.fn();
  const messages = new EngineMessages({
    audioHapticsPlatform: { messageSoundHooks: { playMessageLogSoundEffects: () => {} } },
    combatAttribution: { consumeFpsHeldWeaponMissedAttackMessageSoundSuppression: () => false },
    engineState: { uiAdapter: { setGameMessages } },
    playerStatus: { playerStats: { time: 12 } },
    promptDialogs: { showFloatingGameMessage: () => {} },
  } as unknown as EngineMessagesDependencies);
  const published = () => {
    const [texts, , damage] = setGameMessages.mock.lastCall as [string[], unknown, unknown[]];
    return texts.map((text, index) => [text, damage[index]]);
  };
  return { messages, published };
}

describe("EngineMessages damage numbers", () => {
  it("adds damage to the newest message-window line, past other log lines", () => {
    const { messages, published } = fixture();
    messages.addGameTextMessage("You hit the jackal!");
    messages.addDamageToLatestGameText("dealt", 7);
    messages.addGameTextMessage("The jackal bites!");
    messages.addGameMessage("Autosaved.");
    messages.addDamageToLatestGameText("taken", 2);
    messages.addDamageToLatestGameText("taken", 1);
    expect(published()).toEqual([
      ["Autosaved.", null],
      ["The jackal bites!", { dealt: 0, taken: 3 }],
      ["You hit the jackal!", { dealt: 7, taken: 0 }],
    ]);
  });

  it("drops damage for a line the log left out", () => {
    const { messages, published } = fixture();
    messages.addGameTextMessage("You hit the jackal!");
    messages.skipGameTextMessage();
    messages.addDamageToLatestGameText("dealt", 4);
    messages.addDamageToLatestGameText("bogus", 4);
    expect(published()).toEqual([["You hit the jackal!", null]]);
  });
});
