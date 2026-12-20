import { describe, expect, it } from "vitest";
import { suggestMappings } from "../../src/domain/mapping";
import { validateAnswers } from "../../src/domain/forms";
import { fromZonedLocal, yearMonthInZone } from "../../src/server/time";
import { toInternalPath } from "../../src/server/redirects";
import { PLAN_SEED } from "../../src/domain/plans";

describe("forms", () => {
  const fields = [
    { stableKey: "workshopTrack", fieldType: "SELECT" as const, required: true, readOnly: false, minLength: null, maxLength: 40, minValue: null, maxValue: null, choicesJson: ["Web", "AI"] },
    { stableKey: "registrationNumber", fieldType: "TEXT" as const, required: true, readOnly: true, minLength: null, maxLength: null, minValue: null, maxValue: null, choicesJson: null },
  ];

  it("rejects unknown choices and unknown fields", () => {
    expect(() => validateAnswers(fields, { workshopTrack: "Design" }, { registrationNumber: "001682" })).toThrow(/allowed/);
    expect(() => validateAnswers(fields, { workshopTrack: "Web", extra: "x" }, { registrationNumber: "001682" })).toThrow(/Unknown field/);
  });

  it("derives verified fields on the server and stores formula-like text as literal", () => {
    const cleaned = validateAnswers(fields, { workshopTrack: "Web", registrationNumber: "999" }, { registrationNumber: "001682" });
    expect(cleaned.registrationNumber).toBe("001682");
    const literal = validateAnswers(
      [{ ...fields[0]!, fieldType: "TEXT", choicesJson: null }],
      { workshopTrack: "=1+1" },
      {},
    );
    expect(literal.workshopTrack).toBe("'=1+1");
  });
});

describe("plans", () => {
  it("seeds the published PKR tiers", () => {
    expect(PLAN_SEED.map((plan) => plan.monthlyPricePkr)).toEqual([0, 1499, 3499, 9999]);
    expect(PLAN_SEED[0]?.customTemplates).toBe(false);
    expect(PLAN_SEED[1]?.customTemplates).toBe(true);
  });
});

describe("timezone parsing", () => {
  it("treats datetime-local values as Asia/Karachi wall time", () => {
    const utc = fromZonedLocal("2026-12-20T18:30", "Asia/Karachi");
    expect(utc.toISOString()).toBe("2026-12-20T13:30:00.000Z");
    expect(yearMonthInZone(utc, "Asia/Karachi")).toBe("2026-12");
  });
});

describe("return paths", () => {
  it("accepts Auth.js absolute callback URLs on this origin path", () => {
    expect(toInternalPath("http://localhost:3000/attend/cusit-open-workshop-token")).toBe("/attend/cusit-open-workshop-token");
  });
});

describe("ambiguous headers", () => {
  it("flags duplicate headings", () => {
    const mapped = suggestMappings(["Name", "Name"]);
    expect(mapped.every((item) => item.ambiguous)).toBe(true);
  });
});
