import type { ScheduleFrequency } from "@/lib/db/briefing-schema";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MIN_COVERAGE_WINDOW_MS = 60 * 1000;

interface CadenceWindowConfig {
  defaultLookbackMs: number;
  maxLookbackMs: number;
}

const CADENCE_WINDOW_CONFIG: Record<
  ScheduleFrequency | "manual",
  CadenceWindowConfig
> = {
  daily: {
    defaultLookbackMs: 1 * DAY_MS,
    maxLookbackMs: 7 * DAY_MS,
  },
  selected_weekdays: {
    defaultLookbackMs: 3 * DAY_MS,
    maxLookbackMs: 7 * DAY_MS,
  },
  weekly: {
    defaultLookbackMs: 7 * DAY_MS,
    maxLookbackMs: 14 * DAY_MS,
  },
  biweekly: {
    defaultLookbackMs: 14 * DAY_MS,
    maxLookbackMs: 21 * DAY_MS,
  },
  monthly: {
    defaultLookbackMs: 30 * DAY_MS,
    maxLookbackMs: 45 * DAY_MS,
  },
  manual: {
    defaultLookbackMs: 7 * DAY_MS,
    maxLookbackMs: 30 * DAY_MS,
  },
};

export interface ComputeCoverageWindowInput {
  scheduleFrequency: ScheduleFrequency | null;
  previousCoverageEndAt: Date | null;
  now?: Date;
}

export interface CoverageWindow {
  coverageStartAt: Date;
  coverageEndAt: Date;
}

/**
 * Derives an episode's frozen coverage window from the briefing's cadence and
 * most recent ready episode. Caps long gaps so paused briefings stay concise.
 */
export function computeEpisodeCoverageWindow({
  scheduleFrequency,
  previousCoverageEndAt,
  now = new Date(),
}: ComputeCoverageWindowInput): CoverageWindow {
  const config = CADENCE_WINDOW_CONFIG[scheduleFrequency ?? "manual"];
  const endMs = now.getTime();
  const earliestAllowedStartMs = endMs - config.maxLookbackMs;

  if (previousCoverageEndAt) {
    const prevMs = previousCoverageEndAt.getTime();
    if (prevMs < endMs) {
      const clampedStartMs = Math.max(prevMs, earliestAllowedStartMs);
      const safeStartMs = Math.min(clampedStartMs, endMs - MIN_COVERAGE_WINDOW_MS);
      return {
        coverageStartAt: new Date(safeStartMs),
        coverageEndAt: new Date(endMs),
      };
    }
  }

  return {
    coverageStartAt: new Date(endMs - config.defaultLookbackMs),
    coverageEndAt: new Date(endMs),
  };
}
