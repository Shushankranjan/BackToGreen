import { aiAnalysisOutputSchema, type AiAnalysisOutput } from '@failscope/shared';
import { z } from 'zod';
import { redactSecrets } from '../logs/redact.js';
import { ANALYSIS_PROMPT_V1 } from './prompt.v1.js';

const modelId = /^gemini-[a-z0-9.-]+$/;
const tokenCount = z.number().int().nonnegative();
const responseSchema = z.object({
  modelVersion: z.string().regex(modelId).optional(),
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(
              z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
            ),
          })
          .optional(),
      }),
    )
    .optional(),
  usageMetadata: z.object({
    promptTokenCount: tokenCount,
    candidatesTokenCount: tokenCount.default(0),
    thoughtsTokenCount: tokenCount.default(0),
  }),
});

export interface Analysis {
  output: AiAnalysisOutput;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
}

export type Analyze = (context: string, signal?: AbortSignal) => Promise<Analysis>;

export class InvalidAnalysisError extends Error {
  public constructor() {
    super('Gemini returned invalid analysis JSON after two attempts.');
  }
}

function parseOutput(text: string, context: string): AiAnalysisOutput | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const result = aiAnalysisOutputSchema.safeParse(value);
  if (!result.success) return undefined;
  const output = result.data;
  return {
    ...output,
    failed_job: redactSecrets(output.failed_job),
    impact: redactSecrets(output.impact),
    root_cause: redactSecrets(output.root_cause),
    suggested_fix: redactSecrets(output.suggested_fix),
    failing_files: output.failing_files.filter((path) => context.includes(path)).map(redactSecrets),
    failing_tests: output.failing_tests.filter((name) => context.includes(name)).map(redactSecrets),
  };
}

export function createAnalyzer(env: NodeJS.ProcessEnv): Analyze {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is required.');
  const model = env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  if (!modelId.test(model)) throw new Error('GEMINI_MODEL must be a Gemini model ID.');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  return async function analyze(context, signal) {
    const startedAt = performance.now();
    // Share a single deadline across the initial request and any format retry.
    const deadline = AbortSignal.timeout(25_000);
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let tokensIn = 0;
    let tokensOut = 0;

    for (let attempt = 0; attempt < 2; attempt++) {
      const system =
        attempt === 0
          ? ANALYSIS_PROMPT_V1
          : ANALYSIS_PROMPT_V1 +
            '\nThe previous reply failed validation. Return a single valid JSON object with all fields and no markdown.';
      let payload: unknown;
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'x-goog-api-key': apiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: context || '(No error context found.)' }] }],
            generationConfig: { maxOutputTokens: 1024, responseMimeType: 'application/json' },
          }),
          signal: requestSignal,
        });
        if (response.ok) payload = await response.json();
        else await response.body?.cancel();
      } catch {
        throw new Error('Gemini request failed.');
      }
      const parsed = responseSchema.safeParse(payload);
      if (!parsed.success)
        throw new Error('Gemini request failed or returned an invalid API response.');

      const reply = parsed.data;
      tokensIn += reply.usageMetadata.promptTokenCount;
      tokensOut +=
        reply.usageMetadata.candidatesTokenCount + reply.usageMetadata.thoughtsTokenCount;
      const text = reply.candidates?.[0]?.content?.parts
        .filter((part) => !part.thought)
        .map((part) => part.text)
        .join('');
      const output = text ? parseOutput(text, context) : undefined;
      if (output) {
        return {
          output,
          model: reply.modelVersion ?? model,
          tokensIn,
          tokensOut,
          latencyMs: Math.round(performance.now() - startedAt),
        };
      }
    }
    throw new InvalidAnalysisError();
  };
}
