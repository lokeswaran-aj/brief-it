CREATE TABLE "briefings" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"prompt" text NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"cover_theme" text DEFAULT 'forest' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "briefings_cover_theme_check" CHECK ("briefings"."cover_theme" in ('forest', 'slate', 'espresso', 'plum')),
	CONSTRAINT "briefings_title_nonempty_check" CHECK (char_length(trim("briefings"."title")) > 0),
	CONSTRAINT "briefings_prompt_nonempty_check" CHECK (char_length(trim("briefings"."prompt")) > 0),
	CONSTRAINT "briefings_language_nonempty_check" CHECK (char_length(trim("briefings"."language")) > 0)
);
--> statement-breakpoint
CREATE TABLE "schedules" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"briefing_id" uuid NOT NULL,
	"frequency" text NOT NULL,
	"days_of_week" smallint[] DEFAULT '{}'::smallint[] NOT NULL,
	"day_of_month" smallint,
	"time_of_day" time NOT NULL,
	"timezone" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"next_run_at" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "schedules_briefing_id_unique" UNIQUE("briefing_id"),
	CONSTRAINT "schedules_frequency_check" CHECK ("schedules"."frequency" in ('daily', 'selected_weekdays', 'weekly', 'biweekly', 'monthly')),
	CONSTRAINT "schedules_status_check" CHECK ("schedules"."status" in ('active', 'paused')),
	CONSTRAINT "schedules_days_of_week_values_check" CHECK ("schedules"."days_of_week" <@ ARRAY[1,2,3,4,5,6,7]::smallint[]),
	CONSTRAINT "schedules_day_of_month_range_check" CHECK ("schedules"."day_of_month" is null or ("schedules"."day_of_month" >= 1 and "schedules"."day_of_month" <= 31)),
	CONSTRAINT "schedules_frequency_fields_check" CHECK ((
        ("schedules"."frequency" = 'daily' and cardinality("schedules"."days_of_week") = 0 and "schedules"."day_of_month" is null)
        or ("schedules"."frequency" = 'selected_weekdays' and cardinality("schedules"."days_of_week") >= 1 and "schedules"."day_of_month" is null)
        or ("schedules"."frequency" in ('weekly', 'biweekly') and cardinality("schedules"."days_of_week") = 1 and "schedules"."day_of_month" is null)
        or ("schedules"."frequency" = 'monthly' and cardinality("schedules"."days_of_week") = 0 and "schedules"."day_of_month" is not null)
      )),
	CONSTRAINT "schedules_status_next_run_check" CHECK ((
        ("schedules"."status" = 'active' and "schedules"."next_run_at" is not null and "schedules"."paused_at" is null)
        or ("schedules"."status" = 'paused' and "schedules"."next_run_at" is null)
      ))
);
--> statement-breakpoint
ALTER TABLE "briefings" ADD CONSTRAINT "briefings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_briefing_id_briefings_id_fk" FOREIGN KEY ("briefing_id") REFERENCES "public"."briefings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "briefings_user_id_created_at_idx" ON "briefings" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "schedules_due_active_idx" ON "schedules" USING btree ("next_run_at") WHERE "schedules"."status" = 'active' and "schedules"."next_run_at" is not null;