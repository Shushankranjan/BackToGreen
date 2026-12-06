import { z } from 'zod';
import { confidenceSchema, failureTypeSchema, severitySchema } from './enums.js';

/**
 * Structured JSON contract returned by the LLM for CI failure analysis (PRD 7.3).
 */
export const aiAnalysisOutputSchema = z.object({
  failure_type: failureTypeSchema,
  severity: severitySchema,
  failed_job: z.string().trim().min(1),
  impact: z.string().trim().min(1),
  root_cause: z.string().trim().min(1),
  suggested_fix: z.string().trim().min(1),
  failing_files: z.array(z.string().trim().min(1)),
  failing_tests: z.array(z.string().trim().min(1)),
  confidence: confidenceSchema,
});

export type AiAnalysisOutput = z.infer<typeof aiAnalysisOutputSchema>;

/**
 * Validates and returns a strongly typed AI analysis payload.
 */
export function parseAiAnalysisOutput(input: unknown): AiAnalysisOutput {
  return aiAnalysisOutputSchema.parse(input);
}
