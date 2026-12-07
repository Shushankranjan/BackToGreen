import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import {
  VISIBILITY_SECONDS,
  type AnalysisJob,
  type AnalysisQueue,
  type Delivery,
} from './contract.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseJob(body: string | undefined): AnalysisJob | null {
  if (!body) return null;
  try {
    const job: unknown = JSON.parse(body);
    if (
      job &&
      typeof job === 'object' &&
      'analysis_id' in job &&
      typeof job.analysis_id === 'string' &&
      UUID.test(job.analysis_id) &&
      'workflow_run_id' in job &&
      typeof job.workflow_run_id === 'string' &&
      UUID.test(job.workflow_run_id)
    ) {
      return { analysis_id: job.analysis_id, workflow_run_id: job.workflow_run_id };
    }
  } catch {
    return null;
  }
  return null;
}

export class SqsQueue implements AnalysisQueue {
  public constructor(
    private readonly client: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
  ) {}

  public async enqueue(job: AnalysisJob): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl,
        MessageBody: JSON.stringify(job),
      }),
    );
  }

  public async receive(signal?: AbortSignal): Promise<Delivery | null> {
    const result = await this.client.send(
      new ReceiveMessageCommand({
        QueueUrl: this.queueUrl,
        MaxNumberOfMessages: 1,
        WaitTimeSeconds: 20,
        VisibilityTimeout: VISIBILITY_SECONDS,
        MessageSystemAttributeNames: ['ApproximateReceiveCount'],
      }),
      signal ? { abortSignal: signal } : {},
    );
    const message = result.Messages?.[0];
    if (!message?.ReceiptHandle) return null;
    return {
      job: parseJob(message.Body),
      receipt: message.ReceiptHandle,
      attempt: Math.max(1, Number(message.Attributes?.ApproximateReceiveCount) || 1),
    };
  }

  public async acknowledge(receipt: string): Promise<void> {
    await this.client.send(
      new DeleteMessageCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: receipt,
      }),
    );
  }

  public async release(receipt: string, delaySeconds: number): Promise<void> {
    await this.client.send(
      new ChangeMessageVisibilityCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: receipt,
        VisibilityTimeout: delaySeconds,
      }),
    );
  }
}

export function createSqsQueue(env: NodeJS.ProcessEnv = process.env): SqsQueue {
  const queueUrl = env.SQS_QUEUE_URL?.trim();
  if (!queueUrl) throw new Error('SQS_QUEUE_URL is required.');
  const endpoint = env.SQS_ENDPOINT?.trim();
  return new SqsQueue(
    new SQSClient({
      region: env.AWS_REGION?.trim() || 'us-east-1',
      ...(endpoint ? { endpoint } : {}),
    }),
    queueUrl,
  );
}
