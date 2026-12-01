"use client";

import {
  AlertCircle,
  Check,
  ExternalLink,
  Headphones,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BriefingCoverSleeve } from "@/components/briefings/cover-sleeve";
import { EpisodeStatusBadge } from "@/components/episodes/episode-status-badge";
import { GenerateEpisodeButton } from "@/components/episodes/generate-episode-button";
import { Button, buttonVariants } from "@/components/ui/button";
import type {
  EpisodePipelineStage,
  EpisodeStatus,
} from "@/lib/db/episode-schema";
import {
  formatCoverageWindow,
  formatEpisodeDate,
  formatEpisodeDuration,
  formatIsoDateOnly,
  formatMaxDurationLabel,
  formatSourceDate,
  getEpisodeStatusMeta,
  getFailedStageLabel,
  getSafeTimeZone,
  isEpisodeActiveStatus,
  type EpisodeStatusSnapshot,
} from "@/lib/episodes/format";
import { getLanguageLabel } from "@/lib/schedules";
import { cn } from "@/lib/utils";

const POLL_INTERVAL_MS = 4000;
const STATUS_REQUEST_TIMEOUT_MS = 15_000;

const subscribeNoop = () => () => {};

function useDisplayTimeZone(preferredTimeZone: string | null): string {
  const fallbackTimeZone = getSafeTimeZone(preferredTimeZone);

  return useSyncExternalStore(
    subscribeNoop,
    () => {
      if (preferredTimeZone) {
        return fallbackTimeZone;
      }
      try {
        return getSafeTimeZone(
          Intl.DateTimeFormat().resolvedOptions().timeZone,
        );
      } catch {
        return "UTC";
      }
    },
    () => fallbackTimeZone,
  );
}

interface PipelineStepDefinition {
  key: "queued" | "research" | "script" | "audio";
  title: string;
  description: string;
}

const PIPELINE_STEPS: readonly PipelineStepDefinition[] = [
  {
    key: "queued",
    title: "Queued",
    description: "Request received and waiting to begin.",
  },
  {
    key: "research",
    title: "Research",
    description: "Finding and checking recent reporting for this window.",
  },
  {
    key: "script",
    title: "Script and transcript",
    description: "Writing a concise spoken briefing and plain transcript.",
  },
  {
    key: "audio",
    title: "Audio",
    description: "Recording the narration and preparing playback.",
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
  timeZone: string,
): string | null {
  switch (stepKey) {
    case "queued":
      return formatEpisodeDate(episode.createdAt, {
        includeTime: true,
        timeZone,
      });
    case "research":
      return episode.researchCompletedAt
        ? formatEpisodeDate(episode.researchCompletedAt, {
            includeTime: true,
            timeZone,
          })
        : null;
    case "script":
      return episode.scriptCompletedAt
        ? formatEpisodeDate(episode.scriptCompletedAt, {
            includeTime: true,
            timeZone,
          })
        : null;
    case "audio":
      return episode.readyAt
        ? formatEpisodeDate(episode.readyAt, { includeTime: true, timeZone })
        : episode.audioCompletedAt
          ? formatEpisodeDate(episode.audioCompletedAt, {
              includeTime: true,
              timeZone,
            })
          : null;
  }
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
  const [authExpired, setAuthExpired] = useState(false);
  const [episodeMissing, setEpisodeMissing] = useState(false);

  const prevStatusRef = useRef<EpisodeStatus>(initialEpisode.status);
  const requestSeqRef = useRef(0);
  const appliedSeqRef = useRef(0);
  const inFlightPromiseRef = useRef<Promise<void> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const displayTimeZone = useDisplayTimeZone(episode.briefingTimezone);
  const isActive = isEpisodeActiveStatus(episode.status);

  const fetchLatestStatus = useCallback(
    (options?: { manual?: boolean }): Promise<void> => {
      if (inFlightPromiseRef.current) {
        return inFlightPromiseRef.current;
      }

      const requestSeq = ++requestSeqRef.current;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const requestPromise = (async () => {
        let timedOut = false;
        const timeoutId = window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, STATUS_REQUEST_TIMEOUT_MS);

        try {
          const response = await fetch(`/api/episodes/${episode.id}`, {
            cache: "no-store",
            signal: controller.signal,
          });

          if (!isMountedRef.current || requestSeq < appliedSeqRef.current) {
            return;
          }

          if (controller.signal.aborted) {
            if (timedOut) {
              setPollError(
                options?.manual
                  ? "Status refresh timed out. Please try again."
                  : "Status check timed out. Retrying shortly, or click Refresh.",
              );
            }
            return;
          }

          if (response.status === 401) {
            appliedSeqRef.current = requestSeq;
            setAuthExpired(true);
            setPollError(null);
            return;
          }

          if (response.status === 404) {
            appliedSeqRef.current = requestSeq;
            setEpisodeMissing(true);
            setAuthExpired(false);
            setPollError(null);
            router.refresh();
            return;
          }

          if (!response.ok) {
            setPollError(
              options?.manual
                ? "Could not refresh status right now."
                : "Could not check for updates automatically. Retrying shortly, or click Refresh.",
            );
            return;
          }

          const next: EpisodeStatusSnapshot = await response.json();
          if (!isMountedRef.current || requestSeq < appliedSeqRef.current) {
            return;
          }

          if (controller.signal.aborted) {
            if (timedOut) {
              setPollError(
                options?.manual
                  ? "Status refresh timed out. Please try again."
                  : "Status check timed out. Retrying shortly, or click Refresh.",
              );
            }
            return;
          }

          appliedSeqRef.current = requestSeq;
          setAuthExpired(false);
          setEpisodeMissing(false);
          setPollError(null);
          setEpisode(next);

          if (
            isEpisodeActiveStatus(prevStatusRef.current) &&
            !isEpisodeActiveStatus(next.status)
          ) {
            router.refresh();
          }
          prevStatusRef.current = next.status;
        } catch (error) {
          if (!isMountedRef.current || requestSeq < appliedSeqRef.current) {
            return;
          }

          if (timedOut) {
            setPollError(
              options?.manual
                ? "Status refresh timed out. Please try again."
                : "Status check timed out. Retrying shortly, or click Refresh.",
            );
            return;
          }

          if (
            controller.signal.aborted ||
            (error instanceof Error && error.name === "AbortError")
          ) {
            return;
          }

          setPollError(
            options?.manual
              ? "Network error while checking episode status."
              : "Connection interrupted while checking for updates. Retrying shortly.",
          );
        } finally {
          window.clearTimeout(timeoutId);
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
            inFlightPromiseRef.current = null;
          }
        }
      })();

      inFlightPromiseRef.current = requestPromise;
      return requestPromise;
    },
    [episode.id, router],
  );

  const handleManualRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchLatestStatus({ manual: true });
    } finally {
      if (isMountedRef.current) {
        setIsRefreshing(false);
      }
    }
  }, [fetchLatestStatus]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isActive || authExpired || episodeMissing) {
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;

    function clearScheduledPoll() {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    }

    function scheduleNextPoll() {
      if (cancelled) {
        return;
      }
      clearScheduledPoll();
      timeoutId = window.setTimeout(() => {
        timeoutId = null;
        void runAutoPoll();
      }, POLL_INTERVAL_MS);
    }

    async function runAutoPoll() {
      if (cancelled || document.visibilityState !== "visible") {
        return;
      }

      try {
        await fetchLatestStatus({ manual: false });
      } finally {
        if (!cancelled && document.visibilityState === "visible") {
          scheduleNextPoll();
        }
      }
    }

    function handleVisibilityChange() {
      if (cancelled) {
        return;
      }
      if (document.visibilityState === "visible") {
        clearScheduledPoll();
        void runAutoPoll();
      } else {
        clearScheduledPoll();
      }
    }

    if (document.visibilityState === "visible") {
      scheduleNextPoll();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      clearScheduledPoll();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [authExpired, episodeMissing, fetchLatestStatus, isActive]);

  const statusMeta = getEpisodeStatusMeta(episode.status);
  const coverageLabel = formatCoverageWindow(
    episode.coverageStartAt,
    episode.coverageEndAt,
    { timeZone: displayTimeZone },
  );
  const languageLabel = getLanguageLabel(episode.language);
  const durationLabel = formatEpisodeDuration(episode.audioDurationSeconds);
  const lengthSummary =
    durationLabel ?? formatMaxDurationLabel(episode.maxDurationSeconds);
  const createdLabel = formatEpisodeDate(episode.createdAt, {
    includeTime: true,
    timeZone: displayTimeZone,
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

  if (episodeMissing) {
    return (
      <section
        aria-labelledby="episode-unavailable-heading"
        className="flex flex-col items-start py-6"
      >
        <p className="text-[12.5px] font-medium tracking-wider text-muted-foreground uppercase">
          Unavailable
        </p>
        <h1
          id="episode-unavailable-heading"
          className="mt-2 font-serif text-[34px] leading-tight text-foreground"
        >
          Episode not found
        </h1>
        <p className="mt-2 max-w-[440px] text-[14.5px] leading-relaxed text-muted-foreground">
          This episode is no longer available under your account.
        </p>
        <Link
          href="/dashboard"
          className={cn(
            buttonVariants({ variant: "default" }),
            "mt-6 h-10 rounded-lg bg-primary px-5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover",
          )}
        >
          Back to Today
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-7">
        <BriefingCoverSleeve
          theme={episode.briefingCoverTheme}
          className="size-20 rounded-2xl sm:size-28"
        />

        <div className="min-w-0 flex-1">
          {episode.status !== "ready" ? (
            <div className="mb-2">
              <EpisodeStatusBadge status={episode.status} />
            </div>
          ) : null}

          <h1 className="font-serif text-[32px] leading-[1.12] tracking-[-0.015em] text-foreground sm:text-[40px]">
            {episode.headline?.trim()
              ? episode.headline
              : isActive
                ? "Preparing your episode"
                : episode.status === "failed"
                  ? "Episode generation stopped"
                  : `${episode.briefingTitle} episode`}
          </h1>

          {episode.summary ? (
            <p className="mt-2.5 max-w-[68ch] text-[15px] leading-relaxed text-muted-foreground">
              {episode.summary}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-muted-foreground tabular-nums">
            <span>
              Coverage{" "}
              <span className="font-medium text-foreground">
                {coverageLabel}
              </span>
            </span>
            <span>{languageLabel}</span>
            <span>{lengthSummary}</span>
            {episode.triggerType === "scheduled" ? (
              <span>Scheduled</span>
            ) : null}
            <span>{createdLabel}</span>
          </div>
        </div>
      </header>

      {isActive ? (
        <section
          aria-labelledby="generation-progress-heading"
          className="rounded-2xl border border-border bg-card p-5 sm:p-7"
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id="generation-progress-heading"
              className="font-serif text-[24px] leading-tight text-foreground"
            >
              Generation progress
            </h2>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleManualRefresh()}
              disabled={isRefreshing}
              className="h-9 shrink-0 rounded-lg border-input bg-background px-3 text-[12.5px] font-medium text-foreground shadow-none hover:bg-secondary sm:h-8"
            >
              <RefreshCw
                className={cn("size-3.5", isRefreshing && "animate-spin")}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>

          <p className="mt-1 text-[14px] text-muted-foreground">
            {statusMeta.description}
          </p>

          <ol className="mt-6 space-y-4">
            {PIPELINE_STEPS.map((step, index) => {
              const stepState = resolveStepState(step.key, episode);
              const stepTime = getStepTimestamp(
                step.key,
                episode,
                displayTimeZone,
              );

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

          {authExpired ? (
            <div
              role="alert"
              className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
            >
              <p className="text-[13px] leading-relaxed text-destructive">
                Your session expired. Sign in again to keep following progress.
              </p>
              <Link
                href="/sign-in"
                className={cn(
                  buttonVariants({ variant: "default", size: "sm" }),
                  "h-8 rounded-lg bg-primary px-3.5 text-[12.5px] font-medium text-primary-foreground hover:bg-primary-hover",
                )}
              >
                Sign in
              </Link>
            </div>
          ) : (
            <p className="mt-6 border-t border-border pt-4 text-[13px] leading-relaxed text-muted-foreground">
              You can leave this page anytime. This link updates automatically
              as each step finishes.
            </p>
          )}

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
          className="rounded-2xl border border-destructive-border bg-destructive-subtle p-5 sm:p-7"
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
          className="rounded-2xl border border-border bg-card p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-primary"
              >
                <Headphones className="size-5" />
              </div>
              <div>
                <h2
                  id="audio-player-heading"
                  className="text-[15.5px] font-semibold text-foreground"
                >
                  Audio
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13.5px] text-muted-foreground tabular-nums">
                  {durationLabel ? (
                    <span className="font-medium text-foreground">
                      {durationLabel}
                    </span>
                  ) : (
                    <span>
                      {formatMaxDurationLabel(episode.maxDurationSeconds)}
                    </span>
                  )}
                  {displaySources.length > 0 ? (
                    <span>
                      {displaySources.length}{" "}
                      {displaySources.length === 1 ? "source" : "sources"}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <span className="rounded-md bg-secondary px-2.5 py-1 text-[12.5px] font-medium text-muted-foreground">
              Audio playback coming soon
            </span>
          </div>
        </section>
      ) : null}

      {transcriptParagraphs.length > 0 ? (
        <section aria-labelledby="transcript-heading" className="space-y-4">
          <h2
            id="transcript-heading"
            className="font-serif text-[26px] leading-tight tracking-[-0.01em] text-foreground"
          >
            Transcript
          </h2>

          <div className="rounded-2xl border border-border bg-card px-5 py-6 sm:px-8 sm:py-7">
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
              const publishedLabel = formatSourceDate(source.publishedAt, {
                timeZone: displayTimeZone,
              });
              const eventLabel = formatIsoDateOnly(source.eventDate);
              const outlet = source.publisher || source.domain;

              return (
                <li key={source.id} className="flex items-start gap-2.5 py-4">
                  <span className="w-6 shrink-0 pt-0.5 font-mono text-[12px] text-muted-foreground">
                    [{source.position}]
                  </span>

                  <div className="min-w-0 flex-1">
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group text-[15px] font-semibold leading-snug text-foreground transition-colors hover:text-primary"
                    >
                      <span className="underline-offset-4 group-hover:underline">
                        {source.title}
                      </span>
                      <ExternalLink
                        className="ml-1.5 inline-block size-3.5 align-[-2px] text-muted-foreground transition-colors group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </a>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-muted-foreground">
                      {outlet ? (
                        <span className="font-medium text-foreground/80">
                          {outlet}
                        </span>
                      ) : null}
                      {publishedLabel ? (
                        <span>Published {publishedLabel}</span>
                      ) : null}
                      {eventLabel && eventLabel !== publishedLabel ? (
                        <span>Event {eventLabel}</span>
                      ) : null}
                    </div>

                    {source.excerpt ? (
                      <p className="mt-2 max-w-[70ch] text-[13.5px] leading-relaxed text-muted-foreground">
                        {source.excerpt}
                      </p>
                    ) : null}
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
