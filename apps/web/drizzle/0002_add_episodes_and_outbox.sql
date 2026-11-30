CREATE TABLE "episode_attempts" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"episode_id" uuid NOT NULL,
	"generation_request_id" uuid,
	"stage" text NOT NULL,
	"attempt_number" smallint NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"worker_id" text,
	"celery_task_id" text,
	"provider" text,
	"model_name" text,
	"prompt_version" text,
	"usage_metrics" jsonb,
	"error_code" text,
	"error_message" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "episode_attempts_stage_check" CHECK ("episode_attempts"."stage" in ('research', 'script', 'audio', 'publish')),
	CONSTRAINT "episode_attempts_status_check" CHECK ("episode_attempts"."status" in ('running', 'succeeded', 'failed', 'timed_out')),
	CONSTRAINT "episode_attempts_number_check" CHECK ("episode_attempts"."attempt_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "episode_sources" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"episode_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"canonical_url" text,
	"domain" text,
	"publisher" text,
	"author" text,
	"published_at" timestamp with time zone,
	"event_date" date,
	"excerpt" text,
	"story_key" text,
	"cited_in_script" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "episode_sources_position_check" CHECK ("episode_sources"."position" >= 1),
	CONSTRAINT "episode_sources_title_nonempty_check" CHECK (char_length(trim("episode_sources"."title")) > 0),
	CONSTRAINT "episode_sources_url_nonempty_check" CHECK (char_length(trim("episode_sources"."url")) > 0)
);
--> statement-breakpoint
CREATE TABLE "episodes" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"briefing_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"trigger_type" text DEFAULT 'manual' NOT NULL,
	"scheduled_for" timestamp with time zone,
	"briefing_title_snapshot" text NOT NULL,
	"prompt_snapshot" text NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"max_duration_seconds" integer DEFAULT 300 NOT NULL,
	"coverage_start_at" timestamp with time zone NOT NULL,
	"coverage_end_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"failed_stage" text,
	"error_code" text,
	"error_message" text,
	"headline" text,
	"summary" text,
	"research_payload" jsonb,
	"script_text" text,
	"transcript_text" text,
	"audio_storage_bucket" text,
	"audio_object_key" text,
	"audio_mime_type" text,
	"audio_byte_size" integer,
	"audio_duration_seconds" integer,
	"delivery_status" text DEFAULT 'not_applicable' NOT NULL,
	"delivered_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"research_completed_at" timestamp with time zone,
	"script_completed_at" timestamp with time zone,
	"audio_completed_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "episodes_trigger_type_check" CHECK ("episodes"."trigger_type" in ('manual', 'scheduled')),
	CONSTRAINT "episodes_scheduled_for_check" CHECK ((
        ("episodes"."trigger_type" = 'manual' and "episodes"."scheduled_for" is null)
        or ("episodes"."trigger_type" = 'scheduled' and "episodes"."scheduled_for" is not null)
      )),
	CONSTRAINT "episodes_status_check" CHECK ("episodes"."status" in ('queued', 'researching', 'scripting', 'generating_audio', 'ready', 'failed')),
	CONSTRAINT "episodes_failed_stage_check" CHECK ("episodes"."failed_stage" is null or "episodes"."failed_stage" in ('research', 'script', 'audio', 'publish')),
	CONSTRAINT "episodes_delivery_status_check" CHECK ("episodes"."delivery_status" in ('not_applicable', 'pending', 'sent', 'failed')),
	CONSTRAINT "episodes_briefing_title_nonempty_check" CHECK (char_length(trim("episodes"."briefing_title_snapshot")) > 0),
	CONSTRAINT "episodes_prompt_nonempty_check" CHECK (char_length(trim("episodes"."prompt_snapshot")) > 0),
	CONSTRAINT "episodes_language_nonempty_check" CHECK (char_length(trim("episodes"."language")) > 0),
	CONSTRAINT "episodes_coverage_window_check" CHECK ("episodes"."coverage_end_at" > "episodes"."coverage_start_at"),
	CONSTRAINT "episodes_max_duration_check" CHECK ("episodes"."max_duration_seconds" > 0 and "episodes"."max_duration_seconds" <= 600),
	CONSTRAINT "episodes_audio_metrics_check" CHECK (("episodes"."audio_byte_size" is null or "episodes"."audio_byte_size" >= 0) and ("episodes"."audio_duration_seconds" is null or "episodes"."audio_duration_seconds" >= 0))
);
--> statement-breakpoint
CREATE TABLE "generation_requests" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"episode_id" uuid NOT NULL,
	"stage" text DEFAULT 'research' NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"priority" smallint DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempt_count" smallint DEFAULT 0 NOT NULL,
	"max_attempts" smallint DEFAULT 3 NOT NULL,
	"claimed_by" text,
	"claimed_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"celery_task_id" text,
	"dispatched_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generation_requests_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "generation_requests_stage_check" CHECK ("generation_requests"."stage" in ('research', 'script', 'audio')),
	CONSTRAINT "generation_requests_status_check" CHECK ("generation_requests"."status" in ('pending', 'claimed', 'dispatched', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "generation_requests_idempotency_key_nonempty_check" CHECK (char_length(trim("generation_requests"."idempotency_key")) > 0),
	CONSTRAINT "generation_requests_attempts_check" CHECK ("generation_requests"."attempt_count" >= 0 and "generation_requests"."max_attempts" >= 1)
);
--> statement-breakpoint
ALTER TABLE "episode_attempts" ADD CONSTRAINT "episode_attempts_episode_id_episodes_id_fk" FOREIGN KEY ("episode_id") REFERENCES "public"."episodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episode_attempts" ADD CONSTRAINT "episode_attempts_generation_request_id_generation_requests_id_fk" FOREIGN KEY ("generation_request_id") REFERENCES "public"."generation_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episode_sources" ADD CONSTRAINT "episode_sources_episode_id_episodes_id_fk" FOREIGN KEY ("episode_id") REFERENCES "public"."episodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_briefing_id_briefings_id_fk" FOREIGN KEY ("briefing_id") REFERENCES "public"."briefings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_requests" ADD CONSTRAINT "generation_requests_episode_id_episodes_id_fk" FOREIGN KEY ("episode_id") REFERENCES "public"."episodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "episode_attempts_episode_stage_num_uidx" ON "episode_attempts" USING btree ("episode_id","stage","attempt_number");--> statement-breakpoint
CREATE INDEX "episode_attempts_episode_started_idx" ON "episode_attempts" USING btree ("episode_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "episode_sources_episode_position_uidx" ON "episode_sources" USING btree ("episode_id","position");--> statement-breakpoint
CREATE INDEX "episode_sources_episode_cited_idx" ON "episode_sources" USING btree ("episode_id","cited_in_script","position");--> statement-breakpoint
CREATE INDEX "episode_sources_canonical_url_idx" ON "episode_sources" USING btree ("canonical_url") WHERE "episode_sources"."canonical_url" is not null;--> statement-breakpoint
CREATE INDEX "episodes_user_id_created_at_idx" ON "episodes" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "episodes_briefing_id_created_at_idx" ON "episodes" USING btree ("briefing_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "episodes_briefing_scheduled_for_uidx" ON "episodes" USING btree ("briefing_id","scheduled_for") WHERE "episodes"."trigger_type" = 'scheduled' and "episodes"."scheduled_for" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "episodes_briefing_active_manual_uidx" ON "episodes" USING btree ("briefing_id") WHERE "episodes"."trigger_type" = 'manual' and "episodes"."status" in ('queued', 'researching', 'scripting', 'generating_audio');--> statement-breakpoint
CREATE INDEX "generation_requests_pending_idx" ON "generation_requests" USING btree ("priority" DESC NULLS LAST,"available_at","created_at") WHERE "generation_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "generation_requests_lease_idx" ON "generation_requests" USING btree ("lease_expires_at") WHERE "generation_requests"."status" in ('claimed', 'dispatched') and "generation_requests"."lease_expires_at" is not null;--> statement-breakpoint
CREATE INDEX "generation_requests_episode_id_idx" ON "generation_requests" USING btree ("episode_id","created_at" DESC NULLS LAST);