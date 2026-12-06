import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { installations } from './auth.js';
import { analyses } from './ci.js';
import { baseColumns } from './columns.js';
import { feedbackSignalEnum, feedbackSourceEnum } from './enums.js';

export const usageCounters = pgTable(
  'usage_counters',
  {
    ...baseColumns(),
    installation_id: uuid('installation_id')
      .notNull()
      .references(() => installations.id, { onDelete: 'cascade' }),
    period: text('period').notNull(),
    analyses_used: integer('analyses_used').default(0).notNull(),
  },
  (table) => [
    uniqueIndex('usage_counters_installation_period_uidx').on(table.installation_id, table.period),
  ],
);

export const feedback = pgTable(
  'feedback',
  {
    ...baseColumns(),
    analysis_id: uuid('analysis_id')
      .notNull()
      .references(() => analyses.id, { onDelete: 'cascade' }),
    signal: feedbackSignalEnum('signal').notNull(),
    source: feedbackSourceEnum('source').notNull(),
  },
  (table) => [index('feedback_analysis_idx').on(table.analysis_id)],
);

export const webhookEvents = pgTable('webhook_events', {
  ...baseColumns(),
  github_delivery_id: text('github_delivery_id').notNull().unique(),
  event_type: text('event_type').notNull(),
  received_at: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  processed: boolean('processed').default(false).notNull(),
});
