ALTER TABLE "episodes" DROP CONSTRAINT "episodes_max_duration_check";--> statement-breakpoint
ALTER TABLE "episode_attempts" DROP CONSTRAINT "episode_attempts_generation_request_id_generation_requests_id_fk";--> statement-breakpoint
ALTER TABLE "episodes" DROP CONSTRAINT "episodes_briefing_id_briefings_id_fk";--> statement-breakpoint
ALTER TABLE "briefings" ADD CONSTRAINT "briefings_id_user_id_unique" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "generation_requests" ADD CONSTRAINT "generation_requests_id_episode_stage_unique" UNIQUE("id","episode_id","stage");--> statement-breakpoint
ALTER TABLE "episode_attempts" ADD CONSTRAINT "episode_attempts_request_episode_stage_fk" FOREIGN KEY ("generation_request_id","episode_id","stage") REFERENCES "public"."generation_requests"("id","episode_id","stage") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_briefing_id_user_id_briefings_fk" FOREIGN KEY ("briefing_id","user_id") REFERENCES "public"."briefings"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_max_duration_check" CHECK ("episodes"."max_duration_seconds" > 0 and "episodes"."max_duration_seconds" <= 300);
