"use client";

import { ArrowRight, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { generateEpisodeAction } from "@/lib/episodes/actions";
import { cn } from "@/lib/utils";

interface GenerateEpisodeButtonProps {
  briefingId: string;
  activeEpisodeId?: string | null;
  label?: string;
  variant?: "primary" | "outline";
  className?: string;
}

export function GenerateEpisodeButton({
  briefingId,
  activeEpisodeId = null,
  label = "Generate now",
  variant = "primary",
  className,
}: GenerateEpisodeButtonProps) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (activeEpisodeId) {
    return (
      <Link
        href={`/episodes/${activeEpisodeId}`}
        className={cn(
          buttonVariants({ variant: "default" }),
          "h-10 rounded-lg bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover",
          className,
        )}
      >
        <Loader2
          data-icon="inline-start"
          className="size-3.5 motion-safe:animate-spin"
          aria-hidden="true"
        />
        <span>View generation</span>
        <ArrowRight
          data-icon="inline-end"
          className="size-3.5"
          aria-hidden="true"
        />
      </Link>
    );
  }

  async function handleGenerate() {
    setIsPending(true);
    setErrorMessage(null);

    try {
      const result = await generateEpisodeAction(briefingId);
      if (!result.ok) {
        setErrorMessage(result.error);
        setIsPending(false);
        return;
      }

      router.push(`/episodes/${result.episodeId}`);
      router.refresh();
    } catch {
      setErrorMessage("Could not queue episode generation. Please try again.");
      setIsPending(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant={variant === "outline" ? "outline" : "default"}
        onClick={handleGenerate}
        disabled={isPending}
        className={cn(
          "h-10 rounded-lg px-4 text-[14px] font-medium",
          variant === "primary"
            ? "bg-primary text-primary-foreground hover:bg-primary-hover"
            : "border-input bg-background text-foreground shadow-none hover:bg-secondary",
          className,
        )}
      >
        {isPending ? (
          <Loader2
            data-icon="inline-start"
            className="size-3.5 animate-spin"
            aria-hidden="true"
          />
        ) : (
          <Sparkles
            data-icon="inline-start"
            className="size-3.5"
            aria-hidden="true"
          />
        )}
        <span>{isPending ? "Queuing..." : label}</span>
      </Button>

      {errorMessage ? (
        <p role="alert" className="text-[12px] text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
