import { afterEach, expect, it, vi } from 'vitest';
import { createAnalyzer, InvalidAnalysisError } from './analyze.js';
import { ANALYSIS_PROMPT_V1 } from './prompt.v1.js';

const env = { GEMINI_API_KEY: 'fixture-key', GEMINI_MODEL: 'gemini-test' };
const output = {
  failure_type: 'type_error',
  severity: 'medium',
  failed_job: 'typecheck',
  impact: 'The build stopped.',
  root_cause: 'A string was assigned to a number.',
  suggested_fix: 'Use a numeric value.',
  failing_files: ['src/sample.ts', 'made-up.ts'],
  failing_tests: [],
  confidence: 'high',
};
const context = 'src/sample.ts(1,7): error TS2322: Type string is not assignable to type number.';

function reply(text: string) {
  return Response.json({
    modelVersion: 'gemini-test-resolved',
    candidates: [{ content: { parts: [{ text: 'ignored thought', thought: true }, { text }] } }],
    usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 35, thoughtsTokenCount: 5 },
  });
}

afterEach(() => vi.unstubAllGlobals());

it('sends the versioned prompt, validates the result and records actual model and usage', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(reply(JSON.stringify(output)));
  vi.stubGlobal('fetch', fetchMock);

  const result = await createAnalyzer(env)(context);
  expect(result).toEqual({
    output: { ...output, failing_files: ['src/sample.ts'] },
    model: 'gemini-test-resolved',
    tokensIn: 90,
    tokensOut: 40,
    latencyMs: expect.any(Number) as unknown,
  });
  expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  const [url, request] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent',
  );
  expect(request?.redirect).toBe('error');
  expect(new Headers(request?.headers).get('x-goog-api-key')).toBe(env.GEMINI_API_KEY);
  expect(request?.body).toBe(
    JSON.stringify({
      systemInstruction: { parts: [{ text: ANALYSIS_PROMPT_V1 }] },
      contents: [{ role: 'user', parts: [{ text: context }] }],
      generationConfig: { maxOutputTokens: 1024, responseMimeType: 'application/json' },
    }),
  );
});

it('retries invalid JSON once, sums the usage, and redacts returned credentials', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply('invalid fixture text'))
    .mockResolvedValueOnce(
      reply(JSON.stringify({ ...output, root_cause: 'Saw TOKEN=fixture-value' })),
    );
  vi.stubGlobal('fetch', fetchMock);

  const result = await createAnalyzer(env)(context);
  expect(result.output.root_cause).toBe('Saw TOKEN=[REDACTED]');
  expect(result.tokensIn).toBe(180);
  expect(result.tokensOut).toBe(80);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1]?.[1]?.body).toContain('failed validation');
  expect(fetchMock.mock.calls[1]?.[1]?.body).not.toContain('invalid fixture text');
});

it('fails after two schema-invalid replies and excludes the reply from the error', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply(JSON.stringify({ ...output, confidence: 'fixture-secret' })))
    .mockResolvedValueOnce(reply('{}'));
  vi.stubGlobal('fetch', fetchMock);
  await expect(createAnalyzer(env)(context)).rejects.toBeInstanceOf(InvalidAnalysisError);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it.each(['HTTP', 'network', 'envelope'])(
  'reports a generic %s error without a format retry',
  async (failure) => {
    const fetchMock = vi.fn<typeof fetch>();
    if (failure === 'network') fetchMock.mockRejectedValueOnce(new Error('provider diagnostic'));
    else
      fetchMock.mockResolvedValueOnce(
        new Response('{"diagnostic":"provider value"}', {
          status: failure === 'HTTP' ? 429 : 200,
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await expect(createAnalyzer(env)(context)).rejects.toThrow(/^Gemini request failed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);

it('requires an API key and supports the default model and an empty excerpt', async () => {
  expect(() => createAnalyzer({})).toThrow('GEMINI_API_KEY is required.');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(reply(JSON.stringify(output)));
  vi.stubGlobal('fetch', fetchMock);
  const controller = new AbortController();
  await createAnalyzer({ GEMINI_API_KEY: 'fixture-key' })('', controller.signal);
  const request = fetchMock.mock.calls[0]?.[1];
  expect(fetchMock.mock.calls[0]?.[0]).toContain('gemini-3.5-flash-lite:generateContent');
  expect(request?.body).toContain('No error context found.');
  controller.abort();
  expect(request?.signal?.aborted).toBe(true);
});

it('retries an empty Gemini candidate and falls back to the configured model when no version is returned', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ usageMetadata: { promptTokenCount: 91 } }))
    .mockResolvedValueOnce(
      Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }],
        usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 40 },
      }),
    );
  vi.stubGlobal('fetch', fetchMock);
  await expect(createAnalyzer(env)(context)).resolves.toMatchObject({
    model: env.GEMINI_MODEL,
    tokensIn: 181,
    tokensOut: 40,
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('rejects malformed model configuration', () => {
  expect(() => createAnalyzer({ ...env, GEMINI_MODEL: 'gemini-test/other' })).toThrow(
    'GEMINI_MODEL must be a Gemini model ID.',
  );
});
