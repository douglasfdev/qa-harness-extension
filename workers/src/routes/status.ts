/**
 * Status Routes - QA Harness Orchestrator
 * Health checks, metrics, and system status endpoints
 */

import { Hono } from 'hono';
import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createR2Storage } from '../storage/r2';

export const statusRoutes = new Hono<{ Bindings: Env }>();

/**
 * GET /api/status/health
 * Detailed health check
 */
statusRoutes.get('/health', async (c) => {
  const env = c.env;
  const checks = {
    kv: false,
    r2: false,
    queue: false,
  };

  try {
    // Check KV
    const kv = createKVStorage(env);
    await kv.put('health:check', 'ok', { expirationTtl: 60 });
    const kvResult = await kv.get('health:check');
    checks.kv = kvResult === 'ok';

    // Check R2
    const r2 = createR2Storage(env);
    const testKey = 'health/check.txt';
    await r2.put(testKey, 'ok', { contentType: 'text/plain' });
    const r2Result = await r2.getText(testKey);
    checks.r2 = r2Result === 'ok';
    await r2.delete(testKey);

    // Check Queue (just verify binding exists)
    checks.queue = !!env.JOBS;

    const allHealthy = Object.values(checks).every(v => v);

    return c.json({
      status: allHealthy ? 'healthy' : 'degraded',
      timestamp: Date.now(),
      checks,
      version: '1.0.0',
    }, allHealthy ? 200 : 503);
  } catch (error) {
    console.error('Health check error:', error);
    return c.json({
      status: 'unhealthy',
      timestamp: Date.now(),
      checks,
      error: error.message,
    }, 503);
  }
});

/**
 * GET /api/status/ready
 * Kubernetes-style readiness probe
 */
statusRoutes.get('/ready', async (c) => {
  const env = c.env;

  try {
    // Quick checks for readiness
    const kv = createKVStorage(env);
    await kv.get('health:check'); // Should exist from health check
    
    return c.json({ ready: true, timestamp: Date.now() });
  } catch {
    return c.json({ ready: false, timestamp: Date.now() }, 503);
  }
});

/**
 * GET /api/status/live
 * Kubernetes-style liveness probe
 */
statusRoutes.get('/live', (c) => {
  return c.json({ alive: true, timestamp: Date.now() });
});

/**
 * GET /api/status/metrics
 * System metrics
 */
statusRoutes.get('/metrics', async (c) => {
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const r2 = createR2Storage(env);

    // Get session count
    const sessionResult = await kv.listArtifacts({ prefix: 'session:', limit: 1000 });
    const sessionCount = sessionResult.keys.length;

    // Get job count
    const jobResult = await kv.listArtifacts({ prefix: 'job:', limit: 1000 });
    const jobCount = jobResult.keys.length;

    // Get artifact count
    const artifactResult = await r2.listArtifacts({ limit: 1000 });
    const artifactCount = artifactResult.objects.length;
    const artifactSize = artifactResult.objects.reduce((sum, obj) => sum + obj.size, 0);

    // Get recent job stats
    let jobsByStatus: Record<string, number> = {};
    let jobsByType: Record<string, number> = {};
    
    for (const key of jobResult.keys.slice(0, 100)) {
      const job = await kv.getJson(key.key);
      if (job) {
        jobsByStatus[job.status] = (jobsByStatus[job.status] || 0) + 1;
        jobsByType[job.type] = (jobsByType[job.type] || 0) + 1;
      }
    }

    return c.json({
      timestamp: Date.now(),
      sessions: {
        total: sessionCount,
      },
      jobs: {
        total: jobCount,
        byStatus: jobsByStatus,
        byType: jobsByType,
      },
      artifacts: {
        total: artifactCount,
        totalSizeBytes: artifactSize,
        totalSizeMB: Math.round(artifactSize / 1024 / 1024 * 100) / 100,
      },
      storage: {
        kvKeysEstimated: sessionCount + jobCount,
      },
    });
  } catch (error) {
    console.error('Metrics error:', error);
    return c.json({ error: 'Failed to get metrics', message: error.message }, 500);
  }
});

/**
 * GET /api/status/info
 * System information
 */
statusRoutes.get('/info', (c) => {
  return c.json({
    name: 'QA Harness Orchestrator',
    version: '1.0.0',
    description: 'Multi-agent QA pipeline orchestrator on Cloudflare Workers',
    runtime: 'Cloudflare Workers',
    architecture: {
      extension: 'Manifest V3',
      workers: 'Hono + TypeScript',
      storage: ['R2', 'KV', 'Queues'],
      agents: ['Planner', 'Generator', 'Healer', 'Reviewer', 'Reporter'],
    },
    endpoints: {
      upload: '/api/upload',
      session: '/api/session',
      jobs: '/api/jobs',
      webhook: '/api/webhook',
      status: '/api/status',
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/status/queue
 * Queue depth and processing status
 */
statusRoutes.get('/queue', async (c) => {
  const env = c.env;

  try {
    const kv = createKVStorage(env);

    // Count pending jobs by type
    const jobResult = await kv.listArtifacts({ prefix: 'job:', limit: 1000 });
    
    const queueDepth = {
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      byType: {} as Record<string, number>,
    };

    for (const key of jobResult.keys) {
      const job = await kv.getJson(key.key);
      if (!job) continue;

      queueDepth[job.status] = (queueDepth[job.status] || 0) + 1;
      queueDepth.byType[job.type] = (queueDepth.byType[job.type] || 0) + 1;
    }

    return c.json({
      success: true,
      queueDepth,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error('Queue status error:', error);
    return c.json({ error: 'Failed to get queue status', message: error.message }, 500);
  }
});