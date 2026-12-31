/**
 * Friendly error mapping for the QA Harness popup UI.
 *
 * Turns raw errors (network failures, non-2xx HTTP responses, Chrome API
 * errors, storage quota errors, ...) into plain-language messages with a
 * short recovery hint so the popup never shows raw stack traces or
 * "undefined" to users.
 *
 * Vanilla ES module — no dependencies.
 */

export const ERROR_KINDS = {
  MESSAGING: 'messaging',
  NETWORK: 'network',
  HTTP: 'http',
  PERMISSION: 'permission',
  STORAGE: 'storage',
  NOT_FOUND: 'not-found',
  INVALID_RESPONSE: 'invalid-response',
  DOWNLOAD: 'download',
  UNKNOWN: 'unknown',
};

const RETRYABLE_HTTP = new Set([408, 429, 500, 502, 503, 504]);

/**
 * Extract an HTTP status code from an error object or its message.
 * Only trusts `error.status` / `error.response.status` or an explicit
 * "HTTP <code>" token so unrelated numbers (e.g. session ids) are ignored.
 *
 * @param {any} error
 * @returns {number|null}
 */
function extractHttpStatus(error) {
  const direct = error?.status ?? error?.response?.status;
  if (typeof direct === 'number' && direct >= 100 && direct < 600) return direct;

  const msg = String(error?.message ?? error ?? '');
  const m = msg.match(/\bHTTP\s+(\d{3})\b/i);
  if (m) {
    const code = parseInt(m[1], 10);
    if (code >= 100 && code < 600) return code;
  }
  return null;
}

/**
 * Classify an error and produce a friendly, user-facing description.
 *
 * @param {Error|any} error - Caught error, error message, or chrome.runtime.lastError
 * @returns {{
 *   kind: string,
 *   title: string,
 *   message: string,
 *   hint: string,
 *   retryable: boolean,
 *   status: number|null,
 * }}
 */
export function classifyError(error) {
  const msg = String(error?.message ?? error ?? '').toLowerCase();
  const name = String(error?.name ?? '').toLowerCase();
  const status = extractHttpStatus(error);

  // 1) Chrome messaging / background service worker failures
  if (
    msg.includes('receiving end does not exist') ||
    msg.includes('could not establish connection') ||
    msg.includes('message port closed') ||
    msg.includes('extension context invalidated') ||
    msg.includes('sendmessage not available') ||
    msg.includes('no response from') ||
    msg.includes('background service') ||
    msg.includes('service worker')
  ) {
    return {
      kind: ERROR_KINDS.MESSAGING,
      title: 'Extension communication failed',
      message: "The popup couldn't reach the extension's background service.",
      hint: 'Reload the extension from chrome://extensions and try again.',
      retryable: true,
      status: null,
    };
  }

  // 2) HTTP error responses from the worker
  if (status && status >= 400) {
    let title = 'Worker error';
    let message = `The QA Pipeline worker returned an error (HTTP ${status}).`;
    let hint = 'Check the Worker URL in Settings and try again.';
    let retryable = RETRYABLE_HTTP.has(status);

    if (status === 401 || status === 403) {
      title = 'Authentication failed';
      message = `The QA Pipeline worker rejected the request (HTTP ${status}).`;
      hint = 'Check the worker configuration and secrets, then try again.';
      retryable = false;
    } else if (status === 404) {
      title = 'Endpoint not found';
      message = 'The QA Pipeline worker endpoint was not found (HTTP 404).';
      hint = 'Check that the Worker URL in Settings ends with /api.';
      retryable = false;
    } else if (status === 408) {
      title = 'Request timed out';
      message = `The QA Pipeline worker took too long to respond (HTTP ${status}).`;
      hint = 'Try again in a moment.';
      retryable = true;
    } else if (status === 429) {
      title = 'Too many requests';
      message = 'The QA Pipeline worker is busy right now (HTTP 429).';
      hint = 'Wait a moment and retry. Automatic retries are also queued.';
      retryable = true;
    } else if (status >= 500) {
      title = 'Worker error';
      message = `The QA Pipeline worker ran into a problem (HTTP ${status}).`;
      hint = 'Try again in a moment. If it keeps happening, check the worker logs.';
      retryable = true;
    } else if (status === 400 || status === 422) {
      title = 'Invalid request';
      message = `The QA Pipeline worker could not accept the request (HTTP ${status}).`;
      hint = 'Make sure the extension and worker versions match, then try again.';
      retryable = false;
    }

    return { kind: ERROR_KINDS.HTTP, title, message, hint, retryable, status };
  }

  // 3) Download failures (chrome.downloads API) — check BEFORE network to avoid "download failed" matching network
  if (
    msg.includes('download failed') ||
    msg.includes('invalid filename') ||
    msg.includes('download canceled') ||
    msg.includes('file busy')
  ) {
    return {
      kind: ERROR_KINDS.DOWNLOAD,
      title: 'Download failed',
      message: "The browser couldn't save the exported file.",
      hint: 'Check your browser download settings and ensure the downloads folder is writable.',
      retryable: false,
      status: null,
    };
  }

  // 4) Network / fetch failures (offline, DNS, connection refused, timeout)
  if (
    msg.includes('failed to fetch') ||
    msg.includes('fetch failed') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('load failed') ||
    msg.includes('net::err') ||
    msg.includes('enotfound') ||
    msg.includes('econnrefused') ||
    msg.includes('enetunreach') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('offline')
  ) {
    return {
      kind: ERROR_KINDS.NETWORK,
      title: 'Network error',
      message: "Couldn't reach the QA Pipeline worker. Check your internet connection.",
      hint: 'Verify the Worker URL in Settings, then retry.',
      retryable: true,
      status: null,
    };
  }

  // 5) Permission denied (downloads, clipboard, tabs, ...)
  if (
    msg.includes('permission') ||
    msg.includes('not permitted') ||
    msg.includes('not allowed') ||
    msg.includes('access denied') ||
    msg.includes('permission denied') ||
    msg.includes('requires the "downloads" permission') ||
    msg.includes('requires the "clipboardwrite" permission') ||
    msg.includes('requires the "tabs" permission')
  ) {
    return {
      kind: ERROR_KINDS.PERMISSION,
      title: 'Permission denied',
      message: 'The browser blocked this action because a required permission was denied.',
      hint: 'Allow the permission for the extension in chrome://extensions, then try again.',
      retryable: false,
      status: null,
    };
  }

  // 6) Storage quota exceeded
  if (
    msg.includes('quota') ||
    msg.includes('storage is full') ||
    name.includes('quota') ||
    name === 'quotaexceedederror'
  ) {
    return {
      kind: ERROR_KINDS.STORAGE,
      title: 'Storage full',
      message: "The extension's local storage is full, so this could not be saved.",
      hint: 'Delete or export old sessions from the Sessions list, then try again.',
      retryable: true,
      status: null,
    };
  }

  // 7) Missing session / resource
  if (msg.includes('session not found')) {
    return {
      kind: ERROR_KINDS.NOT_FOUND,
      title: 'Session not found',
      message: 'That session could not be found. It may have been deleted.',
      hint: 'Refresh the Sessions list and try again.',
      retryable: false,
      status: null,
    };
  }

  // 8) Invalid / unexpected response body
  if (
    msg.includes('unexpected token') ||
    msg.includes('unexpected end of json') ||
    msg.includes('invalid json') ||
    msg.includes('not valid json') ||
    msg.includes('invalid response')
  ) {
    return {
      kind: ERROR_KINDS.INVALID_RESPONSE,
      title: 'Unexpected response',
      message: 'The QA Pipeline worker sent a response the extension could not read.',
      hint: 'Check that the Worker URL in Settings points to the QA Harness API (ends with /api).',
      retryable: false,
      status: null,
    };
  }

  // 9) Unknown / fallback — never leak raw technical text to the user
  return {
    kind: ERROR_KINDS.UNKNOWN,
    title: 'Something went wrong',
    message: 'An unexpected error occurred.',
    hint: 'Try again. If it keeps happening, reload the extension and check the Worker URL in Settings.',
    retryable: false,
    status: null,
  };
}

/**
 * Format a single-line friendly message for the status log.
 * Example: "Couldn't reach the QA Pipeline worker. Check your internet connection. Verify the Worker URL in Settings, then retry."
 *
 * @param {Error|any} error
 * @returns {string}
 */
export function formatFriendlyError(error) {
  const { message, hint } = classifyError(error);
  return `${message} ${hint}`.trim();
}

/**
 * Convenience helper: returns the recovery hint for an error.
 * @param {Error|any} error
 * @returns {string}
 */
export function getErrorHint(error) {
  return classifyError(error).hint;
}

/**
 * Convenience helper: whether retrying the failed operation could succeed.
 * @param {Error|any} error
 * @returns {boolean}
 */
export function isErrorRetryable(error) {
  return classifyError(error).retryable;
}
