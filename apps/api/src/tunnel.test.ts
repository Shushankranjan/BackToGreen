import { describe, expect, it } from 'vitest';
import { resolveTunnelConfig } from './tunnel.js';

describe('resolveTunnelConfig', () => {
  it('builds smee target URL with default API port', () => {
    const config = resolveTunnelConfig({
      WEBHOOK_PROXY_URL: 'https://smee.io/H9ekQYPgGKMyp2w',
    });

    expect(config).toEqual({
      proxyUrl: 'https://smee.io/H9ekQYPgGKMyp2w',
      targetUrl: 'http://localhost:3001/webhooks/github',
    });
  });

  it('uses custom API_PORT when provided', () => {
    const config = resolveTunnelConfig({
      WEBHOOK_PROXY_URL: 'https://smee.io/H9ekQYPgGKMyp2w',
      API_PORT: '4000',
    });

    expect(config.targetUrl).toBe('http://localhost:4000/webhooks/github');
  });

  it('throws when WEBHOOK_PROXY_URL is missing or invalid', () => {
    expect(() => resolveTunnelConfig({})).toThrow('WEBHOOK_PROXY_URL');
    expect(() => resolveTunnelConfig({ WEBHOOK_PROXY_URL: 'not-a-url' })).toThrow(
      'WEBHOOK_PROXY_URL',
    );
  });

  it('throws when API_PORT is invalid', () => {
    expect(() =>
      resolveTunnelConfig({
        WEBHOOK_PROXY_URL: 'https://smee.io/H9ekQYPgGKMyp2w',
        API_PORT: 'abc',
      }),
    ).toThrow('API_PORT');
  });
});
