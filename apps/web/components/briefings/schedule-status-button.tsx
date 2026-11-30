"use client";

import { Loader2, Pause, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toggleBriefingScheduleAction } from "@/lib/briefings/actions";
import type { ScheduleStatus } from "@/lib/db/briefing-schema";
import { cn } from "@/lib/utils";

interface ScheduleStatusButtonProps {
  briefingId: string;
  status: ScheduleStatus;
  compact?: boolean;
  className?: string;
}

export function ScheduleStatusButton({
  briefingId,
  status,
  compact = false,
  className,
}: ScheduleStatusButtonProps) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isPaused = status === "paused";
  const targetStatus: ScheduleStatus = isPaused ? "active" : "paused";

  async function handleToggle() {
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
      setErrorMessage("Could not update schedule status.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size={compact ? "sm" : "default"}
        onClick={handleToggle}
        disabled={isPending}
        className={cn(
          compact
            ? "h-8 rounded-lg border-border bg-background px-2.5 text-[12.5px] font-medium text-foreground shadow-none hover:bg-secondary"
            : "h-10 rounded-lg border-input bg-background px-4 text-[14px] font-medium text-foreground shadow-none hover:bg-secondary",
          className,
        )}
      >
        {isPending ? (
          <Loader2
            data-icon="inline-start"
            className="size-3.5 animate-spin"
            aria-hidden="true"
          />
        ) : isPaused ? (
          <Play
            data-icon="inline-start"
            className="size-3.5"
            aria-hidden="true"
          />
        ) : (
          <Pause
            data-icon="inline-start"
            className="size-3.5"
            aria-hidden="true"
          />
        )}
        {isPaused ? "Resume" : "Pause"}
      </Button>

      {errorMessage ? (
        <p role="alert" className="text-[12px] text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
