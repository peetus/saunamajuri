import { describe, expect, it } from "vitest";
import { overlaps } from "./overlap.js";
import { type StartRange } from "./types.js";

const at = (hour: number, minute = 0): string =>
  `2026-09-22T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`;

/**
 * Starts from `firstHour` to `lastHour`:`lastMinute`. The tests read them as
 * starts of a three-hour run, so a span's runs reach three hours past its last start.
 */
function span(firstHour: number, lastHour: number, lastMinute = 0): StartRange {
  return { firstStart: at(firstHour), lastStart: at(lastHour, lastMinute) };
}

describe("overlaps", () => {
  it("is true for identical spans", () => {
    expect(overlaps(span(0, 2), span(0, 2))).toBe(true);
  });

  // The case the dedupe exists for: as the lead-time cutoff advances, the same
  // trough is reported with its earliest starts gone.
  it("is true when the cutoff has passed the earlier starts", () => {
    expect(overlaps(span(0, 2), span(1, 2))).toBe(true);
  });

  it("is true when later prices have extended the same starts", () => {
    expect(overlaps(span(0, 2), span(1, 5))).toBe(true);
  });

  it("is true when one span contains the other", () => {
    expect(overlaps(span(0, 6), span(2, 3))).toBe(true);
  });

  it("is true when the spans share only a boundary start", () => {
    expect(overlaps(span(0, 2), span(2, 4))).toBe(true);
    expect(overlaps(span(2, 4), span(0, 2))).toBe(true);
  });

  it("is false when only the runs, not the starts, overlap", () => {
    expect(overlaps(span(20, 20, 15), span(22, 23))).toBe(false);
  });

  it("is false for separated spans", () => {
    expect(overlaps(span(0, 2), span(5, 7))).toBe(false);
  });

  it("does not depend on argument order", () => {
    expect(overlaps(span(1, 2), span(0, 2))).toBe(true);
    expect(overlaps(span(22, 23), span(20, 20, 15))).toBe(false);
  });
});
