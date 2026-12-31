/**
 * Jest test setup for QA Harness Extension
 * Configures global mocks and test utilities
 */

import { TextEncoder, TextDecoder } from 'util';

// Polyfill for TextEncoder/TextDecoder in Node.js test environment
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as any;

// ============================================================================
// CHROME API MOCKS
// ============================================================================

/**
 * Creates a mock chrome.storage.StorageArea
 */
function createMockStorageArea() {
  const store = new Map<string, any>();
  return {
    get: jest.fn((keys: string | string[] | null) => {
      const keyArray = keys === null ? Array.from(store.keys()) : (Array.isArray(keys) ? keys : [keys]);
      const result: Record<string, any> = {};
      for (const key of keyArray) {
        if (store.has(key)) {
          result[key] = store.get(key);
        }
      }
      return Promise.resolve(result);
    }),
    set: jest.fn((items: Record<string, any>) => {
      for (const [key, value] of Object.entries(items)) {
        store.set(key, value);
      }
      return Promise.resolve();
    }),
    remove: jest.fn((keys: string | string[]) => {
      const keyArray = Array.isArray(keys) ? keys : [keys];
      for (const key of keyArray) {
        store.delete(key);
      }
      return Promise.resolve();
    }),
    clear: jest.fn(() => {
      store.clear();
      return Promise.resolve();
    }),
    _store: store, // For test inspection
  };
}

/**
 * Creates a mock chrome.runtime.Port
 */
function createMockPort() {
  const listeners = new Map<string, Set<Function>>();
  return {
    name: 'test-port',
    disconnect: jest.fn(),
    onDisconnect: { addListener: jest.fn(), removeListener: jest.fn() },
    onMessage: {
      addListener: jest.fn((cb: Function) => {
        if (!listeners.has('message')) listeners.set('message', new Set());
        listeners.get('message')!.add(cb);
      }),
      removeListener: jest.fn((cb: Function) => {
        listeners.get('message')?.delete(cb);
      }),
    },
    postMessage: jest.fn((msg: any) => {
      // Simulate async message delivery
      setTimeout(() => {
        listeners.get('message')?.forEach(cb => cb(msg));
      }, 0);
    }),
    _triggerMessage: (msg: any) => {
      listeners.get('message')?.forEach(cb => cb(msg));
    },
  };
}

// Global chrome mock
const mockChrome = {
  storage: {
    session: createMockStorageArea(),
    local: createMockStorageArea(),
    sync: createMockStorageArea(),
  },
  runtime: {
    sendMessage: jest.fn((message: any, callback?: Function) => {
      // Default: simulate successful response
      if (callback) {
        setTimeout(() => callback({ success: true }), 0);
      }
      return Promise.resolve({ success: true });
    }),
    onMessage: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
    onConnect: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
    connect: jest.fn(() => createMockPort()),
    getManifest: jest.fn(() => ({
      version: '1.0.0',
      name: 'QA Harness Recorder',
      manifest_version: 3,
    })),
    getURL: jest.fn((path: string) => `chrome-extension://test-id/${path}`),
    lastError: null,
    id: 'test-extension-id',
  },
  tabs: {
    captureVisibleTab: jest.fn((tabId?: number, options?: any, callback?: Function) => {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      if (callback) {
        setTimeout(() => callback(dataUrl), 0);
      }
      return Promise.resolve(dataUrl);
    }),
    query: jest.fn((queryInfo: any, callback?: Function) => {
      const tabs = [{
        id: 1,
        url: 'https://example.com',
        title: 'Test Page',
        active: true,
        windowId: 1,
      }];
      if (callback) {
        setTimeout(() => callback(tabs), 0);
      }
      return Promise.resolve(tabs);
    }),
    sendMessage: jest.fn((tabId: number, message: any, options?: any, callback?: Function) => {
      if (callback) {
        setTimeout(() => callback({ success: true }), 0);
      }
      return Promise.resolve({ success: true });
    }),
    create: jest.fn(),
    update: jest.fn(),
  },
  scripting: {
    executeScript: jest.fn((injection: any, callback?: Function) => {
      const result = [{ frameId: 0, result: null }];
      if (callback) {
        setTimeout(() => callback(result), 0);
      }
      return Promise.resolve(result);
    }),
    insertCSS: jest.fn(),
    removeCSS: jest.fn(),
  },
  action: {
    setPopup: jest.fn(),
    setTitle: jest.fn(),
    setBadgeText: jest.fn(),
    setBadgeBackgroundColor: jest.fn(),
    getBadgeText: jest.fn(),
    getTitle: jest.fn(),
  },
  downloads: {
    download: jest.fn((options: any, callback?: Function) => {
      const downloadId = 123;
      if (callback) {
        setTimeout(() => callback(downloadId), 0);
      }
      return Promise.resolve(downloadId);
    }),
  },
  clipboard: {
    writeText: jest.fn((text: string) => Promise.resolve()),
  },
  webNavigation: {
    onCompleted: { addListener: jest.fn(), removeListener: jest.fn() },
    onHistoryStateUpdated: { addListener: jest.fn(), removeListener: jest.fn() },
  },
};

// Install global chrome mock
// @ts-ignore
global.chrome = mockChrome;

// ============================================================================
// FETCH MOCK (for Worker communication tests)
// ============================================================================

const originalFetch = global.fetch;
const fetchMocks = new Map<string, { response: any; delay?: number }>();

global.fetch = jest.fn(async (url: string | URL | Request, options?: RequestInit) => {
  const urlString = url.toString();
  
  // Check for mocked response
  for (const [pattern, mock] of fetchMocks.entries()) {
    if (urlString.match(pattern)) {
      if (mock.delay) {
        await new Promise(resolve => setTimeout(resolve, mock.delay));
      }
      return new Response(JSON.stringify(mock.response), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }
  
  // Fallback to real fetch (if available) or return 404
  if (originalFetch) {
    return originalFetch(url, options);
  }
  
  return new Response(JSON.stringify({ error: 'Not mocked' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });
}) as any;

// Helper to mock fetch responses
(global as any).__fetchMock = {
  mock: (pattern: string, response: any, delay?: number) => {
    fetchMocks.set(pattern, { response, delay });
  },
  clear: () => {
    fetchMocks.clear();
  },
  getMocks: () => fetchMocks,
};

// ============================================================================
// CONSOLE SPY (to catch unexpected errors/warnings)
// ============================================================================

const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;
const consoleErrors: string[] = [];
const consoleWarnings: string[] = [];

console.error = jest.fn((...args: any[]) => {
  consoleErrors.push(args.join(' '));
  originalConsoleError.apply(console, args);
});

console.warn = jest.fn((...args: any[]) => {
  consoleWarnings.push(args.join(' '));
  originalConsoleWarn.apply(console, args);
});

// ============================================================================
// TEST UTILITIES
// ============================================================================

/**
 * Reset all mocks and state between tests
 */
export function resetTestState() {
  // Reset chrome storage
  Object.values(mockChrome.storage).forEach(area => {
    (area as any)._store.clear();
    Object.values(area).forEach(fn => {
      if (typeof fn === 'function' && 'mockReset' in fn) {
        (fn as jest.Mock).mockReset();
      }
    });
  });
  
  // Reset chrome runtime
  Object.values(mockChrome.runtime).forEach(fn => {
    if (typeof fn === 'function' && 'mockReset' in fn) {
      (fn as jest.Mock).mockReset();
    }
  });
  
  // Reset chrome tabs
  Object.values(mockChrome.tabs).forEach(fn => {
    if (typeof fn === 'function' && 'mockReset' in fn) {
      (fn as jest.Mock).mockReset();
    }
  });
  
  // Reset chrome scripting
  Object.values(mockChrome.scripting).forEach(fn => {
    if (typeof fn === 'function' && 'mockReset' in fn) {
      (fn as jest.Mock).mockReset();
    }
  });
  
  // Reset fetch mocks
  fetchMocks.clear();
  
  // Clear console captures
  consoleErrors.length = 0;
  consoleWarnings.length = 0;
}

/**
 * Get captured console errors
 */
export function getConsoleErrors(): string[] {
  return [...consoleErrors];
}

/**
 * Get captured console warnings
 */
export function getConsoleWarnings(): string[] {
  return [...consoleWarnings];
}

/**
 * Assert no unexpected console errors
 */
export function expectNoConsoleErrors() {
  if (consoleErrors.length > 0) {
    throw new Error(`Unexpected console errors:\n${consoleErrors.join('\n')}`);
  }
}

/**
 * Create a mock RecordedAction for testing
 */
export function createMockAction(overrides: any = {}) {
  return {
    id: `action-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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
 * Create a mock SelectorBundle for testing
 */
export function createMockSelectorBundle(overrides: any = {}) {
  const primary: any = {
    strategy: 'data-testid',
    value: '[data-testid="test-element"]',
    isUnique: true,
    score: 0.95,
  };
  
  return {
    selectors: [primary],
    primary,
    fallback: [],
    unique: true,
    quality: 'high',
    elementTag: 'button',
    elementText: 'Test Button',
    frameId: 'main',
    ...overrides,
  };
}

/**
 * Create a mock Session for testing
 */
export function createMockSession(overrides: any = {}) {
  return {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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
 * Create a mock Job for testing
 */
export function createMockJob(overrides: any = {}) {
  return {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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
// BEFORE/AFTER HOOKS
// ============================================================================

beforeEach(() => {
  resetTestState();
});

afterAll(() => {
  // Restore original console
  console.error = originalConsoleError;
  console.warn = originalConsoleWarn;
  
  // Restore original fetch
  if (originalFetch) {
    global.fetch = originalFetch;
  }
});

// Export for use in tests
export { mockChrome };