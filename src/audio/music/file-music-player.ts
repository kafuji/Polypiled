import type { MusicMood } from "./music-director";
import type { MusicLibrary, MusicTrack } from "./music-library";
import type { BackgroundMusicPlayer } from "./procedural-music-player";
import type { TrackPreference } from "./music-region";
import { playMusicStinger, type MusicStinger } from "./stingers";
import { MusicStatusEffectChain, type MusicStatusEffect } from "./status-effects";

const moodFadeInSec: Record<MusicMood, number> = { calm: 1.2, combat: 0.3, danger: 0.25 };
const moodFadeOutSec = 1;
const TRACK_SWITCH_CROSSFADE_SEC = 2;
const MONITOR_INTERVAL_MS = 150;

type Deck = {
  track: MusicTrack;
  element: HTMLAudioElement;
  gain: GainNode;
};

type MoodChannel = {
  mood: MusicMood;
  bus: GainNode;
  /** Deck currently carrying the music for this mood. */
  deck: Deck | null;
  /** Deck fading out during an intra-mood crossfade. */
  outgoing: Deck | null;
  trackIndex: number;
  /** Resume position per track id, so returning to calm continues the piece. */
  resumeOffsets: Map<string, number>;
  pauseTimer: ReturnType<typeof setTimeout> | null;
  crossfadeEndsAt: number;
  /** A crossfade is waiting for its track to load. */
  switching: boolean;
};

/**
 * Streams bundled music files (fetched into blob URLs, played through
 * <audio> elements routed into WebAudio). Streaming keeps memory low on
 * Quest/Android compared to decoding whole tracks into AudioBuffers.
 *
 * Moods whose files cannot be loaded fall back to `fallback` (procedural).
 */
export class FileMusicPlayer implements BackgroundMusicPlayer {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly channels = new Map<MusicMood, MoodChannel>();
  private readonly decksByTrack = new Map<string, Deck[]>();
  private readonly blobUrls = new Map<string, Promise<string | null>>();
  private readonly failedMoods = new Set<MusicMood>();
  private currentMood: MusicMood | null = null;
  private volume = 0.5;
  private monitorTimer: ReturnType<typeof setInterval> | null = null;
  private preloadStarted = false;
  private disposed = false;
  private preference: TrackPreference = {};
  private effects: MusicStatusEffectChain | null = null;
  private statusEffects: MusicStatusEffect[] = [];
  private playbackRate = 1;
  private onceRequest: MusicTrack | null = null;
  private onceElement: HTMLAudioElement | null = null;
  private onceOutput: GainNode | null = null;
  /** Music volume for playOnce tracks, which bypass the status effect chain. */
  private onceMaster: GainNode | null = null;

  constructor(
    private readonly library: MusicLibrary,
    private readonly resolveUrl: (path: string) => string,
    private readonly fallback: BackgroundMusicPlayer | null = null,
  ) {}

  setMood(mood: MusicMood | null): void {
    if (this.disposed || mood === this.currentMood) return;
    this.currentMood = mood;
    this.startPreload();
    for (const channel of this.channels.values()) {
      if (channel.mood !== mood) this.fadeOutChannel(channel);
    }
    if (mood === null) {
      this.fallback?.setMood(null);
      return;
    }
    void this.enterMood(mood);
  }

  /**
   * Restricts each mood's playlist to the preferred tracks (moods without a
   * preference use the whole library). If the active mood is playing a track
   * that is no longer preferred, crossfade. Other moods catch up when they
   * play again (enterMood), and a track still loading when the preference
   * changes is caught by the monitor.
   */
  setTrackPreference(preference: TrackPreference): void {
    this.preference = { ...preference };
    for (const channel of this.channels.values()) {
      const deck = channel.deck;
      channel.trackIndex = deck ? Math.max(0, this.playlistIndex(channel.mood, deck.track)) : 0;
      if (channel.mood === this.currentMood) this.followPreference(channel);
    }
  }

  setStatusEffects(effects: readonly MusicStatusEffect[]): void {
    this.statusEffects = [...effects];
    this.effects?.setEffects(this.statusEffects);
  }

  private applyPlaybackRate(rate: number): void {
    this.playbackRate = rate;
    for (const decks of this.decksByTrack.values()) {
      for (const deck of decks) setElementRate(deck.element, rate);
    }
  }

  playOnce(track: MusicTrack): void {
    this.stopOnce();
    this.onceRequest = track;
    void (async () => {
      const url = await this.loadTrackUrl(track);
      const context = this.ensureContext();
      if (!url || !context || !this.onceMaster || this.onceRequest !== track || this.disposed) return;
      const element = new Audio();
      element.src = url;
      const output = context.createGain();
      output.gain.value = Math.pow(10, (track.gainDb ?? 0) / 20);
      context.createMediaElementSource(element).connect(output);
      output.connect(this.onceMaster);
      this.onceElement = element;
      this.onceOutput = output;
      void element.play().catch(() => undefined);
    })();
  }

  stopOnce(): void {
    this.onceRequest = null;
    this.onceElement?.pause();
    this.onceElement?.removeAttribute("src");
    this.onceElement?.load();
    this.onceOutput?.disconnect();
    this.onceElement = null;
    this.onceOutput = null;
  }

  playStinger(kind: MusicStinger): void {
    const context = this.ensureContext();
    if (!context || !this.master || this.volume <= 0) return;
    // Duck any music still playing underneath the cue.
    const now = context.currentTime;
    const length = playMusicStinger(context, this.master, kind, 1.4);
    for (const channel of this.channels.values()) {
      if (channel.mood !== this.currentMood || channel.pauseTimer !== null) continue;
      channel.bus.gain.cancelScheduledValues(now);
      channel.bus.gain.setValueAtTime(channel.bus.gain.value, now);
      channel.bus.gain.linearRampToValueAtTime(0.35, now + 0.15);
      channel.bus.gain.setValueAtTime(0.35, now + length * 0.7);
      channel.bus.gain.linearRampToValueAtTime(1, now + length + 0.5);
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.fallback?.setVolume(volume);
    if (this.context && this.master && this.onceMaster) {
      const now = this.context.currentTime;
      for (const node of [this.master, this.onceMaster]) {
        node.gain.cancelScheduledValues(now);
        node.gain.setTargetAtTime(this.resolveMasterGain(), now, 0.1);
      }
    }
  }

  async resume(): Promise<void> {
    // Only wake the fallback synth if some mood actually needs it.
    if (this.failedMoods.size > 0) await this.fallback?.resume();
    const context = this.ensureContext();
    if (!context) return;
    if (context.state !== "running") {
      try {
        await context.resume();
      } catch {
        // Needs a user gesture; retried on the next one.
      }
    }
    // Autoplay policy may have blocked play() before the first gesture.
    const channel = this.currentMood ? this.channels.get(this.currentMood) : null;
    if (channel?.deck && channel.deck.element.paused) {
      void channel.deck.element.play().catch(() => undefined);
    }
  }

  async suspend(): Promise<void> {
    await this.fallback?.suspend();
    if (this.context && this.context.state === "running") {
      try {
        await this.context.suspend();
      } catch {
        // ignore
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopOnce();
    this.fallback?.dispose();
    if (this.monitorTimer !== null) clearInterval(this.monitorTimer);
    this.monitorTimer = null;
    for (const channel of this.channels.values()) {
      if (channel.pauseTimer !== null) clearTimeout(channel.pauseTimer);
    }
    for (const decks of this.decksByTrack.values()) {
      for (const deck of decks) {
        deck.element.pause();
        deck.element.removeAttribute("src");
        deck.element.load();
      }
    }
    this.decksByTrack.clear();
    this.effects?.dispose();
    this.effects = null;
    for (const pending of this.blobUrls.values()) {
      void pending.then((url) => url && URL.revokeObjectURL(url));
    }
    this.blobUrls.clear();
    const context = this.context;
    this.context = null;
    this.master = null;
    this.onceMaster = null;
    if (context) void context.close().catch(() => undefined);
  }

  // ---------------------------------------------------------------------------

  private resolveMasterGain(): number {
    return Math.pow(this.volume, 1.5) * 1.2;
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.context) return this.context;
    const Ctor =
      typeof window !== "undefined"
        ? window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctor) return null;
    try {
      const context = new Ctor();
      const master = context.createGain();
      master.gain.value = this.resolveMasterGain();
      // Status effects (confusion, hallucination, ...) sit after the mix;
      // pitch drift is applied through the media elements' playbackRate.
      this.effects = new MusicStatusEffectChain(context, context.destination, (rate) => this.applyPlaybackRate(rate));
      this.effects.setEffects(this.statusEffects);
      master.connect(this.effects.input);
      const onceMaster = context.createGain();
      onceMaster.gain.value = this.resolveMasterGain();
      onceMaster.connect(context.destination);
      this.context = context;
      this.master = master;
      this.onceMaster = onceMaster;
      return context;
    } catch (error) {
      console.warn("[Polypiled] Unable to create WebAudio context for background music.", error);
      return null;
    }
  }

  private startPreload(): void {
    if (this.preloadStarted) return;
    this.preloadStarted = true;
    // Load the first track of every mood up front so combat/danger start
    // instantly. Other tracks load when a region or the playlist needs them,
    // which keeps memory down now that the library has a track per region.
    const order: MusicMood[] = ["calm", "combat", "danger"];
    void (async () => {
      for (const mood of order) {
        const first = this.playlist(mood)[0];
        if (first) await this.loadTrackUrl(first);
      }
    })();
  }

  private loadTrackUrl(track: MusicTrack): Promise<string | null> {
    let pending = this.blobUrls.get(track.id);
    if (!pending) {
      pending = (async () => {
        try {
          const response = await fetch(this.resolveUrl(track.path));
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return this.disposed ? null : URL.createObjectURL(blob);
        } catch (error) {
          console.warn(`[Polypiled] Background music '${track.path}' could not be loaded.`, error);
          return null;
        }
      })();
      this.blobUrls.set(track.id, pending);
    }
    return pending;
  }

  /** Tracks for a mood: preferred ids (from any mood) first, then the mood's own. */
  private playlist(mood: MusicMood): MusicTrack[] {
    const all = [...this.library.calm, ...this.library.combat, ...this.library.danger];
    const preferred = (this.preference[mood] ?? [])
      .map((id) => all.find((track) => track.id === id))
      .filter((track): track is MusicTrack => Boolean(track));
    return preferred.length > 0 ? preferred : [...this.library[mood]];
  }

  private getChannel(mood: MusicMood): MoodChannel | null {
    const context = this.ensureContext();
    if (!context || !this.master) return null;
    let channel = this.channels.get(mood);
    if (!channel) {
      const bus = context.createGain();
      bus.gain.value = 0;
      bus.connect(this.master);
      channel = {
        mood,
        bus,
        deck: null,
        outgoing: null,
        // Without a region preference, start each session on a random track.
        trackIndex: this.preference[mood]?.length
          ? 0
          : Math.floor(Math.random() * Math.max(1, this.library[mood].length)),
        resumeOffsets: new Map(),
        pauseTimer: null,
        crossfadeEndsAt: 0,
        switching: false,
      };
      this.channels.set(mood, channel);
    }
    return channel;
  }

  private async enterMood(mood: MusicMood): Promise<void> {
    const channel = this.getChannel(mood);
    if (!channel || !this.context) {
      this.useFallback(mood);
      return;
    }
    if (channel.pauseTimer !== null) {
      // Quick return while still fading out: just bring it back.
      clearTimeout(channel.pauseTimer);
      channel.pauseTimer = null;
    }
    if (!channel.deck) {
      let deck = await this.acquireStartableDeck(channel);
      // The region may have changed while the track loaded.
      for (let retry = 0; deck && retry < 3 && this.playlistIndex(mood, deck.track) < 0; retry += 1) {
        channel.trackIndex = 0;
        deck = await this.acquireStartableDeck(channel);
      }
      if (this.currentMood !== mood || this.disposed) return;
      if (!deck) {
        this.useFallback(mood);
        return;
      }
      channel.deck = deck;
      deck.gain.gain.cancelScheduledValues(this.context.currentTime);
      deck.gain.gain.setValueAtTime(1, this.context.currentTime);
      deck.element.currentTime = channel.resumeOffsets.get(deck.track.id) ?? 0;
    }
    this.fallback?.setMood(null);
    const deck = channel.deck;
    deck.element.loop = this.shouldNativeLoop(channel, deck.track);
    if (deck.element.paused) void deck.element.play().catch(() => undefined);
    const now = this.context.currentTime;
    channel.bus.gain.cancelScheduledValues(now);
    channel.bus.gain.setValueAtTime(channel.bus.gain.value, now);
    channel.bus.gain.linearRampToValueAtTime(1, now + moodFadeInSec[mood]);
    // Back on a mood that kept its deck (a quick return while fading out):
    // the region may have changed since it last played.
    this.followPreference(channel);
    this.ensureMonitor();
  }

  /** Index of the track in the mood's playlist, -1 when it is not on it. */
  private playlistIndex(mood: MusicMood, track: MusicTrack): number {
    return this.playlist(mood).findIndex((entry) => entry.id === track.id);
  }

  /** Crossfades the channel to its playlist when its track is no longer on it (the region changed). */
  private followPreference(channel: MoodChannel): void {
    const deck = channel.deck;
    const first = this.playlist(channel.mood)[0];
    if (!deck || channel.switching || !first || this.playlistIndex(channel.mood, deck.track) >= 0) return;
    channel.trackIndex = 0;
    channel.resumeOffsets.delete(deck.track.id);
    void this.crossfadeTo(channel, first, TRACK_SWITCH_CROSSFADE_SEC);
  }

  private useFallback(mood: MusicMood): void {
    this.failedMoods.add(mood);
    this.fallback?.setMood(mood);
    void this.fallback?.resume();
  }

  /** Tries tracks of the mood starting at trackIndex until one loads. */
  private async acquireStartableDeck(channel: MoodChannel): Promise<Deck | null> {
    const tracks = this.playlist(channel.mood);
    for (let attempt = 0; attempt < tracks.length; attempt += 1) {
      const index = (channel.trackIndex + attempt) % tracks.length;
      const deck = await this.acquireDeck(tracks[index], channel, null);
      if (deck) {
        channel.trackIndex = index;
        return deck;
      }
    }
    return null;
  }

  private async acquireDeck(
    track: MusicTrack,
    channel: MoodChannel,
    exclude: Deck | null,
  ): Promise<Deck | null> {
    const url = await this.loadTrackUrl(track);
    const context = this.context;
    if (!url || !context) return null;
    const decks = this.decksByTrack.get(track.id) ?? [];
    this.decksByTrack.set(track.id, decks);
    let deck = decks.find((candidate) => candidate !== exclude && candidate.element.paused);
    if (!deck && decks.length < 2) {
      const element = new Audio();
      element.preload = "auto";
      element.src = url;
      const source = context.createMediaElementSource(element);
      // Fixed per-track level trim ahead of the deck's fade gain.
      const trim = context.createGain();
      trim.gain.value = Math.pow(10, (track.gainDb ?? 0) / 20);
      const gain = context.createGain();
      source.connect(trim);
      trim.connect(gain);
      deck = { track, element, gain };
      decks.push(deck);
      setElementRate(element, this.playbackRate);
    }
    if (!deck) return null;
    deck.gain.disconnect();
    deck.gain.connect(channel.bus);
    return deck;
  }

  private shouldNativeLoop(channel: MoodChannel, track: MusicTrack): boolean {
    return track.loop === "seamless" && this.playlist(channel.mood).length <= 1;
  }

  private fadeOutChannel(channel: MoodChannel): void {
    const context = this.context;
    if (!context || channel.pauseTimer !== null || !channel.deck) return;
    const now = context.currentTime;
    channel.bus.gain.cancelScheduledValues(now);
    channel.bus.gain.setValueAtTime(channel.bus.gain.value, now);
    channel.bus.gain.linearRampToValueAtTime(0, now + moodFadeOutSec);
    channel.pauseTimer = setTimeout(() => {
      channel.pauseTimer = null;
      const deck = channel.deck;
      if (deck) {
        channel.resumeOffsets.set(deck.track.id, deck.element.currentTime);
        deck.element.pause();
      }
      channel.outgoing?.element.pause();
      channel.outgoing = null;
      channel.deck = null;
    }, moodFadeOutSec * 1000 + 50);
  }

  private ensureMonitor(): void {
    if (this.monitorTimer !== null) return;
    this.monitorTimer = setInterval(() => this.monitor(), MONITOR_INTERVAL_MS);
  }

  /** Handles looping-by-crossfade and playlist rotation for the active mood. */
  private monitor(): void {
    const context = this.context;
    const mood = this.currentMood;
    if (!context || !mood) return;
    const channel = this.channels.get(mood);
    if (!channel?.deck) return;
    const now = context.currentTime;
    if (channel.outgoing && now >= channel.crossfadeEndsAt) {
      channel.outgoing.element.pause();
      channel.outgoing = null;
    }
    if (channel.outgoing || channel.switching) return;
    // A region change that came while a crossfade was loading.
    this.followPreference(channel);
    if (channel.switching) return;
    const deck = channel.deck;
    const duration = deck.element.duration;
    if (!Number.isFinite(duration) || duration <= 0 || deck.element.paused) return;
    if (deck.element.loop) return;
    const tracks = this.playlist(mood);
    const nextIndex = (channel.trackIndex + 1) % tracks.length;
    const nextTrack = tracks[nextIndex];
    const switching = nextTrack.id !== deck.track.id;
    const crossfade = switching
      ? TRACK_SWITCH_CROSSFADE_SEC
      : deck.track.loop === "seamless"
        ? 0.03
        : deck.track.crossfadeSec ?? 2;
    const remaining = duration - deck.element.currentTime;
    if (remaining > crossfade + MONITOR_INTERVAL_MS / 1000) return;
    channel.trackIndex = nextIndex;
    channel.resumeOffsets.delete(deck.track.id);
    void this.crossfadeTo(channel, nextTrack, Math.max(0.03, Math.min(crossfade, remaining)));
  }

  private async crossfadeTo(channel: MoodChannel, track: MusicTrack, seconds: number): Promise<void> {
    const old = channel.deck;
    channel.switching = true;
    let next: Deck | null;
    try {
      next = await this.acquireDeck(track, channel, old);
    } finally {
      channel.switching = false;
    }
    const context = this.context;
    if (!context || !old || channel.deck !== old) return;
    if (!next) {
      old.element.loop = true;
      return;
    }
    next.element.currentTime = 0;
    next.element.loop = this.shouldNativeLoop(channel, track);
    const now = context.currentTime;
    next.gain.gain.cancelScheduledValues(now);
    next.gain.gain.setValueAtTime(0, now);
    next.gain.gain.linearRampToValueAtTime(1, now + seconds);
    old.gain.gain.cancelScheduledValues(now);
    old.gain.gain.setValueAtTime(old.gain.gain.value, now);
    old.gain.gain.linearRampToValueAtTime(0, now + seconds);
    void next.element.play().catch(() => undefined);
    channel.deck = next;
    channel.outgoing = old;
    channel.crossfadeEndsAt = now + seconds + 0.05;
  }
}

/** Change speed and pitch together (no time-stretching). */
function setElementRate(element: HTMLMediaElement, rate: number): void {
  const media = element as HTMLMediaElement & { mozPreservesPitch?: boolean; webkitPreservesPitch?: boolean };
  media.preservesPitch = false;
  media.mozPreservesPitch = false;
  media.webkitPreservesPitch = false;
  if (Math.abs(media.playbackRate - rate) > 0.0005) media.playbackRate = rate;
}
