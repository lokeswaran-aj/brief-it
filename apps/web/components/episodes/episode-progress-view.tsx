"use client";

import {
  AlertCircle,
  Check,
  Clock,
  ExternalLink,
  FileText,
  Headphones,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BriefingCoverSleeve } from "@/components/briefings/cover-sleeve";
import { EpisodeStatusBadge } from "@/components/episodes/episode-status-badge";
import { GenerateEpisodeButton } from "@/components/episodes/generate-episode-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EpisodePipelineStage, EpisodeStatus } from "@/lib/db/episode-schema";
import {
  formatCoverageWindow,
  formatEpisodeDate,
  formatEpisodeDuration,
  formatMaxDurationLabel,
  getEpisodeStatusMeta,
  getFailedStageLabel,
  isEpisodeActiveStatus,
  type EpisodeStatusSnapshot,
} from "@/lib/episodes/format";
import { getLanguageLabel } from "@/lib/schedules";
import { cn } from "@/lib/utils";

const POLL_INTERVAL_MS = 4000;

interface PipelineStepDefinition {
  key: "queued" | "research" | "script" | "audio";
  title: string;
  description: string;
}

const PIPELINE_STEPS: readonly PipelineStepDefinition[] = [
  {
    key: "queued",
    title: "Queued",
    description:
      "Request saved to Postgres outbox and waiting for a background worker.",
  },
  {
    key: "research",
    title: "Research",
    description:
      "Searching and verifying dated sources within the coverage window.",
  },
  {
    key: "script",
    title: "Script & transcript",
    description:
      "Drafting a concise spoken briefing (capped at 5 minutes) and plain transcript.",
  },
  {
    key: "audio",
    title: "Audio & publishing",
    description:
      "Synthesizing speech with Gemini TTS and preparing private playback.",
  },
] as const;

type StepVisualState = "completed" | "active" | "failed" | "upcoming";

function resolveStepState(
  stepKey: PipelineStepDefinition["key"],
  episode: EpisodeStatusSnapshot,
): StepVisualState {
  const status: EpisodeStatus = episode.status;
  const failedStage: EpisodePipelineStage | null = episode.failedStage;

  if (status === "ready") {
    return "completed";
  }

  if (status === "failed") {
    if (stepKey === "queued") {
      return "completed";
    }
    if (stepKey === "research") {
      if (episode.researchCompletedAt) return "completed";
      return failedStage === "research" || !failedStage ? "failed" : "upcoming";
    }
    if (stepKey === "script") {
      if (episode.scriptCompletedAt) return "completed";
      if (failedStage === "script") return "failed";
      return "upcoming";
    }
    if (stepKey === "audio") {
      if (episode.audioCompletedAt) return "completed";
      if (failedStage === "audio" || failedStage === "publish") return "failed";
      return "upcoming";
    }
  }

  if (status === "queued") {
    return stepKey === "queued" ? "active" : "upcoming";
  }
  if (status === "researching") {
    if (stepKey === "queued") return "completed";
    if (stepKey === "research") return "active";
    return "upcoming";
  }
  if (status === "scripting") {
    if (stepKey === "queued" || stepKey === "research") return "completed";
    if (stepKey === "script") return "active";
    return "upcoming";
  }
  if (status === "generating_audio") {
    if (
      stepKey === "queued" ||
      stepKey === "research" ||
      stepKey === "script"
    ) {
      return "completed";
    }
    return "active";
  }

  return "upcoming";
}

function getStepTimestamp(
  stepKey: PipelineStepDefinition["key"],
  episode: EpisodeStatusSnapshot,
): string | null {
  switch (stepKey) {
    case "queued":
      return formatEpisodeDate(episode.createdAt, { includeTime: true });
    case "research":
      return episode.researchCompletedAt
        ? formatEpisodeDate(episode.researchCompletedAt, { includeTime: true })
        : null;
    case "script":
      return episode.scriptCompletedAt
        ? formatEpisodeDate(episode.scriptCompletedAt, { includeTime: true })
        : null;
    case "audio":
      return episode.readyAt
        ? formatEpisodeDate(episode.readyAt, { includeTime: true })
        : episode.audioCompletedAt
          ? formatEpisodeDate(episode.audioCompletedAt, { includeTime: true })
          : null;
  }
}

function formatSourceDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatIsoDateOnly(dateOnly: string | null): string | null {
  if (!dateOnly) return null;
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

interface EpisodeProgressViewProps {
  initialEpisode: EpisodeStatusSnapshot;
}

export function EpisodeProgressView({
  initialEpisode,
}: EpisodeProgressViewProps) {
  const router = useRouter();
  const [episode, setEpisode] = useState<EpisodeStatusSnapshot>(initialEpisode);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const prevStatusRef = useRef<EpisodeStatus>(initialEpisode.status);

  const isActive = isEpisodeActiveStatus(episode.status);

  const fetchLatestStatus = useCallback(
    async (options?: { manual?: boolean }) => {
      if (options?.manual) {
        setIsRefreshing(true);
      }

      try {
        const response = await fetch(`/api/episodes/${episode.id}`, {
          cache: "no-store",
        });

        if (!response.ok) {
          if (options?.manual) {
            setPollError("Could not refresh status right now.");
          }
          return;
        }

        const next: EpisodeStatusSnapshot = await response.json();
        setPollError(null);
        setEpisode(next);

        if (
          isEpisodeActiveStatus(prevStatusRef.current) &&
          !isEpisodeActiveStatus(next.status)
        ) {
          router.refresh();
        }
        prevStatusRef.current = next.status;
      } catch {
        if (options?.manual) {
          setPollError("Network error while checking episode status.");
        }
      } finally {
        if (options?.manual) {
          setIsRefreshing(false);
        }
      }
    },
    [episode.id, router],
  );

  useEffect(() => {
    if (!isActive) {
      return;
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLatestStatus();
      }
    }, POLL_INTERVAL_MS);

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void fetchLatestStatus();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchLatestStatus, isActive]);

  const statusMeta = getEpisodeStatusMeta(episode.status);
  const coverageLabel = formatCoverageWindow(
    episode.coverageStartAt,
    episode.coverageEndAt,
  );
  const languageLabel = getLanguageLabel(episode.language);
  const durationLabel = formatEpisodeDuration(episode.audioDurationSeconds);
  const lengthSummary =
    durationLabel ?? formatMaxDurationLabel(episode.maxDurationSeconds);
  const createdLabel = formatEpisodeDate(episode.createdAt, {
    includeTime: true,
  });

  const citedSources = episode.sources.filter((source) => source.citedInScript);
  const displaySources =
    citedSources.length > 0 ? citedSources : episode.sources;

  const transcriptParagraphs = episode.transcriptText
    ? episode.transcriptText
        .split(/\n{2,}/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
    : [];

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-7">
        <BriefingCoverSleeve
          theme={episode.briefingCoverTheme}
          className="size-20 rounded-2xl sm:size-28"
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <EpisodeStatusBadge status={episode.status} />
            <Badge
              variant="secondary"
              className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[12px] font-medium text-muted-foreground"
            >
              {episode.triggerType === "scheduled" ? "Scheduled" : "Manual"}
            </Badge>
            <Link
              href={`/briefings/${episode.briefingId}`}
              className="text-[13px] font-medium text-primary underline-offset-4 hover:underline"
            >
              {episode.briefingTitle}
            </Link>
          </div>

          <h1 className="mt-2 font-serif text-[32px] leading-[1.12] tracking-[-0.015em] text-foreground sm:text-[40px]">
            {episode.headline?.trim()
              ? episode.headline
              : isActive
                ? "Preparing your episode"
                : episode.status === "failed"
                  ? "Episode generation stopped"
                  : `${episode.briefingTitle} edition`}
          </h1>

          {episode.summary ? (
            <p className="mt-2 max-w-[68ch] text-[15px] leading-relaxed text-muted-foreground">
              {episode.summary}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px] text-muted-foreground">
            <span>
              Coverage:{" "}
              <span className="font-mono text-[12.5px] text-foreground">
                {coverageLabel}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{languageLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[12.5px] tabular-nums">
              {lengthSummary}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[12.5px] tabular-nums">
              {createdLabel}
            </span>
          </div>
        </div>
      </header>

      {isActive ? (
        <section
          aria-labelledby="generation-progress-heading"
          className="rounded-2xl border border-border bg-card p-6 sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2
                id="generation-progress-heading"
                className="font-serif text-[24px] leading-tight text-foreground"
              >
                Generation progress
              </h2>
              <p className="mt-1 text-[14px] text-muted-foreground">
                {statusMeta.description}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fetchLatestStatus({ manual: true })}
              disabled={isRefreshing}
              className="h-8 rounded-lg border-input bg-background px-3 text-[12.5px] font-medium text-foreground shadow-none hover:bg-secondary"
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  isRefreshing && "animate-spin",
                )}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>

          <ol className="mt-6 space-y-4">
            {PIPELINE_STEPS.map((step, index) => {
              const stepState = resolveStepState(step.key, episode);
              const stepTime = getStepTimestamp(step.key, episode);

              return (
                <li
                  key={step.key}
                  className="group flex items-start gap-3.5"
                >
                  <div
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-mono",
                      stepState === "completed" &&
                        "border-primary bg-primary text-primary-foreground",
                      stepState === "active" &&
                        "border-primary bg-primary/10 text-primary",
                      stepState === "upcoming" &&
                        "border-border bg-background text-muted-foreground",
                      stepState === "failed" &&
                        "border-destructive bg-destructive-subtle text-destructive",
                    )}
                  >
                    {stepState === "completed" ? (
                      <Check className="size-3.5" />
                    ) : stepState === "active" ? (
                      <Loader2 className="size-3.5 motion-safe:animate-spin" />
                    ) : stepState === "failed" ? (
                      <AlertCircle className="size-3.5" />
                    ) : (
                      <span>{index + 1}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 border-b border-border/70 pb-4 group-last:border-b-0 group-last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p
                        className={cn(
                          "text-[14.5px] font-semibold",
                          stepState === "upcoming"
                            ? "text-muted-foreground"
                            : "text-foreground",
                        )}
                      >
                        {step.title}
                      </p>
                      {stepTime ? (
                        <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
                          {stepTime}
                        </span>
                      ) : stepState === "active" ? (
                        <span className="text-[12px] font-medium text-primary">
                          In progress
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[13.5px] leading-relaxed text-muted-foreground">
                      {step.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3 text-[13px] text-muted-foreground">
            <div className="flex items-center gap-2">
              <Clock className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                You can leave this page anytime — generation runs in the
                background and this link updates automatically.
              </span>
            </div>
            {episode.status === "queued" &&
            episode.latestRequestStatus === "pending" ? (
              <span className="font-mono text-[12px] text-muted-foreground">
                Outbox: pending worker
              </span>
            ) : null}
          </div>

          {pollError ? (
            <p role="alert" className="mt-3 text-[12.5px] text-destructive">
              {pollError}
            </p>
          ) : null}
        </section>
      ) : null}

      {episode.status === "failed" ? (
        <section
          aria-labelledby="generation-failed-heading"
          className="rounded-2xl border border-destructive-border bg-destructive-subtle p-6 sm:p-7"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 size-5 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <h2
                id="generation-failed-heading"
                className="font-serif text-[22px] leading-snug text-foreground"
              >
                {getFailedStageLabel(episode.failedStage)} failed
              </h2>
              <p className="mt-1.5 max-w-[65ch] text-[14px] leading-relaxed text-foreground/85">
                {episode.errorMessage?.trim() ||
                  "Something interrupted this episode before it could finish. Start a fresh run to try again."}
              </p>

              <div className="mt-5">
                <GenerateEpisodeButton
                  briefingId={episode.briefingId}
                  label="Generate new episode"
                />
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {episode.status === "ready" ? (
        <section
          aria-labelledby="audio-player-heading"
          className="rounded-2xl border border-border bg-card p-6 sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div
                aria-hidden="true"
                className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
              >
                <Headphones className="size-5" />
              </div>
              <div>
                <h2
                  id="audio-player-heading"
                  className="text-[16px] font-semibold text-foreground"
                >
                  {episode.hasAudio
                    ? "Audio edition ready"
                    : "Audio playback pending"}
                </h2>
                <p className="mt-0.5 text-[13.5px] text-muted-foreground">
                  {durationLabel ? (
                    <span className="font-mono tabular-nums text-foreground">
                      {durationLabel}
                    </span>
                  ) : (
                    <span>{formatMaxDurationLabel(episode.maxDurationSeconds)}</span>
                  )}
                  {displaySources.length > 0 ? (
                    <>
                      {" · "}
                      {displaySources.length}{" "}
                      {displaySources.length === 1 ? "source" : "sources"}
                    </>
                  ) : null}
                  {transcriptParagraphs.length > 0
                    ? " · Plain transcript below"
                    : ""}
                </p>
              </div>
            </div>

            <span className="rounded-lg border border-border bg-background px-3 py-1.5 text-[12.5px] text-muted-foreground">
              Authorized audio player arrives with TTS &amp; Cloud Storage
            </span>
          </div>
        </section>
      ) : null}

      {transcriptParagraphs.length > 0 ? (
        <section aria-labelledby="transcript-heading" className="space-y-4">
          <div className="flex items-center gap-2">
            <FileText
              className="size-4 text-primary"
              aria-hidden="true"
            />
            <h2
              id="transcript-heading"
              className="font-serif text-[26px] leading-tight tracking-[-0.01em] text-foreground"
            >
              Transcript
            </h2>
          </div>

          <div className="rounded-2xl border border-border bg-card px-6 py-7 sm:px-8">
            <div className="max-w-[68ch] space-y-4 text-[15px] leading-[1.75] text-foreground">
              {transcriptParagraphs.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {displaySources.length > 0 ? (
        <section aria-labelledby="sources-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="sources-heading"
              className="font-serif text-[26px] leading-tight tracking-[-0.01em] text-foreground"
            >
              Sources
            </h2>
            <span className="font-mono text-[12px] text-muted-foreground">
              {displaySources.length}{" "}
              {displaySources.length === 1 ? "citation" : "citations"}
            </span>
          </div>

          <ol className="divide-y divide-border border-y border-border">
            {displaySources.map((source) => {
              const publishedLabel = formatSourceDate(source.publishedAt);
              const eventLabel = formatIsoDateOnly(source.eventDate);
              const outlet = source.publisher || source.domain;

              return (
                <li key={source.id} className="py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group inline-flex items-baseline gap-1.5 text-[15px] font-semibold leading-snug text-foreground transition-colors hover:text-primary"
                      >
                        <span className="font-mono text-[12px] font-normal text-muted-foreground">
                          [{source.position}]
                        </span>
                        <span className="underline-offset-4 group-hover:underline">
                          {source.title}
                        </span>
                        <ExternalLink
                          className="size-3.5 shrink-0 translate-y-0.5 text-muted-foreground transition-colors group-hover:text-primary"
                          aria-hidden="true"
                        />
                      </a>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted-foreground">
                        {outlet ? <span>{outlet}</span> : null}
                        {publishedLabel ? (
                          <>
                            {outlet ? <span aria-hidden="true">·</span> : null}
                            <span>Published {publishedLabel}</span>
                          </>
                        ) : null}
                        {eventLabel && eventLabel !== publishedLabel ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Event {eventLabel}</span>
                          </>
                        ) : null}
                      </div>

                      {source.excerpt ? (
                        <p className="mt-2 max-w-[70ch] text-[13.5px] leading-relaxed text-muted-foreground">
                          {source.excerpt}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
