"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

interface PromptCollapsibleProps {
  briefingId: string;
  prompt: string;
}

export function PromptCollapsible({
  briefingId,
  prompt,
}: PromptCollapsibleProps) {
  const [open, setOpen] = useState(true);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="border-y border-border py-5"
    >
      <div className="flex items-center justify-between gap-4">
        <CollapsibleTrigger className="inline-flex items-center gap-1.5 rounded-md py-0.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span>What we cover</span>
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-150",
              open ? "rotate-180" : "rotate-0",
            )}
            aria-hidden="true"
          />
        </CollapsibleTrigger>

        <Link
          href={`/briefings/${briefingId}/edit`}
          className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Edit
        </Link>
      </div>

      <CollapsibleContent className="pt-3">
        <p className="max-w-[78ch] whitespace-pre-wrap text-[14.5px] leading-[1.65] text-foreground">
          {prompt}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}
