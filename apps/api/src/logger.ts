import type { LogLevel } from './config.js';

export type LogContext = Record<string, unknown>;

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
}

const SENSITIVE_KEY_PATTERN =
  /(secret|token|signature|password|authorization|private_?key|raw_?log)/i;

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item));
  }

  if (value !== null && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = sanitizeValue(nested);
      }
    }
    return output;
  }

  return value;
}

/**
 * Creates a structured JSON logger that automatically redacts sensitive context keys.
 */
export function createLogger(
  service: string,
  level: LogLevel = 'info',
  write: (line: string, isError: boolean) => void = (line, isError) => {
    if (isError) {
      console.error(line);
    } else {
      console.log(line);
    }
  },
): Logger {
  const minPriority = LEVEL_PRIORITY[level];

  function emit(entryLevel: LogLevel, message: string, context?: LogContext): void {
    if (LEVEL_PRIORITY[entryLevel] < minPriority) {
      return;
    }

    const sanitizedContext =
      context !== undefined ? (sanitizeValue(context) as Record<string, unknown>) : undefined;

    const payload = {
      timestamp: new Date().toISOString(),
      level: entryLevel,
      service,
      message,
      ...(sanitizedContext !== undefined ? { context: sanitizedContext } : {}),
    };

    write(JSON.stringify(payload), entryLevel === 'error' || entryLevel === 'warn');
  }

  return {
    debug: (message, context) => {
      emit('debug', message, context);
    },
    info: (message, context) => {
      emit('info', message, context);
    },
    warn: (message, context) => {
      emit('warn', message, context);
    },
    error: (message, context) => {
      emit('error', message, context);
    },
  };
}
