/**
 * Jobs Routes - QA Harness Orchestrator
 * Handles job queue management and status tracking
 */

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';

// Validation schemas
const jobQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  cursor: z.string().optional(),
  status: z.string().optional(),
  type: z.string().optional(),
  sessionId: z.string().optional(),
});

export const jobsRoutes = new Hono<{ Bindings: Env }>();

/**
 * GET /api/jobs
 * List jobs with pagination and filtering
 */
jobsRoutes.get('/', zValidator('query', jobQuerySchema), async (c) => {
  const { limit = 20, cursor, status, type, sessionId } = c.req.valid('query');
  const env = c.env;

  try {
    const kv = createKVStorage(env);

    let prefix = 'job:';
    if (sessionId) {
      prefix = `job:session:${sessionId}:`;
    }

    const result = await kv.listArtifacts({ prefix, limit: limit + 1, cursor });
    
    const jobs = [];
    for (const key of result.keys.slice(0, limit)) {
      const job = await kv.getJson(key.key);
      if (job) {
        if (status && job.status !== status) continue;
        if (type && job.type !== type) continue;
        
        jobs.push({
          id: job.id,
          type: job.type,
          sessionId: job.sessionId,
          status: job.status,
          retryCount: job.retryCount,
          maxRetries: job.maxRetries,
          createdAt: job.createdAt,
          startedAt: job.startedAt,
          completedAt: job.completedAt,
          pipelineStep: job.pipelineStep,
          error: job.error,
        });
      }
    }

    return c.json({
      success: true,
      jobs,
      pagination: {
        limit,
        cursor: result.cursor,
        hasMore: result.keys.length > limit,
      },
    });
  } catch (error) {
    console.error('List jobs error:', error);
    return c.json({ error: 'Failed to list jobs', message: error.message }, 500);
  }
});

/**
 * GET /api/jobs/:id
 * Get job by ID
 */
jobsRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const job = await kv.getJson(`job:${id}`);

    if (!job) {
      // Try session-scoped key
      const sessionJob = await kv.getJson(`job:session:${id}`);
      if (sessionJob) return c.json({ success: true, job: sessionJob });
      
      return c.json({ error: 'Job not found' }, 404);
    }

    return c.json({ success: true, job });
  } catch (error) {
    console.error('Get job error:', error);
    return c.json({ error: 'Failed to get job', message: error.message }, 500);
  }
});

/**
 * POST /api/jobs/:id/retry
 * Retry a failed job
 */
jobsRoutes.post('/:id/retry', async (c) => {
  const id = c.req.param('id');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const queue = createQueueClient(env);
    
    const job = await kv.getJson(`job:${id}`);
    if (!job) {
      return c.json({ error: 'Job not found' }, 404);
    }

    if (job.status !== 'failed') {
      return c.json({ error: 'Can only retry failed jobs' }, 400);
    }

    // Reset job status
    job.status = 'pending';
    job.retryCount = 0;
    job.error = undefined;
    job.startedAt = undefined;
    job.completedAt = undefined;
    
    await kv.putJson(`job:${id}`, job);

    // Re-enqueue based on job type
    const message = {
      jobId: job.id,
      type: job.type,
      sessionId: job.sessionId,
      payload: job.payload,
      attempt: 1,
      timestamp: Date.now(),
    };
    
    await queue.send(message);

    return c.json({ success: true, message: 'Job requeued' });
  } catch (error) {
    console.error('Retry job error:', error);
    return c.json({ error: 'Failed to retry job', message: error.message }, 500);
  }
});

/**
 * DELETE /api/jobs/:id
 * Cancel/delete a job
 */
jobsRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const job = await kv.getJson(`job:${id}`);

    if (!job) {
      return c.json({ error: 'Job not found' }, 404);
    }

    if (job.status === 'processing') {
      return c.json({ error: 'Cannot cancel running job' }, 400);
    }

    await kv.delete(`job:${id}`);

    return c.json({ success: true, message: 'Job cancelled' });
  } catch (error) {
    console.error('Delete job error:', error);
    return c.json({ error: 'Failed to delete job', message: error.message }, 500);
  }
});

/**
 * GET /api/jobs/stats/summary
 * Get job statistics summary
 */
jobsRoutes.get('/stats/summary', async (c) => {
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    
    const result = await kv.listArtifacts({ prefix: 'job:', limit: 1000 });
    
    const stats = {
      total: 0,
      byStatus: {} as Record<string, number>,
      byType: {} as Record<string, number>,
      avgProcessingTime: 0,
    };

    let totalProcessingTime = 0;
    let completedCount = 0;

    for (const key of result.keys) {
      const job = await kv.getJson(key.key);
      if (!job) continue;

      stats.total++;
      stats.byStatus[job.status] = (stats.byStatus[job.status] || 0) + 1;
      stats.byType[job.type] = (stats.byType[job.type] || 0) + 1;

      if (job.completedAt && job.startedAt) {
        totalProcessingTime += job.completedAt - job.startedAt;
        completedCount++;
      }
    }

    if (completedCount > 0) {
      stats.avgProcessingTime = Math.round(totalProcessingTime / completedCount);
    }

    return c.json({ success: true, stats });
  } catch (error) {
    console.error('Job stats error:', error);
    return c.json({ error: 'Failed to get job stats', message: error.message }, 500);
  }
});