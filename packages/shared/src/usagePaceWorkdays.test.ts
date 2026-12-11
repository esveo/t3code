// @effect-diagnostics globalDate:off -- Local wall-clock instants keep the day boundaries zone-independent.
import { afterEach, describe, expect, it } from "vite-plus/test";

import { elapsedShare } from "./usageLimits.ts";
import {
  setUsagePaceSchedule,
  workdayElapsedShare,
  workdayMarks,
  workScheduleOf,
} from "./usagePaceWorkdays.ts";

const WEEKDAYS = { days: new Set([1, 2, 3, 4, 5]), hours: null };
const NINE_TO_SIX = { ...WEEKDAYS, hours: { start: 9 * 60, end: 18 * 60 } };
// Local times, so the expectations hold in any time zone. 2026-12-07 is a Monday.
const at = (day: number, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const week = (resetsAt: number) => ({
  resetsAt: new Date(resetsAt).toISOString(),
  windowDurationMins: 7 * 24 * 60,
});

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

  it("counts only working hours and holds still outside them", () => {
    const [start, end] = [at(7), at(14)];
    expect(workdayElapsedShare(start, at(7, 13, 30), end, NINE_TO_SIX)).toBeCloseTo(0.1);
    expect(workdayElapsedShare(start, at(7, 20), end, NINE_TO_SIX)).toBeCloseTo(0.2);
    expect(workdayElapsedShare(start, at(8, 8), end, NINE_TO_SIX)).toBeCloseTo(0.2);
  });

  it("leaves short windows, every hour and windows without working time to the linear share", () => {
    expect(workdayElapsedShare(at(8), at(8, 2), at(8, 5), WEEKDAYS)).toBeNull();
    expect(workdayElapsedShare(at(7), at(8), at(14), null)).toBeNull();
    expect(workdayElapsedShare(at(12), at(12, 12), at(14), WEEKDAYS)).toBeNull();
  });
});

describe("workdayMarks", () => {
  it("marks the end of each working day on the bar's time-left scale", () => {
    const marks = workdayMarks(week(at(14)), WEEKDAYS);
    expect(marks).toHaveLength(4);
    [80, 60, 40, 20].forEach((left, index) => expect(marks[index]).toBeCloseTo(left));
    expect(workdayMarks(week(at(14)), null)).toEqual([]);
    expect(workdayMarks({ ...week(at(14)), windowDurationMins: 300 }, WEEKDAYS)).toEqual([]);
  });

  it("gives a reset before the working day starts no sliver of its own", () => {
    const marks = workdayMarks(week(at(17, 7, 50)), NINE_TO_SIX);
    expect(marks).toHaveLength(4);
    [80, 60, 40, 20].forEach((left, index) => expect(marks[index]).toBeCloseTo(left));
  });
});

describe("workScheduleOf", () => {
  it("treats every day without hours as no schedule", () => {
    expect(
      workScheduleOf({ usagePaceWorkdays: [0, 1, 2, 3, 4, 5, 6], usagePaceWorkHours: null }),
    ).toBeNull();
    expect(
      workScheduleOf({
        usagePaceWorkdays: [0, 1, 2, 3, 4, 5, 6],
        usagePaceWorkHours: { start: 540, end: 1080 },
      }),
    ).not.toBeNull();
  });
});

describe("elapsedShare with a work schedule", () => {
  afterEach(() => setUsagePaceSchedule(null));

  it("follows the schedule and is linear without one", () => {
    const window = {
      id: "weekly",
      kind: "weekly",
      label: "Weekly",
      usedPercent: 0,
      ...week(at(14)),
    } as Parameters<typeof elapsedShare>[0];
    setUsagePaceSchedule(WEEKDAYS);
    expect(elapsedShare(window, at(9))).toBeCloseTo(0.4);
    setUsagePaceSchedule(null);
    expect(elapsedShare(window, at(9))).toBeCloseTo(2 / 7);
  });
});
