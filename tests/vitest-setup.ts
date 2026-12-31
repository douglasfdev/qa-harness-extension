/**
 * Vitest test setup for QA Harness Extension
 * Configures global mocks and test utilities
 */

import { vi } from 'vitest';

// ============================================================================
// CHROME API MOCKS
// ============================================================================

/**
 * Creates a mock chrome.storage.StorageArea
 */
export function createMockStorageArea() {
  const store = new Map<string, any>();
  return {
    get: vi.fn((keys: string | string[] | null) => {
      const keyArray = keys === null ? Array.from(store.keys()) : (Array.isArray(keys) ? keys : [keys]);
      const result: Record<string, any> = {};
      for (const key of keyArray) {
        if (store.has(key)) {
          result[key] = store.get(key);
        }
      }
      return Promise.resolve(result);
    }),
    set: vi.fn((items: Record<string, any>) => {
      for (const [key, value] of Object.entries(items)) {
        store.set(key, value);
      }
      return Promise.resolve();
    }),
    remove: vi.fn((keys: string | string[]) => {
      const keyArray = Array.isArray(keys) ? keys : [keys];
      for (const key of keyArray) {
        store.delete(key);
      }
      return Promise.resolve();
    }),
    clear: vi.fn(() => {
      store.clear();
      return Promise.resolve();
    }),
    _store: store,
  };
}

/**
 * Creates a mock chrome.runtime.Port
 */
function createMockPort() {
  const listeners = new Map<string, Set<Function>>();
  return {
    name: 'test-port',
    disconnect: vi.fn(),
    onDisconnect: { addListener: vi.fn(), removeListener: vi.fn() },
    onMessage: {
      addListener: vi.fn((cb: Function) => {
        if (!listeners.has('message')) listeners.set('message', new Set());
        listeners.get('message')!.add(cb);
      }),
      removeListener: vi.fn((cb: Function) => {
        listeners.get('message')?.delete(cb);
      }),
    },
    postMessage: vi.fn((msg: any) => {
      setTimeout(() => {
        listeners.get('message')?.forEach(cb => cb(msg));
      }, 0);
    }),
  };
}

// Global chrome mock
export const mockChrome = {
  storage: {
    session: createMockStorageArea(),
    local: createMockStorageArea(),
    sync: createMockStorageArea(),
  },
  runtime: {
    sendMessage: vi.fn((message: any, callback?: Function) => {
      if (callback) {
        setTimeout(() => callback({ success: true, data: {} }), 0);
      }
      return Promise.resolve({ success: true, data: {} });
    }),
    onMessage: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    onConnect: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    connect: vi.fn(() => createMockPort()),
    getManifest: vi.fn(() => ({
      version: '1.0.0',
      name: 'QA Harness Recorder',
      manifest_version: 3,
    })),
    getURL: vi.fn((path: string) => `chrome-extension://test-id/${path}`),
    lastError: null,
    id: 'test-extension-id',
  },
  tabs: {
    captureVisibleTab: vi.fn((tabId?: number, options?: any, callback?: Function) => {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      if (callback) setTimeout(() => callback(dataUrl), 0);
      return Promise.resolve(dataUrl);
    }),
    query: vi.fn((queryInfo: any, callback?: Function) => {
      const tabs = [{
        id: 1,
        url: 'https://example.com',
        title: 'Test Page',
        active: true,
        windowId: 1,
      }];
      if (callback) setTimeout(() => callback(tabs), 0);
      return Promise.resolve(tabs);
    }),
    sendMessage: vi.fn((tabId: number, message: any, options?: any, callback?: Function) => {
      if (callback) setTimeout(() => callback({ success: true }), 0);
      return Promise.resolve({ success: true });
    }),
    create: vi.fn(),
    update: vi.fn(),
  },
  scripting: {
    executeScript: vi.fn((injection: any, callback?: Function) => {
      const result = [{ frameId: 0, result: null }];
      if (callback) setTimeout(() => callback(result), 0);
      return Promise.resolve(result);
    }),
    insertCSS: vi.fn(),
    removeCSS: vi.fn(),
  },
  action: {
    setPopup: vi.fn(),
    setTitle: vi.fn(),
    setBadgeText: vi.fn(),
    setBadgeBackgroundColor: vi.fn(),
    getBadgeText: vi.fn(),
    getTitle: vi.fn(),
  },
  downloads: {
    download: vi.fn((options: any, callback?: Function) => {
      const downloadId = 123;
      if (callback) setTimeout(() => callback(downloadId), 0);
      return Promise.resolve(downloadId);
    }),
  },
  clipboard: {
    writeText: vi.fn((text: string) => Promise.resolve()),
  },
};

// Install global chrome mock
(globalThis as any).chrome = mockChrome;

// ============================================================================
// TEST UTILITIES
// ============================================================================

/**
 * Reset all mocks and state between tests
 */
export function resetTestState() {
  Object.values(mockChrome.storage).forEach(area => {
    area._store.clear();
    Object.values(area).forEach(fn => {
      if (typeof fn === 'function' && 'mockReset' in fn) {
        (fn as any).mockReset();
      }
    });
  });

  Object.values(mockChrome.runtime).forEach(fn => {
    if (typeof fn === 'function' && 'mockReset' in fn) {
      (fn as any).mockReset();
    }
  });

  Object.values(mockChrome.tabs).forEach(fn => {
    if (typeof fn === 'function' && 'mockReset' in fn) {
      (fn as any).mockReset();
    }
  });

  Object.values(mockChrome.scripting).forEach(fn => {
    if (typeof fn === 'function' && 'mockReset' in fn) {
      (fn as any).mockReset();
    }
  });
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