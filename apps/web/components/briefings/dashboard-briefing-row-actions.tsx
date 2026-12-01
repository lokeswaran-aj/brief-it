"use client";

import {
  AudioLines,
  ChevronRight,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toggleBriefingScheduleAction } from "@/lib/briefings/actions";
import type { ScheduleStatus } from "@/lib/db/briefing-schema";
import { generateEpisodeAction } from "@/lib/episodes/actions";

interface DashboardBriefingRowActionsProps {
  briefingId: string;
  briefingTitle: string;
  scheduleStatus: ScheduleStatus | null;
  activeEpisodeId?: string | null;
}

export function DashboardBriefingRowActions({
  briefingId,
  briefingTitle,
  scheduleStatus,
  activeEpisodeId = null,
}: DashboardBriefingRowActionsProps) {
  const router = useRouter();
  const [isToggling, setIsToggling] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isPaused = scheduleStatus === "paused";
  const isBusy = isToggling || isGenerating;

  async function handleToggleSchedule(targetStatus: ScheduleStatus) {
    setIsToggling(true);
    setErrorMessage(null);

    try {
      const result = await toggleBriefingScheduleAction(
        briefingId,
        targetStatus,
      );
      if (!result.ok) {
        setErrorMessage(result.error);
        setIsToggling(false);
        return;
      }
      router.refresh();
    } catch {
      setErrorMessage("Could not update schedule.");
    } finally {
      setIsToggling(false);
    }
  }

  async function handleGenerateEpisode() {
    setIsGenerating(true);
    setErrorMessage(null);

    try {
      const result = await generateEpisodeAction(briefingId);
      if (!result.ok) {
        setErrorMessage(result.error);
        setIsGenerating(false);
        return;
      }
      router.push(`/episodes/${result.episodeId}`);
    } catch {
      setErrorMessage("Could not start generation.");
      setIsGenerating(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {activeEpisodeId ? (
          <Link
            href={`/episodes/${activeEpisodeId}`}
            className="relative inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] border border-primary/25 bg-primary/8 px-2.5 text-[12px] font-medium text-primary transition-colors hover:bg-primary/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring after:absolute after:-inset-y-1.5 after:-inset-x-0.5 sm:h-[28px] sm:after:hidden"
          >
            <Loader2
              className="size-3 motion-safe:animate-spin"
              aria-hidden="true"
            />
            <span>In progress</span>
          </Link>
        ) : isPaused ? (
          <button
            type="button"
            onClick={() => handleToggleSchedule("active")}
            disabled={isBusy}
            className="relative inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] border border-input bg-background px-2.5 text-[12px] font-medium text-primary transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-55 after:absolute after:-inset-y-1.5 after:-inset-x-0.5 sm:h-[28px] sm:after:hidden"
          >
            {isToggling ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Resume</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleGenerateEpisode}
            disabled={isBusy}
            className="relative inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] border border-input bg-background px-2.5 text-[12px] font-medium text-primary transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-55 after:absolute after:-inset-y-1.5 after:-inset-x-0.5 sm:h-[28px] sm:after:hidden"
          >
            {isGenerating ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            <span>{isGenerating ? "Starting..." : "New episode"}</span>
          </button>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`More options for ${briefingTitle}`}
            disabled={isBusy}
            className="relative inline-flex size-8 items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 after:absolute after:-inset-1.5 sm:size-7 sm:after:hidden"
          >
            <MoreHorizontal className="size-[18px]" aria-hidden="true" />
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md ring-0"
          >
            <DropdownMenuItem
              render={<Link href={`/briefings/${briefingId}`} />}
              className="cursor-pointer gap-2 rounded-md px-2.5 py-1.5 text-[13px] focus:bg-secondary focus:text-foreground"
            >
              <ChevronRight
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Open briefing</span>
            </DropdownMenuItem>

            {isPaused && !activeEpisodeId ? (
              <DropdownMenuItem
                onClick={handleGenerateEpisode}
                disabled={isBusy}
                className="cursor-pointer gap-2 rounded-md px-2.5 py-1.5 text-[13px] focus:bg-secondary focus:text-foreground"
              >
                <AudioLines
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>New episode</span>
              </DropdownMenuItem>
            ) : null}

            <DropdownMenuItem
              render={<Link href={`/briefings/${briefingId}/edit`} />}
              className="cursor-pointer gap-2 rounded-md px-2.5 py-1.5 text-[13px] focus:bg-secondary focus:text-foreground"
            >
              <Pencil
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Edit</span>
            </DropdownMenuItem>

            {scheduleStatus ? (
              <>
                <DropdownMenuSeparator className="my-1 bg-border" />
                <DropdownMenuItem
                  onClick={() =>
                    handleToggleSchedule(isPaused ? "active" : "paused")
                  }
                  disabled={isBusy}
                  className="cursor-pointer gap-2 rounded-md px-2.5 py-1.5 text-[13px] focus:bg-secondary focus:text-foreground"
                >
                  {isPaused ? (
                    <>
                      <Play
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Resume schedule</span>
                    </>
                  ) : (
                    <>
                      <Pause
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Pause schedule</span>
                    </>
                  )}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {errorMessage ? (
        <p role="alert" className="text-[11.5px] text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
