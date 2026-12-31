/**
 * Upload Routes - QA Harness Orchestrator
 * Handles session upload and artifact upload endpoints
 */

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { Env } from '../index';
import { createR2Storage } from '../storage/r2';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';

// Validation schemas
const uploadSessionSchema = z.object({
  session: z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    createdAt: z.number(),
    updatedAt: z.number(),
    url: z.string(),
    actions: z.array(z.any()),
    screenshots: z.array(z.any()),
    metadata: z.object({
      userAgent: z.string(),
      viewport: z.object({ width: z.number(), height: z.number() }),
      totalActions: z.number(),
      duration: z.number(),
      tags: z.array(z.string()).optional(),
    }),
    status: z.string(),
    exports: z.record(z.any()).optional(),
  }),
  timestamp: z.number(),
});

const signedUrlSchema = z.object({
  key: z.string(),
  contentType: z.string().optional(),
  operation: z.enum(['upload', 'download']),
  expiresIn: z.number().optional(),
});

export const uploadRoutes = new Hono<{ Bindings: Env }>();

/**
 * POST /api/upload/session
 * Upload a complete session for pipeline processing
 */
uploadRoutes.post('/session', zValidator('json', uploadSessionSchema), async (c) => {
  const { session, timestamp } = c.req.valid('json');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const queue = createQueueClient(env);

    // Store session in KV
    await kv.putJson(`session:${session.id}`, session, { expirationTtl: 86400 * 7 }); // 7 days

    // Enqueue planner job (first step in pipeline)
    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    await queue.enqueuePlan(jobId, session.id, 'specs/requisito.md');

    return c.json({
      success: true,
      sessionId: session.id,
      jobId,
      message: 'Session uploaded and queued for processing',
    });
  } catch (error) {
    console.error('Upload session error:', error);
    return c.json({ error: 'Failed to upload session', message: error.message }, 500);
  }
});

/**
 * POST /api/upload/artifact/signed-url
 * Generate signed URL for artifact upload
 */
uploadRoutes.post('/artifact/signed-url', zValidator('json', signedUrlSchema), async (c) => {
  const { key, contentType, operation, expiresIn } = c.req.valid('json');
  const env = c.env;

  try {
    const r2 = createR2Storage(env);

    let url: string;
    if (operation === 'upload') {
      url = await r2.createSignedUploadUrl(key, expiresIn || 900);
    } else {
      url = await r2.createSignedDownloadUrl(key, expiresIn || 900);
    }

    return c.json({
      success: true,
      url,
      key,
      expiresIn: expiresIn || 900,
    });
  } catch (error) {
    console.error('Signed URL error:', error);
    return c.json({ error: 'Failed to generate signed URL', message: error.message }, 500);
  }
});

/**
 * PUT /api/upload/artifact/:key
 * Direct artifact upload (alternative to signed URL)
 */
uploadRoutes.put('/artifact/*', async (c) => {
  const key = c.req.param('*');
  const env = c.env;

  try {
    const contentType = c.req.header('Content-Type') || 'application/octet-stream';
    const body = c.req.raw.body;

    if (!body) {
      return c.json({ error: 'No body provided' }, 400);
    }

    const r2 = createR2Storage(env);
    const metadata = await r2.put(key, body, { contentType });

    return c.json({
      success: true,
      ...metadata,
    });
  } catch (error) {
    console.error('Artifact upload error:', error);
    return c.json({ error: 'Failed to upload artifact', message: error.message }, 500);
  }
});

/**
 * GET /api/upload/artifact/:key
 * Download artifact
 */
uploadRoutes.get('/artifact/*', async (c) => {
  const key = c.req.param('*');
  const env = c.env;

  try {
    const r2 = createR2Storage(env);
    const object = await r2.get(key);

    if (!object) {
      return c.json({ error: 'Artifact not found' }, 404);
    }

    return new Response(object.body, {
      headers: {
        'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
        'Content-Length': object.size.toString(),
        'ETag': object.httpEtag,
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (error) {
    console.error('Artifact download error:', error);
    return c.json({ error: 'Failed to download artifact', message: error.message }, 500);
  }
});

/**
 * DELETE /api/upload/artifact/:key
 * Delete artifact
 */
uploadRoutes.delete('/artifact/*', async (c) => {
  const key = c.req.param('*');
  const env = c.env;

  try {
    const r2 = createR2Storage(env);
    await r2.delete(key);

    return c.json({ success: true, message: 'Artifact deleted' });
  } catch (error) {
    console.error('Artifact delete error:', error);
    return c.json({ error: 'Failed to delete artifact', message: error.message }, 500);
  }
});