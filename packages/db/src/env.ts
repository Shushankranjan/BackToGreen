import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(currentDir, '../../../.env');

/**
 * Loads the repository root .env file when present without overriding existing env vars.
 */
export function loadEnvFromRoot(envPath: string = rootEnvPath): void {
  if (existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}
