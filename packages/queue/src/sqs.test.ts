import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from '@aws-sdk/client-sqs';
import { describe, expect, it, vi } from 'vitest';
import { VISIBILITY_SECONDS } from './contract.js';
import { createSqsQueue, SqsQueue } from './sqs.js';

const url = 'https://sqs.us-east-1.amazonaws.com/123456789012/phase3';
const job = {
  analysis_id: '1607517c-4373-4a48-a986-072d4ac0881c',
  workflow_run_id: 'dd403e80-9ee1-48ba-9a99-f4d77bc31872',
};

type QueueCommand =
  | SendMessageCommand
  | ChangeMessageVisibilityCommand
  | DeleteMessageCommand
  | ReceiveMessageCommand;

function mockQueue(response: unknown) {
  const send = vi
    .fn<(command: QueueCommand, options?: unknown) => Promise<unknown>>()
    .mockResolvedValue(response);
  const queue = new SqsQueue({ send }, url);
  return { send, queue };
}

describe('SqsQueue', () => {
  it('sends the job payload and uses the receipt to release or delete a delivery', async () => {
    const { send, queue } = mockQueue({});
    await queue.enqueue(job);
    await queue.release('receipt', 4);
    await queue.acknowledge('receipt');
    expect(send).toHaveBeenNthCalledWith(1, expect.any(SendMessageCommand));
    expect(send).toHaveBeenNthCalledWith(2, expect.any(ChangeMessageVisibilityCommand));
    expect(send).toHaveBeenNthCalledWith(3, expect.any(DeleteMessageCommand));
    expect(send.mock.calls.map(([command]) => command.input)).toEqual([
      { QueueUrl: url, MessageBody: JSON.stringify(job) },
      { QueueUrl: url, ReceiptHandle: 'receipt', VisibilityTimeout: 4 },
      { QueueUrl: url, ReceiptHandle: 'receipt' },
    ]);
  });

  it('long polls with a lease and exposes the SQS receive count', async () => {
    const { send, queue } = mockQueue({
      Messages: [
        {
          Body: JSON.stringify(job),
          ReceiptHandle: 'receipt',
          Attributes: { ApproximateReceiveCount: '2' },
        },
      ],
    });
    const { signal } = new AbortController();
    expect(await queue.receive(signal)).toEqual({ job, receipt: 'receipt', attempt: 2 });
    expect(send).toHaveBeenCalledWith(expect.any(ReceiveMessageCommand), { abortSignal: signal });
    expect(send.mock.calls[0]?.[0].input).toEqual({
      QueueUrl: url,
      MaxNumberOfMessages: 1,
      WaitTimeSeconds: 20,
      VisibilityTimeout: VISIBILITY_SECONDS,
      MessageSystemAttributeNames: ['ApproximateReceiveCount'],
    });
  });

  it.each([undefined, '{', 'null', '{"analysis_id":"wrong"}'])(
    'retains the receipt for malformed body %s so SQS can redrive it',
    async (Body) => {
      const { queue } = mockQueue({ Messages: [{ Body, ReceiptHandle: 'receipt' }] });
      expect(await queue.receive()).toEqual({ job: null, receipt: 'receipt', attempt: 1 });
    },
  );

  it('returns null for an empty poll', async () => {
    const { queue } = mockQueue({});
    expect(await queue.receive()).toBeNull();
  });

  it('requires a queue URL and accepts a local endpoint', () => {
    expect(() => createSqsQueue({ SQS_QUEUE_URL: ' ' })).toThrow('SQS_QUEUE_URL is required.');
    expect(
      createSqsQueue({ SQS_QUEUE_URL: url, SQS_ENDPOINT: 'http://localhost:9324' }),
    ).toBeInstanceOf(SqsQueue);
  });
});
