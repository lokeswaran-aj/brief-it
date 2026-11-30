import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { EpisodeStatus } from "@/lib/db/episode-schema";
import { getEpisodeStatusMeta, isEpisodeActiveStatus } from "@/lib/episodes/format";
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
    <Badge
      variant="secondary"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium shadow-none",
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
          className="size-3 motion-safe:animate-spin"
          aria-hidden="true"
        />
      ) : status === "ready" ? (
        <CheckCircle2 className="size-3 text-primary" aria-hidden="true" />
      ) : status === "failed" ? (
        <AlertCircle className="size-3" aria-hidden="true" />
      ) : null}
      <span>{text}</span>
    </Badge>
  );
}
