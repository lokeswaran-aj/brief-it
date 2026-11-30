import { Headphones, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefingCoverSleeve } from "@/components/briefings/cover-sleeve";
import { PromptCollapsible } from "@/components/briefings/prompt-collapsible";
import { ScheduleStatusButton } from "@/components/briefings/schedule-status-button";
import { EpisodeListRow } from "@/components/episodes/episode-list";
import { GenerateEpisodeButton } from "@/components/episodes/generate-episode-button";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/lib/auth-session";
import { getUserBriefingById } from "@/lib/briefings/queries";
import { isEpisodeActiveStatus } from "@/lib/episodes/format";
import { getBriefingEpisodes } from "@/lib/episodes/queries";
import {
  formatNextRunDisplay,
  formatScheduleCadence,
  formatTimezoneCity,
  getLanguageLabel,
  resolveUpcomingRunAt,
} from "@/lib/schedules";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Briefing · Brief-it",
};

export default async function BriefingDetailPage({
  params,
}: PageProps<"/briefings/[id]">) {
  const [{ user }, { id }] = await Promise.all([requireSession(), params]);
  const briefing = await getUserBriefingById(user.id, id);

  if (!briefing) {
    notFound();
  }

  const briefingEpisodes = await getBriefingEpisodes(user.id, briefing.id);
  const activeEpisode =
    briefingEpisodes.find((item) => isEpisodeActiveStatus(item.status)) ?? null;

  const schedule = briefing.schedule;
  const isPaused = schedule?.status === "paused";
  const cadenceLabel = schedule
    ? formatScheduleCadence(schedule)
    : "Manual only";
  const languageLabel = getLanguageLabel(briefing.language);
  const upcomingRunAt = resolveUpcomingRunAt(schedule);
  const nextRunLabel =
    schedule && upcomingRunAt
      ? formatNextRunDisplay(upcomingRunAt, schedule.timezone)
      : null;

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-7">
        <BriefingCoverSleeve
          theme={briefing.coverTheme}
          muted={isPaused}
          className="size-24 rounded-2xl sm:size-32"
        />

        <div className="min-w-0 flex-1">
          {isPaused || !schedule ? (
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex w-fit items-center rounded-md border border-border bg-secondary px-2 py-0.5 text-[12px] leading-4 font-medium text-muted-foreground">
                {isPaused ? "Paused" : "Manual only"}
              </span>
            </div>
          ) : null}

          <h1 className="font-serif text-[34px] leading-[1.1] tracking-[-0.015em] text-foreground sm:text-[42px]">
            {briefing.title}
          </h1>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted-foreground">
            <span>{cadenceLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{languageLabel}</span>
            {schedule ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {formatTimezoneCity(schedule.timezone)}
                </span>
              </>
            ) : null}
          </div>

          {nextRunLabel ? (
            <p className="mt-2 text-[13px] text-muted-foreground">
              Next research run:{" "}
              <span className="font-mono text-[12.5px] font-medium text-foreground">
                {nextRunLabel}
              </span>
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <GenerateEpisodeButton
              briefingId={briefing.id}
              activeEpisodeId={activeEpisode?.id ?? null}
            />

            <Link
              href={`/briefings/${briefing.id}/edit`}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-10 rounded-lg border-input bg-background px-4 text-[14px] font-medium text-foreground shadow-none hover:bg-secondary",
              )}
            >
              <Pencil
                data-icon="inline-start"
                className="size-3.5"
                aria-hidden="true"
              />
              Edit
            </Link>

            {schedule ? (
              <ScheduleStatusButton
                briefingId={briefing.id}
                status={schedule.status}
              />
            ) : null}
          </div>
        </div>
      </header>

      <PromptCollapsible prompt={briefing.prompt} />

      <section aria-labelledby="episodes-heading" className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2
            id="episodes-heading"
            className="font-serif text-[26px] leading-tight tracking-[-0.01em] text-foreground"
          >
            Episodes
          </h2>
          {briefingEpisodes.length > 0 ? (
            <span className="font-mono text-[12px] text-muted-foreground">
              {briefingEpisodes.length}{" "}
              {briefingEpisodes.length === 1 ? "episode" : "episodes"}
            </span>
          ) : null}
        </div>

        {briefingEpisodes.length > 0 ? (
          <ul className="divide-y divide-border border-y border-border">
            {briefingEpisodes.map((episode) => (
              <EpisodeListRow key={episode.id} episode={episode} />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-6 py-11 text-center sm:px-10">
            <div className="flex size-11 items-center justify-center rounded-full bg-secondary text-primary">
              <Headphones className="size-5" aria-hidden="true" />
            </div>

            <h3 className="mt-4 font-serif text-[22px] leading-snug text-foreground">
              No episodes yet
            </h3>

            <p className="mt-2 max-w-[420px] text-[14px] leading-relaxed text-muted-foreground">
              Generate an episode anytime to start research. Audio, transcript,
              and sources will appear here.
            </p>

            {isPaused ? (
              <p className="mt-3 text-[13px] text-muted-foreground">
                This schedule is paused. Resume above for automatic episodes.
              </p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
