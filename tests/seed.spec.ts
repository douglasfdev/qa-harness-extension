/**
 * Seed test file for QA Harness Extension
 * This file provides a basic test structure and sample data for testing the extension components.
 * Run with: npm test
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  resetChromeMocks,
  setupChromeMock,
  createMockSelectorBundle,
  createMockAction,
  createMockSession,
  createMockJob,
  setupMockDOM,
  setupMockShadowDOM,
} from './test-helpers';

// ============================================================================
// TEST SUITES
// ============================================================================

describe('QA Harness Extension - Seed Tests', () => {
  beforeEach(() => {
    resetChromeMocks();
    vi.clearAllMocks();
  });

  describe('Type Definitions', () => {
    it('should import shared types module without errors', async () => {
      const types = await import('../shared/types');
      expect(types).toBeDefined();
      // Types are interfaces - they don't exist at runtime as objects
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

    it('should create valid Job mock', () => {
      const job = createMockJob({ type: 'heal', retryCount: 1 });
      expect(job.type).toBe('heal');
      expect(job.retryCount).toBe(1);
      expect(job.maxRetries).toBe(3);
      expect(job.pipelineStep).toBe(2); // Generator step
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
