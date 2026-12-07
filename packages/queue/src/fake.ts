import {
  MAX_ATTEMPTS,
  VISIBILITY_SECONDS,
  type AnalysisJob,
  type AnalysisQueue,
  type Delivery,
} from './contract.js';

interface Entry {
  job: AnalysisJob;
  visibleAt: number;
  attempt: number;
  receipt: string;
}

export class FakeQueue implements AnalysisQueue {
  private readonly messages: Entry[] = [];
  private nextReceipt = 0;
  public readonly deadLetters: AnalysisJob[] = [];

  public constructor(private readonly now: () => number = Date.now) {}

  public enqueue(job: AnalysisJob): Promise<void> {
    this.messages.push({ job: { ...job }, visibleAt: this.now(), attempt: 0, receipt: '' });
    return Promise.resolve();
  }

  public receive(signal?: AbortSignal): Promise<Delivery | null> {
    signal?.throwIfAborted();
    const now = this.now();
    let entry = this.messages.find((message) => message.visibleAt <= now);
    while (entry) {
      if (entry.attempt < MAX_ATTEMPTS) {
        entry.attempt += 1;
        entry.receipt = String(++this.nextReceipt);
        entry.visibleAt = now + VISIBILITY_SECONDS * 1000;
        return Promise.resolve({
          job: { ...entry.job },
          receipt: entry.receipt,
          attempt: entry.attempt,
        });
      }

      this.deadLetters.push(entry.job);
      this.messages.splice(this.messages.indexOf(entry), 1);
      entry = this.messages.find((message) => message.visibleAt <= now);
    }
    return Promise.resolve(null);
  }

  public acknowledge(receipt: string): Promise<void> {
    const index = this.messages.findIndex((entry) => entry.receipt === receipt);
    if (index !== -1) this.messages.splice(index, 1);
    return Promise.resolve();
  }

  public release(receipt: string, delaySeconds: number): Promise<void> {
    const entry = this.messages.find((message) => message.receipt === receipt);
    if (entry) entry.visibleAt = this.now() + delaySeconds * 1000;
    return Promise.resolve();
  }
}
