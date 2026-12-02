import type { SectionSchema } from '@/types/configurator/formConfigurator/sectionSchema';
import type { QuestionSchema } from '@/types/configurator/formConfigurator/questionSchema';

function flattenFormQuestions(sec: SectionSchema): QuestionSchema[] {
  const here = sec.questions ?? [];
  const kids = (sec.subsections ?? []).flatMap((s) => flattenFormQuestions(s as SectionSchema));
  return [...here, ...kids];
}

function flattenFormSections(secs: SectionSchema[]): SectionSchema[] {
  return secs.flatMap((s) => [s, ...(s.subsections ? flattenFormSections(s.subsections) : [])]);
}

/** Default values from schema: only keys where `defaultValue` is defined. */
export function buildFormDefaultValuesFromSchema(sections: SectionSchema[]): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  for (const sec of flattenFormSections(sections)) {
    for (const q of flattenFormQuestions(sec)) {
      if (q.defaultValue !== undefined) d[q.id] = q.defaultValue;
    }
  }
  return d;
}

/** Peel editor prefix/suffix off an exported value (e.g. 0x80000000 → 80). */
function stripDisplayAffixes(value: unknown, prefix?: string, suffix?: string): unknown {
  if (typeof value !== "string" || (!prefix && !suffix)) return value;
  let s = value.trim();
  if (prefix && s.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()) {
    s = s.slice(prefix.length);
  }
  if (suffix && s.slice(-suffix.length).toLowerCase() === suffix.toLowerCase()) {
    s = s.slice(0, -suffix.length);
  }
  return s;
}

/**
 * Builds react-hook-form default values from persisted `configData` (flat key/value, e.g. exporter output).
 * For each question id in the schema: use `configData[id]` when present and not null; otherwise `defaultValue`.
 * Prefix/suffix are stripped so the editor keeps the mid digits.
 */
export function mergePersistedConfigDataIntoFormValues(
  sections: SectionSchema[],
  configData: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...buildFormDefaultValuesFromSchema(sections) };
  const data = configData ?? {};
  const questions = flattenFormSections(sections).flatMap((sec) => flattenFormQuestions(sec));

  for (const q of questions) {
    const raw = data[q.id];
    if (raw !== undefined && raw !== null) {
      merged[q.id] = stripDisplayAffixes(raw, q.prefix, q.suffix);
    } else if (merged[q.id] === undefined && q.defaultValue !== undefined) {
      /* istanbul ignore next */
      merged[q.id] = q.defaultValue;
    }
  }

  return merged;
}
