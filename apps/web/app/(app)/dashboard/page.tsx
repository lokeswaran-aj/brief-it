import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BriefingCoverSleeve } from "@/components/briefings/cover-sleeve";
import { DashboardBriefingRowActions } from "@/components/briefings/dashboard-briefing-row-actions";
import {
  LocalGreeting,
  LocalTodayDate,
} from "@/components/briefings/today-clock";
import { EpisodeListRow } from "@/components/episodes/episode-list";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/lib/auth-session";
import {
  getUserBriefings,
  type BriefingWithSchedule,
} from "@/lib/briefings/queries";
import {
  DASHBOARD_STARTER_IDS,
  TOPIC_EXAMPLES,
  type TopicExamplePreset,
} from "@/lib/briefings/validation";
import {
  getUserActiveEpisodesByBriefing,
  getUserRecentEpisodes,
} from "@/lib/episodes/queries";
import {
  formatNextRunDisplay,
  formatScheduleSummary,
  resolveUpcomingRunAt,
} from "@/lib/schedules";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Today · Brief-it",
};

function findNextUpcomingBriefing(
  items: BriefingWithSchedule[],
): { briefing: BriefingWithSchedule; runAt: Date } | null {
  const now = new Date();
  let earliest: { briefing: BriefingWithSchedule; runAt: Date } | null = null;
  let earliestTime = Number.POSITIVE_INFINITY;

  for (const item of items) {
    const upcoming = resolveUpcomingRunAt(item.schedule, now);
    if (!upcoming) {
      continue;
    }
    const timestamp = upcoming.getTime();
    if (timestamp < earliestTime) {
      earliestTime = timestamp;
      earliest = { briefing: item, runAt: upcoming };
    }
  }

  return earliest;
}

function getStarterCards(): TopicExamplePreset[] {
  const byId = new Map(TOPIC_EXAMPLES.map((item) => [item.id, item]));
  return DASHBOARD_STARTER_IDS.map((id) => byId.get(id)).filter(
    (item): item is TopicExamplePreset => Boolean(item),
  );
}

export default async function DashboardPage() {
  const { user } = await requireSession();
  const userBriefings = await getUserBriefings(user.id);

  if (userBriefings.length === 0) {
    const starterCards = getStarterCards();

    return (
      <div className="mx-auto max-w-[840px] pt-2 sm:pt-7">
        <header className="text-left">
          <h1 className="font-serif text-[36px] leading-[1.2] font-normal tracking-[-0.015em] text-foreground sm:text-[40px]">
            <LocalGreeting />
          </h1>
          <p className="mt-1.5 text-[15px] leading-[1.35] text-muted-foreground">
            Choose a topic to start your first briefing, or write your own.
          </p>
        </header>

        <hr className="mt-6 border-0 border-t border-border" />

        <div className="mt-[30px] grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-[30px]">
          {starterCards.map((preset) => (
            <Link
              key={preset.id}
              href={`/briefings/new?preset=${preset.id}`}
              className="group flex flex-col rounded-[12px] border border-border bg-card p-[14px] transition-colors hover:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BriefingCoverSleeve
                theme={preset.coverTheme}
                className="aspect-square w-full rounded-[8px]"
              />
              <div className="mt-3.5 flex items-center justify-between gap-3 px-0.5 pb-1">
                <div className="min-w-0">
                  <h2 className="truncate font-serif text-[21px] leading-[1.2] font-normal text-foreground">
                    {preset.cardTitle}
                  </h2>
                  <p className="mt-1 truncate text-[13px] leading-[1.2] text-muted-foreground">
                    {preset.cardSubtitle}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full border border-input bg-background text-primary transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground"
                >
                  <Plus className="size-3.5" />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-9 flex justify-start">
          <Link
            href="/briefings/new"
            className={cn(
              buttonVariants({ variant: "default" }),
              "h-[41px] rounded-[8px] bg-primary px-[22px] text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover",
            )}
          >
            Create your own
          </Link>
        </div>
      </div>
    );
  }

  const [recentEpisodes, activeEpisodeByBriefing] = await Promise.all([
    getUserRecentEpisodes(user.id, 10),
    getUserActiveEpisodesByBriefing(user.id),
  ]);

  const nextUpcoming = findNextUpcomingBriefing(userBriefings);
  const nextUpcomingLabel =
    nextUpcoming && nextUpcoming.briefing.schedule?.timezone
      ? formatNextRunDisplay(
          nextUpcoming.runAt,
          nextUpcoming.briefing.schedule.timezone,
        )
      : null;

  return (
    <div className="@container space-y-9 sm:space-y-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <h1 className="font-serif text-[36px] leading-[1.15] font-normal tracking-[-0.015em] text-foreground sm:text-[42px]">
            Today
          </h1>
          <LocalTodayDate />
        </div>

        <Link
          href="/briefings/new"
          className={cn(
            buttonVariants({ variant: "default" }),
            "hidden h-9 rounded-[8px] bg-primary px-4 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover md:inline-flex",
          )}
        >
          New briefing
        </Link>
      </header>

      <div className="grid grid-cols-1 gap-y-10 @[820px]:grid-cols-[minmax(0,1fr)_1px_360px] @[820px]:gap-x-8 @[960px]:grid-cols-[minmax(0,1fr)_1px_380px] @[960px]:gap-x-9">
        <section
          aria-labelledby="recent-episodes-heading"
          className="order-2 @[820px]:order-1"
        >
          <h2
            id="recent-episodes-heading"
            className="pb-[10px] font-serif text-[24px] leading-[29px] font-normal text-foreground"
          >
            Recent episodes
          </h2>

          <div className="border-t border-border">
            {recentEpisodes.length > 0 ? (
              <ul className="divide-y divide-border border-b border-border">
                {recentEpisodes.map((episode) => (
                  <EpisodeListRow
                    key={episode.id}
                    episode={episode}
                    showBriefingHeader
                  />
                ))}
              </ul>
            ) : (
              <div className="border-b border-border py-8">
                <p className="text-[15px] font-medium text-foreground">
                  No episodes yet
                </p>
                <p className="mt-1.5 max-w-[440px] text-[13.5px] leading-relaxed text-muted-foreground">
                  Choose New episode on any briefing to start your first
                  episode.
                </p>
              </div>
            )}

            {nextUpcoming && nextUpcomingLabel ? (
              <div className="border-b border-border">
                <Link
                  href={`/briefings/${nextUpcoming.briefing.id}`}
                  className="group flex items-start gap-2.5 py-3.5 text-[13px] transition-colors hover:bg-secondary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:items-center sm:-mx-2 sm:rounded-lg sm:px-2"
                >
                  <BriefingCoverSleeve
                    theme={nextUpcoming.briefing.coverTheme}
                    className="mt-0.5 size-[22px] shrink-0 rounded-[5px] sm:mt-0"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-semibold text-foreground transition-colors group-hover:text-primary">
                        {nextUpcoming.briefing.title}
                      </span>
                      <span className="hidden shrink-0 text-muted-foreground sm:inline">
                        Next scheduled
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground sm:shrink-0">
                      <span className="text-[12.5px] sm:hidden">
                        Next scheduled
                      </span>
                      <span className="font-mono text-[12px] tabular-nums">
                        {nextUpcomingLabel}
                      </span>
                    </div>
                  </div>
                </Link>
              </div>
            ) : null}
          </div>
        </section>

        <div
          aria-hidden="true"
          className="hidden bg-border @[820px]:order-2 @[820px]:mt-[39px] @[820px]:block"
        />

        <section
          aria-labelledby="your-briefings-heading"
          className="order-1 @[820px]:order-3"
        >
          <h2
            id="your-briefings-heading"
            className="pb-[10px] font-serif text-[24px] leading-[29px] font-normal text-foreground"
          >
            Your briefings
          </h2>

          <ul className="divide-y divide-border border-y border-border">
            {userBriefings.map((briefing) => {
              const isPaused = briefing.schedule?.status === "paused";
              const summary = formatScheduleSummary(briefing.schedule);

              return (
                <li
                  key={briefing.id}
                  className="flex items-center gap-2.5 py-5 sm:gap-3.5"
                >
                  <Link
                    href={`/briefings/${briefing.id}`}
                    className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3.5"
                  >
                    <BriefingCoverSleeve
                      theme={briefing.coverTheme}
                      muted={isPaused}
                      className={cn(
                        "size-10 shrink-0 rounded-[8px] sm:size-12",
                        isPaused && "opacity-60",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          "truncate text-[15px] leading-[1.2] font-semibold transition-colors",
                          isPaused
                            ? "text-muted-foreground group-hover:text-foreground"
                            : "text-foreground group-hover:text-primary",
                        )}
                      >
                        {briefing.title}
                      </p>
                      <p className="mt-1 truncate text-[13px] leading-[1.2] text-muted-foreground">
                        {summary}
                      </p>
                    </div>
                  </Link>

                  <DashboardBriefingRowActions
                    briefingId={briefing.id}
                    briefingTitle={briefing.title}
                    scheduleStatus={briefing.schedule?.status ?? null}
                    activeEpisodeId={
                      activeEpisodeByBriefing.get(briefing.id) ?? null
                    }
                  />
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
