import { describe, expect, it } from 'vitest';
import { WEB_SERVICE_NAME } from './index.js';

describe('@failscope/web', () => {
  it('defines the web service name', () => {
    expect(WEB_SERVICE_NAME).toBe('FailScope-web');
  });
});
