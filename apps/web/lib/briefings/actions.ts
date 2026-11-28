"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { generateBriefingTitle } from "@/lib/ai/generate-briefing-title";
import { requireSession } from "@/lib/auth-session";
import { db } from "@/lib/db";
import {
  briefings,
  schedules,
  type ScheduleFrequency,
  type ScheduleStatus,
} from "@/lib/db/briefing-schema";
import {
  computeNextRunAt,
  normalizeTimeOfDayForDb,
  normalizeTimezone,
  type ScheduleMode,
} from "@/lib/schedules";
import {
  countUserBriefings,
  getUserBriefingById,
  pickNextCoverTheme,
} from "./queries";
import {
  createBriefingSchema,
  updateBriefingSchema,
  type CreateBriefingInput,
  type UpdateBriefingInput,
} from "./validation";

export type FieldErrors = Record<string, string>;

export type BriefingMutationResult =
  | { ok: true; briefingId: string }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

export type ToggleScheduleResult =
  | { ok: true; status: ScheduleStatus; nextRunAt: string | null }
  | { ok: false; error: string };

function flattenZodFieldErrors(
  issues: { path: PropertyKey[]; message: string }[],
): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

function buildSchedulePayload(input: {
  scheduleMode: ScheduleMode;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  timeOfDay: string;
  timezone: string;
  paused?: boolean;
}) {
  if (input.scheduleMode === "manual") {
    return null;
  }

  const frequency: ScheduleFrequency = input.scheduleMode;
  const sortedDays = [...new Set(input.daysOfWeek)].sort((a, b) => a - b);
  const daysOfWeek =
    frequency === "selected_weekdays"
      ? sortedDays
      : frequency === "weekly" || frequency === "biweekly"
        ? sortedDays.slice(0, 1)
        : [];
  const dayOfMonth = frequency === "monthly" ? input.dayOfMonth : null;
  const timeOfDay = normalizeTimeOfDayForDb(input.timeOfDay);
  const timezone = normalizeTimezone(input.timezone);
  const status: ScheduleStatus = input.paused ? "paused" : "active";
  const nextRunAt =
    status === "active"
      ? computeNextRunAt({
          frequency,
          daysOfWeek,
          dayOfMonth,
          timeOfDay,
          timezone,
        })
      : null;

  return {
    frequency,
    daysOfWeek,
    dayOfMonth,
    timeOfDay,
    timezone,
    status,
    nextRunAt,
    pausedAt: status === "paused" ? new Date() : null,
  };
}

export async function createBriefingAction(
  rawInput: CreateBriefingInput,
): Promise<BriefingMutationResult> {
  const { user } = await requireSession();
  const parsed = createBriefingSchema.safeParse(rawInput);

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please review the highlighted fields.",
      fieldErrors: flattenZodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const [title, existingCount] = await Promise.all([
    generateBriefingTitle(data.prompt),
    countUserBriefings(user.id),
  ]);
  const coverTheme = pickNextCoverTheme(existingCount);
  const scheduleValues = buildSchedulePayload(data);

  const createdId = await db.transaction(async (tx) => {
    const [briefing] = await tx
      .insert(briefings)
      .values({
        userId: user.id,
        title,
        prompt: data.prompt,
        language: data.language,
        coverTheme,
      })
      .returning({ id: briefings.id });

    if (scheduleValues) {
      await tx.insert(schedules).values({
        briefingId: briefing.id,
        ...scheduleValues,
      });
    }

    return briefing.id;
  });

  revalidatePath("/dashboard");
  revalidatePath(`/briefings/${createdId}`);
  return { ok: true, briefingId: createdId };
}

export async function updateBriefingAction(
  briefingId: string,
  rawInput: UpdateBriefingInput,
): Promise<BriefingMutationResult> {
  const { user } = await requireSession();
  const existing = await getUserBriefingById(user.id, briefingId);

  if (!existing) {
    return { ok: false, error: "Briefing not found." };
  }

  const parsed = updateBriefingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please review the highlighted fields.",
      fieldErrors: flattenZodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const shouldPause =
    data.paused !== undefined
      ? data.paused
      : existing.schedule?.status === "paused";
  const scheduleValues = buildSchedulePayload({
    ...data,
    paused: shouldPause,
  });

  await db.transaction(async (tx) => {
    await tx
      .update(briefings)
      .set({
        title: data.title,
        prompt: data.prompt,
        language: data.language,
      })
      .where(and(eq(briefings.id, existing.id), eq(briefings.userId, user.id)));

    if (!scheduleValues) {
      if (existing.schedule) {
        await tx
          .delete(schedules)
          .where(eq(schedules.briefingId, existing.id));
      }
      return;
    }

    if (existing.schedule) {
      await tx
        .update(schedules)
        .set({
          frequency: scheduleValues.frequency,
          daysOfWeek: scheduleValues.daysOfWeek,
          dayOfMonth: scheduleValues.dayOfMonth,
          timeOfDay: scheduleValues.timeOfDay,
          timezone: scheduleValues.timezone,
          status: scheduleValues.status,
          nextRunAt: scheduleValues.nextRunAt,
          pausedAt:
            scheduleValues.status === "paused"
              ? (existing.schedule.pausedAt ?? new Date())
              : null,
        })
        .where(eq(schedules.id, existing.schedule.id));
    } else {
      await tx.insert(schedules).values({
        briefingId: existing.id,
        ...scheduleValues,
      });
    }
  });

  revalidatePath("/dashboard");
  revalidatePath(`/briefings/${existing.id}`);
  revalidatePath(`/briefings/${existing.id}/edit`);
  return { ok: true, briefingId: existing.id };
}

export async function toggleBriefingScheduleAction(
  briefingId: string,
  nextStatus: ScheduleStatus,
): Promise<ToggleScheduleResult> {
  const { user } = await requireSession();
  const existing = await getUserBriefingById(user.id, briefingId);

  if (!existing) {
    return { ok: false, error: "Briefing not found." };
  }

  if (!existing.schedule) {
    return {
      ok: false,
      error: "This briefing is manual only and has no recurring schedule.",
    };
  }

  const nextRunAt =
    nextStatus === "active"
      ? computeNextRunAt({
          frequency: existing.schedule.frequency,
          daysOfWeek: existing.schedule.daysOfWeek,
          dayOfMonth: existing.schedule.dayOfMonth,
          timeOfDay: existing.schedule.timeOfDay,
          timezone: existing.schedule.timezone,
        })
      : null;

  await db
    .update(schedules)
    .set({
      status: nextStatus,
      nextRunAt,
      pausedAt: nextStatus === "paused" ? new Date() : null,
    })
    .where(eq(schedules.id, existing.schedule.id));

  revalidatePath("/dashboard");
  revalidatePath(`/briefings/${existing.id}`);
  revalidatePath(`/briefings/${existing.id}/edit`);

  return {
    ok: true,
    status: nextStatus,
    nextRunAt: nextRunAt ? nextRunAt.toISOString() : null,
  };
}
