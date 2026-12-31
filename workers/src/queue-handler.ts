/**
 * Queue Handler - QA Harness Orchestrator
 * Processes job queue messages and routes to appropriate agents
 */

import { Env } from './index';
import { JobQueueMessage, JobType } from '@shared/types';
import { handlePlannerJob } from './agents/planner';
import { handleGeneratorJob } from './agents/generator';
import { handleHealerJob } from './agents/healer';
import { handleReviewerJob } from './agents/reviewer';
import { handleReporterJob } from './agents/reporter';
import { createKVStorage } from './storage/kv';

/**
 * Process a batch of queue messages
 */
export async function processJobQueue(
  batch: MessageBatch<unknown>,
  env: Env
): Promise<void> {
  const kv = createKVStorage(env);
  
  for (const message of batch.messages) {
    const jobMessage = message.body as JobQueueMessage;
    
    try {
      // Update job status to processing
      await updateJobStatus(kv, jobMessage.jobId, 'processing', { startedAt: Date.now() });
      
      // Route to appropriate handler based on job type
      await routeJob(jobMessage, env);
      
      // Update job status to completed
      await updateJobStatus(kv, jobMessage.jobId, 'completed', { completedAt: Date.now() });
      
    } catch (error) {
      console.error(`[Queue] Job ${jobMessage.jobId} failed:`, error);
      
      // Update job status to failed or retrying
      const job = await kv.getJson(`job:${jobMessage.jobId}`);
      const retryCount = (job?.retryCount || 0) + 1;
      const maxRetries = job?.maxRetries || 3;
      
      if (retryCount < maxRetries) {
        await updateJobStatus(kv, jobMessage.jobId, 'retrying', { 
          retryCount,
          error: error.message 
        });
        
        // Re-queue with incremented retry count
        const newMessage: JobQueueMessage = {
          ...jobMessage,
          attempt: retryCount,
        };
        await env.JOBS.send(newMessage, { delaySeconds: retryCount * 30 });
      } else {
        await updateJobStatus(kv, jobMessage.jobId, 'failed', { 
          retryCount,
          error: error.message,
          completedAt: Date.now(),
        });
      }
    }
  }
}

/**
 * Route job to appropriate agent handler
 */
async function routeJob(message: JobQueueMessage, env: Env): Promise<void> {
  switch (message.type) {
    case 'plan':
      await handlePlannerJob(message, env);
      break;
    case 'generate':
      await handleGeneratorJob(message, env);
      break;
    case 'heal':
      await handleHealerJob(message, env);
      break;
    case 'review':
      await handleReviewerJob(message, env);
      break;
    case 'report':
      await handleReporterJob(message, env);
      break;
    case 'export-gherkin':
    case 'export-playwright':
    case 'export-cypress':
    case 'export-jira':
      // Export jobs handled by generator/reporter
      console.log(`[Queue] Export job ${message.type} - handled by generator`);
      break;
    default:
      console.warn(`[Queue] Unknown job type: ${message.type}`);
  }
}

/**
 * Update job status in KV
 */
async function updateJobStatus(
  kv: ReturnType<typeof createKVStorage>,
  jobId: string,
  status: JobQueueMessage['type'] extends 'plan' ? 'processing' : any,
  updates: Record<string, any>
): Promise<void> {
  // Try both key formats
  let job = await kv.getJson(`job:${jobId}`);
  let key = `job:${jobId}`;
  
  if (!job) {
    job = await kv.getJson(`job:session:${jobId}`);
    key = `job:session:${jobId}`;
  }
  
  if (job) {
    const updatedJob = { ...job, status, ...updates };
    await kv.putJson(key, updatedJob, { expirationTtl: 86400 * 7 });
  }
}