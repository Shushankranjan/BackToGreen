import { createAnalyzer } from './analyze.js';
import { evaluate } from './evaluate.js';

try {
  const failures = await evaluate(createAnalyzer(process.env), (result) => {
    console.log(JSON.stringify(result, null, 2));
  });
  if (failures > 0) process.exitCode = 1;
} catch {
  console.error('Evaluation could not start. Set GEMINI_API_KEY in .env.');
  process.exitCode = 1;
}
