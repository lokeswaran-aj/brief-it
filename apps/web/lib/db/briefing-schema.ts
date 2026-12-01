import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth-schema";

export const BRIEFING_COVER_THEMES = [
  "forest",
  "slate",
  "espresso",
  "plum",
] as const;

export type BriefingCoverTheme = (typeof BRIEFING_COVER_THEMES)[number];

export const SCHEDULE_FREQUENCIES = [
  "daily",
  "selected_weekdays",
  "weekly",
  "biweekly",
  "monthly",
] as const;

export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

export const SCHEDULE_STATUSES = ["active", "paused"] as const;

export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const briefings = pgTable(
  "briefings",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    prompt: text("prompt").notNull(),
    language: text("language").default("en").notNull(),
    coverTheme: text("cover_theme")
      .$type<BriefingCoverTheme>()
      .default("forest")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    unique("briefings_id_user_id_unique").on(table.id, table.userId),
    index("briefings_user_id_created_at_idx").on(table.userId, table.createdAt),
    check(
      "briefings_cover_theme_check",
      sql`${table.coverTheme} in ('forest', 'slate', 'espresso', 'plum')`,
    ),
    check(
      "briefings_title_nonempty_check",
      sql`char_length(trim(${table.title})) > 0`,
    ),
    check(
      "briefings_prompt_nonempty_check",
      sql`char_length(trim(${table.prompt})) > 0`,
    ),
    check(
      "briefings_language_nonempty_check",
      sql`char_length(trim(${table.language})) > 0`,
    ),
  ],
);

export const schedules = pgTable(
  "schedules",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    briefingId: uuid("briefing_id")
      .notNull()
      .unique()
      .references(() => briefings.id, { onDelete: "cascade" }),
    frequency: text("frequency").$type<ScheduleFrequency>().notNull(),
    daysOfWeek: smallint("days_of_week")
      .array()
      .default(sql`'{}'::smallint[]`)
      .notNull(),
    dayOfMonth: smallint("day_of_month"),
    timeOfDay: time("time_of_day").notNull(),
    timezone: text("timezone").notNull(),
    status: text("status")
      .$type<ScheduleStatus>()
      .default("active")
      .notNull(),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [
    index("schedules_due_active_idx")
      .on(table.nextRunAt)
      .where(sql`${table.status} = 'active' and ${table.nextRunAt} is not null`),
    check(
      "schedules_frequency_check",
      sql`${table.frequency} in ('daily', 'selected_weekdays', 'weekly', 'biweekly', 'monthly')`,
    ),
    check(
      "schedules_status_check",
      sql`${table.status} in ('active', 'paused')`,
    ),
    check(
      "schedules_days_of_week_values_check",
      sql`${table.daysOfWeek} <@ ARRAY[1,2,3,4,5,6,7]::smallint[]`,
    ),
    check(
      "schedules_day_of_month_range_check",
      sql`${table.dayOfMonth} is null or (${table.dayOfMonth} >= 1 and ${table.dayOfMonth} <= 31)`,
    ),
    check(
      "schedules_frequency_fields_check",
      sql`(
        (${table.frequency} = 'daily' and cardinality(${table.daysOfWeek}) = 0 and ${table.dayOfMonth} is null)
        or (${table.frequency} = 'selected_weekdays' and cardinality(${table.daysOfWeek}) >= 1 and ${table.dayOfMonth} is null)
        or (${table.frequency} in ('weekly', 'biweekly') and cardinality(${table.daysOfWeek}) = 1 and ${table.dayOfMonth} is null)
        or (${table.frequency} = 'monthly' and cardinality(${table.daysOfWeek}) = 0 and ${table.dayOfMonth} is not null)
      )`,
    ),
    check(
      "schedules_status_next_run_check",
      sql`(
        (${table.status} = 'active' and ${table.nextRunAt} is not null and ${table.pausedAt} is null)
        or (${table.status} = 'paused' and ${table.nextRunAt} is null)
      )`,
    ),
  ],
);

export const briefingsRelations = relations(briefings, ({ one }) => ({
  user: one(users, {
    fields: [briefings.userId],
    references: [users.id],
  }),
  schedule: one(schedules, {
    fields: [briefings.id],
    references: [schedules.briefingId],
  }),
}));

export const schedulesRelations = relations(schedules, ({ one }) => ({
  briefing: one(briefings, {
    fields: [schedules.briefingId],
    references: [briefings.id],
  }),
}));

export type BriefingRecord = typeof briefings.$inferSelect;
export type NewBriefingRecord = typeof briefings.$inferInsert;
export type ScheduleRecord = typeof schedules.$inferSelect;
export type NewScheduleRecord = typeof schedules.$inferInsert;
