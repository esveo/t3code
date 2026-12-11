// @effect-diagnostics globalDate:off -- Working days are local calendar days in the viewer's zone.
// Fork: usage pace that counts only the user's working days (setting `usagePaceWorkdays`).

const DAY = 24 * 60 * 60_000;

/** Weekdays as `Date.getDay()` numbers, 0 Sunday to 6 Saturday. */
export const ALL_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

let workdays: ReadonlySet<number> | null = null;

/**
 * Sets the days every client's pace counts. Kept as module state so the many upstream pace call
 * sites stay untouched; clients call this once from their settings. Every day, or none, means
 * the plain linear pace.
 */
export function setUsagePaceWorkdays(days: readonly number[] | null | undefined): void {
  const valid = new Set((days ?? []).filter((day) => ALL_WEEKDAYS.includes(day)));
  workdays = valid.size === 0 || valid.size === ALL_WEEKDAYS.length ? null : valid;
}

/** Splits `from`..`to` at local midnights, which DST may put 23 or 25 hours apart. */
function* localDays(from: number, to: number) {
  let cursor = from;
  while (cursor < to) {
    const date = new Date(cursor);
    const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
    const end = Math.min(midnight, to);
    yield { start: cursor, end, weekday: date.getDay() };
    cursor = end;
  }
}

/** The working-day milliseconds between `from` and `to`, by local calendar days. */
export function workdayMillis(from: number, to: number, days: ReadonlySet<number>): number {
  let total = 0;
  for (const day of localDays(from, to)) {
    if (days.has(day.weekday)) total += day.end - day.start;
  }
  return total;
}

/**
 * The elapsed share of a window from `start` to `end` counting working days only, or null when
 * the linear share applies: every day counts, the window is shorter than a day (a 5-hour window
 * runs within one working day), or it holds no working time at all.
 */
export function workdayElapsedShare(
  start: number,
  now: number,
  end: number,
  days: ReadonlySet<number> | null = workdays,
): number | null {
  if (days === null || end - start < DAY) return null;
  const total = workdayMillis(start, end, days);
  if (total <= 0) return null;
  const clamped = Math.max(start, Math.min(end, now));
  return workdayMillis(start, clamped, days) / total;
}

/**
 * Where each working day of a window ends, as the percent of the window left there: the scale of
 * the bars' pace mark, so a mark shows how far the bar may drop by that evening. Empty when the
 * linear pace applies.
 */
export function workdayMarks(
  window: {
    readonly resetsAt?: string | undefined;
    readonly windowDurationMins?: number | undefined;
  },
  days: ReadonlySet<number> | null = workdays,
): readonly number[] {
  if (days === null || window.resetsAt === undefined || !window.windowDurationMins) return [];
  const end = Date.parse(window.resetsAt);
  const start = end - window.windowDurationMins * 60_000;
  if (!Number.isFinite(end) || end - start < DAY) return [];
  const total = workdayMillis(start, end, days);
  if (total <= 0) return [];
  const marks: number[] = [];
  let worked = 0;
  for (const day of localDays(start, end)) {
    if (!days.has(day.weekday)) continue;
    worked += day.end - day.start;
    const left = (1 - worked / total) * 100;
    if (left >= 1) marks.push(left);
  }
  return marks;
}

/**
 * The days of the first server that limits them. A client connected to several servers follows
 * that one, since a server left at every day has simply not been told.
 */
export function usagePaceWorkdaysOf(
  configs: Iterable<{ readonly settings: { readonly usagePaceWorkdays: readonly number[] } }>,
): readonly number[] | null {
  for (const config of configs) {
    const days = config.settings.usagePaceWorkdays;
    if (days.length > 0 && days.length < ALL_WEEKDAYS.length) return days;
  }
  return null;
}
