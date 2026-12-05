import { describe, expect, it } from 'vitest';
import { API_SERVICE_NAME } from './index.js';

describe('@failscope/api', () => {
  it('defines the API service name', () => {
    expect(API_SERVICE_NAME).toBe('FailScope-api');
  });
});
