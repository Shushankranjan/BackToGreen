import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export type DatabaseSchema = typeof schema;
export type Database = NodePgDatabase<DatabaseSchema>;

export interface DbClient {
  db: Database;
  pool: pg.Pool;
}

/**
 * Reads and validates DATABASE_URL without leaking its value in error messages.
 */
export function getDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL environment variable is required and must not be empty.');
  }
  return url;
}

/**
 * Creates a PostgreSQL connection pool and Drizzle database client.
 */
export function createDbClient(connectionString?: string): DbClient {
  const url = connectionString?.trim() || getDatabaseUrl();
  const pool = new pg.Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  return { db, pool };
}
