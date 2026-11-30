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
  resolveUpcomingRunAt,
  type ScheduleConfig,
  type ScheduleLike,
  type ScheduleMode,
} from "@/lib/schedules";
import {
  countUserBriefings,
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

function hasSameScheduleTiming(
  existing: ScheduleConfig,
  next: ScheduleConfig,
): boolean {
  if (
    existing.frequency !== next.frequency ||
    existing.dayOfMonth !== next.dayOfMonth ||
    normalizeTimeOfDayForDb(existing.timeOfDay) !==
      normalizeTimeOfDayForDb(next.timeOfDay) ||
    normalizeTimezone(existing.timezone) !== normalizeTimezone(next.timezone)
  ) {
    return false;
  }

  const existingDays = [...new Set(existing.daysOfWeek)].sort((a, b) => a - b);
  const nextDays = [...new Set(next.daysOfWeek)].sort((a, b) => a - b);
  if (existingDays.length !== nextDays.length) {
    return false;
  }

  return existingDays.every((day, index) => day === nextDays[index]);
}

function buildSchedulePayload(
  input: {
    scheduleMode: ScheduleMode;
    daysOfWeek: number[];
    dayOfMonth: number | null;
    timeOfDay: string;
    timezone: string;
    paused?: boolean;
  },
  existingSchedule?: ScheduleLike | null,
  now: Date = new Date(),
) {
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

  const timing: ScheduleConfig = {
    frequency,
    daysOfWeek,
    dayOfMonth,
    timeOfDay,
    timezone,
  };

  let nextRunAt: Date | null = null;
  if (status === "active") {
    if (
      existingSchedule &&
      existingSchedule.status === "active" &&
      hasSameScheduleTiming(existingSchedule, timing)
    ) {
      nextRunAt =
        resolveUpcomingRunAt(existingSchedule, now) ??
        computeNextRunAt(timing, now);
    } else {
      nextRunAt = computeNextRunAt(timing, now);
    }
  }

  return {
    frequency,
    daysOfWeek,
    dayOfMonth,
    timeOfDay,
    timezone,
    status,
    nextRunAt,
    pausedAt: status === "paused" ? now : null,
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
  const parsed = updateBriefingSchema.safeParse(rawInput);

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please review the highlighted fields.",
      fieldErrors: flattenZodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;

  const updated = await db.transaction(async (tx) => {
    // Lock the parent briefing row to serialize schedule updates with pause/resume toggles.
    const [existingBriefing] = await tx
      .select({ id: briefings.id })
      .from(briefings)
      .where(and(eq(briefings.id, briefingId), eq(briefings.userId, user.id)))
      .limit(1)
      .for("update");

    if (!existingBriefing) {
      return null;
    }

    const [existingSchedule] = await tx
      .select()
      .from(schedules)
      .where(eq(schedules.briefingId, existingBriefing.id))
      .limit(1)
      .for("update");

    const now = new Date();
    const shouldPause =
      data.paused !== undefined
        ? data.paused
        : existingSchedule?.status === "paused";
    const scheduleValues = buildSchedulePayload(
      {
        ...data,
        paused: shouldPause,
      },
      existingSchedule ?? null,
      now,
    );

    await tx
      .update(briefings)
      .set({
        title: data.title,
        prompt: data.prompt,
        language: data.language,
      })
      .where(
        and(
          eq(briefings.id, existingBriefing.id),
          eq(briefings.userId, user.id),
        ),
      );

    if (!scheduleValues) {
      if (existingSchedule) {
        await tx
          .delete(schedules)
          .where(eq(schedules.id, existingSchedule.id));
      }
      return existingBriefing.id;
    }

    if (existingSchedule) {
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
              ? (existingSchedule.pausedAt ?? now)
              : null,
        })
        .where(eq(schedules.id, existingSchedule.id));
    } else {
      await tx.insert(schedules).values({
        briefingId: existingBriefing.id,
        ...scheduleValues,
      });
    }

    return existingBriefing.id;
  });

  if (!updated) {
    return { ok: false, error: "Briefing not found." };
  }

  revalidatePath("/dashboard");
  revalidatePath(`/briefings/${updated}`);
  revalidatePath(`/briefings/${updated}/edit`);
  return { ok: true, briefingId: updated };
}

export async function toggleBriefingScheduleAction(
  briefingId: string,
  nextStatus: ScheduleStatus,
): Promise<ToggleScheduleResult> {
  const { user } = await requireSession();

  const outcome = await db.transaction(async (tx): Promise<ToggleScheduleResult> => {
    // Lock the parent briefing row so concurrent edits commit before we compute nextRunAt.
    const [existingBriefing] = await tx
      .select({ id: briefings.id })
      .from(briefings)
      .where(and(eq(briefings.id, briefingId), eq(briefings.userId, user.id)))
      .limit(1)
      .for("update");

    if (!existingBriefing) {
      return { ok: false, error: "Briefing not found." };
    }

    const [existingSchedule] = await tx
      .select()
      .from(schedules)
      .where(eq(schedules.briefingId, existingBriefing.id))
      .limit(1)
      .for("update");

    if (!existingSchedule) {
      return {
        ok: false,
        error: "This briefing is manual only and has no recurring schedule.",
      };
    }

    const now = new Date();
    const nextRunAt =
      nextStatus === "active"
        ? existingSchedule.status === "active"
          ? (resolveUpcomingRunAt(existingSchedule, now) ??
            computeNextRunAt(
              {
                frequency: existingSchedule.frequency,
                daysOfWeek: existingSchedule.daysOfWeek,
                dayOfMonth: existingSchedule.dayOfMonth,
                timeOfDay: existingSchedule.timeOfDay,
                timezone: existingSchedule.timezone,
              },
              now,
            ))
          : computeNextRunAt(
              {
                frequency: existingSchedule.frequency,
                daysOfWeek: existingSchedule.daysOfWeek,
                dayOfMonth: existingSchedule.dayOfMonth,
                timeOfDay: existingSchedule.timeOfDay,
                timezone: existingSchedule.timezone,
              },
              now,
            )
        : null;

    await tx
      .update(schedules)
      .set({
        status: nextStatus,
        nextRunAt,
        pausedAt:
          nextStatus === "paused"
            ? (existingSchedule.pausedAt ?? now)
            : null,
      })
      .where(eq(schedules.id, existingSchedule.id));

    return {
      ok: true,
      status: nextStatus,
      nextRunAt: nextRunAt ? nextRunAt.toISOString() : null,
    };
  });

  if (!outcome.ok) {
    return outcome;
  }

  revalidatePath("/dashboard");
  revalidatePath(`/briefings/${briefingId}`);
  revalidatePath(`/briefings/${briefingId}/edit`);

  return outcome;
}
