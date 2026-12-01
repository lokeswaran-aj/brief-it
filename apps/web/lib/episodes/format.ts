import type { BriefingCoverTheme } from "@/lib/db/briefing-schema";
import type {
  EpisodePipelineStage,
  EpisodeStatus,
  EpisodeTriggerType,
  GenerationRequestStatus,
} from "@/lib/db/episode-schema";

export interface EpisodeSourceSnapshot {
  id: string;
  position: number;
  title: string;
  url: string;
  domain: string | null;
  publisher: string | null;
  author: string | null;
  publishedAt: string | null;
  eventDate: string | null;
  excerpt: string | null;
  citedInScript: boolean;
}

export interface EpisodeStatusSnapshot {
  id: string;
  briefingId: string;
  briefingTitle: string;
  briefingCoverTheme: BriefingCoverTheme;
  briefingTimezone: string | null;
  triggerType: EpisodeTriggerType;
  scheduledFor: string | null;
  promptSnapshot: string;
  language: string;
  maxDurationSeconds: number;
  coverageStartAt: string;
  coverageEndAt: string;
  status: EpisodeStatus;
  failedStage: EpisodePipelineStage | null;
  errorMessage: string | null;
  headline: string | null;
  summary: string | null;
  transcriptText: string | null;
  hasAudio: boolean;
  audioDurationSeconds: number | null;
  startedAt: string | null;
  researchCompletedAt: string | null;
  scriptCompletedAt: string | null;
  audioCompletedAt: string | null;
  readyAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
  latestRequestStatus: GenerationRequestStatus | null;
  sources: EpisodeSourceSnapshot[];
}

export function isEpisodeActiveStatus(status: EpisodeStatus): boolean {
  return (
    status === "queued" ||
    status === "researching" ||
    status === "scripting" ||
    status === "generating_audio"
  );
}

export interface EpisodeStatusMeta {
  label: string;
  shortLabel: string;
  description: string;
  tone: "neutral" | "active" | "ready" | "failed";
}

export function getEpisodeStatusMeta(status: EpisodeStatus): EpisodeStatusMeta {
  switch (status) {
    case "queued":
      return {
        label: "Queued",
        shortLabel: "Queued",
        description: "Waiting to start research.",
        tone: "active",
      };
    case "researching":
      return {
        label: "Researching",
        shortLabel: "Researching",
        description: "Finding and verifying recent sources.",
        tone: "active",
      };
    case "scripting":
      return {
        label: "Writing script",
        shortLabel: "Scripting",
        description: "Writing the spoken briefing and transcript.",
        tone: "active",
      };
    case "generating_audio":
      return {
        label: "Recording audio",
        shortLabel: "Audio",
        description: "Recording the narration and preparing playback.",
        tone: "active",
      };
    case "ready":
      return {
        label: "Ready",
        shortLabel: "Ready",
        description: "Audio, transcript, and sources are ready.",
        tone: "ready",
      };
    case "failed":
      return {
        label: "Failed",
        shortLabel: "Failed",
        description: "Generation stopped before finishing.",
        tone: "failed",
      };
  }
}

export function getFailedStageLabel(
  stage: EpisodePipelineStage | null,
): string {
  switch (stage) {
    case "research":
      return "Research";
    case "script":
      return "Script";
    case "audio":
      return "Audio";
    case "publish":
      return "Publishing";
    default:
      return "Generation";
  }
}

export function formatEpisodeDuration(seconds: number | null): string | null {
  if (seconds === null || seconds < 0) {
    return null;
  }

  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const remaining = whole % 60;
  return `${minutes}:${remaining.toString().padStart(2, "0")}`;
}

export function formatMaxDurationLabel(maxDurationSeconds: number): string {
  const minutes = Math.max(1, Math.round(maxDurationSeconds / 60));
  return `Up to ${minutes} min`;
}

export function getSafeTimeZone(timeZone?: string | null): string {
  const candidate = timeZone?.trim();
  if (!candidate) {
    return "UTC";
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(
      new Date(0),
    );
    return candidate;
  } catch {
    return "UTC";
  }
}

function getDatePartsInTimeZone(
  date: Date,
  timeZone: string,
): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);

  let year = 0;
  let month = 0;
  let day = 0;

  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
  }

  return { year, month, day };
}

export function formatEpisodeDate(
  value: Date | string,
  options?: { includeTime?: boolean; timeZone?: string | null },
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const timeZone = getSafeTimeZone(options?.timeZone);

  if (options?.includeTime) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(date);
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(date);
}

export function formatSourceDate(
  value: Date | string | null,
  options?: { timeZone?: string | null },
): string | null {
  if (!value) {
    return null;
  }

  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const timeZone = getSafeTimeZone(options?.timeZone);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(date);
}

export function formatIsoDateOnly(dateOnly: string | null): string | null {
  if (!dateOnly) {
    return null;
  }

  const parts = dateOnly.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return dateOnly;
  }

  const utcDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(utcDate);
}

export function formatCoverageWindow(
  startValue: Date | string,
  endValue: Date | string,
  options?: { timeZone?: string | null },
): string {
  const start =
    typeof startValue === "string" ? new Date(startValue) : startValue;
  const end = typeof endValue === "string" ? new Date(endValue) : endValue;

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "";
  }

  const timeZone = getSafeTimeZone(options?.timeZone);
  const startParts = getDatePartsInTimeZone(start, timeZone);
  const endParts = getDatePartsInTimeZone(end, timeZone);

  const sameYear = startParts.year === endParts.year;
  const sameMonth = sameYear && startParts.month === endParts.month;
  const sameDay = sameMonth && startParts.day === endParts.day;

  if (sameDay) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone,
    }).format(end);
  }

  if (sameMonth) {
    const startFormatted = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone,
    }).format(start);

    return `${startFormatted} to ${endParts.day}, ${endParts.year}`;
  }

  const startFormatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone,
  }).format(start);

  const endFormatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(end);

  return `${startFormatted} to ${endFormatted}`;
}

export function getEpisodeDisplayTitle(
  episode: {
    headline: string | null;
    status: EpisodeStatus;
    createdAt: Date | string;
  },
  options?: { timeZone?: string | null },
): string {
  const trimmedHeadline = episode.headline?.trim();
  if (trimmedHeadline) {
    return trimmedHeadline;
  }

  const date =
    typeof episode.createdAt === "string"
      ? new Date(episode.createdAt)
      : episode.createdAt;
  const timeZone = getSafeTimeZone(options?.timeZone);
  const shortDate = Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        timeZone,
      }).format(date);

  return shortDate ? `${shortDate} episode` : "New episode";
}
