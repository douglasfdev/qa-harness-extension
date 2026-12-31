/**
 * Popup UI - QA Harness Recorder
 * Vanilla ES Module for popup.html
 * Handles: state machine, session list, recording controls, export, settings, offline sync
 * 
 * @module popup
 */

// ============================================================================
// IMPORTS
// ============================================================================

import { generateGherkin, generateSelectorComment as gherkinSelectorComment } from '../generators/gherkin.js';
import { generatePlaywright, generateSelectorComment as playwrightSelectorComment } from '../generators/playwright.js';
import { generateCypress, generateSelectorComment as cypressSelectorComment } from '../generators/cypress.js';
import { generateJiraReport, generateJiraPayload } from '../generators/jira-report.js';
import { classifyError } from './error-messages.js';

// ============================================================================
// CONSTANTS & CONFIGURATION
// ============================================================================

const STORAGE_KEYS = {
  ACTIVE_SESSION: 'qa_active_session',
  SESSION_HISTORY: 'qa_session_history',
  PENDING_UPLOADS: 'qa_pending_uploads',
  CONFIG: 'qa_config',
};

const MESSAGE_TYPES = {
  START_RECORDING: 'start-recording',
  STOP_RECORDING: 'stop-recording',
  PAUSE_RECORDING: 'pause-recording',
  RESUME_RECORDING: 'resume-recording',
  GET_SESSION: 'get-session',
  LIST_SESSIONS: 'list-sessions',
  DELETE_SESSION: 'delete-session',
  EXPORT_SESSION: 'export-session',
  UPLOAD_SESSION: 'upload-session',
  CAPTURE_SCREENSHOT: 'capture-screenshot',
};

const EXPORT_FORMATS = {
  GHERKIN: 'gherkin',
  PLAYWRIGHT: 'playwright',
  CYPRESS: 'cypress',
  JIRA: 'jira',
  ZIP: 'zip',
};

const SESSION_STATUSES = {
  RECORDING: 'recording',
  PAUSED: 'paused',
  COMPLETED: 'completed',
  EXPORTED: 'exported',
  ARCHIVED: 'archived',
};

const DEFAULT_PAGE_SIZE = 10;
const MAX_RETRY_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 1000;

// Dedupe repeated identical errors (e.g. polling failures) within 15s
const ERROR_LOG_DEDUPE_MS = 15000;

// ============================================================================
// STATE CLASS
// ============================================================================

/**
 * Popup application state
 * @typedef {Object} PopupState
 * @property {'idle'|'recording'|'paused'|'uploading'|'exporting'} mode
 * @property {Session|null} activeSession
 * @property {Session[]} history
 * @property {Object} settings
 * @property {number} currentPage
 * @property {number} pageSize
 * @property {string} searchQuery
 * @property {string} statusFilter
 * @property {Set<string>} selectedSessions
 */

class PopupState {
  constructor() {
    /** @type {'idle'|'recording'|'paused'|'uploading'|'exporting'} */
    this.mode = 'idle';
    /** @type {Session|null} */
    this.activeSession = null;
    /** @type {Session[]} */
    this.history = [];
    /** @type {Object} */
    this.settings = {
      uploadEndpoint: 'https://qa-harness-orchestrator.your-account.workers.dev/api',
      autoUpload: false,
      theme: 'system',
      maxHistory: 50,
      selectorStrategyWeights: {},
    };
    /** @type {number} */
    this.currentPage = 1;
    /** @type {number} */
    this.pageSize = DEFAULT_PAGE_SIZE;
    /** @type {string} */
    this.searchQuery = '';
    /** @type {string} */
    this.statusFilter = 'all';
    /** @type {Set<string>} */
    this.selectedSessions = new Set();
    /** @type {Object[]} */
    this.statusLog = [];
    /** @type {Map<string, number>} */
    this._recentErrorLog = new Map();
  }

  /**
   * Get filtered and paginated sessions
   * @returns {Session[]}
   */
  getFilteredSessions() {
    let filtered = [...this.history].sort((a, b) => b.updatedAt - a.updatedAt);
    
    // Search filter
    if (this.searchQuery) {
      const query = this.searchQuery.toLowerCase();
      filtered = filtered.filter(s => 
        s.name.toLowerCase().includes(query) ||
        s.url.toLowerCase().includes(query) ||
        (s.description || '').toLowerCase().includes(query)
      );
    }
    
    // Status filter
    if (this.statusFilter !== 'all') {
      filtered = filtered.filter(s => s.status === this.statusFilter);
    }
    
    // Pagination
    const start = (this.currentPage - 1) * this.pageSize;
    return filtered.slice(start, start + this.pageSize);
  }

  /**
   * Get total pages for current filter
   * @returns {number}
   */
  getTotalPages() {
    let filtered = [...this.history];
    
    if (this.searchQuery) {
      const query = this.searchQuery.toLowerCase();
      filtered = filtered.filter(s => 
        s.name.toLowerCase().includes(query) ||
        s.url.toLowerCase().includes(query) ||
        (s.description || '').toLowerCase().includes(query)
      );
    }
    
    if (this.statusFilter !== 'all') {
      filtered = filtered.filter(s => s.status === this.statusFilter);
    }
    
    return Math.max(1, Math.ceil(filtered.length / this.pageSize));
  }

  /**
   * Add status log entry
   * @param {Object} entry
   */
  addStatusLog(entry) {
    this.statusLog.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      ...entry,
    });
    
    // Keep only last 50 entries
    if (this.statusLog.length > 50) {
      this.statusLog = this.statusLog.slice(0, 50);
    }
  }
}

// ============================================================================
// POPUP CONTROLLER
// ============================================================================

class PopupController {
  constructor() {
    this.state = new PopupState();
    this.elements = {};
    this._focusedBeforeModal = null;
    this._focusTrapHandler = null;
    this._keydownHandler = null;
    this.init();
  }

  /**
   * Initialize popup controller
   */
  async init() {
    try {
      this.cacheElements();
      this.bindEvents();
      await this.loadSettings();
      await this.loadActiveSession();
      await this.loadHistory();
      this.render();
      this.startPeriodicUpdates();
      this.bindErrorBoundary();
    } catch (error) {
      // Silently fail in tests if chrome APIs aren't available
      if (typeof window === 'undefined' || !globalThis?.chrome) {
        console.warn('[Popup] Init failed (non-production environment):', error.message);
      } else {
        console.error('[Popup] Init failed:', error);
        this.logFriendlyError(error, { failure: 'Initialization failed' });
      }
    }
  }

  /**
   * Global error boundary: catch unhandled promise rejections and errors
   */
  bindErrorBoundary() {
    if (typeof window === 'undefined') return;
    
    window.addEventListener('unhandledrejection', (event) => {
      // Don't prevent default (let test runners still see it)
      const err = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
      console.error('[Popup] Unhandled rejection:', err);
      this.logFriendlyError(err, { failure: 'Unhandled error' });
    });

    window.addEventListener('error', (event) => {
      const err = event.error instanceof Error ? event.error : new Error(event.message);
      console.error('[Popup] Global error:', err);
      this.logFriendlyError(err, { failure: 'Unexpected error' });
    });
  }

  /**
   * Cache DOM elements
   */
  cacheElements() {
    const ids = [
      'statusBadge', 'statusDot', 'statusText',
      'idleState', 'recordingState', 'pausedState',
      'startBtn', 'pauseBtn', 'stopBtn', 'resumeBtn', 'stopPausedBtn',
      'actionCount', 'pausedActionCount',
      'refreshBtn', 'searchInput', 'filterSelect',
      'sessionsList', 'emptyState', 'sessionsPagination',
      'prevPageBtn', 'pageInfo', 'nextPageBtn',
      'statusSection', 'statusList',
      'settingsLink', 'helpLink', 'versionInfo',
      // Settings modal elements
      'settingsModal', 'closeSettingsBtn', 'cancelSettingsBtn',
      'workerUrlInput', 'autoUploadToggle', 'workerUrlError', 'saveSettingsBtn', 'settingsForm',
    ];
    
    for (const id of ids) {
      this.elements[id] = document.getElementById(id);
    }
  }

  /**
   * Bind event listeners
   */
  bindEvents() {
    // Recording controls
    this.elements.startBtn?.addEventListener('click', () => this.handleStartRecording());
    this.elements.pauseBtn?.addEventListener('click', () => this.handlePauseRecording());
    this.elements.stopBtn?.addEventListener('click', () => this.handleStopRecording());
    this.elements.resumeBtn?.addEventListener('click', () => this.handleResumeRecording());
    this.elements.stopPausedBtn?.addEventListener('click', () => this.handleStopRecording());

    // Session list
    this.elements.refreshBtn?.addEventListener('click', () => this.loadHistory());
    this.elements.searchInput?.addEventListener('input', (e) => this.handleSearch(e.target.value));
    this.elements.filterSelect?.addEventListener('change', (e) => this.handleFilterChange(e.target.value));
    this.elements.prevPageBtn?.addEventListener('click', () => this.changePage(this.state.currentPage - 1));
    this.elements.nextPageBtn?.addEventListener('click', () => this.changePage(this.state.currentPage + 1));

    // Footer links (now buttons)
    this.elements.settingsLink?.addEventListener('click', (e) => this.handleSettingsClick(e));
    this.elements.helpLink?.addEventListener('click', (e) => this.handleHelpClick(e));

    // Settings modal
    this.elements.closeSettingsBtn?.addEventListener('click', () => this.closeSettingsModal());
    this.elements.cancelSettingsBtn?.addEventListener('click', () => this.closeSettingsModal());
    this.elements.settingsForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveSettings();
    });
    this.elements.workerUrlInput?.addEventListener('input', () => this.clearWorkerUrlError());

    // Listen for session updates from background
    if (globalThis?.chrome?.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((message) => this.handleBackgroundMessage(message));
    }

    // Keyboard support for session items (Enter/Space to select)
    this._keydownHandler = (e) => this.handleSessionKeydown(e);
    document.addEventListener('keydown', this._keydownHandler);
  }

  /**
   * Handle keydown on session list items for keyboard selection
   * @param {KeyboardEvent} e
   */
  handleSessionKeydown(e) {
    const item = e.target.closest('.session-item');
    if (!item) return;
    
    // Don't intercept keys when focus is on nested buttons/inputs
    if (e.target !== item) return;
    
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const sessionId = item.dataset.sessionId;
      if (sessionId) this.selectSession(sessionId);
    }
  }

  /**
   * Start periodic session updates
   */
  startPeriodicUpdates() {
    // Update active session every 2 seconds
    setInterval(() => this.loadActiveSession(), 2000);
    
    // Retry pending uploads every 30 seconds
    setInterval(() => this.retryPendingUploads(), 30000);
  }

  // ============================================================================
  // BACKGROUND COMMUNICATION
  // ============================================================================

  /**
   * Send message to background script
   * @param {string} type
   * @param {Object} [payload]
   * @returns {Promise<Object>}
   */
  async sendMessage(type, payload = {}) {
    if (!globalThis?.chrome?.runtime?.sendMessage) {
      throw new Error('chrome.runtime.sendMessage not available');
    }
    
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, payload, requestId: `req-${Date.now()}` }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (response?.success) {
          resolve(response.data);
        } else {
          reject(new Error(response?.error || 'Unknown error'));
        }
      });
    });
  }

  /**
   * Handle messages from background
   * @param {Object} message
   */
  handleBackgroundMessage(message) {
    if (message?.type === 'session-update') {
      const { activeSession } = message.payload || {};
      if (activeSession) {
        this.state.activeSession = activeSession;
        this.updateRecordingUI();
      }
    }
  }

  /**
   * Load active session from storage
   */
  async loadActiveSession() {
    if (!globalThis?.chrome?.storage?.session) return;
    
    try {
      const result = await chrome.storage.session.get(STORAGE_KEYS.ACTIVE_SESSION);
      const session = result[STORAGE_KEYS.ACTIVE_SESSION];
      
      if (session) {
        this.state.activeSession = session;
        this.state.mode = session.status === 'recording' ? 'recording' : 
                         session.status === 'paused' ? 'paused' : 'idle';
      } else {
        this.state.activeSession = null;
        if (this.state.mode !== 'uploading' && this.state.mode !== 'exporting') {
          this.state.mode = 'idle';
        }
      }
      
      this.updateRecordingUI();
      this.updateStatusBadge();
    } catch (error) {
      // Log silently to console, but don't spam status log on periodic failures
      console.warn('[Popup] Failed to load active session:', error.message);
      // Only log to UI if this is the initial load (no active session yet) and not a polling retry
      if (!this.state.activeSession && this.state.mode === 'idle') {
        this.logFriendlyError(error, { failure: 'Could not load active session', dedupe: true });
      }
    }
  }

  /**
   * Load session history from storage
   */
  async loadHistory() {
    if (!globalThis?.chrome?.storage?.local) return;
    
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION_HISTORY);
      this.state.history = result[STORAGE_KEYS.SESSION_HISTORY] || [];
      this.state.currentPage = 1;
      this.renderSessionList();
    } catch (error) {
      console.error('[Popup] Failed to load history:', error);
      this.logFriendlyError(error, { failure: 'Could not load session history' });
    }
  }

  /**
   * Load settings from storage
   */
  async loadSettings() {
    if (!globalThis?.chrome?.storage?.local) return;
    
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.CONFIG);
      if (result[STORAGE_KEYS.CONFIG]) {
        this.state.settings = { ...this.state.settings, ...result[STORAGE_KEYS.CONFIG] };
      }
    } catch (error) {
      console.error('[Popup] Failed to load settings:', error);
      this.logFriendlyError(error, { failure: 'Could not load settings' });
    }
  }

  // ============================================================================
  // RECORDING CONTROLS
  // ============================================================================

  /**
   * Handle start recording
   */
  async handleStartRecording() {
    try {
      this.state.mode = 'recording';
      this.updateRecordingUI();
      
      const session = await this.sendMessage(MESSAGE_TYPES.START_RECORDING);
      this.state.activeSession = session;
      this.updateRecordingUI();
      this.updateStatusBadge();
      
      this.addStatusLog({ type: 'info', message: 'Recording started', sessionId: session.id });
    } catch (error) {
      this.state.mode = 'idle';
      this.updateRecordingUI();
      this.logFriendlyError(error, { failure: 'Failed to start recording' });
    }
  }

  /**
   * Handle pause recording
   */
  async handlePauseRecording() {
    try {
      await this.sendMessage(MESSAGE_TYPES.PAUSE_RECORDING);
      this.state.mode = 'paused';
      this.updateRecordingUI();
      this.updateStatusBadge();
      this.addStatusLog({ type: 'info', message: 'Recording paused' });
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Failed to pause recording' });
    }
  }

  /**
   * Handle resume recording
   */
  async handleResumeRecording() {
    try {
      await this.sendMessage(MESSAGE_TYPES.RESUME_RECORDING);
      this.state.mode = 'recording';
      this.updateRecordingUI();
      this.updateStatusBadge();
      this.addStatusLog({ type: 'info', message: 'Recording resumed' });
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Failed to resume recording' });
    }
  }

  /**
   * Handle stop recording
   */
  async handleStopRecording() {
    try {
      const session = await this.sendMessage(MESSAGE_TYPES.STOP_RECORDING);
      this.state.mode = 'idle';
      this.state.activeSession = null;
      this.updateRecordingUI();
      this.updateStatusBadge();
      await this.loadHistory();
      this.addStatusLog({ type: 'success', message: 'Recording stopped', sessionId: session.id });
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Failed to stop recording' });
    }
  }

  /**
   * Update recording UI based on mode
   */
  updateRecordingUI() {
    const { idleState, recordingState, pausedState, actionCount, pausedActionCount } = this.elements;
    const session = this.state.activeSession;
    const actionCountText = session ? `${session.actions.length} action${session.actions.length !== 1 ? 's' : ''}` : '0 actions';

    // Hide all states
    idleState?.classList.add('hidden');
    recordingState?.classList.add('hidden');
    pausedState?.classList.add('hidden');

    // Show current state
    switch (this.state.mode) {
      case 'recording':
        recordingState?.classList.remove('hidden');
        if (actionCount) actionCount.textContent = actionCountText;
        break;
      case 'paused':
        pausedState?.classList.remove('hidden');
        if (pausedActionCount) pausedActionCount.textContent = actionCountText;
        break;
      case 'idle':
      default:
        idleState?.classList.remove('hidden');
        break;
    }

    // Update button states
    if (this.elements.startBtn) this.elements.startBtn.disabled = this.state.mode !== 'idle';
    if (this.elements.pauseBtn) this.elements.pauseBtn.disabled = this.state.mode !== 'recording';
    if (this.elements.stopBtn) this.elements.stopBtn.disabled = this.state.mode !== 'recording';
    if (this.elements.resumeBtn) this.elements.resumeBtn.disabled = this.state.mode !== 'paused';
    if (this.elements.stopPausedBtn) this.elements.stopPausedBtn.disabled = this.state.mode !== 'paused';
  }

  /**
   * Update status badge in header
   */
  updateStatusBadge() {
    const { statusBadge, statusDot, statusText } = this.elements;
    if (!statusBadge || !statusDot || !statusText) return;

    // Remove all status classes
    statusBadge.classList.remove('recording', 'paused', 'uploading', 'offline');

    switch (this.state.mode) {
      case 'recording':
        statusBadge.classList.add('recording');
        statusText.textContent = 'Recording';
        break;
      case 'paused':
        statusBadge.classList.add('paused');
        statusText.textContent = 'Paused';
        break;
      case 'uploading':
        statusBadge.classList.add('uploading');
        statusText.textContent = 'Uploading';
        break;
      case 'exporting':
        statusBadge.classList.add('uploading'); // reuse uploading style
        statusText.textContent = 'Exporting';
        break;
      default:
        // Check for pending uploads
        this.checkPendingUploads().then(count => {
          if (count > 0) {
            statusBadge.classList.add('offline');
            statusText.textContent = `${count} Pending`;
          } else {
            statusText.textContent = 'Idle';
          }
        });
        break;
    }
  }

  /**
   * Check pending uploads count
   * @returns {Promise<number>}
   */
  async checkPendingUploads() {
    if (!globalThis?.chrome?.storage?.local) return 0;
    
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
      return (result[STORAGE_KEYS.PENDING_UPLOADS] || []).length;
    } catch {
      return 0;
    }
  }

  // ============================================================================
  // SESSION LIST RENDERING
  // ============================================================================

  /**
   * Handle search input
   * @param {string} query
   */
  handleSearch(query) {
    this.state.searchQuery = query;
    this.state.currentPage = 1;
    this.renderSessionList();
  }

  /**
   * Handle filter change
   * @param {string} filter
   */
  handleFilterChange(filter) {
    this.state.statusFilter = filter;
    this.state.currentPage = 1;
    this.renderSessionList();
  }

  /**
   * Change page
   * @param {number} page
   */
  changePage(page) {
    const totalPages = this.state.getTotalPages();
    if (page >= 1 && page <= totalPages) {
      this.state.currentPage = page;
      this.renderSessionList();
    }
  }

  /**
   * Render session list
   */
  renderSessionList() {
    const { sessionsList, emptyState, sessionsPagination, prevPageBtn, pageInfo, nextPageBtn } = this.elements;
    if (!sessionsList) return;

    const sessions = this.state.getFilteredSessions();
    const totalPages = this.state.getTotalPages();

    if (sessions.length === 0) {
      sessionsList.innerHTML = '';
      emptyState?.classList.remove('hidden');
      sessionsPagination?.classList.add('hidden');
      return;
    }

    emptyState?.classList.add('hidden');
    sessionsPagination?.classList.remove('hidden');

    sessionsList.innerHTML = sessions.map(session => this.renderSessionItem(session)).join('');

    // Bind session item actions
    sessionsList.querySelectorAll('.session-action-btn.export-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sessionId = btn.dataset.sessionId;
        this.exportSession(sessionId, EXPORT_FORMATS.GHERKIN);
      });
    });

    sessionsList.querySelectorAll('.session-action-btn.upload-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sessionId = btn.dataset.sessionId;
        this.uploadSession(sessionId);
      });
    });

    sessionsList.querySelectorAll('.session-action-btn.delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sessionId = btn.dataset.sessionId;
        this.deleteSession(sessionId);
      });
    });

    // Session item click (for selection)
    sessionsList.querySelectorAll('.session-item').forEach(item => {
      item.addEventListener('click', () => {
        const sessionId = item.dataset.sessionId;
        this.selectSession(sessionId);
      });
    });

    // Pagination
    if (prevPageBtn) {
      prevPageBtn.disabled = this.state.currentPage <= 1;
    }
    if (nextPageBtn) {
      nextPageBtn.disabled = this.state.currentPage >= totalPages;
    }
    if (pageInfo) {
      pageInfo.textContent = `Page ${this.state.currentPage} of ${totalPages}`;
    }
  }

  /**
   * Render single session item
   * @param {Session} session
   * @returns {string}
   */
  renderSessionItem(session) {
    const statusClass = session.status;
    const actionCount = session.actions?.length || 0;
    const screenshotCount = session.screenshots?.length || 0;
    const date = new Date(session.updatedAt).toLocaleDateString();
    const time = new Date(session.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const isSelected = this.state.selectedSessions.has(session.id);

    return `
      <div class="session-item ${statusClass} ${isSelected ? 'selected' : ''}" 
           data-session-id="${session.id}" 
           role="listitem"
           tabindex="0"
           aria-current="${isSelected ? 'true' : 'false'}">
        <div class="session-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
            <path d="M9 11l3 3L22 4"/>
          </svg>
        </div>
        <div class="session-info">
          <div class="session-name">
            ${this.escapeHtml(session.name)}
            <span class="session-status ${statusClass}">${statusClass}</span>
          </div>
          <div class="session-meta">
            <span class="session-action-count">${actionCount} actions</span>
            ${screenshotCount > 0 ? `<span class="session-screenshot-count">${screenshotCount} screenshots</span>` : ''}
            <span class="session-date">${date} ${time}</span>
          </div>
        </div>
        <div class="session-actions">
          <button class="session-action-btn export-btn" 
                  data-session-id="${session.id}" 
                  aria-label="Export as Gherkin"
                  title="Export as .feature">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/>
              <line x1="16" y1="17" x2="8" y2="17"/>
              <polyline points="10 9 9 9 8 9"/>
            </svg>
          </button>
          <button class="session-action-btn upload-btn" 
                  data-session-id="${session.id}" 
                  aria-label="Upload to Worker"
                  title="Upload to QA Pipeline">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="17 8 12 3 7 8"/>
              <line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
          </button>
          <button class="session-action-btn delete-btn" 
                  data-session-id="${session.id}" 
                  aria-label="Delete session"
                  title="Delete">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  /**
   * Select a session (for future multi-select)
   * @param {string} sessionId
   */
  selectSession(sessionId) {
    if (this.state.selectedSessions.has(sessionId)) {
      this.state.selectedSessions.delete(sessionId);
    } else {
      this.state.selectedSessions.add(sessionId);
    }
    this.renderSessionList();
  }

  /**
   * Delete a session
   * @param {string} sessionId
   */
  async deleteSession(sessionId) {
    if (!confirm('Delete this session? This cannot be undone.')) return;

    try {
      await this.sendMessage(MESSAGE_TYPES.DELETE_SESSION, { sessionId });
      await this.loadHistory();
      this.addStatusLog({ type: 'success', message: 'Session deleted', sessionId });
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Failed to delete session', sessionId });
    }
  }

  // ============================================================================
  // EXPORT FUNCTIONS
  // ============================================================================

  /**
   * Export session in specified format
   * @param {string} sessionId
   * @param {string} format
   */
  async exportSession(sessionId, format) {
    try {
      this.state.mode = 'exporting';
      this.updateStatusBadge();
      this.addStatusLog({ type: 'info', message: `Exporting as ${format}...`, sessionId });

      const session = await this.getSession(sessionId);
      if (!session) throw new Error('Session not found');

      let result;
      let filename;
      let mimeType;

      switch (format) {
        case EXPORT_FORMATS.GHERKIN:
          result = generateGherkin(session);
          filename = `${this.sanitizeFilename(session.name)}.feature`;
          mimeType = 'text/plain';
          break;
        case EXPORT_FORMATS.PLAYWRIGHT:
          result = generatePlaywright(session);
          filename = `${this.sanitizeFilename(session.name)}.spec.ts`;
          mimeType = 'text/typescript';
          break;
        case EXPORT_FORMATS.CYPRESS:
          result = generateCypress(session);
          filename = `${this.sanitizeFilename(session.name)}.cy.js`;
          mimeType = 'text/javascript';
          break;
        case EXPORT_FORMATS.JIRA:
          result = generateJiraReport({ 
            session, 
            failure: { 
              scenarioId: 'unknown', 
              stepId: 'unknown', 
              actualResult: 'Test failed', 
              error: 'Assertion error' 
            } 
          });
          filename = `${this.sanitizeFilename(session.name)}-bug-report.md`;
          mimeType = 'text/markdown';
          break;
        case EXPORT_FORMATS.ZIP:
          await this.exportAsZip(session);
          this.state.mode = 'idle';
          this.updateStatusBadge();
          this.addStatusLog({ type: 'success', message: 'ZIP export downloaded', sessionId });
          return;
        default:
          throw new Error(`Unknown export format: ${format}`);
      }

      // Handle JIRA format which returns markdown directly, not files array
      const fileContent = format === EXPORT_FORMATS.JIRA ? result.markdown : result.files[0].content;
      this.downloadFile(fileContent, filename, mimeType, { sessionId });
      
      // Update session with export reference
      session.exports = session.exports || {};
      session.exports[format] = {
        key: `exports/${session.id}/${filename}`,
        bucket: 'qa-harness-artifacts',
        contentType: mimeType,
        size: new Blob([fileContent]).size,
        uploadedAt: Date.now(),
      };
      session.status = SESSION_STATUSES.EXPORTED;
      await this.saveSessionToHistory(session);
      await this.loadHistory();

      this.state.mode = 'idle';
      this.updateStatusBadge();
      this.addStatusLog({ 
        type: 'success', 
        message: `Exported as ${format.toUpperCase()}`, 
        sessionId,
        details: `${result.warnings?.length || 0} warnings`
      });

      // Show warnings if any
      if (result.warnings?.length) {
        result.warnings.forEach(w => this.addStatusLog({ type: 'warning', message: w, sessionId }));
      }
    } catch (error) {
      this.state.mode = 'idle';
      this.updateStatusBadge();
      this.logFriendlyError(error, { failure: 'Export failed', sessionId });
    }
  }

  /**
   * Export session as ZIP with all formats
   * @param {Session} session
   */
  async exportAsZip(session) {
    try {
      this.addStatusLog({ type: 'info', message: 'Creating ZIP archive...', sessionId: session.id });

      const gherkin = generateGherkin(session);
      const playwright = generatePlaywright(session);
      const cypress = generateCypress(session);
      const jira = generateJiraReport({ 
        session, 
        failure: { scenarioId: 'unknown', stepId: 'unknown', actualResult: 'Test failed', error: 'Assertion error' } 
      });

      // Create ZIP using JSZip-like approach (using native compression if available)
      // For simplicity, we'll download multiple files
      const baseName = this.sanitizeFilename(session.name);
      
      this.downloadFile(gherkin.files[0].content, `${baseName}.feature`, 'text/plain');
      this.downloadFile(playwright.files[0].content, `${baseName}.spec.ts`, 'text/typescript');
      this.downloadFile(cypress.files[0].content, `${baseName}.cy.js`, 'text/javascript');
      this.downloadFile(jira.markdown, `${baseName}-bug-report.md`, 'text/markdown');

      // Also create a manifest
      const manifest = {
        sessionId: session.id,
        sessionName: session.name,
        exportedAt: new Date().toISOString(),
        formats: ['gherkin', 'playwright', 'cypress', 'jira'],
        warnings: [
          ...gherkin.warnings,
          ...playwright.warnings,
          ...cypress.warnings,
        ],
      };
      this.downloadFile(JSON.stringify(manifest, null, 2), `${baseName}-manifest.json`, 'application/json');

      // Update session
      session.exports = session.exports || {};
      session.exports.gherkin = { key: `exports/${session.id}/${baseName}.feature`, bucket: 'qa-harness-artifacts', contentType: 'text/plain', size: gherkin.files[0].content.length, uploadedAt: Date.now() };
      session.exports.playwright = { key: `exports/${session.id}/${baseName}.spec.ts`, bucket: 'qa-harness-artifacts', contentType: 'text/typescript', size: playwright.files[0].content.length, uploadedAt: Date.now() };
      session.exports.cypress = { key: `exports/${session.id}/${baseName}.cy.js`, bucket: 'qa-harness-artifacts', contentType: 'text/javascript', size: cypress.files[0].content.length, uploadedAt: Date.now() };
      session.exports.jiraReport = { key: `exports/${session.id}/${baseName}-bug-report.md`, bucket: 'qa-harness-artifacts', contentType: 'text/markdown', size: jira.markdown.length, uploadedAt: Date.now() };
      session.status = SESSION_STATUSES.EXPORTED;
      await this.saveSessionToHistory(session);
    } catch (error) {
      throw new Error(`ZIP export failed: ${error.message}`);
    }
  }

  /**
   * Download file using Chrome downloads API with fallback
   * @param {string} content
   * @param {string} filename
   * @param {string} mimeType
   * @param {object} [options]
   * @param {string} [options.sessionId]
   */
  downloadFile(content, filename, mimeType, options = {}) {
    const { sessionId } = options;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    
    try {
      chrome.downloads.download({
        url,
        filename: `qa-harness/${filename}`,
        saveAs: false,
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          console.warn('[Popup] Download API failed, using fallback:', chrome.runtime.lastError);
          this.addStatusLog({ 
            type: 'warning', 
            message: `Download failed — trying alternative save method.`, 
            sessionId 
          });
          // Fallback: trigger click on anchor
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    } catch (error) {
      // Sync error (e.g. downloads API unavailable)
      console.warn('[Popup] Download API unavailable, using fallback:', error);
      this.addStatusLog({ 
        type: 'warning', 
        message: `Download failed — trying alternative save method.`, 
        sessionId 
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  /**
   * Get session by ID (from active or history)
   * @param {string} sessionId
   * @returns {Promise<Session|null>}
   */
  async getSession(sessionId) {
    if (this.state.activeSession && this.state.activeSession.id === sessionId) {
      return this.state.activeSession;
    }
    return this.state.history.find(s => s.id === sessionId) || null;
  }

  /**
   * Save session to history
   * @param {Session} session
   */
  async saveSessionToHistory(session) {
    const history = [...this.state.history];
    const index = history.findIndex(s => s.id === session.id);
    if (index >= 0) {
      history[index] = session;
    } else {
      history.unshift(session);
    }
    // Limit history
    if (history.length > this.state.settings.maxHistory) {
      history.length = this.state.settings.maxHistory;
    }
    if (globalThis?.chrome?.storage?.local) {
      await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_HISTORY]: history });
    }
    this.state.history = history;
  }

  // ============================================================================
  // UPLOAD TO WORKER
  // ============================================================================

  /**
   * Upload session to worker for pipeline processing
   * @param {string} sessionId
   */
  async uploadSession(sessionId) {
    try {
      this.state.mode = 'uploading';
      this.updateStatusBadge();
      this.addStatusLog({ type: 'info', message: 'Uploading to QA Pipeline...', sessionId });

      const session = await this.getSession(sessionId);
      if (!session) throw new Error('Session not found');

      const job = await this.uploadWithRetry(session);
      
      this.state.mode = 'idle';
      this.updateStatusBadge();
      this.addStatusLog({ 
        type: 'success', 
        message: 'Upload successful - Pipeline started', 
        sessionId,
        details: `Job ID: ${job.id}`
      });
    } catch (error) {
      this.state.mode = 'idle';
      this.updateStatusBadge();
      this.logFriendlyError(error, { failure: 'Upload failed', sessionId });
    }
  }

  /**
   * Upload with exponential backoff retry
   * @param {Session} session
   * @returns {Promise<Object>}
   */
  async uploadWithRetry(session) {
    const base = this.state.settings.uploadEndpoint.replace(/\/api\/?$/, '');
    const endpoint = `${base}/upload/session`;
    const payload = { session, timestamp: Date.now() };
    let lastError;

    for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          // Throw an error with HTTP status for classifyError to pick up
          const err = new Error(`HTTP ${response.status}: ${response.statusText}`);
          err.status = response.status;
          throw err;
        }

        const job = await response.json();
        
        // Remove from pending on success
        await this.removePendingUpload(session.id);
        return job;
      } catch (error) {
        lastError = error;
        console.warn(`[Popup] Upload attempt ${attempt + 1} failed:`, error.message);

        if (attempt < MAX_RETRY_ATTEMPTS) {
          const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt) + Math.random() * 1000;
          this.addStatusLog({ 
            type: 'warning', 
            message: `Upload retry ${attempt + 1}/${MAX_RETRY_ATTEMPTS} in ${Math.round(delay/1000)}s...`, 
            sessionId: session.id 
          });
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    // All retries failed - store for later
    await this.addPendingUpload(session.id, payload);
    throw lastError;
  }

  /**
   * Add session to pending uploads
   * @param {string} sessionId
   * @param {Object} payload
   */
  async addPendingUpload(sessionId, payload) {
    if (!globalThis?.chrome?.storage?.local) return;
    
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
      const pending = result[STORAGE_KEYS.PENDING_UPLOADS] || [];
      
      if (!pending.find(p => p.sessionId === sessionId)) {
        pending.push({ sessionId, payload, addedAt: Date.now(), attempts: 0 });
        await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_UPLOADS]: pending });
      }
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Could not queue upload for retry' });
    }
    
    this.updateStatusBadge();
  }

  /**
   * Remove session from pending uploads
   * @param {string} sessionId
   */
  async removePendingUpload(sessionId) {
    if (!globalThis?.chrome?.storage?.local) return;
    
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
      const pending = (result[STORAGE_KEYS.PENDING_UPLOADS] || []).filter(p => p.sessionId !== sessionId);
      await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_UPLOADS]: pending });
    } catch (error) {
      console.warn('[Popup] Failed to remove pending upload:', error);
    }
    this.updateStatusBadge();
  }

  /**
   * Retry all pending uploads
   */
  async retryPendingUploads() {
    if (!globalThis?.chrome?.storage?.local) return;
    
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.PENDING_UPLOADS);
      const pending = result[STORAGE_KEYS.PENDING_UPLOADS] || [];
      
      if (pending.length === 0) return;

      this.addStatusLog({ type: 'info', message: `Retrying ${pending.length} pending upload(s)...` });

      for (const item of pending) {
        try {
          await this.uploadWithRetry(item.payload.session);
        } catch (error) {
          this.logFriendlyError(error, { failure: 'Retry failed', sessionId: item.sessionId, dedupe: true });
          item.attempts++;
        }
      }
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Could not retry pending uploads', dedupe: true });
    }
  }

  // ============================================================================
  // SETTINGS & HELP
  // ============================================================================

  /**
   * Handle settings link click
   * @param {Event} e
   */
  handleSettingsClick(e) {
    e.preventDefault();
    this.openSettingsModal();
  }

  /**
   * Handle help link click
   * @param {Event} e
   */
  handleHelpClick(e) {
    e.preventDefault();
    try {
      chrome.tabs.create({ url: 'https://github.com/qa-harness/extension/wiki' });
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Could not open help page' });
    }
  }

  /**
   * Open the settings modal dialog with focus trap and focus restore
   */
  openSettingsModal() {
    const modal = this.elements.settingsModal;
    const dialog = modal?.querySelector('.settings-dialog');
    if (!modal || !dialog) return;

    // Save current focus to restore on close
    this._focusedBeforeModal = document.activeElement;

    // Populate form with current settings
    const urlInput = this.elements.workerUrlInput;
    const autoUpload = this.elements.autoUploadToggle;
    if (urlInput) urlInput.value = this.state.settings.uploadEndpoint || '';
    if (autoUpload) autoUpload.checked = !!this.state.settings.autoUpload;
    this.clearWorkerUrlError();

    // Show modal
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');

    // Focus trap setup
    const focusableElements = dialog.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const firstFocusable = focusableElements[0];
    const lastFocusable = focusableElements[focusableElements.length - 1];

    // Focus first focusable element (worker URL input)
    setTimeout(() => firstFocusable?.focus(), 0);

    // Trap focus within dialog
    this._focusTrapHandler = (e) => {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === firstFocusable) {
          e.preventDefault();
          lastFocusable?.focus();
        }
      } else {
        if (document.activeElement === lastFocusable) {
          e.preventDefault();
          firstFocusable?.focus();
        }
      }
    };
    dialog.addEventListener('keydown', this._focusTrapHandler);

    // Escape key to close
    this._modalEscapeHandler = (e) => {
      if (e.key === 'Escape') {
        this.closeSettingsModal();
      }
    };
    dialog.addEventListener('keydown', this._modalEscapeHandler);
  }

  /**
   * Close settings modal and restore focus
   */
  closeSettingsModal() {
    const modal = this.elements.settingsModal;
    const dialog = modal?.querySelector('.settings-dialog');
    if (!modal) return;

    // Remove focus trap handlers
    if (dialog && this._focusTrapHandler) {
      dialog.removeEventListener('keydown', this._focusTrapHandler);
      this._focusTrapHandler = null;
    }
    if (dialog && this._modalEscapeHandler) {
      dialog.removeEventListener('keydown', this._modalEscapeHandler);
      this._modalEscapeHandler = null;
    }

    // Hide modal
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');

    // Restore focus
    if (this._focusedBeforeModal && typeof this._focusedBeforeModal.focus === 'function') {
      this._focusedBeforeModal.focus();
    }
    this._focusedBeforeModal = null;
  }

  /**
   * Clear worker URL error display
   */
  clearWorkerUrlError() {
    const errorEl = this.elements.workerUrlError;
    const input = this.elements.workerUrlInput;
    if (errorEl) {
      errorEl.classList.add('hidden');
      errorEl.textContent = '';
    }
    if (input) input.removeAttribute('aria-invalid');
  }

  /**
   * Show worker URL error
   * @param {string} message
   */
  showWorkerUrlError(message) {
    const errorEl = this.elements.workerUrlError;
    const input = this.elements.workerUrlInput;
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
    }
    if (input) input.setAttribute('aria-invalid', 'true');
  }

  /**
   * Save settings from modal form
   */
  async saveSettings() {
    const workerUrl = this.elements.workerUrlInput?.value?.trim();
    const autoUpload = this.elements.autoUploadToggle?.checked;

    // Validate URL
    if (!workerUrl) {
      this.showWorkerUrlError('Worker URL is required');
      return;
    }
    let parsedUrl;
    try {
      parsedUrl = new URL(workerUrl);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
      // Warn if not https in production (but allow http for localhost)
      if (parsedUrl.protocol !== 'https:' && !parsedUrl.hostname.includes('localhost') && !parsedUrl.hostname.includes('127.0.0.1')) {
        // Soft warn: allow but show hint
      }
    } catch {
      this.showWorkerUrlError('Enter a valid URL starting with https:// (e.g. https://your-worker.workers.dev/api)');
      return;
    }

    try {
      this.state.settings.uploadEndpoint = workerUrl;
      this.state.settings.autoUpload = autoUpload;
      
      await chrome.storage.local.set({ [STORAGE_KEYS.CONFIG]: this.state.settings });
      
      this.addStatusLog({ type: 'success', message: 'Settings saved' });
      
      // Close modal
      this.closeSettingsModal();
    } catch (error) {
      this.logFriendlyError(error, { failure: 'Failed to save settings' });
    }
  }

  // ============================================================================
  // STATUS LOG RENDERING
  // ============================================================================

  /**
   * Render status log
   */
  renderStatusLog() {
    const { statusList, statusSection } = this.elements;
    if (!statusList) return;

    // Show the status section whenever there are entries
    if (this.state.statusLog.length > 0 && statusSection) {
      statusSection.classList.remove('hidden');
    }

    if (this.state.statusLog.length === 0) {
      statusList.innerHTML = '<div class="status-item"><div class="status-content"><div class="status-details">No activity yet</div></div></div>';
      return;
    }

    statusList.innerHTML = this.state.statusLog.map(entry => this.renderStatusEntry(entry)).join('');
  }

  /**
   * Render single status entry
   * @param {Object} entry
   * @returns {string}
   */
  renderStatusEntry(entry) {
    const time = new Date(entry.timestamp).toLocaleTimeString();
    const iconMap = { info: 'info', success: 'success', warning: 'pending', error: 'error' };
    const icon = iconMap[entry.type] || 'info';

    return `
      <div class="status-item">
        <div class="status-icon ${icon}" aria-hidden="true">
          ${this.getStatusIcon(icon)}
        </div>
        <div class="status-content">
          <div class="status-message">${this.escapeHtml(entry.message)}</div>
          <div class="status-details">
            ${entry.sessionId ? `Session: ${entry.sessionId} • ` : ''}${time}
            ${entry.details ? ` — ${this.escapeHtml(entry.details)}` : ''}
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Get SVG icon for status type
   * @param {string} type
   * @returns {string}
   */
  getStatusIcon(type) {
    switch (type) {
      case 'success':
        return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>';
      case 'error':
        return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
      case 'pending':
        return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
      case 'info':
      default:
        return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
    }
  }

  // ============================================================================
  // ERROR HANDLING HELPERS
  // ============================================================================

  /**
   * Log a friendly error to the status log with deduping for repeated errors
   * @param {Error|any} error
   * @param {object} [options]
   * @param {string} [options.failure] - Short action description, e.g. "Upload failed"
   * @param {string} [options.sessionId]
   * @param {boolean} [options.dedupe] - Deduplicate identical errors within ERROR_LOG_DEDUPE_MS
   */
  logFriendlyError(error, options = {}) {
    const { failure = '', sessionId, dedupe = false } = options;
    const friendly = classifyError(error);
    
    const message = failure ? `${failure}: ${friendly.message}` : `${friendly.title}: ${friendly.message}`;
    
    // Dedupe identical consecutive errors (e.g. polling failures)
    if (dedupe) {
      const logKey = `${friendly.kind}|${friendly.message}`;
      const now = Date.now();
      const lastAt = this.state._recentErrorLog.get(logKey) || 0;
      if (now - lastAt < ERROR_LOG_DEDUPE_MS) {
        return; // skip
      }
      this.state._recentErrorLog.set(logKey, now);
    }

    this.addStatusLog({ type: 'error', message, sessionId, details: friendly.hint });
  }

  // ============================================================================
  // MAIN RENDER
  // ============================================================================

  /**
   * Main render function
   */
  render() {
    this.updateRecordingUI();
    this.updateStatusBadge();
    this.renderSessionList();
    this.renderStatusLog();
    
    // Version
    if (this.elements.versionInfo) {
      try {
        const manifest = chrome.runtime.getManifest();
        this.elements.versionInfo.textContent = `v${manifest.version}`;
      } catch {
        this.elements.versionInfo.textContent = 'v1.0.0';
      }
    }
  }

  // ============================================================================
  // UTILITIES
  // ============================================================================

  /**
   * Escape HTML
   * @param {string} str
   * @returns {string}
   */
  escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Sanitize filename
   * @param {string} name
   * @returns {string}
   */
  sanitizeFilename(name) {
    return String(name || 'session')
      .replace(/[^a-z0-9_-]/gi, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100);
  }

  /**
   * Add status log entry and re-render
   * @param {Object} entry
   */
  addStatusLog(entry) {
    this.state.addStatusLog(entry);
    this.renderStatusLog();
  }
}

// ============================================================================
// INITIALIZE ON DOM READY
// ============================================================================

let controllerInstance = null;

/**
 * Initialize the popup controller
 * @returns {PopupController}
 */
export function initPopup() {
  if (!controllerInstance) {
    controllerInstance = new PopupController();
  }
  return controllerInstance;
}

/**
 * Get the controller instance (for testing)
 * @returns {PopupController|null}
 */
export function getController() {
  return controllerInstance;
}

/**
 * Reset the controller instance (for testing)
 */
export function resetPopup() {
  controllerInstance = null;
}

// Auto-initialize when DOM is ready (for production)
if (typeof document !== 'undefined' && document.readyState !== 'loading') {
  initPopup();
} else if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initPopup);
}

// Export for potential testing
export { PopupController, PopupState };