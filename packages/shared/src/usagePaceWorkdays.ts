// @effect-diagnostics globalDate:off -- Working days are local calendar days in the viewer's zone.
// Fork: usage pace that counts only the user's working time (`usagePaceWorkdays`, `usagePaceWorkHours`).

const DAY = 24 * 60 * 60_000;

/** Weekdays as `Date.getDay()` numbers, 0 Sunday to 6 Saturday. */
export const ALL_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

/** Working hours as minutes after local midnight; `end` is exclusive. */
export interface WorkHours {
  readonly start: number;
  readonly end: number;
}

/** The working time the pace counts: these weekdays, within `hours` when set. */
export interface WorkSchedule {
  readonly days: ReadonlySet<number>;
  readonly hours: WorkHours | null;
}

interface ScheduleSettings {
  readonly usagePaceWorkdays: readonly number[];
  readonly usagePaceWorkHours: WorkHours | null;
}

/** The schedule some settings ask for, or null when they count every hour of every day. */
export function workScheduleOf(settings: ScheduleSettings): WorkSchedule | null {
  const days = new Set(settings.usagePaceWorkdays.filter((day) => ALL_WEEKDAYS.includes(day)));
  const hours = settings.usagePaceWorkHours;
  const validHours = hours !== null && hours.start < hours.end ? hours : null;
  if (days.size === 0) return null;
  if (days.size === ALL_WEEKDAYS.length && validHours === null) return null;
  return { days, hours: validHours };
}

let schedule: WorkSchedule | null = null;

/**
 * Sets the working time every client's pace counts. Kept as module state so the many upstream
 * pace call sites stay untouched; clients call this from their server settings.
 */
export function setUsagePaceSchedule(next: WorkSchedule | null): void {
  schedule = next;
}

/** The working stretch of each local day between `from` and `to`, DST-safe. */
function* workStretches(from: number, to: number, work: WorkSchedule) {
  let cursor = from;
  while (cursor < to) {
    const date = new Date(cursor);
    const [y, m, d] = [date.getFullYear(), date.getMonth(), date.getDate()];
    const midnight = new Date(y, m, d + 1).getTime();
    if (work.days.has(date.getDay())) {
      const open = work.hours ? new Date(y, m, d, 0, work.hours.start).getTime() : cursor;
      const close = work.hours ? new Date(y, m, d, 0, work.hours.end).getTime() : midnight;
      const start = Math.max(open, cursor);
      const end = Math.min(close, to);
      if (start < end) yield { start, end, dayEnds: close <= to };
    }
    cursor = midnight;
  }
}

/** The working milliseconds between `from` and `to`. */
export function workMillis(from: number, to: number, work: WorkSchedule): number {
  let total = 0;
  for (const stretch of workStretches(from, to, work)) total += stretch.end - stretch.start;
  return total;
}

/**
 * The elapsed share of a window from `start` to `end` counting working time only, or null when
 * the linear share applies: every hour counts, the window is shorter than a day (a 5-hour window
 * runs within one working day), or it holds no working time at all.
 */
export function workdayElapsedShare(
  start: number,
  now: number,
  end: number,
  work: WorkSchedule | null = schedule,
): number | null {
  if (work === null || end - start < DAY) return null;
  const total = workMillis(start, end, work);
  if (total <= 0) return null;
  const clamped = Math.max(start, Math.min(end, now));
  return workMillis(start, clamped, work) / total;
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
  work: WorkSchedule | null = schedule,
): readonly number[] {
  if (work === null || window.resetsAt === undefined || !window.windowDurationMins) return [];
  const end = Date.parse(window.resetsAt);
  const start = end - window.windowDurationMins * 60_000;
  if (!Number.isFinite(end) || end - start < DAY) return [];
  const total = workMillis(start, end, work);
  if (total <= 0) return [];
  const marks: number[] = [];
  let worked = 0;
  for (const stretch of workStretches(start, end, work)) {
    worked += stretch.end - stretch.start;
    const left = (1 - worked / total) * 100;
    if (stretch.dayEnds && left >= 1) marks.push(left);
  }
  return marks;
}

/**
 * The schedule of the first server that limits the working time. A client connected to several
 * servers follows that one, since a server left at every hour has simply not been told.
 */
export function usagePaceScheduleOf(
  configs: Iterable<{ readonly settings: ScheduleSettings }>,
): WorkSchedule | null {
  for (const config of configs) {
    const work = workScheduleOf(config.settings);
    if (work !== null) return work;
  }
  return null;
}

/** A stable text form of a schedule, for selectors that must not re-render on equal values. */
export function scheduleKey(work: WorkSchedule | null): string {
  if (work === null) return "";
  const hours = work.hours ? `${work.hours.start}-${work.hours.end}` : "";
  return `${[...work.days].sort().join(",")}|${hours}`;
}

export function scheduleFromKey(key: string): WorkSchedule | null {
  if (key === "") return null;
  const [days = "", hours = ""] = key.split("|");
  const [start = 0, end = 0] = hours.split("-").map(Number);
  return {
    days: new Set(days.split(",").map(Number)),
    hours: hours === "" ? null : { start, end },
  };
}
