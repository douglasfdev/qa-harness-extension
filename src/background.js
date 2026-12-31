/**
 * Background Service Worker - QA Harness Recorder
 * Manifest V3 service worker for session management, screenshots, and worker sync
 * 
 * @module background
 */

// ============================================================================
// IMPORTS & TYPE DEFINITIONS (JSDoc for type checking)
// ============================================================================

/**
 * @typedef {import('../shared/types').Session} Session
 * @typedef {import('../shared/types').RecordedAction} RecordedAction
 * @typedef {import('../shared/types').SelectorBundle} SelectorBundle
 * @typedef {import('../shared/types').ArtifactRef} ArtifactRef
 * @typedef {import('../shared/types').Job} Job
 * @typedef {import('../shared/types').ExtensionMessage} ExtensionMessage
 * @typedef {import('../shared/types').ExtensionResponse} ExtensionResponse
 */

// ============================================================================
// CONSTANTS & CONFIGURATION
// ============================================================================

const STORAGE_KEYS = {
  ACTIVE_SESSION: 'qa_active_session',
  SESSION_HISTORY: 'qa_session_history',
  PENDING_UPLOADS: 'qa_pending_uploads',
  CONFIG: 'qa_config',
};

const MAX_HISTORY_SESSIONS = 50;
const MAX_STORAGE_MB = 10;
const UPLOAD_RETRY_MAX = 3;
const UPLOAD_BASE_DELAY_MS = 1000;

const WORKER_ENDPOINT = 'https://qa-harness-orchestrator.your-account.workers.dev/api';

// ============================================================================
// STATE MANAGEMENT
// ============================================================================

/** @type {Session|null} */
let activeSession = null;

/** @type {Map<number, chrome.runtime.Port>} */
const contentScriptPorts = new Map();

/** @type {Set<string>} */
const pendingScreenshotRequests = new Set();

// ============================================================================
// CHROME EXTENSION LIFECYCLE
// ============================================================================

/**
 * Handle extension installation
 */
chrome.runtime.onInstalled.addListener((details) => {
  console.log('[QA Harness] Extension installed', details.reason);
  
  // Initialize storage
  initializeStorage();
  
  // Set default badge
  chrome.action.setBadgeText({ text: '' });
  chrome.action.setBadgeBackgroundColor({ color: '#4285f4' });
});

/**
 * Handle service worker startup
 */
chrome.runtime.onStartup.addListener(() => {
  console.log('[QA Harness] Service worker started');
  restoreActiveSession();
});

/**
 * Initialize default storage values
 */
async function initializeStorage() {
  const local = await chrome.storage.local.get([STORAGE_KEYS.SESSION_HISTORY, STORAGE_KEYS.CONFIG]);
  
  if (!local[STORAGE_KEYS.SESSION_HISTORY]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_HISTORY]: [] });
  }
  
  if (!local[STORAGE_KEYS.CONFIG]) {
    await chrome.storage.local.set({
      [STORAGE_KEYS.CONFIG]: {
        selectorPriority: ['data-testid', 'data-cy', 'data-qa', 'id', 'aria-label', 'role', 'css-path', 'xpath'],
        autoCaptureScreenshots: true,
        screenshotQuality: 0.8,
        maxSessions: MAX_HISTORY_SESSIONS,
        maxSessionSize: MAX_STORAGE_MB,
        uploadEndpoint: WORKER_ENDPOINT,
      },
    });
  }
  
  if (!local[STORAGE_KEYS.PENDING_UPLOADS]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_UPLOADS]: [] });
  }
}

/**
 * Restore active session from session storage
 */
async function restoreActiveSession() {
  const session = await chrome.storage.session.get(STORAGE_KEYS.ACTIVE_SESSION);
  if (session[STORAGE_KEYS.ACTIVE_SESSION]) {
    activeSession = session[STORAGE_KEYS.ACTIVE_SESSION];
    console.log('[QA Harness] Restored active session:', activeSession.id);
    broadcastSessionUpdate();
  }
}

// ============================================================================
// MESSAGE HANDLING
// ============================================================================

/**
 * Handle messages from popup, content scripts, and other contexts
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(response => {
    sendResponse(response);
  }).catch(error => {
    console.error('[QA Harness] Message handler error:', error);
    sendResponse({ success: false, error: error.message });
  });
  
  return true; // Keep channel open for async response
});

/**
 * Route message to appropriate handler
 * @param {ExtensionMessage} message 
 * @param {chrome.runtime.MessageSender} sender 
 * @returns {Promise<ExtensionResponse>}
 */
async function handleMessage(message, sender) {
  const { type, payload, requestId } = message;
  
  try {
    let data;
    
    switch (type) {
      case 'start-recording':
        data = await startRecording(payload);
        break;
      case 'stop-recording':
        data = await stopRecording();
        break;
      case 'pause-recording':
        data = await pauseRecording();
        break;
      case 'resume-recording':
        data = await resumeRecording();
        break;
      case 'get-session':
        data = await getSession(payload?.sessionId);
        break;
      case 'list-sessions':
        data = await listSessions();
        break;
      case 'delete-session':
        data = await deleteSession(payload?.sessionId);
        break;
      case 'export-session':
        data = await exportSession(payload?.sessionId, payload?.format);
        break;
      case 'upload-session':
        data = await uploadSession(payload?.sessionId);
        break;
      case 'capture-screenshot':
        data = await captureScreenshot(payload?.tabId);
        break;
      case 'action-recorded':
        await handleActionRecorded(payload);
        data = { success: true };
        break;
      case 'session-update':
        // Broadcast to popup
        broadcastSessionUpdate();
        data = { success: true };
        break;
      default:
        throw new Error(`Unknown message type: ${type}`);
    }
    
    return { success: true, data, requestId };
  } catch (error) {
    return { success: false, error: error.message, requestId };
  }
}

// ============================================================================
// SESSION MANAGEMENT
// ============================================================================

/**
 * Start a new recording session
 * @param {{name?: string, description?: string, url?: string}} payload
 * @returns {Promise<Session>}
 */
async function startRecording(payload = {}) {
  if (activeSession && activeSession.status === 'recording') {
    throw new Error('Recording already in progress');
  }
  
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const currentTab = tabs[0];
  
  const session = {
    id: generateId('session'),
    name: payload.name || `Session ${new Date().toLocaleString()}`,
    description: payload.description || '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    url: payload.url || currentTab?.url || 'unknown',
    actions: [],
    screenshots: [],
    metadata: {
      userAgent: navigator.userAgent,
      viewport: { width: window.screen.width, height: window.screen.height },
      totalActions: 0,
      duration: 0,
      tags: [],
    },
    status: 'recording',
  };
  
  activeSession = session;
  
  // Save to session storage (ephemeral, cleared on browser close)
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_SESSION]: session });
  
  // Notify all content scripts to start recording
  await notifyContentScripts('start-recording', { sessionId: session.id });
  
  // Update badge
  chrome.action.setBadgeText({ text: 'REC' });
  chrome.action.setBadgeBackgroundColor({ color: '#ea4335' });
  
  broadcastSessionUpdate();
  console.log('[QA Harness] Started recording:', session.id);
  
  return session;
}

/**
 * Stop the current recording session
 * @returns {Promise<Session>}
 */
async function stopRecording() {
  if (!activeSession || activeSession.status !== 'recording') {
    throw new Error('No active recording to stop');
  }
  
  activeSession.status = 'completed';
  activeSession.updatedAt = Date.now();
  activeSession.metadata.duration = activeSession.updatedAt - activeSession.createdAt;
  activeSession.metadata.totalActions = activeSession.actions.length;
  
  // Move from session to local storage (persistent)
  await chrome.storage.session.remove(STORAGE_KEYS.ACTIVE_SESSION);
  await saveSessionToHistory(activeSession);
  
  // Notify content scripts
  await notifyContentScripts('stop-recording', { sessionId: activeSession.id });
  
  // Clear badge
  chrome.action.setBadgeText({ text: '' });
  
  const completedSession = { ...activeSession };
  activeSession = null;
  
  broadcastSessionUpdate();
  console.log('[QA Harness] Stopped recording:', completedSession.id);
  
  return completedSession;
}

/**
 * Pause the current recording session
 * @returns {Promise<Session>}
 */
async function pauseRecording() {
  if (!activeSession || activeSession.status !== 'recording') {
    throw new Error('No active recording to pause');
  }
  
  activeSession.status = 'paused';
  activeSession.updatedAt = Date.now();
  
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_SESSION]: activeSession });
  await notifyContentScripts('pause-recording', { sessionId: activeSession.id });
  
  chrome.action.setBadgeText({ text: 'PAUSED' });
  chrome.action.setBadgeBackgroundColor({ color: '#fbbc04' });
  
  broadcastSessionUpdate();
  return activeSession;
}

/**
 * Resume a paused recording session
 * @returns {Promise<Session>}
 */
async function resumeRecording() {
  if (!activeSession || activeSession.status !== 'paused') {
    throw new Error('No paused recording to resume');
  }
  
  activeSession.status = 'recording';
  activeSession.updatedAt = Date.now();
  
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_SESSION]: activeSession });
  await notifyContentScripts('resume-recording', { sessionId: activeSession.id });
  
  chrome.action.setBadgeText({ text: 'REC' });
  chrome.action.setBadgeBackgroundColor({ color: '#ea4335' });
  
  broadcastSessionUpdate();
  return activeSession;
}

/**
 * Get a session by ID (from active or history)
 * @param {string} sessionId
 * @returns {Promise<Session|null>}
 */
async function getSession(sessionId) {
  if (activeSession && activeSession.id === sessionId) {
    return activeSession;
  }
  
  const history = await getSessionHistory();
  return history.find(s => s.id === sessionId) || null;
}

/**
 * List all sessions in history
 * @returns {Promise<Session[]>}
 */
async function listSessions() {
  const history = await getSessionHistory();
  // Sort by most recent first
  return history.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Delete a session from history
 * @param {string} sessionId
 * @returns {Promise<boolean>}
 */
async function deleteSession(sessionId) {
  const history = await getSessionHistory();
  const filtered = history.filter(s => s.id !== sessionId);
  
  if (filtered.length === history.length) {
    return false; // Not found
  }
  
  await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_HISTORY]: filtered });
  
  // Also clean up any associated screenshots from R2 (via worker)
  // This would be a separate API call in production
  
  broadcastSessionUpdate();
  return true;
}

/**
 * Save session to persistent history
 * @param {Session} session
 */
async function saveSessionToHistory(session) {
  const history = await getSessionHistory();
  history.unshift(session); // Add to front
  
  // Enforce max sessions limit
  if (history.length > MAX_HISTORY_SESSIONS) {
    const removed = history.splice(MAX_HISTORY_SESSIONS);
    // TODO: Clean up removed sessions' screenshots from R2
  }
  
  // Enforce storage quota (approximate)
  await enforceStorageQuota(history);
  
  await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_HISTORY]: history });
}

/**
 * Get session history from local storage
 * @returns {Promise<Session[]>}
 */
async function getSessionHistory() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION_HISTORY);
  return result[STORAGE_KEYS.SESSION_HISTORY] || [];
}

/**
 * Enforce storage quota by removing oldest sessions if needed
 * @param {Session[]} history
 */
async function enforceStorageQuota(history) {
  // Rough size estimation (JSON string length)
  const estimatedSize = JSON.stringify(history).length;
  const maxBytes = MAX_STORAGE_MB * 1024 * 1024;
  
  while (estimatedSize > maxBytes && history.length > 1) {
    const removed = history.pop();
    // TODO: Clean up removed session's screenshots from R2
    console.log('[QA Harness] Removed old session for quota:', removed.id);
  }
}

// ============================================================================
// ACTION HANDLING
// ============================================================================

/**
 * Handle action recorded by content script
 * @param {RecordedAction} action
 */
async function handleActionRecorded(action) {
  if (!activeSession || activeSession.status !== 'recording') {
    return; // Ignore if not recording
  }
  
  activeSession.actions.push(action);
  activeSession.updatedAt = Date.now();
  activeSession.metadata.totalActions = activeSession.actions.length;
  
  // Update session storage
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_SESSION]: activeSession });
  
  // Broadcast update to popup (throttled)
  broadcastSessionUpdate();
}

/**
 * Notify all connected content scripts
 * @param {string} type
 * @param {Object} payload
 */
async function notifyContentScripts(type, payload) {
  const message = { type, payload, timestamp: Date.now() };
  
  for (const [tabId, port] of contentScriptPorts.entries()) {
    try {
      port.postMessage(message);
    } catch (error) {
      console.warn('[QA Harness] Failed to notify tab', tabId, error);
      contentScriptPorts.delete(tabId);
    }
  }
  
  // Also inject into tabs that don't have a port yet
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id && !contentScriptPorts.has(tab.id)) {
      try {
        await chrome.tabs.sendMessage(tab.id, message);
      } catch {
        // Tab might not have content script ready, ignore
      }
    }
  }
}

// ============================================================================
// SCREENSHOT CAPTURE
// ============================================================================

/**
 * Capture visible tab screenshot
 * @param {number} [tabId]
 * @returns {Promise<ArtifactRef>}
 */
async function captureScreenshot(tabId) {
  const targetTabId = tabId || (await getActiveTabId());
  
  if (!targetTabId) {
    throw new Error('No tab available for screenshot');
  }
  
  const requestId = `screenshot-${Date.now()}`;
  pendingScreenshotRequests.add(requestId);
  
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(targetTabId, {
      format: 'png',
      quality: 80,
    });
    
    // Convert data URL to blob
    const blob = await dataUrlToBlob(dataUrl);
    
    // Upload to R2 via worker (returns ArtifactRef)
    const artifactRef = await uploadToR2(blob, `screenshots/${activeSession?.id || 'unknown'}/${requestId}.png`);
    
    // If we have an active session, associate screenshot
    if (activeSession) {
      activeSession.screenshots.push(artifactRef);
      activeSession.updatedAt = Date.now();
      await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_SESSION]: activeSession });
    }
    
    return artifactRef;
  } finally {
    pendingScreenshotRequests.delete(requestId);
  }
}

/**
 * Convert data URL to blob
 * @param {string} dataUrl
 * @returns {Promise<Blob>}
 */
function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)[1];
  const binary = atob(base64);
  const array = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    array[i] = binary.charCodeAt(i);
  }
  return new Blob([array], { type: mime });
}

/**
 * Get active tab ID
 * @returns {Promise<number|null>}
 */
async function getActiveTabId() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.id || null;
}

// ============================================================================
// WORKER SYNCHRONIZATION
// ============================================================================

/**
 * Export session in specified format
 * @param {string} sessionId
 * @param {'gherkin'|'playwright'|'cypress'|'jira'} format
 * @returns {Promise<ArtifactRef>}
 */
async function exportSession(sessionId, format) {
  const session = await getSession(sessionId);
  if (!session) {
    throw new Error('Session not found');
  }
  
  // In production, this would call the worker's export endpoint
  // For now, return a placeholder
  const artifactRef = {
    key: `exports/${sessionId}/${format}.${format === 'gherkin' ? 'feature' : format === 'playwright' ? 'spec.ts' : format === 'cypress' ? 'cy.js' : 'md'}`,
    bucket: 'qa-harness-artifacts',
    contentType: 'text/plain',
    size: 0,
    uploadedAt: Date.now(),
  };
  
  // Update session with export reference
  session.exports = session.exports || {};
  session.exports[format] = artifactRef;
  await saveSessionToHistory(session);
  
  return artifactRef;
}

/**
 * Upload session to worker for pipeline processing
 * @param {string} sessionId
 * @returns {Promise<Job>}
 */
async function uploadSession(sessionId) {
  const session = await getSession(sessionId);
  if (!session) {
    throw new Error('Session not found');
  }
  
  const config = await getConfig();
  const endpoint = `${config.uploadEndpoint}/session/upload`;
  
  const payload = {
    session,
    timestamp: Date.now(),
  };
  
  return uploadWithRetry(endpoint, payload, sessionId);
}

/**
 * Upload with exponential backoff retry
 * @param {string} url
 * @param {Object} payload
 * @param {string} sessionId
 * @returns {Promise<Job>}
 */
async function uploadWithRetry(url, payload, sessionId) {
  let lastError;
  
  for (let attempt = 0; attempt <= UPLOAD_RETRY_MAX; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const job = await response.json();
      
      // Remove from pending uploads on success
      await removePendingUpload(sessionId);
      
      return job;
    } catch (error) {
      lastError = error;
      console.warn(`[QA Harness] Upload attempt ${attempt + 1} failed:`, error.message);
      
      if (attempt < UPLOAD_RETRY_MAX) {
        // Exponential backoff with jitter
        const delay = UPLOAD_BASE_DELAY_MS * Math.pow(2, attempt) + Math.random() * 1000;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
  
  // All retries failed - store for later retry
  await addPendingUpload(sessionId, payload);
  throw lastError;
}

/**
 * Add session to pending uploads queue
 * @param {string} sessionId
 * @param {Object} payload
 */
async function addPendingUpload(sessionId, payload) {
  const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
  const pending = result[STORAGE_KEYS.PENDING_UPLOADS] || [];
  
  // Avoid duplicates
  if (!pending.find(p => p.sessionId === sessionId)) {
    pending.push({ sessionId, payload, addedAt: Date.now(), attempts: 0 });
    await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_UPLOADS]: pending });
  }
  
  // Update badge to show offline state
  updateOfflineBadge(pending.length);
}

/**
 * Remove session from pending uploads
 * @param {string} sessionId
 */
async function removePendingUpload(sessionId) {
  const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
  const pending = (result[STORAGE_KEYS.PENDING_UPLOADS] || []).filter(p => p.sessionId !== sessionId);
  await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_UPLOADS]: pending });
  updateOfflineBadge(pending.length);
}

/**
 * Retry all pending uploads
 */
async function retryPendingUploads() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
  const pending = result[STORAGE_KEYS.PENDING_UPLOADS] || [];
  
  for (const item of pending) {
    try {
      const config = await getConfig();
      const endpoint = `${config.uploadEndpoint}/session/upload`;
      await uploadWithRetry(endpoint, item.payload, item.sessionId);
    } catch (error) {
      console.error('[QA Harness] Failed to retry upload:', item.sessionId, error);
      item.attempts++;
    }
  }
}

/**
 * Update extension badge to show pending upload count
 * @param {number} count
 */
function updateOfflineBadge(count) {
  if (count > 0) {
    chrome.action.setBadgeText({ text: count > 9 ? '9+' : String(count) });
    chrome.action.setBadgeBackgroundColor({ color: '#fbbc04' }); // Yellow for pending
  } else if (!activeSession) {
    chrome.action.setBadgeText({ text: '' });
  }
}

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * Get extension configuration
 * @returns {Promise<Object>}
 */
async function getConfig() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.CONFIG);
  return result[STORAGE_KEYS.CONFIG] || {};
}

/**
 * Update extension configuration
 * @param {Object} config
 */
async function updateConfig(config) {
  await chrome.storage.local.set({ [STORAGE_KEYS.CONFIG]: config });
}

// ============================================================================
// CONTENT SCRIPT CONNECTION HANDLING
// ============================================================================

/**
 * Handle new content script connections
 */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'qa-content-script') {
    const tabId = port.sender.tab?.id;
    if (tabId) {
      contentScriptPorts.set(tabId, port);
      console.log('[QA Harness] Content script connected:', tabId);
    }
    
    port.onDisconnect.addListener(() => {
      if (tabId) {
        contentScriptPorts.delete(tabId);
        console.log('[QA Harness] Content script disconnected:', tabId);
      }
    });
    
    port.onMessage.addListener((message) => {
      handleContentScriptMessage(message, port);
    });
  }
});

/**
 * Handle messages from content script via port
 * @param {Object} message
 * @param {chrome.runtime.Port} port
 */
async function handleContentScriptMessage(message, port) {
  const { type, payload } = message;
  
  switch (type) {
    case 'action-recorded':
      await handleActionRecorded(payload);
      break;
    case 'request-screenshot':
      const artifactRef = await captureScreenshot(port.sender.tab?.id);
      port.postMessage({ type: 'screenshot-captured', payload: artifactRef });
      break;
    case 'get-config':
      const config = await getConfig();
      port.postMessage({ type: 'config', payload: config });
      break;
    case 'session-status':
      port.postMessage({ 
        type: 'session-status', 
        payload: { 
          active: !!activeSession, 
          session: activeSession ? { id: activeSession.id, status: activeSession.status } : null 
        } 
      });
      break;
  }
}

// ============================================================================
// UTILITIES
// ============================================================================

/**
 * Generate a unique ID
 * @param {string} prefix
 * @returns {string}
 */
function generateId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Broadcast session update to all popup listeners
 */
function broadcastSessionUpdate() {
  const message = {
    type: 'session-update',
    payload: {
      activeSession: activeSession ? {
        id: activeSession.id,
        name: activeSession.name,
        status: activeSession.status,
        actionCount: activeSession.actions.length,
        screenshotCount: activeSession.screenshots.length,
        duration: activeSession.metadata.duration,
      } : null,
      sessions: null, // Populated by popup on demand
    },
    timestamp: Date.now(),
  };
  
  // Broadcast to all connected ports (popups)
  chrome.runtime.sendMessage(message).catch(() => {
    // No listeners, ignore
  });
}

/**
 * Upload blob to R2 via worker signed URL
 * @param {Blob} blob
 * @param {string} key
 * @returns {Promise<ArtifactRef>}
 */
async function uploadToR2(blob, key) {
  // In production, this would:
  // 1. Request signed URL from worker
  // 2. PUT blob to signed URL
  // 3. Return ArtifactRef
  
  // Placeholder implementation
  return {
    key,
    bucket: 'qa-harness-artifacts',
    contentType: blob.type || 'application/octet-stream',
    size: blob.size,
    uploadedAt: Date.now(),
  };
}

// ============================================================================
// PERIODIC TASKS
// ============================================================================

// Retry pending uploads every 30 seconds
setInterval(retryPendingUploads, 30000);

// Cleanup old pending uploads (older than 24h) every hour
setInterval(async () => {
  const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
  const pending = (result[STORAGE_KEYS.PENDING_UPLOADS] || []).filter(
    p => Date.now() - p.addedAt < 24 * 60 * 60 * 1000
  );
  await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_UPLOADS]: pending });
  updateOfflineBadge(pending.length);
}, 60 * 60 * 1000);

console.log('[QA Harness] Background service worker loaded');