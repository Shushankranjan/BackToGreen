import { describe, expect, it } from 'vitest';
import { loadApiConfig } from './config.js';

describe('loadApiConfig', () => {
  it('loads valid configuration with defaults', () => {
    const config = loadApiConfig({
      GITHUB_WEBHOOK_SECRET: 'test-webhook-secret',
    });

    expect(config).toEqual({
      port: 3001,
      webhookSecret: 'test-webhook-secret',
      logLevel: 'info',
    });
  });

  it('parses custom port and log level', () => {
    const config = loadApiConfig({
      GITHUB_WEBHOOK_SECRET: '  my-secret  ',
      API_PORT: '4000',
      LOG_LEVEL: 'DEBUG',
    });

    expect(config).toEqual({
      port: 4000,
      webhookSecret: 'my-secret',
      logLevel: 'debug',
    });
  });

  it('throws when GITHUB_WEBHOOK_SECRET is missing or empty', () => {
    expect(() => loadApiConfig({})).toThrow('GITHUB_WEBHOOK_SECRET');
    expect(() => loadApiConfig({ GITHUB_WEBHOOK_SECRET: '   ' })).toThrow('GITHUB_WEBHOOK_SECRET');
  });

  it('throws on invalid port or log level', () => {
    expect(() =>
      loadApiConfig({ GITHUB_WEBHOOK_SECRET: 'secret', API_PORT: 'not-a-number' }),
    ).toThrow('API_PORT');
    expect(() => loadApiConfig({ GITHUB_WEBHOOK_SECRET: 'secret', API_PORT: '70000' })).toThrow(
      'API_PORT',
    );
    expect(() => loadApiConfig({ GITHUB_WEBHOOK_SECRET: 'secret', LOG_LEVEL: 'verbose' })).toThrow(
      'LOG_LEVEL',
    );
  });
});
