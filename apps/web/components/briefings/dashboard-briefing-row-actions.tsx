"use client";

import {
  ArrowUpRight,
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { toggleBriefingScheduleAction } from "@/lib/briefings/actions";
import type { ScheduleStatus } from "@/lib/db/briefing-schema";

interface DashboardBriefingRowActionsProps {
  briefingId: string;
  briefingTitle: string;
  scheduleStatus: ScheduleStatus | null;
}

export function DashboardBriefingRowActions({
  briefingId,
  briefingTitle,
  scheduleStatus,
}: DashboardBriefingRowActionsProps) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isPaused = scheduleStatus === "paused";

  async function handleToggleSchedule(targetStatus: ScheduleStatus) {
    setIsPending(true);
    setErrorMessage(null);

    try {
      const result = await toggleBriefingScheduleAction(
        briefingId,
        targetStatus,
      );
      if (!result.ok) {
        setErrorMessage(result.error);
        setIsPending(false);
        return;
      }
      router.refresh();
    } catch {
      setErrorMessage("Could not update schedule.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {isPaused ? (
          <button
            type="button"
            onClick={() => handleToggleSchedule("active")}
            disabled={isPending}
            className="inline-flex h-[27px] items-center justify-center gap-1.5 rounded-[8px] border border-input bg-background px-2.5 text-[12px] font-medium text-primary transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-55"
          >
            {isPending ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Resume</span>
          </button>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  tabIndex={0}
                  className="inline-flex rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <button
                    type="button"
                    disabled
                    className="inline-flex h-[27px] cursor-not-allowed items-center justify-center rounded-[8px] border border-input bg-background px-2.5 text-[12px] font-medium text-primary opacity-65"
                  >
                    New episode
                  </button>
                </span>
              }
            />
            <TooltipContent>
              Episode generation is coming in the next milestone
            </TooltipContent>
          </Tooltip>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`More options for ${briefingTitle}`}
            disabled={isPending}
            className="inline-flex size-7 items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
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
              <ArrowUpRight
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Open briefing</span>
            </DropdownMenuItem>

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
                  disabled={isPending}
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
