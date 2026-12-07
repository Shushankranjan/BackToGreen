export interface AnalysisJob {
  analysis_id: string;
  workflow_run_id: string;
}

export interface Delivery {
  job: AnalysisJob | null;
  receipt: string;
  attempt: number;
}

export interface AnalysisQueue {
  enqueue(job: AnalysisJob): Promise<void>;
  receive(signal?: AbortSignal): Promise<Delivery | null>;
  acknowledge(receipt: string): Promise<void>;
  release(receipt: string, delaySeconds: number): Promise<void>;
}

export const MAX_ATTEMPTS = 3;
export const VISIBILITY_SECONDS = 60;
