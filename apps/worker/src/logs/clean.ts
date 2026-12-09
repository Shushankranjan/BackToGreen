import { stripVTControlCharacters } from 'node:util';

const timestamp =
  /^\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\]?[\t ]?/gm;

export function cleanLog(log: string): string {
  return stripVTControlCharacters(log).replace(/\r\n?/g, '\n').replace(timestamp, '');
}
