import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  BRIEFING_COVER_THEMES,
  briefings,
  schedules,
  type BriefingCoverTheme,
  type BriefingRecord,
  type ScheduleRecord,
} from "@/lib/db/briefing-schema";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface BriefingWithSchedule extends BriefingRecord {
  schedule: ScheduleRecord | null;
}

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function pickNextCoverTheme(existingCount: number): BriefingCoverTheme {
  return BRIEFING_COVER_THEMES[existingCount % BRIEFING_COVER_THEMES.length];
}

export async function getUserBriefings(
  userId: string,
): Promise<BriefingWithSchedule[]> {
  const rows = await db
    .select({
      briefing: briefings,
      schedule: schedules,
    })
    .from(briefings)
    .leftJoin(schedules, eq(schedules.briefingId, briefings.id))
    .where(eq(briefings.userId, userId))
    .orderBy(desc(briefings.createdAt));

  return rows.map((row) => ({
    ...row.briefing,
    schedule: row.schedule,
  }));
}

export async function getUserBriefingById(
  userId: string,
  briefingId: string,
): Promise<BriefingWithSchedule | null> {
  if (!isUuid(briefingId)) {
    return null;
  }

  const rows = await db
    .select({
      briefing: briefings,
      schedule: schedules,
    })
    .from(briefings)
    .leftJoin(schedules, eq(schedules.briefingId, briefings.id))
    .where(and(eq(briefings.id, briefingId), eq(briefings.userId, userId)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row.briefing,
    schedule: row.schedule,
  };
}

export async function countUserBriefings(userId: string): Promise<number> {
  const [result] = await db
    .select({ total: count() })
    .from(briefings)
    .where(eq(briefings.userId, userId));
  return result?.total ?? 0;
}
