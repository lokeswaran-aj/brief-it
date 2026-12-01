import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth-schema";
import { briefings } from "./briefing-schema";

export const EPISODE_TRIGGER_TYPES = ["manual", "scheduled"] as const;
export type EpisodeTriggerType = (typeof EPISODE_TRIGGER_TYPES)[number];

export const EPISODE_STATUSES = [
  "queued",
  "researching",
  "scripting",
  "generating_audio",
  "ready",
  "failed",
] as const;
export type EpisodeStatus = (typeof EPISODE_STATUSES)[number];

export const ACTIVE_EPISODE_STATUSES = [
  "queued",
  "researching",
  "scripting",
  "generating_audio",
] as const;
export type ActiveEpisodeStatus = (typeof ACTIVE_EPISODE_STATUSES)[number];

export const EPISODE_PIPELINE_STAGES = [
  "research",
  "script",
  "audio",
  "publish",
] as const;
export type EpisodePipelineStage = (typeof EPISODE_PIPELINE_STAGES)[number];

export const GENERATION_REQUEST_STAGES = [
  "research",
  "script",
  "audio",
] as const;
export type GenerationRequestStage = (typeof GENERATION_REQUEST_STAGES)[number];

export const GENERATION_REQUEST_STATUSES = [
  "pending",
  "claimed",
  "dispatched",
  "completed",
  "failed",
  "cancelled",
] as const;
export type GenerationRequestStatus =
  (typeof GENERATION_REQUEST_STATUSES)[number];

export const EPISODE_ATTEMPT_STATUSES = [
  "running",
  "succeeded",
  "failed",
  "timed_out",
] as const;
export type EpisodeAttemptStatus = (typeof EPISODE_ATTEMPT_STATUSES)[number];

export const EPISODE_DELIVERY_STATUSES = [
  "not_applicable",
  "pending",
  "sent",
  "failed",
] as const;
export type EpisodeDeliveryStatus = (typeof EPISODE_DELIVERY_STATUSES)[number];

export const DEFAULT_MAX_EPISODE_DURATION_SECONDS = 300;

export type EpisodeResearchPayload = Record<string, unknown>;

export interface EpisodeAttemptUsage {
  inputTokens?: number;
  outputTokens?: number;
  searchCalls?: number;
  scrapeCalls?: number;
  audioSeconds?: number;
  costUsdMicros?: number;
  [key: string]: unknown;
}

export const episodes = pgTable(
  "episodes",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    briefingId: uuid("briefing_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    triggerType: text("trigger_type")
      .$type<EpisodeTriggerType>()
      .default("manual")
      .notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),

    // Frozen briefing configuration and coverage window for deterministic generation/retries.
    briefingTitleSnapshot: text("briefing_title_snapshot").notNull(),
    promptSnapshot: text("prompt_snapshot").notNull(),
    language: text("language").default("en").notNull(),
    maxDurationSeconds: integer("max_duration_seconds")
      .default(DEFAULT_MAX_EPISODE_DURATION_SECONDS)
      .notNull(),
    coverageStartAt: timestamp("coverage_start_at", {
      withTimezone: true,
    }).notNull(),
    coverageEndAt: timestamp("coverage_end_at", {
      withTimezone: true,
    }).notNull(),

    // Generation lifecycle state.
    status: text("status")
      .$type<EpisodeStatus>()
      .default("queued")
      .notNull(),
    failedStage: text("failed_stage").$type<EpisodePipelineStage | null>(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),

    // Persisted stage outputs so retries resume from the failed stage.
    headline: text("headline"),
    summary: text("summary"),
    researchPayload: jsonb("research_payload").$type<EpisodeResearchPayload>(),
    scriptText: text("script_text"),
    transcriptText: text("transcript_text"),

    // Private Cloud Storage object reference and audio metadata.
    audioStorageBucket: text("audio_storage_bucket"),
    audioObjectKey: text("audio_object_key"),
    audioMimeType: text("audio_mime_type"),
    audioByteSize: integer("audio_byte_size"),
    audioDurationSeconds: integer("audio_duration_seconds"),

    // Delivery metadata kept separate from generation readiness.
    deliveryStatus: text("delivery_status")
      .$type<EpisodeDeliveryStatus>()
      .default("not_applicable")
      .notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),

    // Stage milestone timestamps.
    startedAt: timestamp("started_at", { withTimezone: true }),
    researchCompletedAt: timestamp("research_completed_at", {
      withTimezone: true,
    }),
    scriptCompletedAt: timestamp("script_completed_at", {
      withTimezone: true,
    }),
    audioCompletedAt: timestamp("audio_completed_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.briefingId, table.userId],
      foreignColumns: [briefings.id, briefings.userId],
      name: "episodes_briefing_id_user_id_briefings_fk",
    }).onDelete("cascade"),
    index("episodes_user_id_created_at_idx").on(
      table.userId,
      table.createdAt.desc(),
    ),
    index("episodes_briefing_id_created_at_idx").on(
      table.briefingId,
      table.createdAt.desc(),
    ),
    uniqueIndex("episodes_briefing_scheduled_for_uidx")
      .on(table.briefingId, table.scheduledFor)
      .where(
        sql`${table.triggerType} = 'scheduled' and ${table.scheduledFor} is not null`,
      ),
    uniqueIndex("episodes_briefing_active_manual_uidx")
      .on(table.briefingId)
      .where(
        sql`${table.triggerType} = 'manual' and ${table.status} in ('queued', 'researching', 'scripting', 'generating_audio')`,
      ),
    check(
      "episodes_trigger_type_check",
      sql`${table.triggerType} in ('manual', 'scheduled')`,
    ),
    check(
      "episodes_scheduled_for_check",
      sql`(
        (${table.triggerType} = 'manual' and ${table.scheduledFor} is null)
        or (${table.triggerType} = 'scheduled' and ${table.scheduledFor} is not null)
      )`,
    ),
    check(
      "episodes_status_check",
      sql`${table.status} in ('queued', 'researching', 'scripting', 'generating_audio', 'ready', 'failed')`,
    ),
    check(
      "episodes_failed_stage_check",
      sql`${table.failedStage} is null or ${table.failedStage} in ('research', 'script', 'audio', 'publish')`,
    ),
    check(
      "episodes_delivery_status_check",
      sql`${table.deliveryStatus} in ('not_applicable', 'pending', 'sent', 'failed')`,
    ),
    check(
      "episodes_briefing_title_nonempty_check",
      sql`char_length(trim(${table.briefingTitleSnapshot})) > 0`,
    ),
    check(
      "episodes_prompt_nonempty_check",
      sql`char_length(trim(${table.promptSnapshot})) > 0`,
    ),
    check(
      "episodes_language_nonempty_check",
      sql`char_length(trim(${table.language})) > 0`,
    ),
    check(
      "episodes_coverage_window_check",
      sql`${table.coverageEndAt} > ${table.coverageStartAt}`,
    ),
    check(
      "episodes_max_duration_check",
      sql`${table.maxDurationSeconds} > 0 and ${table.maxDurationSeconds} <= 300`,
    ),
    check(
      "episodes_audio_metrics_check",
      sql`(${table.audioByteSize} is null or ${table.audioByteSize} >= 0) and (${table.audioDurationSeconds} is null or ${table.audioDurationSeconds} >= 0)`,
    ),
  ],
);

export const generationRequests = pgTable(
  "generation_requests",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    episodeId: uuid("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    stage: text("stage")
      .$type<GenerationRequestStage>()
      .default("research")
      .notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    status: text("status")
      .$type<GenerationRequestStatus>()
      .default("pending")
      .notNull(),
    priority: smallint("priority").default(0).notNull(),
    availableAt: timestamp("available_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    attemptCount: smallint("attempt_count").default(0).notNull(),
    maxAttempts: smallint("max_attempts").default(3).notNull(),
    claimedBy: text("claimed_by"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    celeryTaskId: text("celery_task_id"),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    unique("generation_requests_id_episode_stage_unique").on(
      table.id,
      table.episodeId,
      table.stage,
    ),
    index("generation_requests_pending_idx")
      .on(table.priority.desc(), table.availableAt.asc(), table.createdAt.asc())
      .where(sql`${table.status} = 'pending'`),
    index("generation_requests_lease_idx")
      .on(table.leaseExpiresAt.asc())
      .where(
        sql`${table.status} in ('claimed', 'dispatched') and ${table.leaseExpiresAt} is not null`,
      ),
    index("generation_requests_episode_id_idx").on(
      table.episodeId,
      table.createdAt.desc(),
    ),
    check(
      "generation_requests_stage_check",
      sql`${table.stage} in ('research', 'script', 'audio')`,
    ),
    check(
      "generation_requests_status_check",
      sql`${table.status} in ('pending', 'claimed', 'dispatched', 'completed', 'failed', 'cancelled')`,
    ),
    check(
      "generation_requests_idempotency_key_nonempty_check",
      sql`char_length(trim(${table.idempotencyKey})) > 0`,
    ),
    check(
      "generation_requests_attempts_check",
      sql`${table.attemptCount} >= 0 and ${table.maxAttempts} >= 1`,
    ),
  ],
);

export const episodeAttempts = pgTable(
  "episode_attempts",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    episodeId: uuid("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    generationRequestId: uuid("generation_request_id"),
    stage: text("stage").$type<EpisodePipelineStage>().notNull(),
    attemptNumber: smallint("attempt_number").notNull(),
    status: text("status")
      .$type<EpisodeAttemptStatus>()
      .default("running")
      .notNull(),
    workerId: text("worker_id"),
    celeryTaskId: text("celery_task_id"),
    provider: text("provider"),
    modelName: text("model_name"),
    promptVersion: text("prompt_version"),
    usageMetrics: jsonb("usage_metrics").$type<EpisodeAttemptUsage>(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.generationRequestId, table.episodeId, table.stage],
      foreignColumns: [
        generationRequests.id,
        generationRequests.episodeId,
        generationRequests.stage,
      ],
      name: "episode_attempts_request_episode_stage_fk",
    }).onDelete("no action"),
    uniqueIndex("episode_attempts_episode_stage_num_uidx").on(
      table.episodeId,
      table.stage,
      table.attemptNumber,
    ),
    index("episode_attempts_episode_started_idx").on(
      table.episodeId,
      table.startedAt.desc(),
    ),
    check(
      "episode_attempts_stage_check",
      sql`${table.stage} in ('research', 'script', 'audio', 'publish')`,
    ),
    check(
      "episode_attempts_status_check",
      sql`${table.status} in ('running', 'succeeded', 'failed', 'timed_out')`,
    ),
    check(
      "episode_attempts_number_check",
      sql`${table.attemptNumber} >= 1`,
    ),
  ],
);

export const episodeSources = pgTable(
  "episode_sources",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    episodeId: uuid("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    canonicalUrl: text("canonical_url"),
    domain: text("domain"),
    publisher: text("publisher"),
    author: text("author"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    eventDate: date("event_date"),
    excerpt: text("excerpt"),
    storyKey: text("story_key"),
    citedInScript: boolean("cited_in_script").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("episode_sources_episode_position_uidx").on(
      table.episodeId,
      table.position,
    ),
    index("episode_sources_episode_cited_idx").on(
      table.episodeId,
      table.citedInScript,
      table.position.asc(),
    ),
    index("episode_sources_canonical_url_idx")
      .on(table.canonicalUrl)
      .where(sql`${table.canonicalUrl} is not null`),
    check(
      "episode_sources_position_check",
      sql`${table.position} >= 1`,
    ),
    check(
      "episode_sources_title_nonempty_check",
      sql`char_length(trim(${table.title})) > 0`,
    ),
    check(
      "episode_sources_url_nonempty_check",
      sql`char_length(trim(${table.url})) > 0`,
    ),
  ],
);

export const episodesRelations = relations(episodes, ({ one, many }) => ({
  briefing: one(briefings, {
    fields: [episodes.briefingId],
    references: [briefings.id],
  }),
  user: one(users, {
    fields: [episodes.userId],
    references: [users.id],
  }),
  generationRequests: many(generationRequests),
  attempts: many(episodeAttempts),
  sources: many(episodeSources),
}));

export const generationRequestsRelations = relations(
  generationRequests,
  ({ one }) => ({
    episode: one(episodes, {
      fields: [generationRequests.episodeId],
      references: [episodes.id],
    }),
  }),
);

export const episodeAttemptsRelations = relations(
  episodeAttempts,
  ({ one }) => ({
    episode: one(episodes, {
      fields: [episodeAttempts.episodeId],
      references: [episodes.id],
    }),
    generationRequest: one(generationRequests, {
      fields: [episodeAttempts.generationRequestId],
      references: [generationRequests.id],
    }),
  }),
);

export const episodeSourcesRelations = relations(
  episodeSources,
  ({ one }) => ({
    episode: one(episodes, {
      fields: [episodeSources.episodeId],
      references: [episodes.id],
    }),
  }),
);

export type EpisodeRecord = typeof episodes.$inferSelect;
export type NewEpisodeRecord = typeof episodes.$inferInsert;
export type GenerationRequestRecord = typeof generationRequests.$inferSelect;
export type NewGenerationRequestRecord = typeof generationRequests.$inferInsert;
export type EpisodeAttemptRecord = typeof episodeAttempts.$inferSelect;
export type NewEpisodeAttemptRecord = typeof episodeAttempts.$inferInsert;
export type EpisodeSourceRecord = typeof episodeSources.$inferSelect;
export type NewEpisodeSourceRecord = typeof episodeSources.$inferInsert;
