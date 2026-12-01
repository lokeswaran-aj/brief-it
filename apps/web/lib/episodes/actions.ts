"use server";

import { and, desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth-session";
import { isUuid } from "@/lib/briefings/queries";
import { db } from "@/lib/db";
import { briefings, schedules } from "@/lib/db/briefing-schema";
import {
  ACTIVE_EPISODE_STATUSES,
  DEFAULT_MAX_EPISODE_DURATION_SECONDS,
  episodes,
  generationRequests,
} from "@/lib/db/episode-schema";
import { computeEpisodeCoverageWindow } from "./coverage";

const MANUAL_REQUEST_PRIORITY = 10;

const ALLOWLISTED_PG_ERROR_CODES = new Set([
  "08000", // connection_exception
  "08003", // connection_does_not_exist
  "08006", // connection_failure
  "22001", // string_data_right_truncation
  "22P02", // invalid_text_representation
  "23502", // not_null_violation
  "23503", // foreign_key_violation
  "23505", // unique_violation
  "23514", // check_violation
  "40001", // serialization_failure
  "40P01", // deadlock_detected
  "53300", // too_many_connections
  "57014", // query_canceled
  "57P01", // admin_shutdown
]);

export type GenerateEpisodeResult =
  | { ok: true; episodeId: string; alreadyInFlight: boolean }
  | { ok: false; error: string };

function extractAllowlistedPgErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "UNKNOWN";
  }

  const record = error as { code?: unknown; cause?: { code?: unknown } };
  for (const candidate of [record.code, record.cause?.code]) {
    if (
      typeof candidate === "string" &&
      ALLOWLISTED_PG_ERROR_CODES.has(candidate)
    ) {
      return candidate;
    }
  }

  return "UNKNOWN";
}

export async function generateEpisodeAction(
  briefingId: string,
): Promise<GenerateEpisodeResult> {
  const { user } = await requireSession();

  if (!isUuid(briefingId)) {
    return { ok: false, error: "Briefing not found." };
  }

  let outcome: GenerateEpisodeResult;

  try {
    outcome = await db.transaction(async (tx): Promise<GenerateEpisodeResult> => {
      // Lock the parent briefing row to serialize concurrent manual clicks.
      const [briefing] = await tx
        .select()
        .from(briefings)
        .where(and(eq(briefings.id, briefingId), eq(briefings.userId, user.id)))
        .limit(1)
        .for("update");

      if (!briefing) {
        return { ok: false, error: "Briefing not found." };
      }

      const [activeEpisode] = await tx
        .select({ id: episodes.id })
        .from(episodes)
        .where(
          and(
            eq(episodes.briefingId, briefing.id),
            inArray(episodes.status, [...ACTIVE_EPISODE_STATUSES]),
          ),
        )
        .orderBy(desc(episodes.createdAt))
        .limit(1);

      if (activeEpisode) {
        return {
          ok: true,
          episodeId: activeEpisode.id,
          alreadyInFlight: true,
        };
      }

      const [scheduleRows, previousReadyRows] = await Promise.all([
        tx
          .select({ frequency: schedules.frequency })
          .from(schedules)
          .where(eq(schedules.briefingId, briefing.id))
          .limit(1),
        tx
          .select({ coverageEndAt: episodes.coverageEndAt })
          .from(episodes)
          .where(
            and(
              eq(episodes.briefingId, briefing.id),
              eq(episodes.status, "ready"),
            ),
          )
          .orderBy(desc(episodes.coverageEndAt))
          .limit(1),
      ]);

      const now = new Date();
      const coverageWindow = computeEpisodeCoverageWindow({
        scheduleFrequency: scheduleRows[0]?.frequency ?? null,
        previousCoverageEndAt: previousReadyRows[0]?.coverageEndAt ?? null,
        now,
      });

      if (!coverageWindow.ok) {
        return {
          ok: false,
          error:
            "A recent episode already covers up to this moment. Please try again shortly.",
        };
      }

      const { coverageStartAt, coverageEndAt } = coverageWindow;

      const [createdEpisode] = await tx
        .insert(episodes)
        .values({
          briefingId: briefing.id,
          userId: user.id,
          triggerType: "manual",
          scheduledFor: null,
          briefingTitleSnapshot: briefing.title,
          promptSnapshot: briefing.prompt,
          language: briefing.language,
          maxDurationSeconds: DEFAULT_MAX_EPISODE_DURATION_SECONDS,
          coverageStartAt,
          coverageEndAt,
          status: "queued",
          deliveryStatus: "not_applicable",
        })
        .returning({ id: episodes.id });

      await tx.insert(generationRequests).values({
        episodeId: createdEpisode.id,
        stage: "research",
        idempotencyKey: `episode:${createdEpisode.id}:stage:research:attempt:1`,
        status: "pending",
        priority: MANUAL_REQUEST_PRIORITY,
        availableAt: now,
        maxAttempts: 3,
      });

      return {
        ok: true,
        episodeId: createdEpisode.id,
        alreadyInFlight: false,
      };
    });
  } catch (error) {
    const dbErrorCode = extractAllowlistedPgErrorCode(error);

    if (dbErrorCode === "23505") {
      const [activeEpisode] = await db
        .select({ id: episodes.id })
        .from(episodes)
        .where(
          and(
            eq(episodes.briefingId, briefingId),
            eq(episodes.userId, user.id),
            inArray(episodes.status, [...ACTIVE_EPISODE_STATUSES]),
          ),
        )
        .orderBy(desc(episodes.createdAt))
        .limit(1);

      if (activeEpisode) {
        return {
          ok: true,
          episodeId: activeEpisode.id,
          alreadyInFlight: true,
        };
      }
    }

    console.error("generate_episode_failed", {
      operation: "generate_episode",
      dbErrorCode,
    });
    return {
      ok: false,
      error: "Could not start episode generation. Please try again.",
    };
  }

  if (!outcome.ok) {
    return outcome;
  }

  revalidatePath("/dashboard");
  revalidatePath(`/briefings/${briefingId}`);
  revalidatePath(`/episodes/${outcome.episodeId}`);

  return outcome;
}
