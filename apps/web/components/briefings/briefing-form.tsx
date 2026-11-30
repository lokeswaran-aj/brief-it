"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { TimePicker } from "@/components/briefings/time-picker";
import { TimezonePicker } from "@/components/briefings/timezone-picker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  createBriefingAction,
  updateBriefingAction,
  type FieldErrors,
} from "@/lib/briefings/actions";
import {
  TOPIC_EXAMPLES,
  type TopicExamplePreset,
} from "@/lib/briefings/validation";
import type { ScheduleFrequency, ScheduleStatus } from "@/lib/db/briefing-schema";
import {
  DAY_OF_MONTH_OPTIONS,
  formatScheduleCadence,
  formatTime12Hour,
  formatTimeOfDayForInput,
  normalizeTimezone,
  SCHEDULE_MODE_LABELS,
  SCHEDULE_MODES,
  SUPPORTED_LANGUAGES,
  WEEKDAY_OPTIONS,
  type ScheduleMode,
  type SupportedLanguageCode,
} from "@/lib/schedules";
import { cn } from "@/lib/utils";

const subscribeNoop = () => () => {};

function useBrowserTimezone(): string {
  return useSyncExternalStore(
    subscribeNoop,
    () => {
      try {
        const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return resolved ? normalizeTimezone(resolved) : "UTC";
      } catch {
        return "UTC";
      }
    },
    () => "UTC",
  );
}

function useBrowserTodayIsoWeekday(): number {
  return useSyncExternalStore(
    subscribeNoop,
    () => {
      const day = new Date().getDay();
      return day === 0 ? 7 : day;
    },
    () => 1,
  );
}

function useBrowserTodayDayOfMonth(): number {
  return useSyncExternalStore(
    subscribeNoop,
    () => new Date().getDate(),
    () => 1,
  );
}

export interface EditableBriefingData {
  id: string;
  title: string;
  prompt: string;
  language: string;
  schedule: {
    frequency: ScheduleFrequency;
    daysOfWeek: number[];
    dayOfMonth: number | null;
    timeOfDay: string;
    timezone: string;
    status: ScheduleStatus;
  } | null;
}

type BriefingFormProps =
  | {
      mode: "create";
      initialPreset?: TopicExamplePreset | null;
      briefing?: undefined;
    }
  | {
      mode: "edit";
      briefing: EditableBriefingData;
      initialPreset?: undefined;
    };

export function BriefingForm({
  mode,
  briefing,
  initialPreset,
}: BriefingFormProps) {
  const router = useRouter();
  const browserTimezone = useBrowserTimezone();
  const browserTodayIsoWeekday = useBrowserTodayIsoWeekday();
  const browserTodayDayOfMonth = useBrowserTodayDayOfMonth();

  const [title, setTitle] = useState(mode === "edit" ? briefing.title : "");
  const [prompt, setPrompt] = useState(
    mode === "edit" ? briefing.prompt : (initialPreset?.prompt ?? ""),
  );
  const [language] = useState<SupportedLanguageCode>(
    mode === "edit" && briefing.language === "en" ? "en" : "en",
  );
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>(() => {
    if (mode === "edit") {
      return briefing.schedule ? briefing.schedule.frequency : "manual";
    }
    return "daily";
  });

  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>(() => {
    if (
      mode === "edit" &&
      briefing.schedule?.frequency === "selected_weekdays" &&
      briefing.schedule.daysOfWeek.length > 0
    ) {
      return briefing.schedule.daysOfWeek;
    }
    return [1, 2, 3, 4, 5];
  });

  const [weeklyDayOverride, setWeeklyDayOverride] = useState<number | null>(
    () => {
      if (
        mode === "edit" &&
        briefing.schedule?.frequency === "weekly" &&
        briefing.schedule.daysOfWeek[0]
      ) {
        return briefing.schedule.daysOfWeek[0];
      }
      return null;
    },
  );

  const [biweeklyDayOverride, setBiweeklyDayOverride] = useState<number | null>(
    () => {
      if (
        mode === "edit" &&
        briefing.schedule?.frequency === "biweekly" &&
        briefing.schedule.daysOfWeek[0]
      ) {
        return briefing.schedule.daysOfWeek[0];
      }
      return null;
    },
  );

  const [dayOfMonthOverride, setDayOfMonthOverride] = useState<number | null>(
    () => {
      if (
        mode === "edit" &&
        briefing.schedule?.frequency === "monthly" &&
        briefing.schedule.dayOfMonth
      ) {
        return briefing.schedule.dayOfMonth;
      }
      return null;
    },
  );

  const [timeOfDay, setTimeOfDay] = useState<string>(() => {
    if (mode === "edit" && briefing.schedule) {
      return formatTimeOfDayForInput(briefing.schedule.timeOfDay);
    }
    return "07:30";
  });

  const [selectedTimezone, setSelectedTimezone] = useState<string | null>(
    mode === "edit" && briefing.schedule
      ? normalizeTimezone(briefing.schedule.timezone)
      : null,
  );

  const [isPaused, setIsPaused] = useState<boolean>(
    mode === "edit" ? briefing.schedule?.status === "paused" : false,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const timezone = selectedTimezone ?? browserTimezone;
  const weeklyDay = weeklyDayOverride ?? browserTodayIsoWeekday;
  const biweeklyDay = biweeklyDayOverride ?? browserTodayIsoWeekday;
  const dayOfMonth = dayOfMonthOverride ?? browserTodayDayOfMonth;

  const formattedTime = formatTime12Hour(timeOfDay);
  const selectedDayOfMonthLabel =
    DAY_OF_MONTH_OPTIONS.find((item) => item.value === dayOfMonth)?.label ??
    `${dayOfMonth}`;
  const selectedLanguageLabel =
    SUPPORTED_LANGUAGES.find((item) => item.code === language)?.label ??
    "English";

  const activeDaysForMode =
    scheduleMode === "selected_weekdays"
      ? selectedWeekdays
      : scheduleMode === "weekly"
        ? [weeklyDay]
        : scheduleMode === "biweekly"
          ? [biweeklyDay]
          : [];

  const scheduleCadenceSummary =
    scheduleMode === "manual"
      ? "Manual only"
      : formatScheduleCadence({
          frequency: scheduleMode,
          daysOfWeek: activeDaysForMode,
          dayOfMonth: scheduleMode === "monthly" ? dayOfMonth : null,
          timeOfDay,
          timezone,
        });

  function handleScheduleModeChange(nextMode: ScheduleMode) {
    setScheduleMode(nextMode);
    setFieldErrors((prev) => ({
      ...prev,
      daysOfWeek: "",
      dayOfMonth: "",
    }));
  }

  function handleWeekdayClick(isoDay: number) {
    if (scheduleMode === "weekly") {
      setWeeklyDayOverride(isoDay);
      setFieldErrors((prev) => ({ ...prev, daysOfWeek: "" }));
      return;
    }

    if (scheduleMode === "biweekly") {
      setBiweeklyDayOverride(isoDay);
      setFieldErrors((prev) => ({ ...prev, daysOfWeek: "" }));
      return;
    }

    setSelectedWeekdays((prev) => {
      if (prev.includes(isoDay)) {
        if (prev.length === 1) {
          return prev;
        }
        return prev.filter((item) => item !== isoDay);
      }
      return [...prev, isoDay].sort((a, b) => a - b);
    });
    setFieldErrors((prev) => ({ ...prev, daysOfWeek: "" }));
  }

  function applyTopicExample(preset: TopicExamplePreset) {
    setPrompt(preset.prompt);
    setFieldErrors((prev) => ({ ...prev, prompt: "" }));
    setErrorMessage(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);
    setFieldErrors({});

    const payload = {
      prompt,
      language,
      scheduleMode,
      daysOfWeek: activeDaysForMode,
      dayOfMonth: scheduleMode === "monthly" ? dayOfMonth : null,
      timeOfDay,
      timezone,
    };

    try {
      const result =
        mode === "create"
          ? await createBriefingAction(payload)
          : await updateBriefingAction(briefing.id, {
              ...payload,
              title,
              paused: scheduleMode === "manual" ? false : isPaused,
            });

      if (!result.ok) {
        setErrorMessage(result.error);
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setIsSubmitting(false);
        return;
      }

      router.push(`/briefings/${result.briefingId}`);
      router.refresh();
    } catch {
      setErrorMessage("Something went wrong saving your briefing. Try again.");
      setIsSubmitting(false);
    }
  }

  const cancelHref =
    mode === "edit" ? `/briefings/${briefing.id}` : "/dashboard";

  return (
    <div className="w-full max-w-[760px]">
      <header className="pb-6">
        <h1 className="font-serif text-[32px] leading-[1.15] tracking-[-0.015em] text-foreground sm:text-[36px]">
          {mode === "create" ? "New briefing" : "Edit briefing"}
        </h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">
          {mode === "create"
            ? "Set your topic and schedule. Episode generation and email delivery are coming soon."
            : "Update your topic, title, or schedule settings."}
        </p>
      </header>

      <form onSubmit={handleSubmit} noValidate>
        {errorMessage ? (
          <Alert
            variant="destructive"
            className="mb-6 border-destructive-border bg-destructive-subtle text-destructive"
          >
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        ) : null}

        {mode === "edit" ? (
          <div className="grid grid-cols-1 gap-3 border-t border-border py-6 lg:grid-cols-[200px_1fr] lg:gap-7">
            <div className="lg:pt-2">
              <Label
                htmlFor="briefing-title"
                className="text-[14px] font-medium text-foreground"
              >
                Briefing title
              </Label>
            </div>

            <div className="space-y-2">
              <Input
                id="briefing-title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (fieldErrors.title) {
                    setFieldErrors((prev) => ({ ...prev, title: "" }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.title)}
                placeholder="Morning World Briefing"
                className="h-10 rounded-lg border-border bg-card px-3.5 text-[14px] text-foreground shadow-none"
                required
              />
              {fieldErrors.title ? (
                <p role="alert" className="text-[12.5px] text-destructive">
                  {fieldErrors.title}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 border-t border-border py-6 lg:grid-cols-[200px_1fr] lg:gap-7">
          <div className="space-y-1 lg:pt-2">
            <Label
              htmlFor="briefing-prompt"
              className="text-[14px] font-medium text-foreground"
            >
              What should we cover?
            </Label>
            <p className="text-[12.5px] leading-snug text-muted-foreground">
              Topics, companies, or angles
            </p>
          </div>

          <div className="space-y-3">
            <Textarea
              id="briefing-prompt"
              rows={4}
              value={prompt}
              onChange={(event) => {
                setPrompt(event.target.value);
                if (fieldErrors.prompt) {
                  setFieldErrors((prev) => ({ ...prev, prompt: "" }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.prompt)}
              placeholder="Global headlines, stock market shifts, or any topic you want summarized clearly."
              className="min-h-[116px] resize-none rounded-lg border-border bg-card px-3.5 py-2.5 text-[14px] leading-relaxed text-foreground shadow-none"
              required
            />

            {fieldErrors.prompt ? (
              <p role="alert" className="text-[12.5px] text-destructive">
                {fieldErrors.prompt}
              </p>
            ) : null}

            {mode === "create" ? (
              <div className="space-y-2">
                <p className="text-[12px] font-medium text-muted-foreground">
                  Examples
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {TOPIC_EXAMPLES.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyTopicExample(preset)}
                      className="rounded-lg border border-border bg-secondary px-3 py-1.5 text-left text-[13px] leading-snug text-muted-foreground transition-colors hover:border-input hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-border py-6 lg:grid-cols-[200px_1fr] lg:gap-7">
          <div className="space-y-1 lg:pt-2">
            <span className="block text-[14px] font-medium text-foreground">
              Schedule
            </span>
            <p className="text-[12.5px] leading-snug text-muted-foreground">
              When research starts
            </p>
          </div>

          <div className="@container space-y-4">
            <div
              role="radiogroup"
              aria-label="Schedule frequency"
              className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-secondary p-1 @[480px]:grid-cols-6"
            >
              {SCHEDULE_MODES.map((option) => {
                const isSelected = scheduleMode === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => handleScheduleModeChange(option)}
                    className={cn(
                      "flex min-h-[36px] items-center justify-center rounded-[6px] border px-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "border-border bg-card font-medium text-foreground shadow-2xs"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {SCHEDULE_MODE_LABELS[option]}
                  </button>
                );
              })}
            </div>

            {scheduleMode === "selected_weekdays" ||
            scheduleMode === "weekly" ||
            scheduleMode === "biweekly" ? (
              <div className="space-y-2">
                <div
                  role="group"
                  aria-label={
                    scheduleMode === "selected_weekdays"
                      ? "Days of the week"
                      : "Day of the week"
                  }
                  className="flex flex-wrap items-center gap-2"
                >
                  {WEEKDAY_OPTIONS.map((day) => {
                    const active = activeDaysForMode.includes(day.iso);
                    return (
                      <button
                        key={day.iso}
                        type="button"
                        aria-label={day.long}
                        aria-pressed={active}
                        onClick={() => handleWeekdayClick(day.iso)}
                        className={cn(
                          "flex size-9 items-center justify-center rounded-full border text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:border-input hover:text-foreground",
                        )}
                      >
                        {day.short}
                      </button>
                    );
                  })}
                </div>
                {fieldErrors.daysOfWeek ? (
                  <p role="alert" className="text-[12.5px] text-destructive">
                    {fieldErrors.daysOfWeek}
                  </p>
                ) : null}
              </div>
            ) : null}

            {scheduleMode === "monthly" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <Label
                    htmlFor="briefing-day-of-month"
                    className="text-[13px] font-normal text-muted-foreground"
                  >
                    Day of month
                  </Label>
                  <Select
                    value={String(dayOfMonth)}
                    onValueChange={(value) => {
                      if (value) {
                        setDayOfMonthOverride(Number(value));
                        setFieldErrors((prev) => ({
                          ...prev,
                          dayOfMonth: "",
                        }));
                      }
                    }}
                  >
                    <SelectTrigger
                      id="briefing-day-of-month"
                      className="w-[120px] rounded-lg border-border bg-card px-3 font-mono text-[13.5px] font-medium text-foreground shadow-none data-[size=default]:h-10"
                    >
                      <SelectValue>{selectedDayOfMonthLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent
                      alignItemWithTrigger={false}
                      className="max-h-64"
                    >
                      {DAY_OF_MONTH_OPTIONS.map((item) => (
                        <SelectItem key={item.value} value={String(item.value)}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {dayOfMonth >= 29 ? (
                  <p className="text-[12.5px] text-muted-foreground">
                    Runs on the last day in shorter months.
                  </p>
                ) : null}
                {fieldErrors.dayOfMonth ? (
                  <p role="alert" className="text-[12.5px] text-destructive">
                    {fieldErrors.dayOfMonth}
                  </p>
                ) : null}
              </div>
            ) : null}

            {scheduleMode !== "manual" ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 gap-3 @[420px]:grid-cols-[196px_1fr]">
                  <TimePicker
                    value={timeOfDay}
                    onChange={(nextTime) => {
                      setTimeOfDay(nextTime);
                      if (fieldErrors.timeOfDay) {
                        setFieldErrors((prev) => ({ ...prev, timeOfDay: "" }));
                      }
                    }}
                    invalid={Boolean(fieldErrors.timeOfDay)}
                  />

                  <TimezonePicker
                    value={timezone}
                    detectedTimezone={browserTimezone}
                    onChange={(nextZone) => {
                      setSelectedTimezone(nextZone);
                      if (fieldErrors.timezone) {
                        setFieldErrors((prev) => ({ ...prev, timezone: "" }));
                      }
                    }}
                    invalid={Boolean(fieldErrors.timezone)}
                  />
                </div>

                {fieldErrors.timeOfDay || fieldErrors.timezone ? (
                  <p role="alert" className="text-[12.5px] text-destructive">
                    {fieldErrors.timeOfDay || fieldErrors.timezone}
                  </p>
                ) : null}

                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  Scheduled for{" "}
                  <span className="font-mono font-medium text-foreground">
                    {formattedTime}
                  </span>
                  . Episode generation and email delivery are coming soon.
                </p>
              </div>
            ) : (
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                No recurring schedule. On-demand episode generation is coming
                soon.
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-border py-6 lg:grid-cols-[200px_1fr] lg:gap-7">
          <div className="lg:pt-2">
            <Label
              htmlFor="briefing-language"
              className="text-[14px] font-medium text-foreground"
            >
              Language
            </Label>
          </div>

          <div className="space-y-2">
            <Select value={language} disabled>
              <SelectTrigger
                id="briefing-language"
                disabled
                className="w-full max-w-[240px] cursor-not-allowed rounded-lg border-border bg-secondary/70 px-3 text-[14px] text-muted-foreground opacity-80 shadow-none data-[size=default]:h-10"
              >
                <SelectValue>{selectedLanguageLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {SUPPORTED_LANGUAGES.map((item) => (
                  <SelectItem key={item.code} value={item.code}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[12.5px] text-muted-foreground">
              More languages coming soon.
            </p>
          </div>
        </div>

        <div
          className={cn(
            "border-t border-border pt-6",
            mode === "create"
              ? "lg:pl-[228px]"
              : "flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between",
          )}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={isSubmitting}
              className="h-10 rounded-lg bg-primary px-5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover"
            >
              {isSubmitting ? (
                <>
                  <Loader2
                    data-icon="inline-start"
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  {mode === "create" ? "Creating briefing..." : "Saving..."}
                </>
              ) : mode === "create" ? (
                "Create briefing"
              ) : (
                "Save changes"
              )}
            </Button>

            <Link
              href={cancelHref}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-10 rounded-lg border-input bg-background px-4 text-[14px] font-medium text-foreground shadow-none hover:bg-secondary",
              )}
            >
              Cancel
            </Link>
          </div>

          {mode === "edit" && scheduleMode !== "manual" ? (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card/70 px-4 py-3 sm:border-0 sm:bg-transparent sm:p-0">
              <div className="space-y-0.5 sm:text-right">
                <Label
                  htmlFor="pause-briefing-switch"
                  className="text-[14px] font-medium text-foreground sm:justify-end"
                >
                  Pause briefing
                </Label>
                <p className="text-[12.5px] text-muted-foreground">
                  {scheduleCadenceSummary}
                </p>
              </div>
              <Switch
                id="pause-briefing-switch"
                checked={isPaused}
                onCheckedChange={setIsPaused}
              />
            </div>
          ) : null}
        </div>
      </form>
    </div>
  );
}
