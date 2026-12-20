import type { ColumnKind } from "@prisma/client";

export type MappingSuggestion = {
  columnIndex: number;
  columnLetter: string;
  headerText: string;
  kind: ColumnKind;
  sourceKey: string | null;
  ambiguous: boolean;
};

export function suggestMappings(headers: string[]): MappingSuggestion[] {
  const seen = new Map<string, number>();
  return headers
    .map((headerText, index) => {
      const key = headerText.toLowerCase();
      if (headerText) seen.set(key, (seen.get(key) ?? 0) + 1);
      const suggestion = classifyHeader(headerText);
      return {
        columnIndex: index,
        columnLetter: columnLetter(index),
        headerText,
        ...suggestion,
        ambiguous: suggestion.ambiguous || (headerText !== "" && (seen.get(key) ?? 0) > 1),
      };
    })
    .map((item, _, all) => ({
      ...item,
      ambiguous:
        item.ambiguous ||
        all.filter((other) => other.headerText && other.headerText.toLowerCase() === item.headerText.toLowerCase()).length > 1,
    }));
}

function classifyHeader(header: string): { kind: ColumnKind; sourceKey: string | null; ambiguous: boolean } {
  const value = header.toLowerCase();
  if (!value) return { kind: "BLANK", sourceKey: null, ambiguous: true };
  if (/^(sr\.?\s*no\.?|s\.?\s*no\.?|serial)/.test(value)) return { kind: "GENERATED", sourceKey: "rowNumber", ambiguous: false };
  if (/reg(istration)?\.?\s*(no|number|#)?/.test(value) || value === "id") {
    return { kind: "VERIFIED_PROFILE", sourceKey: "registrationNumber", ambiguous: false };
  }
  if (/student\s*name|^name$/.test(value)) return { kind: "VERIFIED_PROFILE", sourceKey: "fullName", ambiguous: false };
  if (/department|dept/.test(value)) return { kind: "VERIFIED_PROFILE", sourceKey: "department", ambiguous: false };
  if (/^society$/.test(value)) return { kind: "EVENT_METADATA", sourceKey: "society", ambiguous: false };
  if (/^event$|event title/.test(value)) return { kind: "EVENT_METADATA", sourceKey: "eventTitle", ambiguous: false };
  if (/^date$/.test(value)) return { kind: "GENERATED", sourceKey: "eventDate", ambiguous: false };
  if (/submission\s*time|time/.test(value)) return { kind: "GENERATED", sourceKey: "submittedAt", ambiguous: false };
  return { kind: "STUDENT_INPUT", sourceKey: null, ambiguous: false };
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}
