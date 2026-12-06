export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface ApiConfig {
  port: number;
  webhookSecret: string;
  logLevel: LogLevel;
}

const VALID_LOG_LEVELS = new Set<string>(['debug', 'info', 'warn', 'error']);

function parsePort(rawPort: string | undefined): number {
  if (rawPort === undefined || rawPort.trim() === '') {
    return 3001;
  }

  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error('API_PORT must be an integer between 1 and 65535.');
  }

  return parsed;
}

function parseLogLevel(rawLevel: string | undefined): LogLevel {
  if (rawLevel === undefined || rawLevel.trim() === '') {
    return 'info';
  }

  const normalized = rawLevel.trim().toLowerCase();
  if (!VALID_LOG_LEVELS.has(normalized)) {
    throw new Error('LOG_LEVEL must be one of: debug, info, warn, error.');
  }

  return normalized as LogLevel;
}

/**
 * Loads and validates API runtime configuration without exposing secret values in errors.
 */
export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const webhookSecret = env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    throw new Error(
      'GITHUB_WEBHOOK_SECRET environment variable is required and must not be empty.',
    );
  }

  return {
    port: parsePort(env.API_PORT),
    webhookSecret,
    logLevel: parseLogLevel(env.LOG_LEVEL),
  };
}
