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

export interface TopicExamplePreset {
  id: string;
  label: string;
  cardTitle: string;
  cardSubtitle: string;
  prompt: string;
  coverTheme: "forest" | "slate" | "espresso" | "plum";
}

export const TOPIC_EXAMPLES: readonly TopicExamplePreset[] = [
  {
    id: "world-news",
    label: "World news & global politics",
    cardTitle: "World News",
    cardSubtitle: "Global headlines & policy",
    prompt:
      "Major international headlines, diplomatic developments, and policy shifts across Europe, Asia, and the Americas. Focus on what actually changed rather than pundit commentary.",
    coverTheme: "plum",
  },
  {
    id: "markets-finance",
    label: "Markets & personal finance",
    cardTitle: "Markets & Finance",
    cardSubtitle: "Rates, stocks & money",
    prompt:
      "Key stock market moves, central bank interest rate decisions, inflation data, and practical personal finance news affecting savings, taxes, and investing.",
    coverTheme: "slate",
  },
  {
    id: "health-longevity",
    label: "Health, fitness & longevity",
    cardTitle: "Health & Longevity",
    cardSubtitle: "Nutrition, sleep & science",
    prompt:
      "New peer-reviewed findings in nutrition, sleep, exercise science, and preventive health. Focus on practical takeaways and skip unproven trends.",
    coverTheme: "espresso",
  },
  {
    id: "ai-tech",
    label: "AI & technology updates",
    cardTitle: "AI & Technology",
    cardSubtitle: "Models, chips & software",
    prompt:
      "Major AI model releases, consumer tech launches, and meaningful shifts in software, chips, and developer tools worth keeping up with.",
    coverTheme: "forest",
  },
  {
    id: "startups-business",
    label: "Startups & business news",
    cardTitle: "Startups & Business",
    cardSubtitle: "Launches, funding & earnings",
    prompt:
      "Notable company launches, funding rounds, acquisitions, and earnings highlights across technology and consumer brands.",
    coverTheme: "slate",
  },
] as const;

export const DASHBOARD_STARTER_IDS = [
  "ai-tech",
  "markets-finance",
  "health-longevity",
] as const;
