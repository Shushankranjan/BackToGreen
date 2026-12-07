import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, VISIBILITY_SECONDS } from './contract.js';
import { FakeQueue } from './fake.js';

const job = { analysis_id: 'analysis', workflow_run_id: 'run' };

describe('FakeQueue', () => {
  it('leases a job, renews the receipt on redelivery, and deletes on acknowledgement', async () => {
    let time = 0;
    const queue = new FakeQueue(() => time);
    await queue.enqueue(job);
    const first = await queue.receive();
    if (!first) throw new Error('Expected a delivery.');
    expect(first).toMatchObject({ job, attempt: 1 });
    expect(await queue.receive()).toBeNull();

    time += VISIBILITY_SECONDS * 1000;
    const second = await queue.receive();
    if (!second) throw new Error('Expected a delivery.');
    expect(second).toMatchObject({ job, attempt: 2 });
    expect(second.receipt).not.toBe(first.receipt);
    await queue.acknowledge(first.receipt);
    await queue.release(second.receipt, 0);
    const third = await queue.receive();
    if (!third) throw new Error('Expected a delivery.');
    expect(third).toMatchObject({ job, attempt: 3 });
    await queue.acknowledge(third.receipt);
    time += VISIBILITY_SECONDS * 1000;
    expect(await queue.receive()).toBeNull();
    expect(queue.deadLetters).toEqual([]);
  });

  it('honors retry delay and redrives when the receive limit is reached', async () => {
    let time = 0;
    const queue = new FakeQueue(() => time);
    await queue.enqueue(job);
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const delivery = await queue.receive();
      if (!delivery) throw new Error('Expected a delivery.');
      expect(delivery.attempt).toBe(attempt);
      await queue.release(delivery.receipt, 2);
      time += 1999;
      expect(await queue.receive()).toBeNull();
      time += 1;
    }
    expect(await queue.receive()).toBeNull();
    expect(queue.deadLetters).toEqual([job]);
  });
});
