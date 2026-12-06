import { bigint, boolean, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { baseColumns } from './columns.js';
import { accountTypeEnum, installationStatusEnum, memberRoleEnum, planEnum } from './enums.js';

export const users = pgTable('users', {
  ...baseColumns(),
  github_user_id: bigint('github_user_id', { mode: 'number' }).notNull().unique(),
  login: text('login').notNull(),
  email: text('email'),
  avatar_url: text('avatar_url'),
});

export const installations = pgTable('installations', {
  ...baseColumns(),
  github_installation_id: bigint('github_installation_id', { mode: 'number' }).notNull().unique(),
  account_login: text('account_login').notNull(),
  account_type: accountTypeEnum('account_type').notNull(),
  plan: planEnum('plan').default('free').notNull(),
  status: installationStatusEnum('status').default('active').notNull(),
  stripe_customer_id: text('stripe_customer_id'),
});

export const installationMembers = pgTable(
  'installation_members',
  {
    ...baseColumns(),
    installation_id: uuid('installation_id')
      .notNull()
      .references(() => installations.id, { onDelete: 'cascade' }),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: memberRoleEnum('role').default('member').notNull(),
  },
  (table) => [
    uniqueIndex('installation_members_installation_user_uidx').on(
      table.installation_id,
      table.user_id,
    ),
  ],
);

export const repositories = pgTable(
  'repositories',
  {
    ...baseColumns(),
    installation_id: uuid('installation_id')
      .notNull()
      .references(() => installations.id, { onDelete: 'cascade' }),
    github_repo_id: bigint('github_repo_id', { mode: 'number' }).notNull().unique(),
    full_name: text('full_name').notNull(),
    is_private: boolean('is_private').default(false).notNull(),
    active: boolean('active').default(true).notNull(),
  },
  (table) => [index('repositories_installation_idx').on(table.installation_id)],
);
