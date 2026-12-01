import { ChevronRight, Headphones } from "lucide-react";
import Link from "next/link";
import { BriefingCoverSleeve } from "@/components/briefings/cover-sleeve";
import { EpisodeStatusBadge } from "@/components/episodes/episode-status-badge";
import {
  formatCoverageWindow,
  formatEpisodeDate,
  formatEpisodeDuration,
  getEpisodeDisplayTitle,
  getEpisodeStatusMeta,
  isEpisodeActiveStatus,
} from "@/lib/episodes/format";
import type { EpisodeListItem } from "@/lib/episodes/queries";

interface EpisodeRowProps {
  episode: EpisodeListItem;
  showBriefingHeader?: boolean;
}

export function EpisodeListRow({
  episode,
  showBriefingHeader = false,
}: EpisodeRowProps) {
  const timeZone = episode.briefingTimezone ?? "UTC";
  const title = getEpisodeDisplayTitle(episode, { timeZone });
  const durationLabel = formatEpisodeDuration(episode.audioDurationSeconds);
  const coverageLabel = formatCoverageWindow(
    episode.coverageStartAt,
    episode.coverageEndAt,
    { timeZone },
  );
  const isActive = isEpisodeActiveStatus(episode.status);
  const dateLabel = formatEpisodeDate(episode.readyAt ?? episode.createdAt, {
    includeTime: isActive,
    timeZone,
  });

  return (
    <li>
      <Link
        href={`/episodes/${episode.id}`}
        className="group flex items-start justify-between gap-3 py-4 transition-colors hover:bg-secondary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:items-center sm:gap-4 sm:-mx-2 sm:rounded-lg sm:px-2"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
          {showBriefingHeader ? (
            <BriefingCoverSleeve
              theme={episode.briefingCoverTheme}
              className="mt-0.5 size-10 shrink-0 rounded-[8px] sm:mt-0"
            />
          ) : (
            <div
              aria-hidden="true"
              className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-background text-primary transition-colors group-hover:border-primary/40 group-hover:bg-primary/6 sm:mt-0"
            >
              <Headphones className="size-4" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            {showBriefingHeader ? (
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-[12.5px] font-medium text-muted-foreground">
                  {episode.briefingTitle}
                </p>
                <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground sm:hidden">
                  {dateLabel}
                </span>
              </div>
            ) : null}

            <p className="line-clamp-2 text-[15px] leading-snug font-semibold text-foreground transition-colors group-hover:text-primary sm:truncate">
              {title}
            </p>

            {isActive ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted-foreground sm:mt-1">
                <EpisodeStatusBadge
                  status={episode.status}
                  compact
                  className="sm:hidden"
                />
                <span className="truncate">
                  {getEpisodeStatusMeta(episode.status).description}
                </span>
                {!showBriefingHeader ? (
                  <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground sm:hidden">
                    {dateLabel}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                {episode.status !== "ready" ? (
                  <EpisodeStatusBadge
                    status={episode.status}
                    compact
                    className="sm:hidden"
                  />
                ) : null}
                {durationLabel ? (
                  <span className="font-mono tabular-nums text-foreground">
                    {durationLabel}
                  </span>
                ) : null}
                {episode.sourceCount > 0 ? (
                  <span>
                    {episode.sourceCount}{" "}
                    {episode.sourceCount === 1 ? "source" : "sources"}
                  </span>
                ) : null}
                <span>{coverageLabel}</span>
                {!showBriefingHeader ? (
                  <span className="font-mono text-[11.5px] tabular-nums sm:hidden">
                    {dateLabel}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </div>

        <div className="hidden shrink-0 items-center gap-3 sm:flex">
          {episode.status !== "ready" ? (
            <EpisodeStatusBadge status={episode.status} compact />
          ) : null}
          <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
            {dateLabel}
          </span>
          <ChevronRight
            className="size-4 text-muted-foreground/65 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
            aria-hidden="true"
          />
        </div>
      </Link>
    </li>
  );
}
