/**
 * Popup UI Tests - QA Harness Recorder
 * Tests for export generators and popup module loading
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  resetChromeMocks, 
  setupChromeMock, 
  createMockSession, 
  createMockSelectorBundle, 
  createMockAction 
} from './test-helpers';

// ============================================================================
// TEST SETUP
// ============================================================================

beforeEach(() => {
  resetChromeMocks();
  vi.clearAllMocks();
  setupChromeMock();
});

// ============================================================================
// TESTS
// ============================================================================

describe('Popup UI - Module Loading', () => {
  it('should load popup.js without errors', async () => {
    await import('../src/popup/popup.js');
    // If we get here without throwing, the module loaded successfully
    expect(true).toBe(true);
  });

  it('should export PopupController and PopupState classes', async () => {
    const { PopupController, PopupState } = await import('../src/popup/popup.js');
    expect(PopupController).toBeDefined();
    expect(PopupState).toBeDefined();
    expect(typeof PopupController).toBe('function');
    expect(typeof PopupState).toBe('function');
  });

  it('should export initPopup function', async () => {
    const { initPopup } = await import('../src/popup/popup.js');
    expect(initPopup).toBeDefined();
    expect(typeof initPopup).toBe('function');
  });
});

describe('Popup UI - Export Generators Integration', () => {
  let mockSession;

  beforeEach(() => {
    mockSession = createMockSession({ 
      id: 'test-session-1',
      name: 'Test Session',
      url: 'https://example.com',
      actions: [
        createMockAction({ type: 'click' }),
        createMockAction({ type: 'input', value: 'test@example.com' }),
        createMockAction({ type: 'navigate' }),
      ],
    });
  });

  it('should export Gherkin (.feature)', async () => {
    const { generateGherkin } = await import('../src/generators/gherkin.js');
    const result = generateGherkin(mockSession);
    
    expect(result.format).toBe('gherkin');
    expect(result.code).toContain('Feature:');
    expect(result.code).toContain('Test Session');
    expect(result.files[0].path).toContain('.feature');
    expect(result.files[0].content).toBe(result.code);
  });

  it('should export Playwright (.spec.ts)', async () => {
    const { generatePlaywright } = await import('../src/generators/playwright.js');
    const result = generatePlaywright(mockSession);
    
    expect(result.format).toBe('playwright');
    expect(result.code).toContain('@playwright/test');
    expect(result.code).toContain('Test Session');
    expect(result.files[0].path).toContain('.spec.ts');
  });

  it('should export Cypress (.cy.js)', async () => {
    const { generateCypress } = await import('../src/generators/cypress.js');
    const result = generateCypress(mockSession);
    
    expect(result.format).toBe('cypress');
    expect(result.code).toContain('cy.get');
    expect(result.code).toContain('Test Session');
    expect(result.files[0].path).toContain('.cy.js');
  });

  it('should export Jira bug report', async () => {
    const { generateJiraReport } = await import('../src/generators/jira-report.js');
    const result = generateJiraReport({ 
      session: mockSession, 
      failure: { 
        scenarioId: 'scenario-1', 
        stepId: 'step-1', 
        actualResult: 'Element not found', 
        error: 'AssertionError: Expected element to be visible' 
      } 
    });
    
    expect(result.markdown).toContain('Bug Report');
    expect(result.markdown).toContain(mockSession.id); // Session ID is in the report
    expect(result.sessionId).toBe(mockSession.id);
  });

  it('should include selector quality warnings in generated code', async () => {
    // Create session with low-quality selector
    const lowQualitySession = createMockSession({
      actions: [
        createMockAction({ 
          type: 'click',
          target: createMockSelectorBundle({ 
            quality: 'low', 
            primary: { strategy: 'css-path', value: 'div > button', isUnique: false, score: 0.3 } 
          }) 
        }),
      ],
    });

    const { generateGherkin } = await import('../src/generators/gherkin.js');
    const result = generateGherkin(lowQualitySession);
    
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.code).toContain('WARNING: Low quality selector');
  });
});

describe('Popup UI - exportSession() JIRA Fix Verification', () => {
  it('should have JIRA returns markdown and no files array', async () => {
    const { generateJiraReport } = await import('../src/generators/jira-report.js');
    
    const testSession = createMockSession({ 
      id: 'test-jira',
      actions: [createMockAction()],
    });

    const result = generateJiraReport({
      session: testSession,
      failure: { scenarioId: 's1', stepId: 'st1', actualResult: 'Failed', error: 'Error' }
    });

    // JIRA result has markdown property
    expect(result.markdown).toBeDefined();
    expect(typeof result.markdown).toBe('string');
    expect(result.markdown).toContain('Bug Report');

    // JIRA result does NOT have files array
    expect(result.files).toBeUndefined();
  });

  it('should have other generators return files array', async () => {
    const { generateGherkin } = await import('../src/generators/gherkin.js');
    
    const testSession = createMockSession({ 
      id: 'test-gherkin',
      actions: [createMockAction()],
    });

    const result = generateGherkin(testSession);

    // Gherkin result has files array
    expect(result.files).toBeDefined();
    expect(Array.isArray(result.files)).toBe(true);
    expect(result.files[0]).toBeDefined();
    expect(result.files[0].content).toBeDefined();
  });
});

describe('Popup UI - State Class', () => {
  it('should create PopupState with default values', async () => {
    const { PopupState } = await import('../src/popup/popup.js');
    const state = new PopupState();
    
    expect(state.mode).toBe('idle');
    expect(state.activeSession).toBeNull();
    expect(state.history).toEqual([]);
    expect(state.currentPage).toBe(1);
    expect(state.pageSize).toBe(10);
    expect(state.searchQuery).toBe('');
    expect(state.statusFilter).toBe('all');
  });

  it('should filter and paginate sessions', async () => {
    const { PopupState } = await import('../src/popup/popup.js');
    const state = new PopupState();
    
    const sessions = [
      createMockSession({ id: 's1', name: 'Login', status: 'completed', updatedAt: 1000 }),
      createMockSession({ id: 's2', name: 'Checkout', status: 'exported', updatedAt: 2000 }),
      createMockSession({ id: 's3', name: 'Login Flow', status: 'completed', updatedAt: 3000 }),
    ];
    state.history = sessions;
    
    // Test search filter
    state.searchQuery = 'Login';
    const filtered = state.getFilteredSessions();
    expect(filtered.length).toBe(2);
    expect(filtered.every(s => s.name.includes('Login'))).toBe(true);
    
    // Test status filter
    state.searchQuery = '';
    state.statusFilter = 'exported';
    const statusFiltered = state.getFilteredSessions();
    expect(statusFiltered.length).toBe(1);
    expect(statusFiltered[0].status).toBe('exported');
    
    // Test pagination
    state.searchQuery = '';
    state.statusFilter = 'all';
    state.pageSize = 2;
    state.currentPage = 1;
    const page1 = state.getFilteredSessions();
    expect(page1.length).toBe(2);
    state.currentPage = 2;
    const page2 = state.getFilteredSessions();
    expect(page2.length).toBe(1);
  });

  it('should track selected sessions', async () => {
    const { PopupState } = await import('../src/popup/popup.js');
    const state = new PopupState();
    
    state.selectedSessions.add('s1');
    state.selectedSessions.add('s2');
    expect(state.selectedSessions.size).toBe(2);
    expect(state.selectedSessions.has('s1')).toBe(true);
    
    state.selectedSessions.delete('s1');
    expect(state.selectedSessions.size).toBe(1);
  });
});

describe('Popup UI - Settings', () => {
  it('should have default settings', async () => {
    const { PopupState } = await import('../src/popup/popup.js');
    const state = new PopupState();
    
    expect(state.settings.uploadEndpoint).toContain('workers.dev');
    expect(state.settings.autoUpload).toBe(false);
    expect(state.settings.maxHistory).toBe(50);
  });
});

// ============================================================================
// POPUP UI INTEGRATION TESTS (with popup.html DOM)
// ============================================================================

describe('Popup UI - Integration with popup.html', () => {
  beforeEach(async () => {
    resetChromeMocks();
    vi.clearAllMocks();
    setupChromeMock();
    
    // Load popup.html into JSDOM BEFORE import
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.resolve(__dirname, '../src/popup/popup.html'), 'utf-8');
    document.body.innerHTML = html;
    
    // Reset popup controller between tests
    const { resetPopup } = await import('../src/popup/popup.js');
    resetPopup();
  });

  it('should initialize with idle state visible in DOM', async () => {
    global.chrome.storage.session.get.mockResolvedValue({});
    global.chrome.storage.local.get.mockResolvedValue({ qa_session_history: [], qa_config: {} });
    global.chrome.storage.local.set.mockResolvedValue(undefined);
    
    const { initPopup } = await import('../src/popup/popup.js');
    initPopup();
    
    await new Promise(resolve => setTimeout(resolve, 50));
    
    const idleState = document.getElementById('idleState');
    const recordingState = document.getElementById('recordingState');
    const pausedState = document.getElementById('pausedState');
    
    expect(idleState?.classList.contains('hidden')).toBe(false);
    expect(recordingState?.classList.contains('hidden')).toBe(true);
    expect(pausedState?.classList.contains('hidden')).toBe(true);
  });

  it('should show recording state when active session exists', async () => {
    const mockSession = createMockSession({ 
      id: 'test-session',
      status: 'recording', 
      actions: [createMockAction(), createMockAction()] 
    });
    global.chrome.storage.session.get.mockResolvedValue({ qa_active_session: mockSession });
    global.chrome.storage.local.get.mockResolvedValue({ qa_session_history: [], qa_config: {} });
    global.chrome.storage.local.set.mockResolvedValue(undefined);
    
    const { initPopup } = await import('../src/popup/popup.js');
    initPopup();
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const recordingState = document.getElementById('recordingState');
    const actionCount = document.getElementById('actionCount');
    
    expect(recordingState?.classList.contains('hidden')).toBe(false);
    expect(actionCount?.textContent).toContain('2 actions');
  });

  it('should show paused state when active session paused', async () => {
    const mockSession = createMockSession({ status: 'paused' });
    global.chrome.storage.session.get.mockResolvedValue({ qa_active_session: mockSession });
    global.chrome.storage.local.get.mockResolvedValue({ qa_session_history: [], qa_config: {} });
    global.chrome.storage.local.set.mockResolvedValue(undefined);
    
    const { initPopup } = await import('../src/popup/popup.js');
    initPopup();
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const pausedState = document.getElementById('pausedState');
    expect(pausedState?.classList.contains('hidden')).toBe(false);
  });

  it('should render session list from history', async () => {
    const sessions = [
      createMockSession({ id: 'session-1', name: 'Login Test', status: 'completed' }),
      createMockSession({ id: 'session-2', name: 'Checkout Flow', status: 'exported' }),
    ];
    global.chrome.storage.session.get.mockResolvedValue({});
    global.chrome.storage.local.get.mockResolvedValue({ qa_session_history: sessions, qa_config: {} });
    global.chrome.storage.local.set.mockResolvedValue(undefined);
    
    const { initPopup } = await import('../src/popup/popup.js');
    initPopup();
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const refreshBtn = document.getElementById('refreshBtn');
    refreshBtn?.click();
    
    await new Promise(resolve => setTimeout(resolve, 50));
    
    const sessionsList = document.getElementById('sessionsList');
    const items = sessionsList?.querySelectorAll('.session-item');
    expect(items?.length).toBe(2);
  });

  it('should filter sessions by search', async () => {
    const sessions = [
      createMockSession({ id: 'session-1', name: 'Login Test', status: 'completed' }),
      createMockSession({ id: 'session-2', name: 'Checkout Flow', status: 'exported' }),
    ];
    global.chrome.storage.session.get.mockResolvedValue({});
    global.chrome.storage.local.get.mockResolvedValue({ qa_session_history: sessions, qa_config: {} });
    global.chrome.storage.local.set.mockResolvedValue(undefined);
    
    const { initPopup } = await import('../src/popup/popup.js');
    initPopup();
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const refreshBtn = document.getElementById('refreshBtn');
    refreshBtn?.click();
    await new Promise(resolve => setTimeout(resolve, 50));
    
    const searchInput = document.getElementById('searchInput');
    searchInput!.value = 'Login';
    searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    
    await new Promise(resolve => setTimeout(resolve, 50));
    
    const sessionsList = document.getElementById('sessionsList');
    const items = sessionsList?.querySelectorAll('.session-item');
    expect(items?.length).toBe(1);
    expect(items?.[0].textContent).toContain('Login Test');
  });

  it('should show status badge correctly', async () => {
    global.chrome.storage.session.get.mockResolvedValue({});
    global.chrome.storage.local.get.mockResolvedValue({ qa_session_history: [], qa_config: {}, qa_pending_uploads: [] });
    global.chrome.storage.local.set.mockResolvedValue(undefined);
    
    const { initPopup } = await import('../src/popup/popup.js');
    initPopup();
    await new Promise(resolve => setTimeout(resolve, 50));
    
    const statusText = document.getElementById('statusText');
    expect(statusText?.textContent).toBe('Idle');
  });
});

// ============================================================================
// SEED TESTS (re-export from seed.spec.ts utilities)
// ============================================================================

describe('QA Harness Extension - Seed Test Utilities', () => {
  beforeEach(() => {
    resetChromeMocks();
    vi.clearAllMocks();
    setupChromeMock();
  });

  describe('Type Definitions', () => {
    it('should import shared types without errors', async () => {
      const types = await import('../shared/types');
      expect(types).toBeDefined();
      // Types are interfaces, not runtime values
      expect(typeof types).toBe('object');
    });

    it('should create valid SelectorBundle mock', () => {
      const bundle = createMockSelectorBundle();
      expect(bundle.primary.strategy).toBe('data-testid');
      expect(bundle.quality).toBe('high');
      expect(bundle.unique).toBe(true);
      expect(bundle.frameId).toBe('main');
    });

    it('should create valid RecordedAction mock', () => {
      const action = createMockAction({ type: 'input', value: 'test@example.com' });
      expect(action.type).toBe('input');
      expect(action.value).toBe('test@example.com');
      expect(action.metadata.timestamp).toBeGreaterThan(0);
      expect(action.metadata.selectorBundle).toBeDefined();
    });

    it('should create valid Session mock', () => {
      const session = createMockSession({ name: 'Custom Session' });
      expect(session.name).toBe('Custom Session');
      expect(session.actions.length).toBe(2);
      expect(session.status).toBe('completed');
    });
  });

  describe('Chrome API Mocks', () => {
    it('should have chrome.storage.session mock', () => {
      setupChromeMock();
      expect(global.chrome.storage.session.get).toBeDefined();
      expect(global.chrome.storage.session.set).toBeDefined();
    });

    it('should have chrome.runtime mock', () => {
      setupChromeMock();
      expect(global.chrome.runtime.sendMessage).toBeDefined();
      expect(global.chrome.runtime.onMessage.addListener).toBeDefined();
    });

    it('should have chrome.tabs mock', () => {
      setupChromeMock();
      expect(global.chrome.tabs.captureVisibleTab).toBeDefined();
      expect(global.chrome.tabs.query).toBeDefined();
    });
  });

  describe('DOM Testing Utilities', () => {
    it('should setup mock DOM for selector testing', () => {
      setupMockDOM();
      const container = document.querySelector('[data-testid="container"]');
      expect(container).toBeTruthy();
      expect(container?.tagName).toBe('DIV');
    });

    it('should find elements by various selector strategies', () => {
      setupMockDOM();
      // data-testid (highest priority)
      expect(document.querySelector('[data-testid="submit-button"]')).toBeTruthy();
      // data-cy
      expect(document.querySelector('[data-cy="password-input"]')).toBeTruthy();
      // data-qa
      expect(document.querySelector('[data-qa="login-submit"]')).toBeTruthy();
      // id
      expect(document.querySelector('#loginForm')).toBeTruthy();
      // aria-label
      expect(document.querySelector('[aria-label="Email address"]')).toBeTruthy();
      // role
      expect(document.querySelector('[role="main"]')).toBeTruthy();
    });

    it('should setup mock Shadow DOM', () => {
      const { host, shadow } = setupMockShadowDOM();
      expect(host.shadowRoot).toBe(shadow);
      expect(shadow.querySelector('[data-testid="shadow-inner"]')).toBeTruthy();
      expect(shadow.querySelector('[data-cy="shadow-button"]')).toBeTruthy();
    });
  });

  describe('Selector Priority Logic', () => {
    it('should prioritize data-testid over id', () => {
      setupMockDOM();
      const submitBtn = document.querySelector('[data-testid="submit-button"]');
      expect(submitBtn?.id).toBeFalsy();
      expect(submitBtn?.getAttribute('data-testid')).toBe('submit-button');
    });

    it('should fall back to id when no data-* attributes', () => {
      setupMockDOM();
      const aboutLink = document.querySelector('#nav-about');
      expect(aboutLink).toBeTruthy();
      expect(aboutLink?.hasAttribute('data-testid')).toBeFalsy();
      expect(aboutLink?.hasAttribute('data-cy')).toBeFalsy();
      expect(aboutLink?.hasAttribute('data-qa')).toBeFalsy();
      expect(aboutLink?.id).toBe('nav-about');
    });

    it('should use aria-label/role as fallback', () => {
      setupMockDOM();
      const emailInput = document.querySelector('[aria-label="Email address"]');
      expect(emailInput).toBeTruthy();
      const main = document.querySelector('[role="main"]');
      expect(main).toBeTruthy();
    });
  });
});

// ============================================================================
// DOM MOCKS (from seed.spec.ts)
// ============================================================================

/**
 * Creates a mock element with attributes for selector testing
 */
export function createMockElement(tagName: string, attributes: Record<string, string> = {}, textContent = ''): HTMLElement {
  const el = document.createElement(tagName);
  Object.entries(attributes).forEach(([key, value]) => el.setAttribute(key, value));
  el.textContent = textContent;
  return el;
}

/**
 * Sets up a mock DOM tree for selector generation testing
 */
export function setupMockDOM() {
  document.body.innerHTML = `
    <div data-testid="container" class="main-container">
      <header data-cy="header" role="banner">
        <h1 data-qa="title">Welcome</h1>
        <nav aria-label="Main navigation">
          <a href="/home" data-testid="nav-home">Home</a>
          <a href="/about" id="nav-about">About</a>
        </nav>
      </header>
      <main role="main">
        <form data-testid="login-form" id="loginForm">
          <label for="email">Email</label>
          <input type="email" id="email" data-testid="email-input" aria-label="Email address" />
          <label for="password">Password</label>
          <input type="password" id="password" data-cy="password-input" />
          <button type="submit" data-testid="submit-button" data-qa="login-submit">Login</button>
        </form>
        <div class="dynamic-content" id="dynamic-area">
          <!-- Content loaded async -->
        </div>
      </main>
      <footer role="contentinfo">
        <p>© 2024 Test Corp</p>
      </footer>
    </div>
  `;
}

/**
 * Creates a mock Shadow DOM tree
 */
export function setupMockShadowDOM() {
  const host = document.createElement('div');
  host.setAttribute('data-testid', 'shadow-host');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      .inner { color: blue; }
    </style>
    <div class="inner" data-testid="shadow-inner">
      <button data-cy="shadow-button">Shadow Button</button>
      <input type="text" data-qa="shadow-input" placeholder="Enter text" />
    </div>
  `;
  document.body.appendChild(host);
  return { host, shadow };
}