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
        description: "Saved to the queue and waiting for a background worker.",
        tone: "active",
      };
    case "researching":
      return {
        label: "Researching",
        shortLabel: "Researching",
        description: "Gathering and verifying dated sources in the coverage window.",
        tone: "active",
      };
    case "scripting":
      return {
        label: "Writing script",
        shortLabel: "Scripting",
        description: "Drafting a concise spoken briefing and plain transcript.",
        tone: "active",
      };
    case "generating_audio":
      return {
        label: "Generating audio",
        shortLabel: "Audio",
        description: "Synthesizing spoken audio and preparing playback.",
        tone: "active",
      };
    case "ready":
      return {
        label: "Ready",
        shortLabel: "Ready",
        description: "Your audio briefing, transcript, and sources are ready.",
        tone: "ready",
      };
    case "failed":
      return {
        label: "Failed",
        shortLabel: "Failed",
        description: "Generation stopped before finishing this episode.",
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

export function formatEpisodeDate(
  value: Date | string,
  options?: { includeTime?: boolean },
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  if (options?.includeTime) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatCoverageWindow(
  startValue: Date | string,
  endValue: Date | string,
): string {
  const start = typeof startValue === "string" ? new Date(startValue) : startValue;
  const end = typeof endValue === "string" ? new Date(endValue) : endValue;

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "";
  }

  const sameYear = start.getFullYear() === end.getFullYear();
  const sameDay =
    sameYear &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();

  if (sameDay) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(end);
  }

  const startFormatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(start);

  const endFormatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(end);

  return `${startFormatted} – ${endFormatted}`;
}

export function getEpisodeDisplayTitle(episode: {
  headline: string | null;
  status: EpisodeStatus;
  createdAt: Date | string;
}): string {
  const trimmedHeadline = episode.headline?.trim();
  if (trimmedHeadline) {
    return trimmedHeadline;
  }

  const date =
    typeof episode.createdAt === "string"
      ? new Date(episode.createdAt)
      : episode.createdAt;
  const shortDate = Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
      }).format(date);

  if (isEpisodeActiveStatus(episode.status)) {
    return shortDate ? `${shortDate} edition (generating)` : "New edition";
  }

  if (episode.status === "failed") {
    return shortDate ? `${shortDate} edition (failed)` : "Failed edition";
  }

  return shortDate ? `${shortDate} edition` : "Episode";
}
