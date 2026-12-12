import { strFromU8, unzipSync } from "fflate";
import { nh3dSoundEffectDefinitions } from "../sound-pack-storage";
import { getTranslationStrings } from "../../i18n/core";
import type { AmbienceKind, GroundKind } from "../../plus/audio/procedural-ambience";

export type SoundCatalogSection = "soundpack" | "footsteps" | "ambience";
export type SoundOrigin = "sonniss" | "cc0" | "hybrid" | "original";

export interface SoundCatalogItem {
  /** 1-based deterministic serial number across the entire catalog. */
  readonly index: number;
  readonly id: string;
  readonly section: SoundCatalogSection;
  readonly key: string;
  readonly jaLabel: string;
  readonly fileName: string;
  readonly origin: SoundOrigin;
  readonly attribution: string;
  readonly defaultVolume: number;
  readonly loop: boolean;
  /** Direct URL or Blob URL for immediate playback. */
  readonly url: string;
  readonly byteLength: number | null;
}

const FOOTSTEP_GROUNDS: ReadonlyArray<{
  kind: GroundKind;
  jaLabel: string;
  origin: SoundOrigin;
  attribution: string;
}> = [
  { kind: "stone", jaLabel: "足音：石床（部屋・階段・祭壇）", origin: "cc0", attribution: "Freesound CC0 Foley + Stone Hall IR" },
  { kind: "dirt", jaLabel: "足音：土（鉱山・墓）", origin: "cc0", attribution: "Freesound CC0 Foley" },
  { kind: "gravel", jaLabel: "足音：砂利（通路）", origin: "cc0", attribution: "Freesound CC0 Foley" },
  { kind: "wood", jaLabel: "足音：木（扉・跳ね橋）", origin: "cc0", attribution: "Freesound CC0 Foley" },
  { kind: "water", jaLabel: "足音：水場（池・堀・浅瀬）", origin: "cc0", attribution: "Freesound CC0 Foley" },
  { kind: "ice", jaLabel: "足音：氷", origin: "hybrid", attribution: "Freesound CC0 Foley + Sonniss GDC2026 Ice" },
  { kind: "soft", jaLabel: "足音：柔らかい床（雲・宙）", origin: "cc0", attribution: "Freesound CC0 Carpet Foley" },
];

const AMBIENCE_LIST: ReadonlyArray<{
  kind: AmbienceKind;
  jaLabel: string;
  origin: SoundOrigin;
  attribution: string;
}> = [
  { kind: "fountain", jaLabel: "環境音：泉（fountain）", origin: "cc0", attribution: "Freesound CC0 Recording" },
  { kind: "sink", jaLabel: "環境音：流し台（sink）", origin: "cc0", attribution: "Freesound CC0 Recording" },
  { kind: "court", jaLabel: "環境音：玉座の間（court）", origin: "cc0", attribution: "Freesound CC0 Hall Room Tone" },
  { kind: "vault", jaLabel: "環境音：金庫室（vault）", origin: "sonniss", attribution: "Sonniss GDC2026 Game Audio Bundle" },
  { kind: "beehive", jaLabel: "環境音：蜂の巣（beehive）", origin: "cc0", attribution: "Freesound CC0 Recording" },
  { kind: "zoo", jaLabel: "環境音：動物園（zoo）", origin: "sonniss", attribution: "Sonniss GDC2026 Game Audio Bundle" },
  { kind: "barracks", jaLabel: "環境音：兵舎（barracks）", origin: "sonniss", attribution: "Sonniss GDC2026 Game Audio Bundle" },
  { kind: "swamp", jaLabel: "環境音：沼地（swamp）", origin: "sonniss", attribution: "Sonniss GDC2026 Game Audio Bundle" },
  { kind: "oracle", jaLabel: "環境音：オラクル（oracle）", origin: "sonniss", attribution: "Sonniss GDC2026 Game Audio Bundle" },
  { kind: "shop", jaLabel: "環境音：店（shop）", origin: "cc0", attribution: "Freesound CC0 Ledger, Pen & Coins Foley" },
  { kind: "graveyard", jaLabel: "環境音：墓地（graveyard）", origin: "sonniss", attribution: "Sonniss GDC2026 Game Audio Bundle" },
];

function classifyAttribution(raw: string | undefined): SoundOrigin {
  const s = (raw ?? "").toLowerCase();
  if (s.includes("synth")) return "hybrid";
  if (s.includes("sonniss")) return "sonniss";
  if (s.includes("cc0") || s.includes("freesound_community") || s.includes("freesound.org")) {
    return s.includes("polypiled") || s.includes("cc0") ? "cc0" : "original";
  }
  return "original";
}

interface RawManifestVariation {
  id?: string;
  enabled?: boolean;
  volume?: number;
  fileName?: string;
  mimeType?: string;
  attribution?: string;
  archivePath?: string | null;
}

interface RawManifestSound extends RawManifestVariation {
  key: string;
  variations?: RawManifestVariation[];
}

export async function loadSoundCatalog(): Promise<{
  items: SoundCatalogItem[];
  revokeAll: () => void;
}> {
  const cacheBust = `t=${Date.now()}`;
  const response = await fetch(`/soundpacks/Default.soundpack.zip?${cacheBust}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch Default.soundpack.zip (${response.status})`);
  }
  const zipBytes = new Uint8Array(await response.arrayBuffer());
  const entries = unzipSync(zipBytes);
  const manifestRaw = entries["manifest.json"];
  if (!manifestRaw) {
    throw new Error("Default.soundpack.zip is missing manifest.json");
  }
  const parsed = JSON.parse(strFromU8(manifestRaw)) as {
    pack?: { sounds?: RawManifestSound[] };
  };
  const soundsByKey = new Map<string, RawManifestSound>(
    (parsed.pack?.sounds ?? []).map((s) => [s.key, s]),
  );

  const blobUrls: string[] = [];
  const items: SoundCatalogItem[] = [];
  let nextIndex = 1;

  const jaSoundLabels = getTranslationStrings("ja").soundEffects.byKey;

  // 1. Default.soundpack.zip sounds in deterministic definition order
  for (const def of nh3dSoundEffectDefinitions) {
    const sound = soundsByKey.get(def.key);
    if (!sound) continue;
    const allVars: RawManifestVariation[] = [
      sound,
      ...(Array.isArray(sound.variations) ? sound.variations : []),
    ];
    const baseJa = jaSoundLabels[def.key] ?? def.label;

    allVars.forEach((v, varIdx) => {
      const archivePath = v.archivePath ?? "";
      const fileBytes = archivePath ? entries[archivePath] : undefined;
      let url = "";
      let byteLength: number | null = null;
      if (fileBytes) {
        const blob = new Blob([Uint8Array.from(fileBytes)], {
          type: v.mimeType || "audio/mpeg",
        });
        url = URL.createObjectURL(blob);
        blobUrls.push(url);
        byteLength = fileBytes.byteLength;
      }
      const attribution = String(v.attribution ?? "");
      const origin = classifyAttribution(attribution);
      const jaLabel =
        allVars.length > 1 && varIdx > 0 ? `${baseJa} ${varIdx + 1}` : baseJa;

      items.push({
        index: nextIndex++,
        id: `soundpack:${def.key}:${varIdx + 1}`,
        section: "soundpack",
        key: def.key,
        jaLabel,
        fileName: v.fileName || `${def.key}.mp3`,
        origin,
        attribution,
        defaultVolume: typeof v.volume === "number" ? v.volume : 1,
        loop: false,
        url,
        byteLength,
      });
    });
  }

  // 2. Ground-specific footsteps (7 grounds x 3 variations = 21 items)
  for (const ground of FOOTSTEP_GROUNDS) {
    for (let i = 1; i <= 3; i += 1) {
      const fileName = `${ground.kind}-${i}.mp3`;
      items.push({
        index: nextIndex++,
        id: `footsteps:${ground.kind}:${i}`,
        section: "footsteps",
        key: `footstep-${ground.kind}`,
        jaLabel: `${ground.jaLabel} ${i}`,
        fileName,
        origin: ground.origin,
        attribution: ground.attribution,
        defaultVolume: 0.32,
        loop: false,
        url: `/assets/audio/footsteps/${fileName}?${cacheBust}`,
        byteLength: null,
      });
    }
  }

  // 3. Dungeon ambience loops (11 items)
  for (const amb of AMBIENCE_LIST) {
    const fileName = `${amb.kind}.mp3`;
    items.push({
      index: nextIndex++,
      id: `ambience:${amb.kind}`,
      section: "ambience",
      key: `ambience-${amb.kind}`,
      jaLabel: amb.jaLabel,
      fileName,
      origin: amb.origin,
      attribution: amb.attribution,
      defaultVolume: 0.22,
      loop: true,
      url: `/assets/audio/ambience/${fileName}?${cacheBust}`,
      byteLength: null,
    });
  }

  return {
    items,
    revokeAll: () => {
      for (const u of blobUrls) URL.revokeObjectURL(u);
    },
  };
}
