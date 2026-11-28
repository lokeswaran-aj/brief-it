import { DateTime, IANAZone } from "luxon";
import type {
  ScheduleFrequency,
  ScheduleStatus,
} from "@/lib/db/briefing-schema";

export const SCHEDULE_MODES = [
  "manual",
  "daily",
  "selected_weekdays",
  "weekly",
  "biweekly",
  "monthly",
] as const;

export type ScheduleMode = (typeof SCHEDULE_MODES)[number];

export const SCHEDULE_MODE_LABELS: Record<ScheduleMode, string> = {
  manual: "Manual",
  daily: "Daily",
  selected_weekdays: "Weekdays",
  weekly: "Weekly",
  biweekly: "Biweekly",
  monthly: "Monthly",
};

export interface WeekdayOption {
  iso: number;
  short: string;
  abbr: string;
  long: string;
  plural: string;
}

export const WEEKDAY_OPTIONS: readonly WeekdayOption[] = [
  { iso: 1, short: "M", abbr: "Mon", long: "Monday", plural: "Mondays" },
  { iso: 2, short: "T", abbr: "Tue", long: "Tuesday", plural: "Tuesdays" },
  { iso: 3, short: "W", abbr: "Wed", long: "Wednesday", plural: "Wednesdays" },
  { iso: 4, short: "T", abbr: "Thu", long: "Thursday", plural: "Thursdays" },
  { iso: 5, short: "F", abbr: "Fri", long: "Friday", plural: "Fridays" },
  { iso: 6, short: "S", abbr: "Sat", long: "Saturday", plural: "Saturdays" },
  { iso: 7, short: "S", abbr: "Sun", long: "Sunday", plural: "Sundays" },
] as const;

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English" },
] as const;

export type SupportedLanguageCode =
  (typeof SUPPORTED_LANGUAGES)[number]["code"];

export interface TimeOption {
  value: string;
  label: string;
}

export const TIME_OPTIONS: readonly TimeOption[] = Array.from(
  { length: 48 },
  (_, index) => {
    const hours = Math.floor(index / 2);
    const minutes = index % 2 === 0 ? 0 : 30;
    const value = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    return {
      value,
      label: formatTime12Hour(value),
    };
  },
);

export const DAY_OF_MONTH_OPTIONS = Array.from({ length: 31 }, (_, index) => {
  const day = index + 1;
  return {
    value: day,
    label: formatOrdinal(day),
  };
});

export interface ScheduleConfig {
  frequency: ScheduleFrequency;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  timeOfDay: string;
  timezone: string;
}

export interface ScheduleLike extends ScheduleConfig {
  status: ScheduleStatus;
  nextRunAt: Date | null;
}

export function isValidIanaTimezone(timezone: string): boolean {
  return Boolean(timezone) && IANAZone.isValidZone(timezone);
}

export function normalizeTimeOfDayForDb(raw: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid time_of_day value: ${raw}`);
  }
  return `${match[1]}:${match[2]}:${match[3] ?? "00"}`;
}

export function formatTimeOfDayForInput(raw: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(raw.trim());
  if (!match) {
    return "07:30";
  }
  return `${match[1]}:${match[2]}`;
}

export function formatTime12Hour(raw: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(raw.trim());
  if (!match) {
    return raw;
  }
  const hour24 = Number(match[1]);
  const minute = match[2];
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${suffix}`;
}

export function formatOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${day}th`;
  }
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

export function getLanguageLabel(code: string): string {
  const match = SUPPORTED_LANGUAGES.find((item) => item.code === code);
  return match ? match.label : code;
}

function parseHourMinute(timeOfDay: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(
    timeOfDay.trim(),
  );
  if (!match) {
    throw new Error(`Invalid timeOfDay: ${timeOfDay}`);
  }
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

function setWallClock(
  date: DateTime,
  hour: number,
  minute: number,
): DateTime {
  return date.set({ hour, minute, second: 0, millisecond: 0 });
}

function buildMonthlyCandidate(
  year: number,
  month: number,
  dayOfMonth: number,
  hour: number,
  minute: number,
  timezone: string,
): DateTime {
  const firstOfMonth = DateTime.fromObject(
    { year, month, day: 1 },
    { zone: timezone },
  );
  const clampedDay = Math.min(dayOfMonth, firstOfMonth.daysInMonth ?? 28);
  return DateTime.fromObject(
    {
      year,
      month,
      day: clampedDay,
      hour,
      minute,
      second: 0,
      millisecond: 0,
    },
    { zone: timezone },
  );
}

/**
 * Computes the next UTC occurrence for a schedule strictly after `fromDate`.
 * For biweekly schedules, starting/resuming selects the next upcoming chosen
 * weekday; subsequent runs advance by 14 local days via `computeSubsequentRunAt`.
 */
export function computeNextRunAt(
  config: ScheduleConfig,
  fromDate: Date = new Date(),
): Date {
  if (!isValidIanaTimezone(config.timezone)) {
    throw new Error(`Invalid IANA timezone: ${config.timezone}`);
  }

  const { hour, minute } = parseHourMinute(config.timeOfDay);
  const nowLocal = DateTime.fromJSDate(fromDate, { zone: config.timezone });

  if (config.frequency === "daily") {
    const todayCandidate = setWallClock(nowLocal, hour, minute);
    const next =
      todayCandidate > nowLocal
        ? todayCandidate
        : setWallClock(nowLocal.plus({ days: 1 }), hour, minute);
    return next.toUTC().toJSDate();
  }

  if (
    config.frequency === "selected_weekdays" ||
    config.frequency === "weekly" ||
    config.frequency === "biweekly"
  ) {
    const allowedDays = new Set(
      config.daysOfWeek.filter((day) => day >= 1 && day <= 7),
    );
    if (allowedDays.size === 0) {
      throw new Error(
        `Frequency "${config.frequency}" requires at least one weekday.`,
      );
    }

    for (let offset = 0; offset <= 7; offset += 1) {
      const targetDay = nowLocal.plus({ days: offset });
      if (!allowedDays.has(targetDay.weekday)) {
        continue;
      }
      const candidate = setWallClock(targetDay, hour, minute);
      if (candidate > nowLocal) {
        return candidate.toUTC().toJSDate();
      }
    }

    throw new Error("Could not determine next weekday occurrence.");
  }

  if (config.frequency === "monthly") {
    const dayOfMonth = config.dayOfMonth;
    if (!dayOfMonth || dayOfMonth < 1 || dayOfMonth > 31) {
      throw new Error("Monthly frequency requires dayOfMonth between 1 and 31.");
    }

    const thisMonth = buildMonthlyCandidate(
      nowLocal.year,
      nowLocal.month,
      dayOfMonth,
      hour,
      minute,
      config.timezone,
    );
    if (thisMonth > nowLocal) {
      return thisMonth.toUTC().toJSDate();
    }

    const nextMonthAnchor = nowLocal.set({ day: 1 }).plus({ months: 1 });
    const nextMonth = buildMonthlyCandidate(
      nextMonthAnchor.year,
      nextMonthAnchor.month,
      dayOfMonth,
      hour,
      minute,
      config.timezone,
    );
    return nextMonth.toUTC().toJSDate();
  }

  throw new Error(`Unsupported frequency: ${String(config.frequency)}`);
}

/**
 * Computes the next scheduled UTC occurrence after a previous occurrence fired.
 * Preserves local wall-clock time across DST shifts and 14-day biweekly cadence.
 */
export function computeSubsequentRunAt(
  config: ScheduleConfig,
  previousRunAt: Date,
): Date {
  if (config.frequency === "biweekly") {
    const { hour, minute } = parseHourMinute(config.timeOfDay);
    const prevLocal = DateTime.fromJSDate(previousRunAt, {
      zone: config.timezone,
    });
    return setWallClock(prevLocal.plus({ weeks: 2 }), hour, minute)
      .toUTC()
      .toJSDate();
  }

  return computeNextRunAt(config, previousRunAt);
}

export function formatScheduleCadence(config: ScheduleConfig): string {
  const time = formatTime12Hour(config.timeOfDay);

  if (config.frequency === "daily") {
    return `Daily · ${time}`;
  }

  if (config.frequency === "selected_weekdays") {
    const sorted = [...new Set(config.daysOfWeek)].sort((a, b) => a - b);
    if (
      sorted.length === 5 &&
      sorted[0] === 1 &&
      sorted[1] === 2 &&
      sorted[2] === 3 &&
      sorted[3] === 4 &&
      sorted[4] === 5
    ) {
      return `Weekdays · ${time}`;
    }
    if (sorted.length === 2 && sorted[0] === 6 && sorted[1] === 7) {
      return `Weekends · ${time}`;
    }
    const labels = sorted
      .map((iso) => WEEKDAY_OPTIONS.find((day) => day.iso === iso)?.abbr)
      .filter(Boolean);
    return `${labels.join(", ")} · ${time}`;
  }

  if (config.frequency === "weekly") {
    const day = WEEKDAY_OPTIONS.find((item) => item.iso === config.daysOfWeek[0]);
    return `${day?.plural ?? "Weekly"} · ${time}`;
  }

  if (config.frequency === "biweekly") {
    const day = WEEKDAY_OPTIONS.find((item) => item.iso === config.daysOfWeek[0]);
    return `Every 2 weeks · ${day?.abbr ?? "Mon"} · ${time}`;
  }

  if (config.frequency === "monthly") {
    const ordinal = config.dayOfMonth ? formatOrdinal(config.dayOfMonth) : "1st";
    return `Monthly · ${ordinal} · ${time}`;
  }

  return time;
}

export function formatScheduleSummary(schedule: ScheduleLike | null): string {
  if (!schedule) {
    return "Manual only";
  }
  if (schedule.status === "paused") {
    return "Paused";
  }
  return formatScheduleCadence(schedule);
}

export function formatNextRunDisplay(
  nextRunAt: Date | null,
  timezone: string,
): string | null {
  if (!nextRunAt || !isValidIanaTimezone(timezone)) {
    return null;
  }

  const dt = DateTime.fromJSDate(nextRunAt, { zone: timezone });
  const now = DateTime.now().setZone(timezone);
  const timeText = dt.toFormat("h:mm a");
  const tzAbbr = dt.offsetNameShort;
  const suffix = tzAbbr ? ` ${tzAbbr}` : "";

  if (dt.hasSame(now, "day")) {
    return `Today at ${timeText}${suffix}`;
  }
  if (dt.hasSame(now.plus({ days: 1 }), "day")) {
    return `Tomorrow at ${timeText}${suffix}`;
  }
  return `${dt.toFormat("ccc, LLL d")} at ${timeText}${suffix}`;
}

export function formatTimezoneOptionLabel(timezone: string): string {
  if (!isValidIanaTimezone(timezone)) {
    return timezone;
  }
  const now = DateTime.now().setZone(timezone);
  const offset = now.toFormat("ZZ");
  const city = timezone.replaceAll("_", " ");
  return `${city} (UTC${offset})`;
}

const FALLBACK_TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Toronto",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Amsterdam",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
  "Pacific/Auckland",
];

export function getSupportedTimezones(includeTimezone?: string): string[] {
  let zones: string[];
  try {
    zones =
      typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : [...FALLBACK_TIMEZONES];
  } catch {
    zones = [...FALLBACK_TIMEZONES];
  }

  const set = new Set<string>(zones);
  if (includeTimezone && isValidIanaTimezone(includeTimezone)) {
    set.add(includeTimezone);
  }
  return [...set];
}
