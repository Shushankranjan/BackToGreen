import { cleanLog } from './clean.js';
import { redactSecrets } from './redact.js';

// UTF-8 bytes provide a conservative budget for byte-level tokenizers.
const MAX_CONTEXT_BYTES = 12_000;
const OMITTED = '\n[... context omitted ...]\n';
const WINDOW_BUDGET = Math.floor((MAX_CONTEXT_BYTES - Buffer.byteLength(OMITTED)) / 2);
export const errorMarker =
  /\b(?:\w*error|err!|fail(?:ed|ure)?|exit code|traceback|exception)(?!\w)|\bTS\d{4}:|[✕✖×]|^\s*(?:at\s+\S+.*:\d+|File "[^"]+", line \d+)/i;

function clip(text: string, bytes: number, fromEnd = false): string {
  const encoded = Buffer.from(text);
  let start = fromEnd ? Math.max(0, encoded.length - bytes) : 0;
  let end = fromEnd ? encoded.length : Math.min(encoded.length, bytes);
  while (((encoded[start] ?? 0) & 0xc0) === 0x80) start++;
  while (((encoded[end] ?? 0) & 0xc0) === 0x80) end--;
  return encoded.toString('utf8', start, end);
}

function errorWindow(lines: string[], index: number): string {
  const error = lines[index] ?? '';
  const match = error.search(errorMarker);
  const before = [...lines.slice(Math.max(0, index - 30), index), error.slice(0, match)].join('\n');
  const after = [error.slice(match), ...lines.slice(index + 1, index + 11)].join('\n');
  const beforeBudget = Math.min(Buffer.byteLength(before), Math.floor(WINDOW_BUDGET / 2));
  const tail = clip(after, WINDOW_BUDGET - beforeBudget);
  return clip(before, WINDOW_BUDGET - Buffer.byteLength(tail), true) + tail;
}

export class FailureContext {
  private full = '';
  private first = '';
  private last = '';
  private overflow = false;

  public add(log: string): void {
    const lines = redactSecrets(cleanLog(log)).split('\n');
    let firstIndex = -1;
    let lastIndex = -1;
    let start = 0;
    let end = 0;

    for (const [index, line] of lines.entries()) {
      if (!errorMarker.test(line)) continue;
      if (firstIndex < 0) firstIndex = index;
      lastIndex = index;
      const from = Math.max(0, index - 30);
      if (from > end) {
        this.append(lines, start, end);
        start = from;
      }
      end = Math.min(lines.length, index + 11);
    }
    if (firstIndex < 0) return;
    this.append(lines, start, end);
    if (!this.first) this.first = errorWindow(lines, firstIndex);
    this.last = errorWindow(lines, lastIndex);
  }

  private append(lines: string[], start: number, end: number): void {
    if (this.overflow || start === end) return;
    const block = lines.slice(start, end).join('\n');
    const combined = this.full ? `${this.full}\n${block}` : block;
    this.overflow = Buffer.byteLength(combined) > MAX_CONTEXT_BYTES;
    this.full = this.overflow ? '' : combined;
  }

  public get text(): string {
    if (!this.overflow) return this.full;
    return this.first === this.last ? this.first : this.first + OMITTED + this.last;
  }
}
