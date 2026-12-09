import { createHash } from 'node:crypto';
import type { AiAnalysisOutput } from '@failscope/shared';
import { errorMarker } from '../logs/context.js';

export function errorFingerprint(type: AiAnalysisOutput['failure_type'], context: string): string {
  const firstError = context.split('\n').find((line) => errorMarker.test(line)) ?? '';
  const normalized = firstError
    .replace(/(?:[a-z]:)?[/\\]?(?:[\w.@~-]+[/\\])+[\w.@~-]+|(?:[a-z]:)?[/\\][\w.@~-]+/gi, '<path>')
    .replace(
      /\b(?:[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}|(?=[a-f\d]*[a-f])[a-f\d]{7,})\b/gi,
      '<hash>',
    )
    .replace(/\d+/g, '<number>')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

  return createHash('sha256')
    .update(JSON.stringify([type, normalized]))
    .digest('hex');
}
