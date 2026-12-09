// Opt-in audit: lists NetHack source messages still displayed in English.
//   node scripts/i18n/extract-source-messages.mjs <NetHack>/src samples.json
//   NH_MESSAGE_SAMPLES=samples.json npx vitest run src/i18n/source-message-coverage.test.ts
// Writes <samples>-untranslated.tsv next to the input (location, format, samples).
// Each form of a message (one per choice of its literal arguments) must have
// a Japanese sample; Sprintf() text may also be a prompt or a window line,
// and questions are checked as the prompt dialog shows them.
// A form that translates with "the jackal" is tried again with every other
// shape do_name.c x_monnam() gives a monster ("Mike the invisible Chevalier",
// "the invisible Fido", ...): failures go to <samples>-names.tsv.
import { expect, it, vi } from "vitest";
import { setCurrentLocale } from "./core";

// Vitest exposes the process environment as import.meta.env.
const samplesFile = (import.meta.env as Record<string, string | undefined>).NH_MESSAGE_SAMPLES;

/** Shown in English: no Japanese, or any English word kept apart from the sample's arguments. */
function isUntranslated(text: string): boolean {
  return !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text)
    || /[A-Za-z]{3,}/.test(text.replace(/KAABLAMM|Kaablamm|Anhur|Agent|Asidonhopo|NetHack|#\w+/g, ""));
}

it.skipIf(!samplesFile)("reports source messages without a Japanese rendering", async () => {
  const { readFileSync, writeFileSync } = await vi.importActual<{
    readFileSync: (path: string, encoding: "utf8") => string;
    writeFileSync: (path: string, data: string) => void;
  }>("node:fs");
  setCurrentLocale("ja");
  const { presentGameMessage } = await import("./message-presentation");
  const { translateGamePrompt } = await import("./game-prompts");
  const { translateGameMenuItem } = await import("./game-menu");
  const { translateReportLine } = await import("./report-text");
  const entries = JSON.parse(readFileSync(samplesFile!, "utf8")) as {
    file: string; line: number; call?: string; format: string; samples: string[]; groups?: string[][]; forms?: string[];
  }[];
  const report: string[] = [];
  const nameReport: string[] = [];
  // Names a pet or shopkeeper was given stay in English, so those words do not count.
  const keptNames = (text: string): string => text.replace(/Fido|Asidonhopo/g, "");
  const nameShapes = (article: string): string[] => [
    "Mike the invisible Chevalier", `${article} invisible Fido`, "Asidonhopo the invisible shopkeeper", `${article} invisible jackal`,
  ];
  for (const entry of entries) {
    const assembled = entry.call === "Sprintf" || entry.call === "Snprintf";
    // Questions (yn(), ynq(), yn_function(), paranoid_query(), getlin()) are shown only as prompts.
    const question = /^(?:yn_function|yn|y_n|ynq|ynaq|nyaq|nyNaq|ynNaq|paranoid_query|getlin)$/.test(entry.call ?? "");
    const render = (sample: string): string => {
      if (question) return translateGamePrompt(sample, "ja");
      const message = presentGameMessage(sample, "ja").text;
      if (!assembled || !isUntranslated(message)) return message;
      return [translateGamePrompt(sample, "ja"), translateReportLine(sample, "ja"), translateGameMenuItem(sample, "", "ja")]
        .find((text) => !isUntranslated(text)) ?? message;
    };
    const groups = entry.groups ?? [entry.samples];
    const failingForms = groups
      .map((group, index) => ({ form: entry.forms?.[index] ?? entry.format, results: group.map((sample) => [sample, render(sample)] as const) }))
      .filter(({ results }) => !results.some(([, ja]) => !isUntranslated(ja)));
    for (const group of groups) {
      const sample = group.find((text) => /\b[Tt]he jackal\b(?!')/.test(text) && !isUntranslated(render(text)));
      if (!sample) continue;
      const failing = nameShapes(/\bThe jackal\b/.test(sample) ? "The" : "the")
        .map((shape) => sample.replace(/\b[Tt]he jackal\b(?!')/, shape))
        .map((text) => [text, render(text)] as const)
        .filter(([, ja]) => isUntranslated(keptNames(ja)));
      if (failing.length) nameReport.push(`${entry.file}:${entry.line}\t${entry.format}\t${failing.map(([en, ja]) => (ja === en ? en : `${en} => ${ja}`)).join(" || ")}`.replace(/\n/g, "\\n"));
    }
    if (!failingForms.length) continue;
    const failing = failingForms.map(({ results }) => results);
    // Columns: location, format, failing samples, and the failing forms (dictionary keys to add).
    report.push(`${entry.file}:${entry.line}\t${entry.format}\t${failing.flat().map(([en, ja]) => (ja === en ? en : `${en} => ${ja}`)).join(" || ")}\t${failingForms.map(({ form }) => form).join(" || ")}`
      .replace(/\n/g, "\\n"));
  }
  writeFileSync(samplesFile!.replace(/\.json$/, "") + "-untranslated.tsv", report.join("\n"));
  writeFileSync(samplesFile!.replace(/\.json$/, "") + "-names.tsv", nameReport.join("\n"));
  console.info(`${report.length} of ${entries.length} source formats have a form without a Japanese sample`);
  console.info(`${nameReport.length} translated forms fail with another monster name shape`);
  expect(entries.length).toBeGreaterThan(0);
}, 600000);
