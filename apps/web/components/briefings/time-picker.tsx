"use client";

import { Clock } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

type Period = "AM" | "PM";

interface TimePickerProps {
  value: string;
  onChange: (next24Hour: string) => void;
  invalid?: boolean;
  className?: string;
}

function parse24Hour(value: string): {
  hour12: number;
  minute: number;
  period: Period;
} {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(value.trim());
  const hour24 = match ? Number(match[1]) : 7;
  const minute = match ? Number(match[2]) : 30;
  const period: Period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { hour12, minute, period };
}

function format24Hour(hour12: number, minute: number, period: Period): string {
  const clampedHour = Math.min(12, Math.max(1, hour12));
  const clampedMinute = Math.min(59, Math.max(0, minute));
  let hour24 = clampedHour % 12;
  if (period === "PM") {
    hour24 += 12;
  }
  return `${String(hour24).padStart(2, "0")}:${String(clampedMinute).padStart(2, "0")}`;
}

export function TimePicker({
  value,
  onChange,
  invalid = false,
  className,
}: TimePickerProps) {
  const { hour12, minute, period } = parse24Hour(value);
  const [hourDraft, setHourDraft] = useState<string | null>(null);
  const [minuteDraft, setMinuteDraft] = useState<string | null>(null);
  const hourDraftRef = useRef<string | null>(null);
  const minuteDraftRef = useRef<string | null>(null);
  const minuteInputRef = useRef<HTMLInputElement>(null);

  const displayedHour = hourDraft ?? String(hour12).padStart(2, "0");
  const displayedMinute = minuteDraft ?? String(minute).padStart(2, "0");

  function updateHourDraft(next: string | null) {
    hourDraftRef.current = next;
    setHourDraft(next);
  }

  function updateMinuteDraft(next: string | null) {
    minuteDraftRef.current = next;
    setMinuteDraft(next);
  }

  function focusMinuteInput() {
    requestAnimationFrame(() => {
      minuteInputRef.current?.focus();
      minuteInputRef.current?.select();
    });
  }

  function handleHourChange(event: React.ChangeEvent<HTMLInputElement>) {
    const digits = event.target.value.replace(/\D/g, "").slice(0, 2);

    if (digits === "") {
      updateHourDraft("");
      return;
    }

    const numeric = Number(digits);

    if (digits === "00") {
      onChange(format24Hour(12, minute, "AM"));
      updateHourDraft(null);
      focusMinuteInput();
      return;
    }

    if (numeric >= 13 && numeric <= 23) {
      onChange(format24Hour(numeric - 12, minute, "PM"));
      updateHourDraft(null);
      focusMinuteInput();
      return;
    }

    if (numeric >= 1 && numeric <= 12) {
      onChange(format24Hour(numeric, minute, period));
      if (digits.length === 2) {
        updateHourDraft(null);
        focusMinuteInput();
        return;
      }
      updateHourDraft(digits);
      return;
    }

    updateHourDraft(digits);
  }

  function handleHourBlur() {
    const current = hourDraftRef.current;
    if (current !== null && current !== "") {
      const numeric = Number(current);
      if (current === "00") {
        onChange(format24Hour(12, minute, "AM"));
      } else if (numeric >= 1 && numeric <= 12) {
        onChange(format24Hour(numeric, minute, period));
      } else if (numeric >= 13 && numeric <= 23) {
        onChange(format24Hour(numeric - 12, minute, "PM"));
      }
    }
    updateHourDraft(null);
  }

  function handleHourKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === ":" || event.key === "ArrowRight") {
      event.preventDefault();
      handleHourBlur();
      minuteInputRef.current?.focus();
      minuteInputRef.current?.select();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = hour12 === 12 ? 1 : hour12 + 1;
      onChange(format24Hour(next, minute, period));
      updateHourDraft(null);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = hour12 === 1 ? 12 : hour12 - 1;
      onChange(format24Hour(next, minute, period));
      updateHourDraft(null);
    }
  }

  function handleMinuteChange(event: React.ChangeEvent<HTMLInputElement>) {
    const digits = event.target.value.replace(/\D/g, "").slice(0, 2);

    if (digits === "") {
      updateMinuteDraft("");
      return;
    }

    const numeric = Number(digits);
    const clamped = Math.min(59, numeric);
    onChange(format24Hour(hour12, clamped, period));
    updateMinuteDraft(numeric > 59 ? "59" : digits);
  }

  function handleMinuteBlur() {
    const current = minuteDraftRef.current;
    if (current !== null && current !== "") {
      const clamped = Math.min(59, Math.max(0, Number(current)));
      onChange(format24Hour(hour12, clamped, period));
    }
    updateMinuteDraft(null);
  }

  function handleMinuteKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = minute === 59 ? 0 : minute + 1;
      onChange(format24Hour(hour12, next, period));
      updateMinuteDraft(null);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = minute === 0 ? 59 : minute - 1;
      onChange(format24Hour(hour12, next, period));
      updateMinuteDraft(null);
    }
  }

  function handlePeriodChange(nextPeriod: Period) {
    if (nextPeriod !== period) {
      onChange(format24Hour(hour12, minute, nextPeriod));
    }
  }

  return (
    <div
      role="group"
      aria-label="Research start time"
      className={cn(
        "flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        invalid && "border-destructive ring-3 ring-destructive/20",
        className,
      )}
    >
      <div className="flex items-center gap-1">
        <Clock
          className="mr-1 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="text"
          inputMode="numeric"
          aria-label="Hour"
          aria-invalid={invalid || undefined}
          value={displayedHour}
          onChange={handleHourChange}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={handleHourBlur}
          onKeyDown={handleHourKeyDown}
          maxLength={2}
          className="w-7 rounded bg-transparent py-0.5 text-center font-mono text-[14px] font-medium tabular-nums text-foreground outline-none focus:bg-secondary"
        />
        <span
          aria-hidden="true"
          className="font-mono text-[14px] font-medium text-muted-foreground select-none"
        >
          :
        </span>
        <input
          ref={minuteInputRef}
          type="text"
          inputMode="numeric"
          aria-label="Minute"
          aria-invalid={invalid || undefined}
          value={displayedMinute}
          onChange={handleMinuteChange}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={handleMinuteBlur}
          onKeyDown={handleMinuteKeyDown}
          maxLength={2}
          className="w-7 rounded bg-transparent py-0.5 text-center font-mono text-[14px] font-medium tabular-nums text-foreground outline-none focus:bg-secondary"
        />
      </div>

      <div
        role="radiogroup"
        aria-label="AM or PM"
        className="inline-flex shrink-0 items-center rounded-md bg-secondary p-0.5"
      >
        {(["AM", "PM"] as const).map((item) => {
          const active = period === item;
          return (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handlePeriodChange(item)}
              className={cn(
                "flex h-7 items-center justify-center rounded-[5px] px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border border-border/80 bg-card text-foreground shadow-2xs"
                  : "border border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {item}
            </button>
          );
        })}
      </div>
    </div>
  );
}
