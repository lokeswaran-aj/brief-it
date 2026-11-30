import { Headphones, Pencil, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  BriefingCoverSleeve,
  BriefingSwatch,
} from "@/components/briefings/cover-sleeve";
import { ScheduleStatusButton } from "@/components/briefings/schedule-status-button";
import {
  LocalGreeting,
  LocalTodayDate,
} from "@/components/briefings/today-clock";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/lib/auth-session";
import {
  getUserBriefings,
  type BriefingWithSchedule,
} from "@/lib/briefings/queries";
import { TOPIC_EXAMPLES } from "@/lib/briefings/validation";
import {
  formatNextRunDisplay,
  formatScheduleSummary,
} from "@/lib/schedules";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Today · Brief-it",
};

function findNextUpcomingBriefing(
  items: BriefingWithSchedule[],
): BriefingWithSchedule | null {
  let earliest: BriefingWithSchedule | null = null;
  let earliestTime = Number.POSITIVE_INFINITY;

  for (const item of items) {
    if (item.schedule?.status !== "active" || !item.schedule.nextRunAt) {
      continue;
    }
    const timestamp = item.schedule.nextRunAt.getTime();
    if (timestamp < earliestTime) {
      earliestTime = timestamp;
      earliest = item;
    }
  }

  return earliest;
}

export default async function DashboardPage() {
  const { user } = await requireSession();
  const userBriefings = await getUserBriefings(user.id);

  if (userBriefings.length === 0) {
    const starterCards = TOPIC_EXAMPLES.slice(0, 3);

    return (
      <div className="mx-auto max-w-[840px] py-2 sm:py-6">
        <header className="space-y-2 text-left sm:text-center">
          <h1 className="font-serif text-[36px] leading-[1.1] tracking-[-0.015em] text-foreground sm:text-[42px]">
            <LocalGreeting />
          </h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Choose a topic to start your first briefing, or write your own.
          </p>
        </header>

        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {starterCards.map((preset) => (
            <Link
              key={preset.id}
              href={`/briefings/new?preset=${preset.id}`}
              className="group flex flex-col rounded-2xl border border-border bg-card p-3.5 transition-colors hover:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BriefingCoverSleeve
                theme={preset.coverTheme}
                className="aspect-square w-full rounded-xl"
              />
              <div className="mt-3.5 flex items-start justify-between gap-3 px-0.5 pb-1">
                <div className="min-w-0">
                  <h2 className="font-serif text-[21px] leading-snug text-foreground">
                    {preset.label}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                    {preset.prompt}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"
                >
                  <Plus className="size-4" />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-8 flex justify-start sm:justify-center">
          <Link
            href="/briefings/new"
            className={cn(
              buttonVariants({ variant: "default" }),
              "h-10 rounded-lg bg-primary px-5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover",
            )}
          >
            Create your own
          </Link>
        </div>
      </div>
    );
  }

  const nextUpcoming = findNextUpcomingBriefing(userBriefings);
  const nextUpcomingLabel =
    nextUpcoming?.schedule?.nextRunAt && nextUpcoming.schedule.timezone
      ? formatNextRunDisplay(
          nextUpcoming.schedule.nextRunAt,
          nextUpcoming.schedule.timezone,
        )
      : null;

  return (
    <div className="space-y-9">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-[36px] leading-[1.1] tracking-[-0.015em] text-foreground sm:text-[42px]">
            Today
          </h1>
          <LocalTodayDate />
        </div>

        <Link
          href="/briefings/new"
          className={cn(
            buttonVariants({ variant: "default" }),
            "hidden h-10 rounded-lg bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover md:inline-flex",
          )}
        >
          <Plus data-icon="inline-start" className="size-4" aria-hidden="true" />
          New briefing
        </Link>
      </header>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12">
        <section
          aria-labelledby="recent-episodes-heading"
          className="order-2 space-y-4 lg:order-1"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="recent-episodes-heading"
              className="font-serif text-[24px] leading-tight tracking-[-0.01em] text-foreground"
            >
              Recent episodes
            </h2>
            <span className="text-[12.5px] font-medium text-muted-foreground">
              Coming soon
            </span>
          </div>

          <div className="flex flex-col items-center rounded-2xl border border-border bg-card px-6 py-12 text-center sm:px-8">
            <div className="flex size-11 items-center justify-center rounded-full bg-secondary text-primary">
              <Headphones className="size-5" aria-hidden="true" />
            </div>

            <h3 className="mt-4 font-serif text-[22px] leading-snug text-foreground">
              No episodes yet
            </h3>

            <p className="mt-2 max-w-[400px] text-[14px] leading-relaxed text-muted-foreground">
              Your latest audio briefings, plain transcripts, and source links
              will appear here as episodes are ready.
            </p>

            {nextUpcoming && nextUpcomingLabel ? (
              <Link
                href={`/briefings/${nextUpcoming.id}`}
                className="mt-5 inline-flex max-w-full items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-[13px] text-muted-foreground transition-colors hover:border-input hover:text-foreground"
              >
                <BriefingSwatch theme={nextUpcoming.coverTheme} />
                <span className="truncate font-medium text-foreground">
                  {nextUpcoming.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="shrink-0 font-mono text-[12px] text-foreground">
                  {nextUpcomingLabel}
                </span>
              </Link>
            ) : null}
          </div>
        </section>

        <section
          aria-labelledby="your-briefings-heading"
          className="order-1 space-y-4 lg:order-2"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="your-briefings-heading"
              className="font-serif text-[24px] leading-tight tracking-[-0.01em] text-foreground"
            >
              Your briefings
            </h2>
            <span className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
              {userBriefings.length}
            </span>
          </div>

          <ul className="divide-y divide-border border-y border-border">
            {userBriefings.map((briefing) => {
              const isPaused = briefing.schedule?.status === "paused";
              const summary = formatScheduleSummary(briefing.schedule);
              const nextRun =
                briefing.schedule && briefing.schedule.status === "active"
                  ? formatNextRunDisplay(
                      briefing.schedule.nextRunAt,
                      briefing.schedule.timezone,
                    )
                  : null;

              return (
                <li
                  key={briefing.id}
                  className="flex items-center gap-3.5 py-4"
                >
                  <Link
                    href={`/briefings/${briefing.id}`}
                    className="group flex min-w-0 flex-1 items-center gap-3.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <BriefingCoverSleeve
                      theme={briefing.coverTheme}
                      muted={isPaused}
                      className="size-12 shrink-0 rounded-xl"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium text-foreground transition-colors group-hover:text-primary">
                        {briefing.title}
                      </p>
                      <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                        {summary}
                      </p>
                      {nextRun ? (
                        <p className="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground/85">
                          Next: {nextRun}
                        </p>
                      ) : null}
                    </div>
                  </Link>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {briefing.schedule ? (
                      <ScheduleStatusButton
                        briefingId={briefing.id}
                        status={briefing.schedule.status}
                        compact
                      />
                    ) : null}

                    <Link
                      href={`/briefings/${briefing.id}/edit`}
                      aria-label={`Edit ${briefing.title}`}
                      className={cn(
                        buttonVariants({ variant: "ghost", size: "icon" }),
                        "size-8 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground",
                      )}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
