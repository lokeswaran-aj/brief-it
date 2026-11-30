"use client";

import { Check, ChevronDown, Globe, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  buildTimezoneOption,
  getTimezoneOptions,
  normalizeTimezone,
  type TimezoneOption,
} from "@/lib/schedules";
import { cn } from "@/lib/utils";

interface TimezonePickerProps {
  value: string;
  detectedTimezone?: string;
  onChange: (nextTimezone: string) => void;
  invalid?: boolean;
  className?: string;
}

export function TimezonePicker({
  value,
  detectedTimezone,
  onChange,
  invalid = false,
  className,
}: TimezonePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const listboxId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const shouldScrollHighlightedRef = useRef(false);

  const normalizedValue = normalizeTimezone(value);
  const normalizedDetected = detectedTimezone
    ? normalizeTimezone(detectedTimezone)
    : undefined;

  const allOptions = useMemo(
    () => getTimezoneOptions(normalizedValue),
    [normalizedValue],
  );

  const selectedOption = useMemo(
    () =>
      allOptions.find((item) => item.value === normalizedValue) ??
      buildTimezoneOption(normalizedValue),
    [allOptions, normalizedValue],
  );

  const filteredOptions = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    if (tokens.length === 0) {
      if (!normalizedDetected) {
        return allOptions;
      }
      const detected = allOptions.find(
        (item) => item.value === normalizedDetected,
      );
      if (!detected) {
        return allOptions;
      }
      return [
        detected,
        ...allOptions.filter((item) => item.value !== normalizedDetected),
      ];
    }

    return allOptions.filter((option) =>
      tokens.every((token) => option.searchText.includes(token)),
    );
  }, [allOptions, normalizedDetected, query]);

  useEffect(() => {
    if (open) {
      const frame = requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [open]);

  function handleSelect(option: TimezoneOption) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
    }
    setHighlightedIndex(0);
  }

  const activeHighlight =
    filteredOptions.length > 0
      ? Math.min(highlightedIndex, filteredOptions.length - 1)
      : -1;

  useEffect(() => {
    if (!open || activeHighlight < 0 || !shouldScrollHighlightedRef.current) {
      return;
    }
    shouldScrollHighlightedRef.current = false;
    const optionElement = listboxRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${activeHighlight}"]`,
    );
    optionElement?.scrollIntoView({ block: "nearest" });
  }, [open, activeHighlight]);

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (filteredOptions.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      shouldScrollHighlightedRef.current = true;
      setHighlightedIndex((prev) =>
        prev + 1 >= filteredOptions.length ? 0 : prev + 1,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      shouldScrollHighlightedRef.current = true;
      setHighlightedIndex((prev) =>
        prev - 1 < 0 ? filteredOptions.length - 1 : prev - 1,
      );
      return;
    }
    if (event.key === "Enter" && activeHighlight >= 0) {
      event.preventDefault();
      const target = filteredOptions[activeHighlight];
      if (target) {
        handleSelect(target);
      }
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <button
            type="button"
            role="combobox"
            aria-label="Timezone"
            aria-controls={listboxId}
            aria-expanded={open}
            aria-invalid={invalid || undefined}
            className={cn(
              "flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-left text-[14px] text-foreground transition-colors outline-none hover:border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              invalid && "border-destructive ring-3 ring-destructive/20",
              className,
            )}
          />
        }
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <Globe
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="truncate font-normal text-foreground">
            {selectedOption.city}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
            {selectedOption.offsetLabel}
          </span>
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="w-[max(var(--anchor-width),290px)] max-w-[calc(100vw-2.5rem)] gap-0 overflow-hidden rounded-lg border border-border bg-popover p-0 font-editorial-sans shadow-md ring-0"
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <Search
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlightedIndex(0);
              listboxRef.current?.scrollTo({ top: 0 });
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search city or UTC offset..."
            aria-label="Search timezone"
            aria-activedescendant={
              activeHighlight >= 0
                ? `${listboxId}-option-${activeHighlight}`
                : undefined
            }
            className="h-6 w-full bg-transparent text-[13.5px] text-foreground placeholder:text-muted-foreground outline-none"
          />
        </div>

        <div
          ref={listboxRef}
          id={listboxId}
          role="listbox"
          aria-label="Timezones"
          className="max-h-64 overflow-y-auto p-1"
        >
          {filteredOptions.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">
              No matching timezone found.
            </p>
          ) : (
            filteredOptions.map((option, index) => {
              const isSelected = option.value === normalizedValue;
              const isHighlighted = index === activeHighlight;
              const isDetected =
                !query.trim() &&
                index === 0 &&
                option.value === normalizedDetected;

              return (
                <button
                  key={option.value}
                  id={`${listboxId}-option-${index}`}
                  data-option-index={index}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onClick={() => handleSelect(option)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors outline-none",
                    isHighlighted
                      ? "bg-accent text-accent-foreground"
                      : "text-popover-foreground hover:bg-accent/60",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-medium text-foreground">
                        {option.city}
                      </span>
                      {isDetected ? (
                        <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                          Local
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[11.5px] text-muted-foreground">
                      {option.zoneName}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-[12px] font-medium text-foreground">
                        {option.offsetLabel}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {option.currentTime}
                      </div>
                    </div>
                    <Check
                      className={cn(
                        "size-4 shrink-0 text-primary",
                        isSelected ? "opacity-100" : "opacity-0",
                      )}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
