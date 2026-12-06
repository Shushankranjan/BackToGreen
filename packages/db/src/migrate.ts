import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDbClient } from './client.js';
import { loadEnvFromRoot } from './env.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_FOLDER = resolve(currentDir, '../drizzle');

/**
 * Applies all pending SQL migrations to the configured PostgreSQL database.
 */
export async function runMigrations(connectionString?: string): Promise<void> {
  const { db, pool } = createDbClient(connectionString);
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  loadEnvFromRoot();
  await runMigrations();
  console.log('Database migrations applied.');
}

const entryArg = process.argv[1];
if (entryArg && import.meta.url === pathToFileURL(entryArg).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown migration error';
    console.error('Migration failed:', message);
    process.exitCode = 1;
  });
}
