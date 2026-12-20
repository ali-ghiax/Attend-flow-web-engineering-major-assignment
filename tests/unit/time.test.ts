import { describe, expect, it } from "vitest";
import { collectionAccepts, deriveEventView, yearMonthInZone } from "../../src/server/time";
import { normalizeRegistrationNumber } from "../../src/lib/registration";
import { safeReturnPath } from "../../src/server/redirects";
import { suggestMappings } from "../../src/domain/mapping";

describe("time boundaries", () => {
  const opensAt = new Date("2026-12-20T10:00:00.000Z");
  const closesAt = new Date("2026-12-20T12:00:00.000Z");

  it("accepts exactly at opening and rejects exactly at closing", () => {
    expect(collectionAccepts({ status: "PUBLISHED", opensAt, closesAt, now: opensAt })).toBe(true);
    expect(collectionAccepts({ status: "PUBLISHED", opensAt, closesAt, now: closesAt })).toBe(false);
    expect(deriveEventView({ status: "PUBLISHED", opensAt, closesAt, now: new Date("2026-12-20T09:59:59.000Z") })).toBe("scheduled");
  });

  it("lets manual closure override the window", () => {
    expect(deriveEventView({ status: "CLOSED", opensAt, closesAt, now: new Date("2026-12-20T11:00:00.000Z") })).toBe("closed");
  });

  it("uses Asia/Karachi calendar months", () => {
    expect(yearMonthInZone(new Date("2026-12-31T20:00:00.000Z"), "Asia/Karachi")).toBe("2027-01");
  });
});

describe("registration numbers", () => {
  it("preserves leading zeros", () => {
    expect(normalizeRegistrationNumber(" 001682 ")).toBe("001682");
  });
});

describe("redirects", () => {
  it("rejects external return paths", () => {
    expect(safeReturnPath("https://evil.example")).toBe("/workspaces");
    expect(safeReturnPath("/attend/abc")).toBe("/attend/abc");
  });
});

describe("mapping suggestions", () => {
  it("classifies the acceptance workbook headers", () => {
    const mapped = suggestMappings(["Sr. No.", "Registration No.", "Student Name", "Department", "Workshop Track", "Submission Time"]);
    expect(mapped[1]?.sourceKey).toBe("registrationNumber");
    expect(mapped[4]?.kind).toBe("STUDENT_INPUT");
    expect(mapped[5]?.sourceKey).toBe("submittedAt");
  });
});
