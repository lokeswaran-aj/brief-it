import { DateTime, IANAZone } from "luxon";
import type {
  ScheduleFrequency,
  ScheduleStatus,
} from "@/lib/db/briefing-schema";

export const SCHEDULE_MODES = [
  "daily",
  "selected_weekdays",
  "weekly",
  "biweekly",
  "monthly",
  "manual",
] as const;

export type ScheduleMode = (typeof SCHEDULE_MODES)[number];

export const SCHEDULE_MODE_LABELS: Record<ScheduleMode, string> = {
  daily: "Daily",
  selected_weekdays: "Weekdays",
  weekly: "Weekly",
  biweekly: "Biweekly",
  monthly: "Monthly",
  manual: "Manual",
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

export interface TimezoneOption {
  value: string;
  city: string;
  zoneName: string;
  offsetLabel: string;
  offsetMinutes: number;
  currentTime: string;
  searchText: string;
}

const TIMEZONE_ALIASES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "US/Eastern": "America/New_York",
  "US/Central": "America/Chicago",
  "US/Mountain": "America/Denver",
  "US/Pacific": "America/Los_Angeles",
  "Etc/UTC": "UTC",
  "Etc/GMT": "UTC",
};

const TIMEZONE_SEARCH_HINTS: Record<string, string> = {
  "Asia/Kolkata": "india ist mumbai delhi bengaluru bangalore chennai hyderabad pune",
  "America/New_York": "usa us eastern est edt boston miami washington atlanta philadelphia",
  "America/Chicago": "usa us central cst cdt austin dallas houston minneapolis",
  "America/Denver": "usa us mountain mst mdt salt lake phoenix",
  "America/Los_Angeles": "usa us pacific pst pdt san francisco seattle silicon valley california",
  "America/Toronto": "canada ontario montreal ottawa",
  "America/Vancouver": "canada british columbia",
  "Europe/London": "uk united kingdom britain england gmt bst",
  "Europe/Berlin": "germany cet cest munich frankfurt",
  "Europe/Paris": "france cet cest",
  "Europe/Amsterdam": "netherlands holland",
  "Europe/Zurich": "switzerland",
  "Europe/Dublin": "ireland",
  "Asia/Dubai": "uae united arab emirates abu dhabi gst",
  "Asia/Singapore": "sgt malaysia",
  "Asia/Tokyo": "japan jst osaka",
  "Asia/Seoul": "korea kst",
  "Asia/Shanghai": "china beijing shenzhen",
  "Asia/Hong_Kong": "hkt",
  "Australia/Sydney": "aest aedt melbourne canberra",
  "Pacific/Auckland": "new zealand nzst nzdt",
};

export function isValidIanaTimezone(timezone: string): boolean {
  return Boolean(timezone) && IANAZone.isValidZone(timezone);
}

export function normalizeTimezone(timezone: string): string {
  const trimmed = timezone.trim();
  const mapped = TIMEZONE_ALIASES[trimmed] ?? trimmed;
  if (isValidIanaTimezone(mapped)) {
    return mapped;
  }
  if (isValidIanaTimezone(trimmed)) {
    return trimmed;
  }
  return "UTC";
}

/**
 * Formats an IANA timezone into a clean city-focused display name without the
 * leading continent (e.g. "Asia/Kolkata" -> "Kolkata",
 * "America/Indiana/Tell_City" -> "Tell City, Indiana").
 */
export function formatTimezoneCity(timezone: string): string {
  const canonical = normalizeTimezone(timezone);
  if (canonical === "UTC") {
    return "UTC";
  }

  const parts = canonical
    .split("/")
    .map((segment) => segment.replaceAll("_", " "));

  if (parts.length <= 1) {
    return parts[0] ?? canonical;
  }

  if (parts.length === 2) {
    return parts[1];
  }

  const subRegion = parts[1];
  const city = parts.slice(2).join(" / ");
  if (subRegion === "Argentina") {
    return city;
  }
  return `${city}, ${subRegion}`;
}

export function formatUtcOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) {
    return "UTC+00:00";
  }
  const sign = offsetMinutes > 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = String(Math.floor(abs / 60)).padStart(2, "0");
  const minutes = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${hours}:${minutes}`;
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

/**
 * Returns the next upcoming run timestamp for display, advancing past stale
 * `nextRunAt` values if no scheduler process has updated the row yet.
 */
export function resolveUpcomingRunAt(
  schedule: ScheduleLike | null,
  now: Date = new Date(),
): Date | null {
  if (!schedule || schedule.status !== "active") {
    return null;
  }

  if (schedule.nextRunAt && schedule.nextRunAt.getTime() > now.getTime()) {
    return schedule.nextRunAt;
  }

  if (!isValidIanaTimezone(schedule.timezone)) {
    return schedule.nextRunAt;
  }

  if (schedule.frequency === "biweekly" && schedule.nextRunAt) {
    let candidate = schedule.nextRunAt;
    for (let step = 0; step < 520 && candidate.getTime() <= now.getTime(); step += 1) {
      candidate = computeSubsequentRunAt(schedule, candidate);
    }
    if (candidate.getTime() > now.getTime()) {
      return candidate;
    }
  }

  try {
    return computeNextRunAt(schedule, now);
  } catch {
    return schedule.nextRunAt;
  }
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

export function buildTimezoneOption(
  timezone: string,
  referenceNow: Date = new Date(),
): TimezoneOption {
  const canonical = normalizeTimezone(timezone);
  const dt = DateTime.fromJSDate(referenceNow, { zone: canonical });
  const city = formatTimezoneCity(canonical);
  const zoneName =
    canonical === "UTC"
      ? "Coordinated Universal Time"
      : (dt.offsetNameLong ?? city);
  const offsetLabel = formatUtcOffset(dt.offset);
  const currentTime = dt.toFormat("h:mm a");
  const shortAbbr = dt.offsetNameShort ?? "";
  const compactOffset = offsetLabel
    .replace("UTC", "")
    .replace(":00", "")
    .replace(/([+-])0(\d)/, "$1$2");
  const hints = TIMEZONE_SEARCH_HINTS[canonical] ?? "";

  return {
    value: canonical,
    city,
    zoneName,
    offsetLabel,
    offsetMinutes: dt.offset,
    currentTime,
    searchText: [
      city,
      zoneName,
      canonical,
      canonical.replaceAll("_", " "),
      offsetLabel,
      offsetLabel.replace("UTC", "GMT"),
      compactOffset,
      shortAbbr,
      hints,
    ]
      .join(" ")
      .toLowerCase(),
  };
}

export function getTimezoneOptions(
  includeTimezone?: string,
  referenceNow: Date = new Date(),
): TimezoneOption[] {
  let rawZones: string[];
  try {
    rawZones =
      typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : [...FALLBACK_TIMEZONES];
  } catch {
    rawZones = [...FALLBACK_TIMEZONES];
  }

  const canonicalSet = new Set<string>(["UTC"]);
  for (const zone of rawZones) {
    canonicalSet.add(normalizeTimezone(zone));
  }
  if (includeTimezone) {
    canonicalSet.add(normalizeTimezone(includeTimezone));
  }

  const options = [...canonicalSet].map((zone) =>
    buildTimezoneOption(zone, referenceNow),
  );

  options.sort((a, b) => {
    if (a.offsetMinutes !== b.offsetMinutes) {
      return a.offsetMinutes - b.offsetMinutes;
    }
    return a.city.localeCompare(b.city);
  });

  return options;
}
