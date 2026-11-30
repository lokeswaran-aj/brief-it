"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

interface PromptCollapsibleProps {
  prompt: string;
  label?: string;
  defaultOpen?: boolean;
}

export function PromptCollapsible({
  prompt,
  label = "What we cover",
  defaultOpen = true,
}: PromptCollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="border-y border-border py-5"
    >
      <CollapsibleTrigger className="inline-flex items-center gap-1.5 rounded-md py-0.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span>{label}</span>
        <ChevronDown
          className={cn(
            "size-3.5 transition-transform duration-150",
            open ? "rotate-180" : "rotate-0",
          )}
          aria-hidden="true"
        />
      </CollapsibleTrigger>

      <CollapsibleContent className="pt-3">
        <p className="max-w-[78ch] whitespace-pre-wrap text-[14.5px] leading-[1.65] text-foreground">
          {prompt}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}
