import { AlertCircle, Loader2 } from "lucide-react";
import type { EpisodeStatus } from "@/lib/db/episode-schema";
import {
  getEpisodeStatusMeta,
  isEpisodeActiveStatus,
} from "@/lib/episodes/format";
import { cn } from "@/lib/utils";

interface EpisodeStatusBadgeProps {
  status: EpisodeStatus;
  compact?: boolean;
  className?: string;
}

export function EpisodeStatusBadge({
  status,
  compact = false,
  className,
}: EpisodeStatusBadgeProps) {
  const meta = getEpisodeStatusMeta(status);
  const isActive = isEpisodeActiveStatus(status);
  const text = compact ? meta.shortLabel : meta.label;

  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] leading-4 font-medium whitespace-nowrap",
        meta.tone === "active" &&
          "border-primary/20 bg-primary/8 text-primary",
        meta.tone === "ready" &&
          "border-border bg-secondary text-foreground",
        meta.tone === "failed" &&
          "border-destructive-border bg-destructive-subtle text-destructive",
        meta.tone === "neutral" &&
          "border-border bg-secondary text-muted-foreground",
        className,
      )}
    >
      {isActive ? (
        <Loader2
          className="size-3 shrink-0 motion-safe:animate-spin"
          aria-hidden="true"
        />
      ) : status === "failed" ? (
        <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{text}</span>
    </span>
  );
}
