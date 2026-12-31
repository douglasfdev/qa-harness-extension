/**
 * Session Routes - QA Harness Orchestrator
 * Handles session CRUD operations and listing
 */

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createR2Storage } from '../storage/r2';

// Validation schemas
const sessionQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  cursor: z.string().optional(),
  status: z.string().optional(),
  tag: z.string().optional(),
});

const sessionUpdateSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(['recording', 'paused', 'completed', 'exported', 'archived']).optional(),
});

export const sessionRoutes = new Hono<{ Bindings: Env }>();

/**
 * GET /api/session
 * List sessions with pagination and filtering
 */
sessionRoutes.get('/', zValidator('query', sessionQuerySchema), async (c) => {
  const { limit = 20, cursor, status, tag } = c.req.valid('query');
  const env = c.env;

  try {
    const kv = createKVStorage(env);

    // List all session keys
    const result = await kv.listArtifacts({ prefix: 'session:', limit: limit + 1, cursor });
    
    // Fetch session data
    const sessions = [];
    for (const key of result.keys.slice(0, limit)) {
      const session = await kv.getJson(key.key);
      if (session) {
        // Apply filters
        if (status && session.status !== status) continue;
        if (tag && (!session.metadata.tags || !session.metadata.tags.includes(tag))) continue;
        
        sessions.push({
          id: session.id,
          name: session.name,
          description: session.description,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          url: session.url,
          status: session.status,
          actionCount: session.actions?.length || 0,
          screenshotCount: session.screenshots?.length || 0,
          duration: session.metadata.duration,
          tags: session.metadata.tags || [],
        });
      }
    }

    return c.json({
      success: true,
      sessions,
      pagination: {
        limit,
        cursor: result.cursor,
        hasMore: result.keys.length > limit,
      },
    });
  } catch (error) {
    console.error('List sessions error:', error);
    return c.json({ error: 'Failed to list sessions', message: error.message }, 500);
  }
});

/**
 * GET /api/session/:id
 * Get session by ID
 */
sessionRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const session = await kv.getJson(`session:${id}`);

    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }

    return c.json({ success: true, session });
  } catch (error) {
    console.error('Get session error:', error);
    return c.json({ error: 'Failed to get session', message: error.message }, 500);
  }
});

/**
 * PATCH /api/session/:id
 * Update session metadata
 */
sessionRoutes.patch('/:id', zValidator('json', sessionUpdateSchema), async (c) => {
  const id = c.req.param('id');
  const updates = c.req.valid('json');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const session = await kv.getJson(`session:${id}`);

    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }

    // Apply updates
    const updatedSession = {
      ...session,
      ...updates,
      updatedAt: Date.now(),
    };

    await kv.putJson(`session:${id}`, updatedSession, { expirationTtl: 86400 * 7 });

    return c.json({ success: true, session: updatedSession });
  } catch (error) {
    console.error('Update session error:', error);
    return c.json({ error: 'Failed to update session', message: error.message }, 500);
  }
});

/**
 * DELETE /api/session/:id
 * Delete session and associated artifacts
 */
sessionRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const r2 = createR2Storage(env);

    // Get session first to find associated artifacts
    const session = await kv.getJson(`session:${id}`);
    
    // Delete session from KV
    await kv.delete(`session:${id}`);

    // Delete associated screenshots from R2
    if (session?.screenshots?.length) {
      const keys = session.screenshots.map((s: any) => s.key);
      await r2.deleteMany(keys);
    }

    // Delete exports
    if (session?.exports) {
      const exportKeys = Object.values(session.exports).map((e: any) => e.key);
      await r2.deleteMany(exportKeys);
    }

    return c.json({ success: true, message: 'Session deleted' });
  } catch (error) {
    console.error('Delete session error:', error);
    return c.json({ error: 'Failed to delete session', message: error.message }, 500);
  }
});

/**
 * GET /api/session/:id/export/:format
 * Get exported test file
 */
sessionRoutes.get('/:id/export/:format', async (c) => {
  const id = c.req.param('id');
  const format = c.req.param('format');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const session = await kv.getJson(`session:${id}`);

    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }

    const exportRef = session.exports?.[format];
    if (!exportRef) {
      return c.json({ error: 'Export not found for this format' }, 404);
    }

    const r2 = createR2Storage(env);
    const content = await r2.getArtifactText(exportRef.key);

    if (!content) {
      return c.json({ error: 'Export content not found' }, 404);
    }

    const formatExtensions: Record<string, string> = {
      gherkin: 'feature',
      playwright: 'spec.ts',
      cypress: 'cy.js',
      jira: 'md',
    };

    return new Response(content, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${session.name}.${formatExtensions[format] || format}"`,
      },
    });
  } catch (error) {
    console.error('Get export error:', error);
    return c.json({ error: 'Failed to get export', message: error.message }, 500);
  }
});

/**
 * POST /api/session/:id/retry
 * Retry failed pipeline for a session
 */
sessionRoutes.post('/:id/retry', async (c) => {
  const id = c.req.param('id');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const queue = await import('../storage/queue').then(m => m.createQueueClient(env));
    
    const session = await kv.getJson(`session:${id}`);
    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }

    // Reset session status
    session.status = 'completed';
    session.updatedAt = Date.now();
    await kv.putJson(`session:${id}`, session, { expirationTtl: 86400 * 7 });

    // Re-enqueue planner job
    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    await queue.enqueuePlan(jobId, id, 'specs/requisito.md');

    return c.json({ success: true, jobId, message: 'Pipeline restarted' });
  } catch (error) {
    console.error('Retry session error:', error);
    return c.json({ error: 'Failed to retry session', message: error.message }, 500);
  }
});