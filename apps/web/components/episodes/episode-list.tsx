import { ArrowUpRight, Headphones } from "lucide-react";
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
  const title = getEpisodeDisplayTitle(episode);
  const durationLabel = formatEpisodeDuration(episode.audioDurationSeconds);
  const coverageLabel = formatCoverageWindow(
    episode.coverageStartAt,
    episode.coverageEndAt,
  );
  const dateLabel = formatEpisodeDate(episode.readyAt ?? episode.createdAt, {
    includeTime: isEpisodeActiveStatus(episode.status),
  });
  const isActive = isEpisodeActiveStatus(episode.status);

  return (
    <li>
      <Link
        href={`/episodes/${episode.id}`}
        className="group flex items-start justify-between gap-4 py-4 transition-colors hover:bg-secondary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:items-center sm:px-2 sm:-mx-2 sm:rounded-lg"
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
              <p className="truncate text-[12.5px] font-medium text-muted-foreground">
                {episode.briefingTitle}
              </p>
            ) : null}

            <p className="truncate text-[15px] leading-snug font-semibold text-foreground transition-colors group-hover:text-primary">
              {title}
            </p>

            {isActive ? (
              <p className="mt-1 truncate text-[12.5px] text-muted-foreground">
                {getEpisodeStatusMeta(episode.status).description}
              </p>
            ) : (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted-foreground">
                {durationLabel ? (
                  <>
                    <span className="font-mono tabular-nums text-foreground">
                      {durationLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                ) : null}
                {episode.sourceCount > 0 ? (
                  <>
                    <span>
                      {episode.sourceCount}{" "}
                      {episode.sourceCount === 1 ? "source" : "sources"}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                ) : null}
                <span>{coverageLabel}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          {episode.status !== "ready" ? (
            <EpisodeStatusBadge status={episode.status} compact />
          ) : null}
          <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
            {dateLabel}
          </span>
          <ArrowUpRight
            className="hidden size-4 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary sm:block"
            aria-hidden="true"
          />
        </div>
      </Link>
    </li>
  );
}
