import { createDbClient } from '@failscope/db';
import { createSqsQueue } from '@failscope/queue';
import { DrizzleAnalysisStore } from './store.js';
import { runWorker } from './worker.js';

const controller = new AbortController();
process.once('SIGINT', () => {
  controller.abort();
});
process.once('SIGTERM', () => {
  controller.abort();
});

try {
  const queue = createSqsQueue();
  const { db, pool } = createDbClient();
  try {
    await runWorker(queue, new DrizzleAnalysisStore(db), controller.signal, () => {
      console.error('Worker could not process a queue operation.');
    });
  } finally {
    await pool.end();
  }
} catch {
  console.error('Worker stopped due to a configuration or shutdown error.');
  process.exitCode = 1;
}
