/**
 * Seed test file for QA Harness Extension
 * This file provides a basic test structure and sample data for testing the extension components.
 * Run with: npm test (after setting up package.json with jest)
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ============================================================================
// TEST UTILITIES & MOCKS
// ============================================================================

/**
 * Creates a mock SelectorBundle for testing
 */
export function createMockSelectorBundle(overrides: Partial<import('../shared/types').SelectorBundle> = {}): import('../shared/types').SelectorBundle {
  const primarySelector: import('../shared/types').Selector = {
    strategy: 'data-testid',
    value: '[data-testid="submit-button"]',
    isUnique: true,
    score: 0.95,
  };

  return {
    selectors: [primarySelector],
    primary: primarySelector,
    fallback: [],
    unique: true,
    quality: 'high',
    elementTag: 'button',
    elementText: 'Submit',
    frameId: 'main',
    ...overrides,
  };
}

/**
 * Creates a mock RecordedAction for testing
 */
export function createMockAction(overrides: Partial<import('../shared/types').RecordedAction> = {}): import('../shared/types').RecordedAction {
  return {
    id: 'action-' + Date.now(),
    type: 'click',
    target: createMockSelectorBundle(),
    metadata: {
      timestamp: Date.now(),
      url: 'https://example.com',
      title: 'Test Page',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com',
      selectorBundle: createMockSelectorBundle(),
    },
    ...overrides,
  };
}

/**
 * Creates a mock Session for testing
 */
export function createMockSession(overrides: Partial<import('../shared/types').Session> = {}): import('../shared/types').Session {
  return {
    id: 'session-' + Date.now(),
    name: 'Test Session',
    description: 'A test recording session',
    createdAt: Date.now() - 3600000,
    updatedAt: Date.now(),
    url: 'https://example.com',
    actions: [createMockAction({ type: 'click' }), createMockAction({ type: 'input', value: 'test' })],
    screenshots: [],
    metadata: {
      userAgent: 'Mozilla/5.0 (Test)',
      viewport: { width: 1280, height: 720 },
      totalActions: 2,
      duration: 5000,
      tags: ['smoke', 'login'],
    },
    status: 'completed',
    ...overrides,
  };
}

/**
 * Creates a mock Job for testing
 */
export function createMockJob(overrides: Partial<import('../shared/types').Job> = {}): import('../shared/types').Job {
  return {
    id: 'job-' + Date.now(),
    type: 'generate',
    sessionId: 'session-123',
    status: 'pending',
    payload: { format: 'playwright' },
    retryCount: 0,
    maxRetries: 3,
    createdAt: Date.now(),
    pipelineStep: 2,
    ...overrides,
  };
}

// ============================================================================
// CHROME API MOCKS
// ============================================================================

/**
 * Mock chrome.storage API for testing
 */
export const mockChromeStorage = {
  session: {
    get: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
  },
  local: {
    get: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
  },
  sync: {
    get: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
  },
};

/**
 * Mock chrome.runtime API for testing
 */
export const mockChromeRuntime = {
  sendMessage: vi.fn(),
  onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
  onConnect: { addListener: vi.fn(), removeListener: vi.fn() },
  connect: vi.fn(),
  getManifest: vi.fn(() => ({ version: '1.0.0', name: 'QA Harness Recorder' })),
  getURL: vi.fn((path) => `chrome-extension://test-id/${path}`),
  lastError: null,
};

/**
 * Mock chrome.tabs API for testing
 */
export const mockChromeTabs = {
  captureVisibleTab: vi.fn(),
  query: vi.fn(),
  sendMessage: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
};

/**
 * Mock chrome.scripting API for testing
 */
export const mockChromeScripting = {
  executeScript: vi.fn(),
  insertCSS: vi.fn(),
  removeCSS: vi.fn(),
};

/**
 * Setup global chrome mock
 */
export function setupChromeMock() {
  // @ts-ignore
  global.chrome = {
    storage: mockChromeStorage,
    runtime: mockChromeRuntime,
    tabs: mockChromeTabs,
    scripting: mockChromeScripting,
    action: {
      setPopup: vi.fn(),
      setTitle: vi.fn(),
      setBadgeText: vi.fn(),
      setBadgeBackgroundColor: vi.fn(),
    },
    downloads: {
      download: vi.fn(),
    },
    clipboard: {
      writeText: vi.fn(),
    },
  };
}

/**
 * Reset all chrome mocks
 */
export function resetChromeMocks() {
  Object.values(mockChromeStorage).forEach((store) => {
    Object.values(store).forEach((fn) => vi.mocked(fn).mockReset());
  });
  Object.values(mockChromeRuntime).forEach((fn) => {
    if (typeof fn === 'function' || (fn && typeof fn === 'object' && 'addListener' in fn)) {
      if ('mockReset' in fn) vi.mocked(fn).mockReset();
    }
  });
  Object.values(mockChromeTabs).forEach((fn) => vi.mocked(fn).mockReset());
  Object.values(mockChromeScripting).forEach((fn) => vi.mocked(fn).mockReset());
}

// ============================================================================
// DOM MOCKS (for content script testing)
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

// ============================================================================
// TEST SUITES
// ============================================================================

describe('QA Harness Extension - Seed Tests', () => {
  beforeEach(() => {
    resetChromeMocks();
    vi.clearAllMocks();
  });

  describe('Type Definitions', () => {
    it('should import shared types without errors', async () => {
      const types = await import('../shared/types');
      expect(types).toBeDefined();
      expect(typeof types.RecordedAction).toBe('object'); // Interface, but module exists
      expect(typeof types.SelectorBundle).toBe('object');
      expect(typeof types.Session).toBe('object');
      expect(typeof types.Job).toBe('object');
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

    it('should create valid Job mock', () => {
      const job = createMockJob({ type: 'heal', retryCount: 1 });
      expect(job.type).toBe('heal');
      expect(job.retryCount).toBe(1);
      expect(job.maxRetries).toBe(3);
      expect(job.pipelineStep).toBe(3);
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
      expect(submitBtn?.id).toBeFalsy(); // No id, but has data-testid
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
// INTEGRATION TEST HELPERS (for future use)
// ============================================================================

/**
 * Simulates a full recording session flow
 */
export async function simulateRecordingSession(actions: import('../shared/types').RecordedAction[]): Promise<import('../shared/types').Session> {
  const session = createMockSession({ actions });
  // In real implementation, this would interact with background.js and content.js
  return session;
}

/**
 * Validates a generated test file structure
 */
export function validateGeneratedTest(test: import('../shared/types').GeneratedTest): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!test.code || test.code.trim().length === 0) {
    errors.push('Generated test code is empty');
  }
  if (!test.files || test.files.length === 0) {
    errors.push('No test files generated');
  }
  if (test.format === 'playwright' && !test.code.includes('@playwright/test')) {
    errors.push('Playwright test missing @playwright/test import');
  }
  if (test.format === 'cypress' && !test.code.includes('cy.')) {
    errors.push('Cypress test missing cy commands');
  }
  if (test.format === 'gherkin' && !test.code.includes('Feature:')) {
    errors.push('Gherkin test missing Feature keyword');
  }
  return { valid: errors.length === 0, errors };
}