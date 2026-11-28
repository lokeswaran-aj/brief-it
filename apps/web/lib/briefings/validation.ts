import { z } from "zod";
import {
  isValidIanaTimezone,
  SCHEDULE_MODES,
  SUPPORTED_LANGUAGES,
  type ScheduleMode,
} from "@/lib/schedules";

const supportedLanguageCodes = SUPPORTED_LANGUAGES.map((item) => item.code) as [
  (typeof SUPPORTED_LANGUAGES)[number]["code"],
  ...(typeof SUPPORTED_LANGUAGES)[number]["code"][],
];

const time24HourRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const baseBriefingSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(8, "Describe your topic in at least a few words.")
    .max(2000, "Topic description must be under 2,000 characters."),
  language: z.enum(supportedLanguageCodes, {
    error: "Select a supported language.",
  }),
  scheduleMode: z.enum(SCHEDULE_MODES),
  daysOfWeek: z.array(z.number().int().min(1).max(7)).default([]),
  dayOfMonth: z.number().int().min(1).max(31).nullable().default(null),
  timeOfDay: z.string().trim().default("07:30"),
  timezone: z.string().trim().default("UTC"),
});

function validateScheduleFields(
  data: {
    scheduleMode: ScheduleMode;
    daysOfWeek: number[];
    dayOfMonth: number | null;
    timeOfDay: string;
    timezone: string;
  },
  ctx: z.RefinementCtx,
) {
  if (data.scheduleMode === "manual") {
    return;
  }

  if (!time24HourRegex.test(data.timeOfDay)) {
    ctx.addIssue({
      code: "custom",
      path: ["timeOfDay"],
      message: "Choose a valid start time.",
    });
  }

  if (!isValidIanaTimezone(data.timezone)) {
    ctx.addIssue({
      code: "custom",
      path: ["timezone"],
      message: "Choose a valid timezone.",
    });
  }

  const uniqueDays = [...new Set(data.daysOfWeek)];

  if (data.scheduleMode === "selected_weekdays" && uniqueDays.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["daysOfWeek"],
      message: "Pick at least one day of the week.",
    });
  }

  if (
    (data.scheduleMode === "weekly" || data.scheduleMode === "biweekly") &&
    uniqueDays.length !== 1
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["daysOfWeek"],
      message: "Pick one day of the week.",
    });
  }

  if (
    data.scheduleMode === "monthly" &&
    (data.dayOfMonth === null || data.dayOfMonth < 1 || data.dayOfMonth > 31)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["dayOfMonth"],
      message: "Pick a day of the month between 1 and 31.",
    });
  }
}

export const createBriefingSchema = baseBriefingSchema.superRefine(
  validateScheduleFields,
);

export const updateBriefingSchema = baseBriefingSchema
  .extend({
    title: z
      .string()
      .trim()
      .min(2, "Title must be at least 2 characters.")
      .max(80, "Title must be under 80 characters."),
    paused: z.boolean().optional(),
  })
  .superRefine(validateScheduleFields);

export type CreateBriefingInput = z.infer<typeof createBriefingSchema>;
export type UpdateBriefingInput = z.infer<typeof updateBriefingSchema>;

export interface StarterBriefingPreset {
  id: string;
  chipLabel: string;
  title: string;
  prompt: string;
  scheduleMode: ScheduleMode;
  daysOfWeek: number[];
  timeOfDay: string;
  coverTheme: "forest" | "slate" | "espresso";
  scheduleLabel: string;
}

export const STARTER_BRIEFINGS: readonly StarterBriefingPreset[] = [
  {
    id: "ai-models",
    chipLabel: "AI models",
    title: "AI & Models",
    prompt:
      "Major foundation model releases, inference pricing shifts, developer tooling updates, and practical open-weights benchmarks. Skip unverified rumor threads.",
    scheduleMode: "daily",
    daysOfWeek: [],
    timeOfDay: "07:30",
    coverTheme: "forest",
    scheduleLabel: "Daily · 7:30 AM",
  },
  {
    id: "startup-funding",
    chipLabel: "Startup funding",
    title: "Startup Funding",
    prompt:
      "Seed through Series C funding rounds in developer tools, AI infrastructure, and enterprise SaaS, including lead investors and valuation context. Skip crypto.",
    scheduleMode: "selected_weekdays",
    daysOfWeek: [1, 2, 3, 4, 5],
    timeOfDay: "08:00",
    coverTheme: "slate",
    scheduleLabel: "Weekdays · 8:00 AM",
  },
  {
    id: "product-hunt",
    chipLabel: "Product Hunt",
    title: "Product Hunt",
    prompt:
      "Standout Product Hunt launches for indie founders, developer productivity, and design tools, focusing on what makes each product genuinely useful.",
    scheduleMode: "weekly",
    daysOfWeek: [7],
    timeOfDay: "09:00",
    coverTheme: "espresso",
    scheduleLabel: "Sundays · 9:00 AM",
  },
] as const;
