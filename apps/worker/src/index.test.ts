import { describe, expect, it } from 'vitest';
import { WORKER_SERVICE_NAME } from './index.js';

describe('@failscope/worker', () => {
  it('defines the worker service name', () => {
    expect(WORKER_SERVICE_NAME).toBe('FailScope-worker');
  });
});
