import { onHudMessage } from "../../../plus/hud/hud-bus";
import { levelKey } from "../../../plus/hud/level-titles";
import { AmbienceLoops, resolveAmbience } from "../../../plus/audio/procedural-ambience";
import type { EngineState } from "../runtime/engine-state";
import type { PlayerKnowledge } from "../world/player-knowledge";
import type { AudioHapticsPlatform } from "./audio-haptics-platform";

/**
 * Polypiled: ambience from level messages (4-b). A "You hear ..." message
 * about the level starts a quiet loop of that sound; it stops when the hero
 * leaves the level or sound is turned off.
 */
export interface PlaceAmbienceDependencies {
  readonly audioHapticsPlatform: Pick<AudioHapticsPlatform, "messageSoundHooks">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly playerKnowledge: Pick<PlayerKnowledge, "level">;
}

const AMBIENCE_VOLUME = 0.22;

export class PlaceAmbience {
  private readonly loops = new AmbienceLoops(() => AMBIENCE_VOLUME);
  private readonly unsubscribe: () => void;
  private currentLevel: string | null = null;

  constructor(private readonly dependencies: PlaceAmbienceDependencies) {
    this.unsubscribe = onHudMessage((text) => this.onMessage(text));
  }

  private enabled(): boolean {
    const options = this.dependencies.engineState.clientOptions;
    return options.soundEnabled && options.hudAmbientSound;
  }

  private onMessage(text: string): void {
    if (!this.enabled()) return;
    const kind = resolveAmbience(text);
    if (!kind) return;
    this.dependencies.audioHapticsPlatform.messageSoundHooks?.withRunningAudioContext((context) =>
      this.loops.start(context, kind),
    );
  }

  update(): void {
    const level = this.dependencies.playerKnowledge.level;
    const key = level ? levelKey(level) : null;
    if (key !== this.currentLevel) {
      this.currentLevel = key;
      this.loops.stopAll();
    }
    if (!this.enabled()) this.loops.stopAll();
  }

  dispose(): void {
    this.unsubscribe();
    this.loops.stopAll();
  }
}
