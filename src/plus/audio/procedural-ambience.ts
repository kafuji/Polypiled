/**
 * Polypiled: place audio (footsteps by ground + dungeon ambience loops).
 *
 * Plays high-quality pre-generated audio assets under `assets/audio/` when
 * available, and seamlessly falls back to procedural Web Audio synthesis
 * before assets finish decoding or in offline/test environments.
 */

export type GroundKind = "stone" | "dirt" | "gravel" | "wood" | "water" | "ice" | "soft";

const GROUND_KINDS: readonly GroundKind[] = [
  "stone",
  "dirt",
  "gravel",
  "wood",
  "water",
  "ice",
  "soft",
];
const FOOTSTEP_VARIATIONS_PER_GROUND = 3;

function resolvePlaceAudioUrl(relativePath: string): string {
  const normalized = String(relativePath || "").replace(/^\/+/, "");
  const rawBase =
    (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const base = rawBase && rawBase.trim() ? rawBase.trim() : "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  if (typeof window === "undefined" || !window.location?.href) {
    return `${normalizedBase}${normalized}`;
  }
  return new URL(normalized, new URL(normalizedBase, window.location.href)).toString();
}

const decodedPlaceAudioCache = new WeakMap<
  BaseAudioContext,
  Map<string, Promise<AudioBuffer | null>>
>();

function getContextAudioCache(
  context: BaseAudioContext,
): Map<string, Promise<AudioBuffer | null>> {
  let cache = decodedPlaceAudioCache.get(context);
  if (!cache) {
    cache = new Map();
    decodedPlaceAudioCache.set(context, cache);
  }
  return cache;
}

const resolvedPlaceBufferByContext = new WeakMap<
  BaseAudioContext,
  Map<string, AudioBuffer>
>();

function getResolvedBufferMap(
  context: BaseAudioContext,
): Map<string, AudioBuffer> {
  let map = resolvedPlaceBufferByContext.get(context);
  if (!map) {
    map = new Map();
    resolvedPlaceBufferByContext.set(context, map);
  }
  return map;
}

function loadPlaceAudioBuffer(
  context: BaseAudioContext,
  relativePath: string,
): Promise<AudioBuffer | null> {
  const cache = getContextAudioCache(context);
  const existing = cache.get(relativePath);
  if (existing) {
    return existing;
  }
  const promise = (async () => {
    if (
      typeof fetch !== "function" ||
      typeof context.decodeAudioData !== "function"
    ) {
      return null;
    }
    try {
      const response = await fetch(resolvePlaceAudioUrl(relativePath), {
        credentials: "same-origin",
        cache: "no-cache",
      });
      if (!response.ok) {
        return null;
      }
      const bytes = await response.arrayBuffer();
      const buffer = await context.decodeAudioData(bytes.slice(0));
      if (buffer) {
        getResolvedBufferMap(context).set(relativePath, buffer);
      }
      return buffer ?? null;
    } catch {
      return null;
    }
  })();
  cache.set(relativePath, promise);
  return promise;
}

const lastFootstepVariationByGround = new Map<GroundKind, number>();

function getFootstepAssetPath(ground: GroundKind, variation: number): string {
  return `assets/audio/footsteps/${ground}-${variation}.mp3`;
}

/** Preload footstep and ambience assets for the given audio context. */
export async function preloadPlaceAudioAssets(
  context: BaseAudioContext,
): Promise<void> {
  if (
    typeof fetch !== "function" ||
    typeof context.decodeAudioData !== "function"
  ) {
    return;
  }
  const paths: string[] = [];
  for (const ground of GROUND_KINDS) {
    for (let i = 1; i <= FOOTSTEP_VARIATIONS_PER_GROUND; i += 1) {
      paths.push(getFootstepAssetPath(ground, i));
    }
  }
  for (const [, kind] of ambienceRules) {
    const path = `assets/audio/ambience/${kind}.mp3`;
    if (!paths.includes(path)) {
      paths.push(path);
    }
  }
  let idx = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (idx < paths.length) {
        const nextPath = paths[idx++];
        if (nextPath) {
          await loadPlaceAudioBuffer(context, nextPath);
        }
      }
    }),
  );
}

function tryPlayGroundStepAsset(
  context: AudioContext,
  ground: GroundKind,
  volume: number,
): boolean {
  const resolved = getResolvedBufferMap(context);
  const available: Array<{ variation: number; buffer: AudioBuffer }> = [];
  for (let i = 1; i <= FOOTSTEP_VARIATIONS_PER_GROUND; i += 1) {
    const path = getFootstepAssetPath(ground, i);
    const buffer = resolved.get(path);
    if (buffer) {
      available.push({ variation: i, buffer });
    } else {
      // Warm in background if not yet requested.
      void loadPlaceAudioBuffer(context, path);
    }
  }
  if (available.length === 0) {
    return false;
  }
  const lastVar = lastFootstepVariationByGround.get(ground);
  const pool =
    available.length > 1 && lastVar !== undefined
      ? available.filter((entry) => entry.variation !== lastVar)
      : available;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? available[0];
  if (!chosen) {
    return false;
  }
  lastFootstepVariationByGround.set(ground, chosen.variation);

  const source = context.createBufferSource();
  source.buffer = chosen.buffer;
  source.playbackRate.value = 0.93 + Math.random() * 0.14;
  const gain = context.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume * (0.88 + Math.random() * 0.24)));
  source.connect(gain);
  gain.connect(context.destination);
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };
  source.start();
  return true;
}

let noiseBuffer: AudioBuffer | null = null;

function getNoise(context: BaseAudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === context.sampleRate) return noiseBuffer;
  const length = context.sampleRate * 2;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
}

function noiseBurst(
  context: AudioContext,
  destination: AudioNode,
  at: number,
  options: { type: BiquadFilterType; frequency: number; q: number; attack: number; decay: number; gain: number },
): void {
  const source = context.createBufferSource();
  source.buffer = getNoise(context);
  const filter = context.createBiquadFilter();
  filter.type = options.type;
  filter.frequency.value = options.frequency;
  filter.Q.value = options.q;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(options.gain, at + options.attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + options.attack + options.decay);
  source.connect(filter).connect(gain).connect(destination);
  source.start(at, Math.random() * 1.5);
  source.stop(at + options.attack + options.decay + 0.05);
}

function tone(
  context: AudioContext,
  destination: AudioNode,
  at: number,
  options: { type: OscillatorType; from: number; to: number; attack: number; decay: number; gain: number },
): void {
  const osc = context.createOscillator();
  osc.type = options.type;
  osc.frequency.setValueAtTime(options.from, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.to), at + options.attack + options.decay);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(options.gain, at + options.attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + options.attack + options.decay);
  osc.connect(gain).connect(destination);
  osc.start(at);
  osc.stop(at + options.attack + options.decay + 0.05);
}

/** One footstep on the given ground. */
export function playGroundStep(context: AudioContext, ground: GroundKind, volume: number): void {
  if (tryPlayGroundStepAsset(context, ground, volume)) {
    return;
  }
  playProceduralGroundStep(context, ground, volume);
}

function playProceduralGroundStep(context: AudioContext, ground: GroundKind, volume: number): void {
  const at = context.currentTime + 0.005;
  const out = context.createGain();
  out.gain.value = volume * (0.85 + Math.random() * 0.3);
  out.connect(context.destination);
  const jitter = 0.9 + Math.random() * 0.2;
  switch (ground) {
    case "stone":
      noiseBurst(context, out, at, { type: "bandpass", frequency: 1900 * jitter, q: 1.4, attack: 0.002, decay: 0.07, gain: 0.55 });
      tone(context, out, at, { type: "sine", from: 140 * jitter, to: 70, attack: 0.002, decay: 0.06, gain: 0.35 });
      break;
    case "dirt":
      noiseBurst(context, out, at, { type: "lowpass", frequency: 700 * jitter, q: 0.7, attack: 0.006, decay: 0.09, gain: 0.7 });
      break;
    case "gravel":
      for (let i = 0; i < 4; i++) {
        noiseBurst(context, out, at + i * 0.012 + Math.random() * 0.01, {
          type: "bandpass",
          frequency: 2600 + Math.random() * 1800,
          q: 2,
          attack: 0.001,
          decay: 0.03,
          gain: 0.35,
        });
      }
      noiseBurst(context, out, at, { type: "lowpass", frequency: 900, q: 0.7, attack: 0.004, decay: 0.07, gain: 0.35 });
      break;
    case "wood":
      tone(context, out, at, { type: "triangle", from: 230 * jitter, to: 120, attack: 0.002, decay: 0.11, gain: 0.5 });
      noiseBurst(context, out, at, { type: "bandpass", frequency: 900 * jitter, q: 3, attack: 0.002, decay: 0.05, gain: 0.3 });
      break;
    case "water":
      noiseBurst(context, out, at, { type: "bandpass", frequency: 1200 * jitter, q: 0.8, attack: 0.015, decay: 0.22, gain: 0.6 });
      tone(context, out, at + 0.03, { type: "sine", from: 500 * jitter, to: 900, attack: 0.005, decay: 0.08, gain: 0.15 });
      break;
    case "ice":
      noiseBurst(context, out, at, { type: "highpass", frequency: 3500, q: 0.7, attack: 0.001, decay: 0.05, gain: 0.45 });
      tone(context, out, at, { type: "sine", from: 2400 * jitter, to: 2200, attack: 0.001, decay: 0.08, gain: 0.08 });
      break;
    case "soft":
    default:
      noiseBurst(context, out, at, { type: "lowpass", frequency: 400, q: 0.5, attack: 0.01, decay: 0.08, gain: 0.35 });
      break;
  }
  window.setTimeout(() => out.disconnect(), 600);
}

// ---------------------------------------------------------------------------
// Ambience
// ---------------------------------------------------------------------------

export type AmbienceKind =
  | "fountain"
  | "sink"
  | "court"
  | "vault"
  | "beehive"
  | "zoo"
  | "barracks"
  | "swamp"
  | "oracle"
  | "shop"
  | "graveyard";

const ambienceRules: ReadonlyArray<[RegExp, AmbienceKind]> = [
  [/^you hear (?:bubbling water|water falling on coins|the splashing of a naiad|a soda fountain)/i, "fountain"],
  [/^you hear (?:a slow drip|a gurgling noise|dishes being washed)/i, "sink"],
  [/^you hear (?:the tones of courtly conversation|a sceptre pounded in judgment)|^someone shouts "off with/i, "court"],
  [/^you hear (?:someone counting money|the footsteps of a guard on patrol|ebenezer scrooge|the quarterback calling)/i, "vault"],
  [/^you hear (?:a low buzzing|an angry drone|bees in your)/i, "beehive"],
  [/^you hear (?:a sound reminiscent of an? (?:elephant|seal)|doctor dolittle)/i, "zoo"],
  [/^you hear (?:blades being honed|loud snoring|dice being thrown|general macarthur)/i, "barracks"],
  [/^you hear mosquitoes/i, "swamp"],
  [/^you hear (?:a strange wind|convulsive ravings|snoring snakes|someone say "no more woodchucks|a loud zot)/i, "oracle"],
  [/^you hear (?:someone cursing shoplifters|the chime of a cash register|neiman and marcus arguing)/i, "shop"],
  [/^you suddenly realize it is unnaturally quiet|^the hair on the back of your neck stands up|^you have an eerie feeling/i, "graveyard"],
];

export function resolveAmbience(text: string): AmbienceKind | null {
  const trimmed = String(text || "").trim();
  for (const [pattern, kind] of ambienceRules) {
    if (pattern.test(trimmed)) return kind;
  }
  return null;
}

interface Running {
  readonly kind: AmbienceKind;
  readonly output: GainNode;
  readonly stops: Array<() => void>;
  nextEventAt: number;
  usesProceduralTick: boolean;
  disposed: boolean;
}

const MAX_AMBIENCES = 3;

/** Quiet loops for the sounds the level's messages describe. */
export class AmbienceLoops {
  private running: Running[] = [];
  private timer: number | null = null;
  private context: AudioContext | null = null;

  constructor(private readonly volume: () => number) {}

  start(context: AudioContext, kind: AmbienceKind): void {
    if (this.running.some((entry) => entry.kind === kind)) return;
    this.context = context;
    if (this.running.length >= MAX_AMBIENCES) this.stopEntry(this.running.shift()!);
    const output = context.createGain();
    output.gain.value = 0;
    output.gain.linearRampToValueAtTime(this.volume() * levelOf(kind), context.currentTime + 2.5);
    output.connect(context.destination);
    const entry: Running = {
      kind,
      output,
      stops: [],
      nextEventAt: context.currentTime + 0.5,
      usesProceduralTick: false,
      disposed: false,
    };
    this.running.push(entry);

    const assetPath = `assets/audio/ambience/${kind}.mp3`;
    const cachedBuffer = getResolvedBufferMap(context).get(assetPath);
    if (cachedBuffer) {
      this.startAssetLoop(context, entry, cachedBuffer);
      return;
    }

    void loadPlaceAudioBuffer(context, assetPath).then((buffer) => {
      if (entry.disposed || this.context !== context) return;
      if (buffer) {
        this.startAssetLoop(context, entry, buffer);
        return;
      }
      entry.usesProceduralTick = true;
      this.startBed(context, entry);
      if (this.timer === null) this.timer = window.setInterval(() => this.tick(), 200);
    });
  }

  private startAssetLoop(
    context: AudioContext,
    entry: Running,
    buffer: AudioBuffer,
  ): void {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    // Start at a random phase so re-entering rooms feels organic.
    const offset = buffer.duration > 0.5 ? Math.random() * (buffer.duration * 0.5) : 0;
    source.connect(entry.output);
    source.start(0, offset);
    entry.stops.push(() => {
      try {
        source.stop();
      } catch {
        // Ignore already-stopped buffer sources.
      }
      source.disconnect();
    });
  }

  /** The hero left the level (or sound was turned off). */
  stopAll(): void {
    for (const entry of this.running.splice(0)) this.stopEntry(entry);
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  setVolume(): void {
    const context = this.context;
    if (!context) return;
    for (const entry of this.running) {
      entry.output.gain.setTargetAtTime(this.volume() * levelOf(entry.kind), context.currentTime, 0.3);
    }
  }

  private stopEntry(entry: Running): void {
    entry.disposed = true;
    const context = this.context;
    if (context) {
      entry.output.gain.cancelScheduledValues(context.currentTime);
      entry.output.gain.setTargetAtTime(0, context.currentTime, 0.4);
    }
    window.setTimeout(() => {
      for (const stop of entry.stops) stop();
      entry.output.disconnect();
    }, 2000);
  }

  /** Continuous layers: water, wind, buzzing, murmur. */
  private startBed(context: AudioContext, entry: Running): void {
    const bed = (type: BiquadFilterType, frequency: number, q: number, gain: number, lfoRate = 0, lfoDepth = 0) => {
      const source = context.createBufferSource();
      source.buffer = getNoise(context);
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const amp = context.createGain();
      amp.gain.value = gain;
      source.connect(filter).connect(amp).connect(entry.output);
      source.start();
      entry.stops.push(() => source.stop());
      if (lfoRate > 0) {
        const lfo = context.createOscillator();
        lfo.frequency.value = lfoRate;
        const depth = context.createGain();
        depth.gain.value = lfoDepth;
        lfo.connect(depth).connect(filter.frequency);
        lfo.start();
        entry.stops.push(() => lfo.stop());
      }
    };
    const buzz = (frequency: number, gain: number, tremolo: number) => {
      const osc = context.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = frequency;
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = frequency * 3;
      filter.Q.value = 1.5;
      const amp = context.createGain();
      amp.gain.value = gain;
      const lfo = context.createOscillator();
      lfo.frequency.value = tremolo;
      const depth = context.createGain();
      depth.gain.value = gain * 0.6;
      lfo.connect(depth).connect(amp.gain);
      const drift = context.createOscillator();
      drift.frequency.value = 0.3;
      const driftDepth = context.createGain();
      driftDepth.gain.value = frequency * 0.04;
      drift.connect(driftDepth).connect(osc.frequency);
      osc.connect(filter).connect(amp).connect(entry.output);
      osc.start();
      lfo.start();
      drift.start();
      entry.stops.push(() => {
        osc.stop();
        lfo.stop();
        drift.stop();
      });
    };
    switch (entry.kind) {
      case "fountain":
        bed("bandpass", 1400, 0.6, 0.5, 0.4, 500);
        break;
      case "oracle":
      case "graveyard":
        bed("lowpass", 500, 1.2, 0.9, 0.08, 350);
        break;
      case "beehive":
        buzz(190, 0.12, 9);
        buzz(233, 0.08, 7);
        break;
      case "swamp":
        buzz(560, 0.05, 13);
        bed("lowpass", 300, 0.6, 0.3);
        break;
      case "court":
        bed("bandpass", 420, 2.5, 0.8, 0.9, 160);
        break;
      default:
        break;
    }
  }

  /** Occasional sounds, scheduled a little ahead. */
  private tick(): void {
    const context = this.context;
    if (!context || context.state !== "running") return;
    const now = context.currentTime;
    for (const entry of this.running) {
      if (!entry.usesProceduralTick) continue;
      if (entry.nextEventAt > now + 0.3) continue;
      const at = Math.max(now, entry.nextEventAt);
      entry.nextEventAt = at + this.event(context, entry, at);
    }
  }

  /** Plays one occasional sound; returns seconds until the next. */
  private event(context: AudioContext, entry: Running, at: number): number {
    const out = entry.output;
    const r = Math.random;
    switch (entry.kind) {
      case "fountain":
        tone(context, out, at, { type: "sine", from: 300 + r() * 500, to: 900 + r() * 600, attack: 0.004, decay: 0.07, gain: 0.25 });
        return 0.15 + r() * 0.5;
      case "sink":
        tone(context, out, at, { type: "sine", from: 1200 + r() * 300, to: 600, attack: 0.002, decay: 0.12, gain: 0.5 });
        return 1.2 + r() * 2.5;
      case "vault":
        for (let i = 0; i < 1 + Math.floor(r() * 3); i++) {
          tone(context, out, at + i * 0.09, { type: "triangle", from: 3200 + r() * 900, to: 3000, attack: 0.001, decay: 0.12, gain: 0.25 });
        }
        return 1.5 + r() * 3;
      case "shop":
        tone(context, out, at, { type: "sine", from: 1568, to: 1560, attack: 0.002, decay: 0.6, gain: 0.25 });
        tone(context, out, at + 0.18, { type: "sine", from: 2093, to: 2090, attack: 0.002, decay: 0.7, gain: 0.2 });
        return 6 + r() * 8;
      case "zoo":
        tone(context, out, at, { type: "sawtooth", from: 110 + r() * 60, to: 70, attack: 0.05, decay: 0.35, gain: 0.18 });
        return 2.5 + r() * 5;
      case "barracks":
        noiseBurst(context, out, at, { type: "bandpass", frequency: 4200, q: 6, attack: 0.08, decay: 0.25, gain: 0.25 });
        return 2.5 + r() * 4;
      case "court":
        tone(context, out, at, { type: "sine", from: 180 + r() * 90, to: 150, attack: 0.08, decay: 0.3, gain: 0.06 });
        return 0.4 + r() * 1.2;
      case "oracle":
      case "graveyard":
      case "beehive":
      case "swamp":
      default:
        return 5;
    }
  }
}

function levelOf(kind: AmbienceKind): number {
  switch (kind) {
    case "beehive":
    case "swamp":
      return 0.6;
    case "fountain":
    case "oracle":
    case "graveyard":
      return 0.45;
    default:
      return 0.7;
  }
}
