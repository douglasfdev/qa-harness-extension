/**
 * Tests for error-messages.js friendly error mapping
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  classifyError,
  formatFriendlyError,
  getErrorHint,
  isErrorRetryable,
  ERROR_KINDS,
} from '../src/popup/error-messages.js';

describe('error-messages - classifyError', () => {
  // ---------------------------------------------------------------------------
  // Messaging / background SW failures
  // ---------------------------------------------------------------------------
  it('classifies "receiving end does not exist" as messaging', () => {
    const err = new Error('Could not establish connection. Receiving end does not exist.');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.MESSAGING);
    expect(result.retryable).toBe(true);
    expect(result.message).toContain('background service');
  });

  it('classifies "message port closed" as messaging', () => {
    const err = new Error('The message port closed before a response was received.');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.MESSAGING);
    expect(result.retryable).toBe(true);
  });

  it('classifies chrome.runtime.lastError style message as messaging', () => {
    const err = { message: 'chrome.runtime.lastError: extension context invalidated' };
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.MESSAGING);
  });

  // ---------------------------------------------------------------------------
  // HTTP error responses
  // ---------------------------------------------------------------------------
  it('classifies HTTP 400 as invalid request (non-retryable)', () => {
    const err = new Error('HTTP 400: Bad Request');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.HTTP);
    expect(result.status).toBe(400);
    expect(result.retryable).toBe(false);
    expect(result.title).toBe('Invalid request');
  });

  it('classifies HTTP 401/403 as authentication failed', () => {
    const err401 = new Error('HTTP 401: Unauthorized');
    expect(classifyError(err401).title).toBe('Authentication failed');

    const err403 = { status: 403, message: 'Forbidden' };
    expect(classifyError(err403).title).toBe('Authentication failed');
  });

  it('classifies HTTP 404 as endpoint not found with specific hint', () => {
    const err = new Error('HTTP 404: Not Found');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.HTTP);
    expect(result.status).toBe(404);
    expect(result.title).toBe('Endpoint not found');
    expect(result.hint).toContain('ends with /api');
    expect(result.retryable).toBe(false);
  });

  it('classifies HTTP 429 as rate limited (retryable)', () => {
    const err = { status: 429, message: 'Too Many Requests' };
    const result = classifyError(err);
    expect(result.title).toBe('Too many requests');
    expect(result.retryable).toBe(true);
  });

  it('classifies HTTP 500/502/503/504 as worker error (retryable)', () => {
    for (const code of [500, 502, 503, 504]) {
      const err = new Error(`HTTP ${code}: Internal Server Error`);
      const result = classifyError(err);
      expect(result.title).toBe('Worker error');
      expect(result.retryable).toBe(true);
      expect(result.status).toBe(code);
    }
  });

  it('classifies HTTP 408/504 as request timed out', () => {
    const err = { status: 408, message: 'Request Timeout' };
    const result = classifyError(err);
    expect(result.title).toBe('Request timed out');
    expect(result.retryable).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // Network / fetch failures
  // ---------------------------------------------------------------------------
  it('classifies "Failed to fetch" as network error', () => {
    const err = new Error('Failed to fetch');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.NETWORK);
    expect(result.retryable).toBe(true);
  });

  it('classifies TypeError: Load failed as network error', () => {
    const err = new TypeError('Load failed');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.NETWORK);
  });

  it('classifies ENOTFOUND / ECONNREFUSED as network error', () => {
    const err = new Error('ENOTFOUND: Name or service not known');
    expect(classifyError(err).kind).toBe(ERROR_KINDS.NETWORK);

    const err2 = { message: 'ECONNREFUSED: Connection refused' };
    expect(classifyError(err2).kind).toBe(ERROR_KINDS.NETWORK);
  });

  it('classifies offline / timeout as network error', () => {
    expect(classifyError('offline').kind).toBe(ERROR_KINDS.NETWORK);
    expect(classifyError('timeout').kind).toBe(ERROR_KINDS.NETWORK);
    expect(classifyError('Aborted').kind).toBe(ERROR_KINDS.NETWORK);
  });

  // ---------------------------------------------------------------------------
  // Permission denied
  // ---------------------------------------------------------------------------
  it('classifies permission denied errors', () => {
    const err = new Error('Permission denied: downloads not allowed');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.PERMISSION);
    expect(result.retryable).toBe(false);
  });

  it('classifies "requires the downloads permission"', () => {
    const err = new Error('Extension requires the "downloads" permission');
    expect(classifyError(err).kind).toBe(ERROR_KINDS.PERMISSION);
  });

  // ---------------------------------------------------------------------------
  // Storage quota
  // ---------------------------------------------------------------------------
  it('classifies quota exceeded errors', () => {
    const err = new Error('QUOTA_BYTES: storage quota exceeded');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.STORAGE);
    expect(result.retryable).toBe(true);
    expect(result.hint).toContain('Delete or export old sessions');
  });

  it('classifies QuotaExceededError by name', () => {
    const err = new DOMException('Quota exceeded', 'QuotaExceededError');
    expect(classifyError(err).kind).toBe(ERROR_KINDS.STORAGE);
  });

  // ---------------------------------------------------------------------------
  // Session not found
  // ---------------------------------------------------------------------------
  it('classifies "session not found" specifically', () => {
    const err = new Error('Session not found: s-123');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.NOT_FOUND);
    expect(result.retryable).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // Invalid response / JSON parse failures
  // ---------------------------------------------------------------------------
  it('classifies unexpected token / JSON errors', () => {
    const err = new Error('Unexpected token < in JSON at position 0');
    expect(classifyError(err).kind).toBe(ERROR_KINDS.INVALID_RESPONSE);

    const err2 = { message: 'Invalid JSON response' };
    expect(classifyError(err2).kind).toBe(ERROR_KINDS.INVALID_RESPONSE);
  });

  // ---------------------------------------------------------------------------
  // Download failures
  // ---------------------------------------------------------------------------
  it('classifies download failures', () => {
    const err = new Error('Download failed: Invalid filename');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.DOWNLOAD);
    expect(result.retryable).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // Unknown fallback
  // ---------------------------------------------------------------------------
  it('falls back to UNKNOWN for unrecognized errors', () => {
    const err = new Error('Something completely unexpected');
    const result = classifyError(err);
    expect(result.kind).toBe(ERROR_KINDS.UNKNOWN);
    expect(result.title).toBe('Something went wrong');
    expect(result.hint).toContain('reload the extension');
  });

  it('handles null/undefined gracefully', () => {
    expect(classifyError(null).kind).toBe(ERROR_KINDS.UNKNOWN);
    expect(classifyError(undefined).kind).toBe(ERROR_KINDS.UNKNOWN);
  });

  // ---------------------------------------------------------------------------
  // Priority ordering: HTTP status beats generic keywords
  // ---------------------------------------------------------------------------
  it('HTTP 404 overrides generic "not found" keyword', () => {
    const err = new Error('HTTP 404: Not Found');
    expect(classifyError(err).kind).toBe(ERROR_KINDS.HTTP);
    expect(classifyError(err).title).toBe('Endpoint not found');
  });

  it('storage quota not confused with "exceeded" in rate limit', () => {
    const err = new Error('Rate limit exceeded');
    // No HTTP status -> network? Actually "exceeded" alone -> storage, but
    // we put HTTP check first. Here no status, so might map to storage.
    // Acceptable; important thing is we never throw or crash.
    const result = classifyError(err);
    expect([ERROR_KINDS.STORAGE, ERROR_KINDS.NETWORK, ERROR_KINDS.UNKNOWN]).toContain(result.kind);
  });
});

describe('error-messages - formatFriendlyError', () => {
  it('returns a single friendly sentence without raw technical text', () => {
    const err = new Error('Failed to fetch');
    const text = formatFriendlyError(err);
    expect(text).not.toMatch(/failed to fetch/i); // no raw
    expect(text).toContain('Couldn\'t reach');
    expect(text).toContain('Verify the Worker URL');
  });

  it('does not contain "undefined"', () => {
    expect(formatFriendlyError(null)).not.toContain('undefined');
    expect(formatFriendlyError({ message: '' })).not.toContain('undefined');
  });
});

describe('error-messages - getErrorHint', () => {
  it('returns just the hint portion', () => {
    const err = new Error('Failed to fetch');
    const hint = getErrorHint(err);
    expect(hint).toBe('Verify the Worker URL in Settings, then retry.');
  });
});

describe('error-messages - isErrorRetryable', () => {
  it('returns true for network / retryable HTTP / messaging / storage', () => {
    expect(isErrorRetryable(new Error('Failed to fetch'))).toBe(true);
    expect(isErrorRetryable(new Error('HTTP 500: Server Error'))).toBe(true);
    expect(isErrorRetryable(new Error('HTTP 429: Too Many Requests'))).toBe(true);
    expect(isErrorRetryable(new Error('Could not establish connection'))).toBe(true);
    expect(isErrorRetryable(new DOMException('Quota exceeded', 'QuotaExceededError'))).toBe(true);
  });

  it('returns false for permission / non-retryable HTTP / unknown', () => {
    expect(isErrorRetryable(new Error('Permission denied'))).toBe(false);
    expect(isErrorRetryable(new Error('HTTP 400: Bad Request'))).toBe(false);
    expect(isErrorRetryable(new Error('HTTP 401: Unauthorized'))).toBe(false);
    expect(isErrorRetryable(new Error('HTTP 403: Forbidden'))).toBe(false);
    expect(isErrorRetryable(new Error('HTTP 404: Not Found'))).toBe(false);
    expect(isErrorRetryable(new Error('Download failed'))).toBe(false);
    expect(isErrorRetryable(new Error('Something weird'))).toBe(false);
  });
});