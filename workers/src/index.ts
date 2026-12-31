/**
 * QA Harness Orchestrator - Cloudflare Workers Entry Point
 * Hono router with all API routes and queue consumers
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';

import { uploadRoutes } from './routes/upload';
import { sessionRoutes } from './routes/session';
import { jobsRoutes } from './routes/jobs';
import { webhookRoutes } from './routes/webhook';
import { statusRoutes } from './routes/status';

// Type definitions for Cloudflare bindings
interface Env {
  ARTIFACTS: R2Bucket;
  SESSIONS: KVNamespace;
  JOBS: Queue;
}

// Create Hono app
const app = new Hono<{ Bindings: Env }>();

// Global middleware
app.use('*', logger());
app.use('*', secureHeaders());
app.use('*', cors({
  origin: ['chrome-extension://*', 'http://localhost:*'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400,
}));

// Health check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: Date.now() }));

// API routes
app.route('/api/upload', uploadRoutes);
app.route('/api/session', sessionRoutes);
app.route('/api/jobs', jobsRoutes);
app.route('/api/webhook', webhookRoutes);
app.route('/api/status', statusRoutes);

// 404 handler
app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path }, 404));

// Error handler
app.onError((err, c) => {
  console.error('Worker error:', err);
  return c.json({ error: 'Internal Server Error', message: err.message }, 500);
});

// Queue consumer for job processing
export default {
  fetch: app.fetch,
  
  async queue(batch: MessageBatch<unknown>, env: Env) {
    // Import queue handlers dynamically to avoid circular deps
    const { processJobQueue } = await import('./queue-handler');
    await processJobQueue(batch, env);
  },
};