import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { isUuid } from "@/lib/briefings/queries";
import { db } from "@/lib/db";
import {
  briefings,
  schedules,
  type BriefingCoverTheme,
} from "@/lib/db/briefing-schema";
import {
  ACTIVE_EPISODE_STATUSES,
  episodeSources,
  episodes,
  generationRequests,
  type EpisodeRecord,
  type EpisodeSourceRecord,
  type GenerationRequestStatus,
} from "@/lib/db/episode-schema";
import type { EpisodeStatusSnapshot } from "./format";

export interface EpisodeListItem {
  id: string;
  briefingId: string;
  briefingTitle: string;
  briefingCoverTheme: BriefingCoverTheme;
  briefingTimezone: string | null;
  triggerType: EpisodeRecord["triggerType"];
  status: EpisodeRecord["status"];
  headline: string | null;
  summary: string | null;
  audioDurationSeconds: number | null;
  coverageStartAt: Date;
  coverageEndAt: Date;
  createdAt: Date;
  readyAt: Date | null;
  sourceCount: number;
}

export interface UserEpisodeDetail {
  episode: EpisodeRecord;
  briefing: {
    id: string;
    title: string;
    coverTheme: BriefingCoverTheme;
    timezone: string | null;
  };
  sources: EpisodeSourceRecord[];
  latestRequestStatus: GenerationRequestStatus | null;
}

export async function getUserEpisodeDetail(
  userId: string,
  episodeId: string,
): Promise<UserEpisodeDetail | null> {
  if (!isUuid(episodeId)) {
    return null;
  }

  const rows = await db
    .select({
      episode: episodes,
      briefingId: briefings.id,
      briefingTitle: briefings.title,
      briefingCoverTheme: briefings.coverTheme,
      briefingTimezone: schedules.timezone,
    })
    .from(episodes)
    .innerJoin(briefings, eq(briefings.id, episodes.briefingId))
    .leftJoin(schedules, eq(schedules.briefingId, briefings.id))
    .where(and(eq(episodes.id, episodeId), eq(episodes.userId, userId)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const [sources, latestRequests] = await Promise.all([
    db
      .select()
      .from(episodeSources)
      .where(eq(episodeSources.episodeId, row.episode.id))
      .orderBy(asc(episodeSources.position)),
    db
      .select({ status: generationRequests.status })
      .from(generationRequests)
      .where(eq(generationRequests.episodeId, row.episode.id))
      .orderBy(desc(generationRequests.createdAt))
      .limit(1),
  ]);

  return {
    episode: row.episode,
    briefing: {
      id: row.briefingId,
      title: row.briefingTitle,
      coverTheme: row.briefingCoverTheme,
      timezone: row.briefingTimezone ?? null,
    },
    sources,
    latestRequestStatus: latestRequests[0]?.status ?? null,
  };
}

export function serializeEpisodeDetail(
  detail: UserEpisodeDetail,
): EpisodeStatusSnapshot {
  const { episode, briefing, sources, latestRequestStatus } = detail;

  return {
    id: episode.id,
    briefingId: episode.briefingId,
    briefingTitle: briefing.title,
    briefingCoverTheme: briefing.coverTheme,
    briefingTimezone: briefing.timezone,
    triggerType: episode.triggerType,
    scheduledFor: episode.scheduledFor
      ? episode.scheduledFor.toISOString()
      : null,
    promptSnapshot: episode.promptSnapshot,
    language: episode.language,
    maxDurationSeconds: episode.maxDurationSeconds,
    coverageStartAt: episode.coverageStartAt.toISOString(),
    coverageEndAt: episode.coverageEndAt.toISOString(),
    status: episode.status,
    failedStage: episode.failedStage ?? null,
    errorMessage: episode.errorMessage ?? null,
    headline: episode.headline ?? null,
    summary: episode.summary ?? null,
    transcriptText: episode.transcriptText ?? null,
    hasAudio: Boolean(episode.audioObjectKey),
    audioDurationSeconds: episode.audioDurationSeconds ?? null,
    startedAt: episode.startedAt ? episode.startedAt.toISOString() : null,
    researchCompletedAt: episode.researchCompletedAt
      ? episode.researchCompletedAt.toISOString()
      : null,
    scriptCompletedAt: episode.scriptCompletedAt
      ? episode.scriptCompletedAt.toISOString()
      : null,
    audioCompletedAt: episode.audioCompletedAt
      ? episode.audioCompletedAt.toISOString()
      : null,
    readyAt: episode.readyAt ? episode.readyAt.toISOString() : null,
    failedAt: episode.failedAt ? episode.failedAt.toISOString() : null,
    createdAt: episode.createdAt.toISOString(),
    updatedAt: episode.updatedAt.toISOString(),
    latestRequestStatus,
    sources: sources.map((source) => ({
      id: source.id,
      position: source.position,
      title: source.title,
      url: source.url,
      domain: source.domain ?? null,
      publisher: source.publisher ?? null,
      author: source.author ?? null,
      publishedAt: source.publishedAt ? source.publishedAt.toISOString() : null,
      eventDate: source.eventDate ?? null,
      excerpt: source.excerpt ?? null,
      citedInScript: source.citedInScript,
    })),
  };
}

async function getSourceCountsByEpisodeIds(
  episodeIds: string[],
): Promise<Map<string, number>> {
  if (episodeIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      episodeId: episodeSources.episodeId,
      total: count(),
    })
    .from(episodeSources)
    .where(
      and(
        inArray(episodeSources.episodeId, episodeIds),
        eq(episodeSources.citedInScript, true),
      ),
    )
    .groupBy(episodeSources.episodeId);

  return new Map(rows.map((row) => [row.episodeId, row.total]));
}

export async function getBriefingEpisodes(
  userId: string,
  briefingId: string,
  options?: { limit?: number; excludeEpisodeId?: string },
): Promise<EpisodeListItem[]> {
  if (!isUuid(briefingId)) {
    return [];
  }

  const conditions = [
    eq(episodes.userId, userId),
    eq(episodes.briefingId, briefingId),
  ];
  if (options?.excludeEpisodeId && isUuid(options.excludeEpisodeId)) {
    conditions.push(ne(episodes.id, options.excludeEpisodeId));
  }

  const rows = await db
    .select({
      id: episodes.id,
      briefingId: episodes.briefingId,
      briefingTitle: briefings.title,
      briefingCoverTheme: briefings.coverTheme,
      briefingTimezone: schedules.timezone,
      triggerType: episodes.triggerType,
      status: episodes.status,
      headline: episodes.headline,
      summary: episodes.summary,
      audioDurationSeconds: episodes.audioDurationSeconds,
      coverageStartAt: episodes.coverageStartAt,
      coverageEndAt: episodes.coverageEndAt,
      createdAt: episodes.createdAt,
      readyAt: episodes.readyAt,
    })
    .from(episodes)
    .innerJoin(briefings, eq(briefings.id, episodes.briefingId))
    .leftJoin(schedules, eq(schedules.briefingId, briefings.id))
    .where(and(...conditions))
    .orderBy(desc(episodes.createdAt), desc(episodes.id))
    .limit(options?.limit ?? 25);

  const sourceCounts = await getSourceCountsByEpisodeIds(
    rows.map((row) => row.id),
  );

  return rows.map((row) => ({
    ...row,
    briefingTimezone: row.briefingTimezone ?? null,
    sourceCount: sourceCounts.get(row.id) ?? 0,
  }));
}

export async function getUserRecentEpisodes(
  userId: string,
  limit = 12,
): Promise<EpisodeListItem[]> {
  const rows = await db
    .select({
      id: episodes.id,
      briefingId: episodes.briefingId,
      briefingTitle: briefings.title,
      briefingCoverTheme: briefings.coverTheme,
      briefingTimezone: schedules.timezone,
      triggerType: episodes.triggerType,
      status: episodes.status,
      headline: episodes.headline,
      summary: episodes.summary,
      audioDurationSeconds: episodes.audioDurationSeconds,
      coverageStartAt: episodes.coverageStartAt,
      coverageEndAt: episodes.coverageEndAt,
      createdAt: episodes.createdAt,
      readyAt: episodes.readyAt,
    })
    .from(episodes)
    .innerJoin(briefings, eq(briefings.id, episodes.briefingId))
    .leftJoin(schedules, eq(schedules.briefingId, briefings.id))
    .where(eq(episodes.userId, userId))
    .orderBy(desc(episodes.createdAt), desc(episodes.id))
    .limit(limit);

  const sourceCounts = await getSourceCountsByEpisodeIds(
    rows.map((row) => row.id),
  );

  return rows.map((row) => ({
    ...row,
    briefingTimezone: row.briefingTimezone ?? null,
    sourceCount: sourceCounts.get(row.id) ?? 0,
  }));
}

export async function getUserActiveEpisodesByBriefing(
  userId: string,
): Promise<Map<string, string>> {
  const rows = await db
    .select({
      briefingId: episodes.briefingId,
      episodeId: episodes.id,
    })
    .from(episodes)
    .where(
      and(
        eq(episodes.userId, userId),
        inArray(episodes.status, [...ACTIVE_EPISODE_STATUSES]),
      ),
    )
    .orderBy(desc(episodes.createdAt));

  const map = new Map<string, string>();
  for (const row of rows) {
    if (!map.has(row.briefingId)) {
      map.set(row.briefingId, row.episodeId);
    }
  }
  return map;
}
