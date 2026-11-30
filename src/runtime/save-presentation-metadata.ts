import { sanitizeStartupInitOptionTokens } from "./startup-init-options";
import type { NethackRuntimeVersion } from "./types";

export type SavePresentationCategory = "manual" | "autosave";

export function normalizeSavePresentationRuntimeVersion(
  rawValue: unknown,
): NethackRuntimeVersion | undefined {
  // Metadata written for the removed NetHack 3.6.7 and Slash'EM runtimes is
  // treated as carrying no runtime.
  return rawValue === "5.0" ? rawValue : undefined;
}

export function normalizeStoredSaveInitOptions(
  rawInitOptions: unknown,
  runtimeVersion?: NethackRuntimeVersion,
): string[] {
  if (runtimeVersion) {
    return sanitizeStartupInitOptionTokens(rawInitOptions);
  }
  if (!Array.isArray(rawInitOptions)) {
    return [];
  }

  // Legacy metadata did not record its runtime. Preserve its raw string tokens
  // until the save list supplies the owning runtime, where they are sanitized.
  return rawInitOptions
    .filter((token): token is string => typeof token === "string")
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

export function resolveSaveResumeInitOptionTokens(
  rawInitOptions: unknown,
): string[] {
  // Tokens the startup options no longer offer (number_pad, which the core
  // now fixes) are dropped here, so old metadata resumes like any other.
  return sanitizeStartupInitOptionTokens(rawInitOptions);
}

export function getRuntimeSavePresentationMetadataKey(
  runtimeVersion: NethackRuntimeVersion,
  category: SavePresentationCategory,
  runtimeName: string,
): string {
  return `${runtimeVersion}:${category}:${runtimeName}`;
}

export function getLegacySavePresentationMetadataKey(
  category: SavePresentationCategory,
  runtimeName: string,
): string {
  return `${category}:${runtimeName}`;
}

export function resolveSavePresentationMetadataEntry<T>(
  metadataByKey: Record<string, T>,
  runtimeVersion: NethackRuntimeVersion,
  category: SavePresentationCategory,
  runtimeName: string,
): T | undefined {
  return (
    metadataByKey[
      getRuntimeSavePresentationMetadataKey(
        runtimeVersion,
        category,
        runtimeName,
      )
    ] ??
    metadataByKey[getLegacySavePresentationMetadataKey(category, runtimeName)]
  );
}
