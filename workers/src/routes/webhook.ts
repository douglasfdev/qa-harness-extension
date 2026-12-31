/**
 * Webhook Routes - QA Harness Orchestrator
 * Handles incoming webhooks from Jira, GitHub, etc.
 */

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';

// Validation schemas
const jiraWebhookSchema = z.object({
  webhookEvent: z.string(),
  issue: z.object({
    id: z.string(),
    key: z.string(),
    fields: z.object({
      summary: z.string(),
      description: z.string().optional(),
      status: z.object({ name: z.string() }),
      project: z.object({ key: z.string() }),
    }),
  }),
  changelog: z.object({
    items: z.array(z.object({
      field: z.string(),
      fromString: z.string().optional(),
      toString: z.string().optional(),
    })),
  }).optional(),
});

const githubWebhookSchema = z.object({
  action: z.string(),
  pull_request: z.object({
    id: z.number(),
    number: z.number(),
    title: z.string(),
    state: z.string(),
    html_url: z.string(),
    base: z.object({ ref: z.string() }),
    head: z.object({ ref: z.string() }),
  }).optional(),
  repository: z.object({
    full_name: z.string(),
  }).optional(),
});

export const webhookRoutes = new Hono<{ Bindings: Env }>();

/**
 * POST /api/webhook/jira
 * Handle Jira webhooks
 */
webhookRoutes.post('/jira', zValidator('json', jiraWebhookSchema), async (c) => {
  const payload = c.req.valid('json');
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const queue = createQueueClient(env);

    // Store webhook event for audit
    const eventId = `webhook:jira:${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    await kv.putJson(eventId, {
      source: 'jira',
      event: payload.webhookEvent,
      issueKey: payload.issue.key,
      timestamp: Date.now(),
      payload,
    }, { expirationTtl: 86400 * 30 }); // 30 days

    // If issue was transitioned to "Done" or similar, could trigger test generation
    if (payload.changelog) {
      for (const item of payload.changelog.items) {
        if (item.field === 'status' && item.toString?.toLowerCase().includes('done')) {
          // Could enqueue test generation job for related session
          console.log(`Jira issue ${payload.issue.key} marked as done, could trigger tests`);
        }
      }
    }

    return c.json({ success: true, eventId });
  } catch (error) {
    console.error('Jira webhook error:', error);
    return c.json({ error: 'Failed to process Jira webhook', message: error.message }, 500);
  }
});

/**
 * POST /api/webhook/github
 * Handle GitHub webhooks
 */
webhookRoutes.post('/github', zValidator('json', githubWebhookSchema), async (c) => {
  const payload = c.req.valid('json');
  const env = c.env;

  try {
    const kv = createKVStorage(env);

    // Store webhook event for audit
    const eventId = `webhook:github:${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    await kv.putJson(eventId, {
      source: 'github',
      action: payload.action,
      repository: payload.repository?.full_name,
      prNumber: payload.pull_request?.number,
      timestamp: Date.now(),
      payload,
    }, { expirationTtl: 86400 * 30 });

    // Could trigger CI/CD or test runs based on PR events
    if (payload.pull_request && ['opened', 'synchronize', 'reopened'].includes(payload.action)) {
      console.log(`GitHub PR #${payload.pull_request.number} ${payload.action} in ${payload.repository?.full_name}`);
    }

    return c.json({ success: true, eventId });
  } catch (error) {
    console.error('GitHub webhook error:', error);
    return c.json({ error: 'Failed to process GitHub webhook', message: error.message }, 500);
  }
});

/**
 * POST /api/webhook/generic
 * Generic webhook endpoint for custom integrations
 */
webhookRoutes.post('/generic', async (c) => {
  const env = c.env;

  try {
    const kv = createKVStorage(env);
    const body = await c.req.json();

    const eventId = `webhook:generic:${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    await kv.putJson(eventId, {
      source: 'generic',
      timestamp: Date.now(),
      payload: body,
    }, { expirationTtl: 86400 * 7 });

    return c.json({ success: true, eventId });
  } catch (error) {
    console.error('Generic webhook error:', error);
    return c.json({ error: 'Failed to process webhook', message: error.message }, 500);
  }
});

/**
 * GET /api/webhook/events
 * List recent webhook events
 */
webhookRoutes.get('/events', async (c) => {
  const env = c.env;
  const limit = parseInt(c.req.query('limit') || '50');
  const source = c.req.query('source');

  try {
    const kv = createKVStorage(env);
    const result = await kv.listArtifacts({ prefix: 'webhook:', limit: limit + 1 });

    const events = [];
    for (const key of result.keys.slice(0, limit)) {
      const event = await kv.getJson(key.key);
      if (event && (!source || event.source === source)) {
        events.push({
          id: event.id || key.key,
          source: event.source,
          event: event.event || event.action,
          timestamp: event.timestamp,
        });
      }
    }

    return c.json({
      success: true,
      events: events.sort((a, b) => b.timestamp - a.timestamp),
    });
  } catch (error) {
    console.error('List webhook events error:', error);
    return c.json({ error: 'Failed to list webhook events', message: error.message }, 500);
  }
});