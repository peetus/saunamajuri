import { describe, expect, it } from "vitest";
import { overlaps } from "./overlap.js";
import { type Span } from "./types.js";

const at = (hour: number, minute = 0): string =>
  `2026-09-22T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`;

/** Starts from `firstHour` to `lastHour`:`lastMinute`, for a three-hour run. */
function span(firstHour: number, lastHour: number, lastMinute = 0): Span {
  return {
    firstStart: at(firstHour),
    lastStart: at(lastHour, lastMinute),
    endDate: new Date(Date.parse(at(lastHour, lastMinute)) + 3 * 3_600_000).toISOString(),
    cheapestPrice: 1,
    dearestPrice: 1,
  };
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
