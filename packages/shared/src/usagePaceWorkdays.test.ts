// @effect-diagnostics globalDate:off -- Local wall-clock instants keep the day boundaries zone-independent.
import { afterEach, describe, expect, it } from "vite-plus/test";

import { elapsedShare } from "./usageLimits.ts";
import { setUsagePaceWorkdays, workdayElapsedShare, workdayMarks } from "./usagePaceWorkdays.ts";

const WEEKDAYS = new Set([1, 2, 3, 4, 5]);
// Local times, so the expectations hold in any time zone. 2026-12-07 is a Monday.
const at = (day: number, hour = 0) => new Date(2026, 11, day, hour).getTime();

describe("workdayElapsedShare", () => {
  it("counts each working day of a Monday-reset week as a fifth", () => {
    const [start, end] = [at(7), at(14)];
    expect(workdayElapsedShare(start, at(8), end, WEEKDAYS)).toBeCloseTo(0.2);
    expect(workdayElapsedShare(start, at(10, 12), end, WEEKDAYS)).toBeCloseTo(0.7);
    expect(workdayElapsedShare(start, at(12), end, WEEKDAYS)).toBe(1);
    expect(workdayElapsedShare(start, at(13, 18), end, WEEKDAYS)).toBe(1);
  });

  it("holds still over the weekend inside a window that resets midweek", () => {
    const [start, end] = [at(10, 10), at(17, 10)];
    const friday = workdayElapsedShare(start, at(12), end, WEEKDAYS);
    expect(workdayElapsedShare(start, at(13, 20), end, WEEKDAYS)).toBe(friday);
    expect(friday).toBeCloseTo((14 + 24) / (5 * 24));
  });

  it("leaves short windows, every day and windows without working time to the linear share", () => {
    expect(workdayElapsedShare(at(8), at(8, 2), at(8, 5), WEEKDAYS)).toBeNull();
    expect(workdayElapsedShare(at(7), at(8), at(14), null)).toBeNull();
    expect(workdayElapsedShare(at(12), at(12, 12), at(14), WEEKDAYS)).toBeNull();
  });
});

describe("elapsedShare with working days", () => {
  afterEach(() => setUsagePaceWorkdays(null));

  it("follows the configured days and treats every day as linear", () => {
    const window = {
      id: "weekly",
      kind: "weekly",
      label: "Weekly",
      usedPercent: 0,
      windowDurationMins: 7 * 24 * 60,
      resetsAt: new Date(at(14)).toISOString(),
    } as Parameters<typeof elapsedShare>[0];
    setUsagePaceWorkdays([1, 2, 3, 4, 5]);
    expect(elapsedShare(window, at(9))).toBeCloseTo(0.4);
    setUsagePaceWorkdays([0, 1, 2, 3, 4, 5, 6]);
    expect(elapsedShare(window, at(9))).toBeCloseTo(2 / 7);
  });
});

describe("workdayMarks", () => {
  it("marks the end of each working day on the bar's time-left scale", () => {
    const window = { resetsAt: new Date(at(14)).toISOString(), windowDurationMins: 7 * 24 * 60 };
    const marks = workdayMarks(window, WEEKDAYS);
    expect(marks).toHaveLength(4);
    [80, 60, 40, 20].forEach((left, index) => expect(marks[index]).toBeCloseTo(left));
    expect(workdayMarks(window, null)).toEqual([]);
    expect(workdayMarks({ ...window, windowDurationMins: 300 }, WEEKDAYS)).toEqual([]);
  });
});
