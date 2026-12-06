import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.js';

describe('createLogger', () => {
  it('writes structured JSON and redacts sensitive fields', () => {
    const lines: Array<{ line: string; isError: boolean }> = [];
    const logger = createLogger('failscope-api', 'info', (line, isError) => {
      lines.push({ line, isError });
    });

    logger.info('webhook received', {
      deliveryId: 'deliv-1',
      webhookSecret: 'super-secret',
      nested: {
        accessToken: 'ghp_123',
        rawLog: 'secret log line',
      },
    });

    expect(lines).toHaveLength(1);
    const first = lines[0];
    expect(first?.isError).toBe(false);

    const parsed = JSON.parse(first?.line ?? '{}') as {
      level: string;
      service: string;
      message: string;
      context: {
        deliveryId: string;
        webhookSecret: string;
        nested: { accessToken: string; rawLog: string };
      };
    };

    expect(parsed.level).toBe('info');
    expect(parsed.service).toBe('failscope-api');
    expect(parsed.message).toBe('webhook received');
    expect(parsed.context.deliveryId).toBe('deliv-1');
    expect(parsed.context.webhookSecret).toBe('[REDACTED]');
    expect(parsed.context.nested.accessToken).toBe('[REDACTED]');
    expect(parsed.context.nested.rawLog).toBe('[REDACTED]');
  });

  it('filters out logs below the configured level', () => {
    const lines: string[] = [];
    const logger = createLogger('failscope-api', 'warn', (line) => {
      lines.push(line);
    });

    logger.debug('debug message');
    logger.info('info message');
    logger.warn('warn message');
    logger.error('error message');

    expect(lines).toHaveLength(2);
  });
});
