/**
 * Queue Client - QA Harness Orchestrator
 * Wrapper around Cloudflare Queues binding for job processing
 */

import { Env } from '../index';
import { Job, JobQueueMessage, JobType, JobStatus } from '@shared/types';

// Re-export types for convenience
export type { Job, JobQueueMessage, JobType, JobStatus };

export interface QueueSendOptions {
  delaySeconds?: number;
}

/**
 * Queue Client Class
 */
export class QueueClient {
  private queue: Queue<JobQueueMessage>;

  constructor(env: Env) {
    this.queue = env.JOBS;
  }

  /**
   * Send a job to the queue
   */
  async send(message: JobQueueMessage, options: QueueSendOptions = {}): Promise<void> {
    await this.queue.send(message, {
      delaySeconds: options.delaySeconds,
    });
  }

  /**
   * Send multiple jobs in batch
   */
  async sendBatch(messages: JobQueueMessage[], options: QueueSendOptions = {}): Promise<void> {
    await this.queue.sendBatch(messages, {
      delaySeconds: options.delaySeconds,
    });
  }

  /**
   * Create a job message for the pipeline
   */
  createJobMessage(
    jobId: string,
    type: JobType,
    sessionId: string,
    payload: Record<string, unknown>,
    attempt: number = 1
  ): JobQueueMessage {
    return {
      jobId,
      type,
      sessionId,
      payload,
      attempt,
      timestamp: Date.now(),
    };
  }

  /**
   * Enqueue a planner job (first in pipeline)
   */
  async enqueuePlan(jobId: string, sessionId: string, requirementPath: string): Promise<void> {
    const message = this.createJobMessage(jobId, 'plan', sessionId, { requirementPath });
    await this.send(message);
  }

  /**
   * Enqueue a generator job
   */
  async enqueueGenerate(jobId: string, sessionId: string, format: 'gherkin' | 'playwright' | 'cypress', plan: unknown): Promise<void> {
    const message = this.createJobMessage(jobId, 'generate', sessionId, { format, plan });
    await this.send(message);
  }

  /**
   * Enqueue a healer job
   */
  async enqueueHeal(jobId: string, sessionId: string, testId: string, error: string, retryCount: number): Promise<void> {
    const message = this.createJobMessage(jobId, 'heal', sessionId, { testId, error, retryCount });
    // Healer jobs might need delay for backoff
    await this.send(message, { delaySeconds: Math.min(retryCount * 30, 300) });
  }

  /**
   * Enqueue a reviewer job
   */
  async enqueueReview(jobId: string, sessionId: string, testId: string): Promise<void> {
    const message = this.createJobMessage(jobId, 'review', sessionId, { testId });
    await this.send(message);
  }

  /**
   * Enqueue a reporter job
   */
  async enqueueReport(jobId: string, sessionId: string, bugReport: unknown): Promise<void> {
    const message = this.createJobMessage(jobId, 'report', sessionId, { bugReport });
    await this.send(message);
  }

  /**
   * Enqueue export jobs
   */
  async enqueueExport(jobId: string, sessionId: string, format: 'gherkin' | 'playwright' | 'cypress' | 'jira'): Promise<void> {
    const typeMap: Record<string, JobType> = {
      gherkin: 'export-gherkin',
      playwright: 'export-playwright',
      cypress: 'export-cypress',
      jira: 'export-jira',
    };
    const message = this.createJobMessage(jobId, typeMap[format], sessionId, { format });
    await this.send(message);
  }
}

/**
 * Factory function to create QueueClient instance
 */
export function createQueueClient(env: Env): QueueClient {
  return new QueueClient(env);
}