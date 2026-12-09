import { describe, expect, it } from "vitest";
import { helsinkiDate, helsinkiWeekdayTime } from "./time.js";

describe("helsinkiDate", () => {
  it("agrees with UTC in the middle of the day", () => {
    expect(helsinkiDate(new Date("2026-09-21T12:00:00.000Z"))).toBe("2026-09-21");
  });

  // The whole point of the function. In September Helsinki is UTC+3, so the
  // Finnish day starts at 21:00Z the evening before.
  it("puts a late-evening UTC instant on the next Finnish day", () => {
    expect(helsinkiDate(new Date("2026-09-21T21:00:00.000Z"))).toBe("2026-09-22");
  });

  it("keeps 20:59Z on the same Finnish day", () => {
    expect(helsinkiDate(new Date("2026-09-21T20:59:00.000Z"))).toBe("2026-09-21");
  });

  // Winter is UTC+2, so the boundary moves an hour later.
  it("uses the winter offset in winter", () => {
    expect(helsinkiDate(new Date("2026-01-15T21:00:00.000Z"))).toBe("2026-01-15");
    expect(helsinkiDate(new Date("2026-01-15T22:00:00.000Z"))).toBe("2026-01-16");
  });

  // The clocks go back at 01:00Z on 25 October, so that Finnish day runs from
  // 21:00Z under the summer offset to 22:00Z under the winter one.
  it("gives the day the clocks go back its 25 hours", () => {
    expect(helsinkiDate(new Date("2026-10-24T21:00:00.000Z"))).toBe("2026-10-25");
    expect(helsinkiDate(new Date("2026-10-25T21:59:00.000Z"))).toBe("2026-10-25");
    expect(helsinkiDate(new Date("2026-10-25T22:00:00.000Z"))).toBe("2026-10-26");
  });

  // And forward at 01:00Z on 29 March, from 22:00Z under winter to 21:00Z.
  it("gives the day the clocks go forward its 23 hours", () => {
    expect(helsinkiDate(new Date("2026-03-28T22:00:00.000Z"))).toBe("2026-03-29");
    expect(helsinkiDate(new Date("2026-03-29T20:59:00.000Z"))).toBe("2026-03-29");
    expect(helsinkiDate(new Date("2026-03-29T21:00:00.000Z"))).toBe("2026-03-30");
  });

  it("sorts lexicographically, so it can be part of a sort key", () => {
    const dates = [
      helsinkiDate(new Date("2026-09-22T12:00:00.000Z")),
      helsinkiDate(new Date("2026-01-02T12:00:00.000Z")),
      helsinkiDate(new Date("2026-09-21T12:00:00.000Z")),
    ];

    expect([...dates].sort()).toEqual(["2026-01-02", "2026-09-21", "2026-09-22"]);
  });
});

describe("helsinkiWeekdayTime", () => {
  it("renders a weekday and a Finnish-notation time", () => {
    expect(helsinkiWeekdayTime(new Date("2026-09-21T20:00:00.000Z"))).toBe("ma 23.00");
  });

  it("renders the repeated hour the same both times the clocks show it", () => {
    expect(helsinkiWeekdayTime(new Date("2026-10-25T00:15:00.000Z"))).toBe("su 03.15");
    expect(helsinkiWeekdayTime(new Date("2026-10-25T01:15:00.000Z"))).toBe("su 03.15");
  });
});
