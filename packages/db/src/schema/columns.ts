import { timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Standard primary key and audit timestamps required on every table (PRD section 6).
 */
export function baseColumns() {
  return {
    id: uuid('id').defaultRandom().primaryKey(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  };
}
