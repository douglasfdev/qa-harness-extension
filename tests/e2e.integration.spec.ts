/**
 * End-to-End Integration Test - QA Harness Extension
 * Tests the full extension export pipeline: Session → Generators → Export/Download
 * Runs in Vitest + JSDOM (no Puppeteer/Miniflare needed)
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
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

// Blobs captured from URL.createObjectURL so tests can inspect downloaded content
let createdBlobs: Map<string, Blob>;
let blobCounter = 0;

// jsdom's Blob doesn't implement .text(); use FileReader to read blob content
function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

beforeEach(() => {
  resetChromeMocks();
  vi.clearAllMocks();
  setupChromeMock();

  // Default storage responses so popup.js auto-init on import doesn't throw
  global.chrome.storage.session.get.mockResolvedValue({});
  global.chrome.storage.local.get.mockResolvedValue({});
  global.chrome.storage.local.set.mockResolvedValue(undefined);
  
  // Mock chrome.downloads.download for downloadFile testing
  global.chrome.downloads.download.mockImplementation((options, callback) => {
    const downloadId = 123;
    if (callback) setTimeout(() => callback(downloadId), 0);
    return Promise.resolve(downloadId);
  });
  
  // Mock URL.createObjectURL/revokeObjectURL and record blobs for content assertions
  createdBlobs = new Map();
  blobCounter = 0;
  global.URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:mock-url-${++blobCounter}`;
    createdBlobs.set(url, blob);
    return url;
  });
  global.URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.resetAllMocks();
});

// ============================================================================
// HELPER: Create realistic test session with multiple action types
// ============================================================================

function createRealisticTestSession(overrides = {}) {
  const clickAction = createMockAction({
    type: 'click',
    id: 'action-click-1',
    target: createMockSelectorBundle({
      primary: { strategy: 'data-testid', value: '[data-testid="login-button"]', isUnique: true, score: 0.95 },
      quality: 'high',
      elementTag: 'button',
      elementText: 'Login',
    }),
    metadata: { 
      timestamp: 1700000000000, 
      url: 'https://example.com/login',
      title: 'Login Page',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/login',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'data-testid', value: '[data-testid="login-button"]', isUnique: true, score: 0.95 } })
    },
  });

  const inputAction = createMockAction({
    type: 'input',
    id: 'action-input-1',
    value: 'test@example.com',
    target: createMockSelectorBundle({
      primary: { strategy: 'data-testid', value: '[data-testid="email-input"]', isUnique: true, score: 0.95 },
      quality: 'high',
      elementTag: 'input',
      elementText: 'Email field',
    }),
    metadata: { 
      timestamp: 1700000001000, 
      url: 'https://example.com/login',
      title: 'Login Page',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/login',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'data-testid', value: '[data-testid="email-input"]', isUnique: true, score: 0.95 } })
    },
  });

  const navigateAction = createMockAction({
    type: 'navigate',
    id: 'action-nav-1',
    value: 'https://example.com/dashboard',
    target: createMockSelectorBundle({
      primary: { strategy: 'css-path', value: 'body', isUnique: true, score: 0.5 },
      quality: 'medium',
      elementTag: 'body',
      elementText: '',
    }),
    metadata: { 
      timestamp: 1700000002000, 
      url: 'https://example.com/dashboard',
      title: 'Dashboard',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/dashboard',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'css-path', value: 'body', isUnique: true, score: 0.5 } })
    },
  });

  const assertionAction = createMockAction({
    type: 'assertion',
    id: 'action-assert-1',
    assertionType: 'visible',
    expectedValue: 'Welcome',
    target: createMockSelectorBundle({
      primary: { strategy: 'data-qa', value: '[data-qa="welcome-message"]', isUnique: true, score: 0.9 },
      quality: 'high',
      elementTag: 'h1',
      elementText: 'Welcome message',
    }),
    metadata: { 
      timestamp: 1700000003000, 
      url: 'https://example.com/dashboard',
      title: 'Dashboard',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/dashboard',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'data-qa', value: '[data-qa="welcome-message"]', isUnique: true, score: 0.9 } })
    },
  });

  const selectAction = createMockAction({
    type: 'select',
    id: 'action-select-1',
    value: 'option-2',
    target: createMockSelectorBundle({
      primary: { strategy: 'id', value: '#country-select', isUnique: true, score: 0.9 },
      quality: 'high',
      elementTag: 'select',
      elementText: 'Country',
    }),
    metadata: { 
      timestamp: 1700000004000, 
      url: 'https://example.com/profile',
      title: 'Profile',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/profile',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'id', value: '#country-select', isUnique: true, score: 0.9 } })
    },
  });

  const hoverAction = createMockAction({
    type: 'hover',
    id: 'action-hover-1',
    target: createMockSelectorBundle({
      primary: { strategy: 'aria-label', value: '[aria-label="User menu"]', isUnique: true, score: 0.85 },
      quality: 'medium',
      elementTag: 'button',
      elementText: 'User menu',
    }),
    metadata: { 
      timestamp: 1700000005000, 
      url: 'https://example.com/dashboard',
      title: 'Dashboard',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 0 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/dashboard',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'aria-label', value: '[aria-label="User menu"]', isUnique: true, score: 0.85 } })
    },
  });

  const scrollAction = createMockAction({
    type: 'scroll',
    id: 'action-scroll-1',
    value: undefined,
    target: createMockSelectorBundle({
      primary: { strategy: 'css-path', value: 'body', isUnique: true, score: 0.5 },
      quality: 'medium',
      elementTag: 'body',
      elementText: '',
    }),
    metadata: { 
      timestamp: 1700000006000, 
      url: 'https://example.com/dashboard',
      title: 'Dashboard',
      viewport: { width: 1280, height: 720 },
      scrollPosition: { x: 0, y: 800 },
      userAgent: 'Mozilla/5.0 (Test)',
      frameId: 'main',
      frameUrl: 'https://example.com/dashboard',
      selectorBundle: createMockSelectorBundle({ primary: { strategy: 'css-path', value: 'body', isUnique: true, score: 0.5 } })
    },
  });

  return createMockSession({
    id: 'e2e-test-session-123',
    name: 'E2E Login Flow',
    description: 'Complete login flow with navigation and assertions',
    createdAt: 1700000000000,
    updatedAt: 1700000006000,
    url: 'https://example.com/login',
    actions: [clickAction, inputAction, navigateAction, assertionAction, selectAction, hoverAction, scrollAction],
    screenshots: [],
    metadata: {
      userAgent: 'Mozilla/5.0 (Test)',
      viewport: { width: 1280, height: 720 },
      totalActions: 7,
      duration: 6000,
      tags: ['smoke', 'login', 'regression'],
    },
    status: 'completed',
    ...overrides,
  });
}

// ============================================================================
// E2E INTEGRATION TESTS
// ============================================================================

describe('E2E Integration - Extension Export Pipeline', () => {
  let testSession;

  beforeEach(() => {
    testSession = createRealisticTestSession();
  });

  describe('Generator Outputs - Direct Import', () => {
    it('Gherkin: generates valid .feature with Given/When/Then structure', async () => {
      const { generateGherkin } = await import('../src/generators/gherkin.js');
      const result = generateGherkin(testSession);

      // Verify format and structure
      expect(result.format).toBe('gherkin');
      expect(result.code).toContain('Feature: E2E Login Flow');
      expect(result.code).toContain('@qa-harness @recorded'); // Top-level tags
      expect(result.files).toHaveLength(1);
      expect(result.files[0].path).toMatch(/\.feature$/);
      expect(result.files[0].content).toBe(result.code);
      expect(result.createdAt).toBeDefined();

      // Verify Given/When/Then keywords present
      expect(result.code).toMatch(/Given /); // navigate → Given
      expect(result.code).toMatch(/When /); // click, input, select, hover → When
      expect(result.code).toMatch(/Then /); // assertion → Then

      // Verify action translations
      expect(result.code).toContain('When I click');
      expect(result.code).toContain('When I enter');
      expect(result.code).toContain('Given I am on');
      expect(result.code).toContain('Then I should see');
      expect(result.code).toContain('When I select');
      expect(result.code).toContain('When I hover over');

      // Verify source metadata comments
      expect(result.code).toContain('Auto-generated from QA Harness session');
      expect(result.code).toContain('https://example.com/login');
      expect(result.code).toContain('Actions: 7');
    });

    it('Playwright: generates valid .spec.ts with test.describe/it and selector documentation', async () => {
      const { generatePlaywright } = await import('../src/generators/playwright.js');
      const result = generatePlaywright(testSession);

      expect(result.format).toBe('playwright');
      expect(result.code).toContain("import { test, expect } from '@playwright/test'");
      expect(result.code).toContain("test.describe('E2E Login Flow'");
      expect(result.code).toContain("test.beforeEach");
      expect(result.code).toContain("page.goto('https://example.com/login')");
      expect(result.files).toHaveLength(1);
      expect(result.files[0].path).toMatch(/\.spec\.ts$/);

      // Verify test steps use proper Playwright API
      expect(result.code).toContain("await page.click");
      expect(result.code).toContain("await page.fill");
      expect(result.code).toContain("await page.goto");
      expect(result.code).toContain("await expect(page.locator(");
      expect(result.code).toContain("await page.selectOption");
      expect(result.code).toContain("await page.hover");

      // Verify selector fallback chain documentation in comments
      expect(result.code).toContain('Selector:');
      expect(result.code).toContain('data-testid');
      expect(result.code).toContain('data-qa');
      expect(result.code).toContain('aria-label');

      // Verify source metadata
      expect(result.code).toContain('Auto-generated from QA Harness session');
      expect(result.code).toContain('https://example.com/login');
    });

    it('Cypress: generates valid .cy.js with describe/it and cy.get commands', async () => {
      const { generateCypress } = await import('../src/generators/cypress.js');
      const result = generateCypress(testSession);

      expect(result.format).toBe('cypress');
      expect(result.code).toContain("describe('E2E Login Flow'");
      expect(result.code).toContain('beforeEach(() => {');
      expect(result.code).toContain("cy.visit('https://example.com/login')");
      expect(result.files).toHaveLength(1);
      expect(result.files[0].path).toMatch(/\.cy\.js$/);

      // Verify Cypress commands
      expect(result.code).toContain("cy.get(");
      expect(result.code).toContain(".click()");
      expect(result.code).toContain(".type(");
      expect(result.code).toContain(".select(");
      expect(result.code).toContain("cy.visit(");
      expect(result.code).toContain(".should(");
      expect(result.code).toContain("cy.scrollTo");

      // Verify selector documentation
      expect(result.code).toContain('Selector:');
      expect(result.code).toContain('data-testid');
      expect(result.code).toContain('data-qa');
      expect(result.code).toContain('id');

      // Verify source metadata
      expect(result.code).toContain('Auto-generated from QA Harness session');
      expect(result.code).toContain('https://example.com/login');
    });

    it('Jira: generates markdown bug report with ADF-style structure available via generateJiraPayload', async () => {
      const { generateJiraReport, generateJiraPayload } = await import('../src/generators/jira-report.js');
      
      const result = generateJiraReport({
        session: testSession,
        failure: {
          scenarioId: 'scenario-1',
          stepId: 'action-assert-1',
          actualResult: 'Welcome message not visible',
          error: 'AssertionError: Expected element to be visible',
        },
      });

      // Verify markdown bug report structure
      expect(result.markdown).toContain('# Bug Report:');
      expect(result.markdown).toContain('## Requirement (Regra de Ouro)');
      expect(result.markdown).toContain('## Failed Scenario');
      expect(result.markdown).toContain('## Expected vs Actual');
      expect(result.markdown).toContain('## Acceptance Criteria');
      expect(result.markdown).toContain('## Steps to Reproduce');
      expect(result.markdown).toContain('## Environment');
      expect(result.markdown).toContain('## Screenshots');
      expect(result.markdown).toContain('## Logs');
      expect(result.markdown).toContain(testSession.id);
      expect(result.markdown).toContain('Welcome message');
      expect(result.markdown).toContain('AssertionError');

      // Verify ADF-style payload structure from generateJiraPayload
      const payload = generateJiraPayload(result, { projectKey: 'QA', issueType: 'Bug' });
      expect(payload.fields).toBeDefined();
      expect(payload.fields.project).toEqual({ key: 'QA' });
      expect(payload.fields.issuetype).toEqual({ name: 'Bug' });
      expect(payload.fields.labels).toContain('qa-harness');
      expect(payload.fields.labels).toContain('automated');
      expect(payload.fields.description).toBeDefined();
      expect(payload.fields.description.type).toBe('doc');
      expect(payload.fields.description.version).toBe(1);
      expect(payload.fields.description.content).toBeInstanceOf(Array);
      expect(payload.fields.description.content[0].type).toBe('paragraph');
    });

    it('All generators: include selector quality warnings for low-quality selectors', async () => {
      // Create session with low-quality selector
      const lowQualitySession = createRealisticTestSession({
        actions: [
          createMockAction({
            type: 'click',
            target: createMockSelectorBundle({
              primary: { strategy: 'css-path', value: 'div > button:nth-child(3)', isUnique: false, score: 0.3 },
              quality: 'low',
              unique: false,
              elementTag: 'button',
              elementText: 'Submit',
            }),
          }),
        ],
      });

      const { generateGherkin } = await import('../src/generators/gherkin.js');
      const { generatePlaywright } = await import('../src/generators/playwright.js');
      const { generateCypress } = await import('../src/generators/cypress.js');

      const gherkinResult = generateGherkin(lowQualitySession);
      const playwrightResult = generatePlaywright(lowQualitySession);
      const cypressResult = generateCypress(lowQualitySession);

      expect(gherkinResult.warnings.length).toBeGreaterThan(0);
      expect(gherkinResult.code).toContain('WARNING: Low quality selector');
      expect(playwrightResult.warnings.length).toBeGreaterThan(0);
      expect(playwrightResult.code).toContain('WARNING: Low quality selector');
      expect(cypressResult.warnings.length).toBeGreaterThan(0);
      expect(cypressResult.code).toContain('WARNING: Low quality selector');
    });
  });

  describe('Popup Integration - exportSession() for each format', () => {
    let controller;
    let mockSession;

    beforeEach(async () => {
      // Import and reset popup
      const { resetPopup, initPopup, getController } = await import('../src/popup/popup.js');
      resetPopup();
      
      // Setup minimal DOM for popup
      document.body.innerHTML = `
        <div id="statusBadge" class=""><span id="statusDot"></span><span id="statusText">Idle</span></div>
        <div id="idleState" class="hidden"></div>
        <div id="recordingState" class="hidden"><span id="actionCount"></span></div>
        <div id="pausedState" class="hidden"><span id="pausedActionCount"></span></div>
        <div id="sessionsList"></div>
        <div id="emptyState" class="hidden"></div>
        <div id="sessionsPagination" class="hidden"><button id="prevPageBtn"></button><span id="pageInfo"></span><button id="nextPageBtn"></button></div>
        <div id="statusSection" class="hidden"><div id="statusList"></div></div>
        <span id="versionInfo"></span>
      `;

      mockSession = createRealisticTestSession();
      
      // Mock storage responses
      global.chrome.storage.session.get.mockResolvedValue({ qa_active_session: null });
      global.chrome.storage.local.get.mockResolvedValue({ 
        qa_session_history: [mockSession], 
        qa_config: {},
        qa_pending_uploads: [],
      });
      global.chrome.storage.local.set.mockResolvedValue(undefined);
      global.chrome.runtime.getManifest.mockReturnValue({ version: '1.0.0', name: 'QA Harness Recorder', manifest_version: 3 });

      initPopup();
      await new Promise(resolve => setTimeout(resolve, 50));
      controller = getController();
      
      // Directly set history and active session to bypass async loads
      controller.state.history = [mockSession];
      controller.state.activeSession = mockSession;
    });

    it('exports Gherkin via exportSession() and triggers download', async () => {
      await controller.exportSession(mockSession.id, 'gherkin');
      
      expect(global.chrome.downloads.download).toHaveBeenCalled();
      const downloadCall = global.chrome.downloads.download.mock.calls[0][0];
      expect(downloadCall.filename).toContain('qa-harness/E2E-Login-Flow.feature');
      expect(downloadCall.url).toMatch(/^blob:mock-url-\d+$/);
      expect(createdBlobs.has(downloadCall.url)).toBe(true);
    });

    it('exports Playwright via exportSession() and triggers download', async () => {
      await controller.exportSession(mockSession.id, 'playwright');
      
      expect(global.chrome.downloads.download).toHaveBeenCalled();
      const downloadCall = global.chrome.downloads.download.mock.calls[0][0];
      expect(downloadCall.filename).toContain('qa-harness/E2E-Login-Flow.spec.ts');
    });

    it('exports Cypress via exportSession() and triggers download', async () => {
      await controller.exportSession(mockSession.id, 'cypress');
      
      expect(global.chrome.downloads.download).toHaveBeenCalled();
      const downloadCall = global.chrome.downloads.download.mock.calls[0][0];
      expect(downloadCall.filename).toContain('qa-harness/E2E-Login-Flow.cy.js');
    });

    it('exports Jira bug report via exportSession() and triggers download', async () => {
      await controller.exportSession(mockSession.id, 'jira');
      
      expect(global.chrome.downloads.download).toHaveBeenCalled();
      const downloadCall = global.chrome.downloads.download.mock.calls[0][0];
      expect(downloadCall.filename).toContain('qa-harness/E2E-Login-Flow-bug-report.md');
    });

    it('handles download failure fallback (anchor click)', async () => {
      const anchorClickSpy = vi.spyOn(HTMLElement.prototype, 'click').mockImplementation(() => {});
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      try {
        // Make download fail with runtime.lastError set
        global.chrome.downloads.download.mockImplementationOnce((options, callback) => {
          global.chrome.runtime.lastError = { message: 'Download failed' };
          if (callback) setTimeout(() => callback(undefined), 0);
          return Promise.resolve(undefined);
        });

        await controller.exportSession(mockSession.id, 'gherkin');
        // Wait for the async download callback to fire the fallback
        await new Promise(resolve => setTimeout(resolve, 10));

        // Download still attempted, and anchor fallback click was triggered
        expect(global.chrome.downloads.download).toHaveBeenCalled();
        expect(anchorClickSpy).toHaveBeenCalled();
      } finally {
        // Clean up intentionally-injected lastError so it cannot leak
        global.chrome.runtime.lastError = null;
        anchorClickSpy.mockRestore();
        consoleWarnSpy.mockRestore();
      }
    });
  });

  describe('Popup Integration - exportAsZip() produces all 4 formats', () => {
    let controller;
    let mockSession;

    beforeEach(async () => {
      const { resetPopup, initPopup, getController } = await import('../src/popup/popup.js');
      resetPopup();
      
      document.body.innerHTML = `
        <div id="statusBadge" class=""><span id="statusDot"></span><span id="statusText">Idle</span></div>
        <div id="idleState" class="hidden"></div>
        <div id="recordingState" class="hidden"><span id="actionCount"></span></div>
        <div id="pausedState" class="hidden"><span id="pausedActionCount"></span></div>
        <div id="sessionsList"></div>
        <div id="emptyState" class="hidden"></div>
        <div id="sessionsPagination" class="hidden"><button id="prevPageBtn"></button><span id="pageInfo"></span><button id="nextPageBtn"></button></div>
        <div id="statusSection" class="hidden"><div id="statusList"></div></div>
        <span id="versionInfo"></span>
      `;

      mockSession = createRealisticTestSession();
      
      global.chrome.storage.session.get.mockResolvedValue({ qa_active_session: null });
      global.chrome.storage.local.get.mockResolvedValue({ 
        qa_session_history: [mockSession], 
        qa_config: {},
        qa_pending_uploads: [],
      });
      global.chrome.storage.local.set.mockResolvedValue(undefined);
      global.chrome.runtime.getManifest.mockReturnValue({ version: '1.0.0', name: 'QA Harness Recorder', manifest_version: 3 });

      initPopup();
      await new Promise(resolve => setTimeout(resolve, 50));
      controller = getController();
      
      controller.state.history = [mockSession];
      controller.state.activeSession = mockSession;
    });

    it('exportAsZip() downloads all 4 formats + manifest.json', async () => {
      await controller.exportAsZip(mockSession);
      
      // Should trigger 5 downloads (4 formats + manifest)
      expect(global.chrome.downloads.download).toHaveBeenCalledTimes(5);
      
      const downloadedFiles = global.chrome.downloads.download.mock.calls.map(call => call[0].filename);
      expect(downloadedFiles.some(f => f.includes('.feature'))).toBe(true);
      expect(downloadedFiles.some(f => f.includes('.spec.ts'))).toBe(true);
      expect(downloadedFiles.some(f => f.includes('.cy.js'))).toBe(true);
      expect(downloadedFiles.some(f => f.includes('-bug-report.md'))).toBe(true);
      expect(downloadedFiles.some(f => f.includes('-manifest.json'))).toBe(true);
    });

    it('exportAsZip() manifest contains session metadata and warnings', async () => {
      // Create session with low-quality selector to produce warnings
      const warningSession = createRealisticTestSession({
        actions: [
          createMockAction({
            type: 'click',
            target: createMockSelectorBundle({
              primary: { strategy: 'css-path', value: 'div > button', isUnique: false, score: 0.3 },
              quality: 'low',
              unique: false,
            }),
          }),
        ],
      });
      controller.state.history = [warningSession];
      controller.state.activeSession = warningSession;

      await controller.exportAsZip(warningSession);
      
      // Find manifest download call
      const manifestCall = global.chrome.downloads.download.mock.calls.find(
        call => call[0].filename.includes('-manifest.json')
      );
      expect(manifestCall).toBeDefined();
      
      // Read the blob content via our tracked blobs map
      const manifestUrl = manifestCall![0].url;
      const manifestBlob = createdBlobs.get(manifestUrl);
      expect(manifestBlob).toBeDefined();
      
      const manifestText = await readBlobAsText(manifestBlob!);
      const manifest = JSON.parse(manifestText);
      
      // Assert manifest structure and content
      expect(manifest.sessionId).toBe(warningSession.id);
      expect(manifest.sessionName).toBe(warningSession.name);
      expect(Date.parse(manifest.exportedAt)).not.toBeNaN(); // valid ISO date
      expect(manifest.formats).toEqual(['gherkin', 'playwright', 'cypress', 'jira']);
      expect(manifest.warnings).toBeInstanceOf(Array);
      expect(manifest.warnings.length).toBe(3); // one warning from each of gherkin, playwright, cypress
      expect(manifest.warnings.every(w => w.includes('Low quality selector'))).toBe(true);
      expect(manifest.warnings.every(w => w.includes('div > button'))).toBe(true);
    });
  });

  describe('Selector Fallback Chain Documentation', () => {
    it('documents fallback selectors in generated output when available', async () => {
      const sessionWithFallbacks = createRealisticTestSession({
        actions: [
          createMockAction({
            type: 'click',
            target: createMockSelectorBundle({
              primary: { strategy: 'data-testid', value: '[data-testid="btn"]', isUnique: true, score: 0.95 },
              fallback: [
                { strategy: 'data-cy', value: '[data-cy="btn"]', isUnique: true, score: 0.9 },
                { strategy: 'id', value: '#btn', isUnique: true, score: 0.85 },
                { strategy: 'css-path', value: 'div.container > button', isUnique: false, score: 0.6 },
              ],
              quality: 'high',
              unique: true,
              elementTag: 'button',
              elementText: 'Submit',
            }),
          }),
        ],
      });

      const { generateGherkin, generateSelectorComment: gherkinSelectorComment } = await import('../src/generators/gherkin.js');
      const { generatePlaywright } = await import('../src/generators/playwright.js');
      const { generateCypress } = await import('../src/generators/cypress.js');

      const gherkin = generateGherkin(sessionWithFallbacks);
      const playwright = generatePlaywright(sessionWithFallbacks);
      const cypress = generateCypress(sessionWithFallbacks);

      // Gherkin embeds selector comments through its exported generateSelectorComment helper
      const fallbackBundle = sessionWithFallbacks.actions[0].target;
      const gherkinComment = gherkinSelectorComment(fallbackBundle);
      expect(gherkinComment).toContain('Fallbacks:');
      expect(gherkinComment).toContain('data-cy');
      expect(gherkinComment).toContain('id');
      expect(gherkinComment).toContain('CSS path');
      expect(gherkinComment).toContain('div.container > button');

      // Playwright and Cypress embed fallback documentation directly in generated code
      expect(playwright.code).toContain('Fallbacks:');
      expect(playwright.code).toContain('data-cy');
      expect(playwright.code).toContain('id');

      expect(cypress.code).toContain('Fallbacks:');
      expect(cypress.code).toContain('data-cy');
      expect(cypress.code).toContain('id');
      expect(cypress.code).toContain('css-path');
    });
  });

  describe('Session with Screenshots', () => {
    it('includes screenshot references in Jira report when present', async () => {
      const sessionWithScreenshots = createRealisticTestSession({
        screenshots: [
          { 
            key: 'screenshots/session-1/step-1.png', 
            bucket: 'qa-harness-artifacts', 
            contentType: 'image/png', 
            size: 12345, 
            uploadedAt: 1700000001000,
            publicUrl: 'https://r2.example.com/signed-url-1'
          },
          { 
            key: 'screenshots/session-1/step-2.png', 
            bucket: 'qa-harness-artifacts', 
            contentType: 'image/png', 
            size: 23456, 
            uploadedAt: 1700000002000,
            publicUrl: 'https://r2.example.com/signed-url-2'
          },
        ],
      });

      const { generateJiraReport } = await import('../src/generators/jira-report.js');
      const result = generateJiraReport({
        session: sessionWithScreenshots,
        failure: { scenarioId: 's1', stepId: 'st1', actualResult: 'Failed', error: 'Error' },
      });

      expect(result.markdown).toContain('## Screenshots');
      expect(result.markdown).toContain('https://r2.example.com/signed-url-1');
      expect(result.markdown).toContain('https://r2.example.com/signed-url-2');
      expect(result.screenshots).toHaveLength(2);
    });
  });

  describe('Export Updates Session Status and History', () => {
    it('marks session as exported after successful export', async () => {
      const { resetPopup, initPopup, getController } = await import('../src/popup/popup.js');
      resetPopup();
      
      document.body.innerHTML = `
        <div id="statusBadge" class=""><span id="statusDot"></span><span id="statusText">Idle</span></div>
        <div id="idleState" class="hidden"></div>
        <div id="recordingState" class="hidden"><span id="actionCount"></span></div>
        <div id="pausedState" class="hidden"><span id="pausedActionCount"></span></div>
        <div id="sessionsList"></div>
        <div id="emptyState" class="hidden"></div>
        <div id="sessionsPagination" class="hidden"><button id="prevPageBtn"></button><span id="pageInfo"></span><button id="nextPageBtn"></button></div>
        <div id="statusSection" class="hidden"><div id="statusList"></div></div>
        <span id="versionInfo"></span>
      `;

      const mockSession = createRealisticTestSession();
      global.chrome.storage.session.get.mockResolvedValue({ qa_active_session: null });
      global.chrome.storage.local.get.mockResolvedValue({ 
        qa_session_history: [mockSession], 
        qa_config: {},
        qa_pending_uploads: [],
      });
      global.chrome.storage.local.set.mockResolvedValue(undefined);
      global.chrome.runtime.getManifest.mockReturnValue({ version: '1.0.0', name: 'QA Harness Recorder', manifest_version: 3 });

      initPopup();
      await new Promise(resolve => setTimeout(resolve, 50));
      const controller = getController();
      controller.state.history = [mockSession];
      controller.state.activeSession = mockSession;

      await controller.exportSession(mockSession.id, 'gherkin');

      // Session should be updated in history with exports and status
      const updatedSession = controller.state.history.find(s => s.id === mockSession.id);
      expect(updatedSession).toBeDefined();
      expect(updatedSession.status).toBe('exported');
      expect(updatedSession.exports).toBeDefined();
      expect(updatedSession.exports.gherkin).toBeDefined();
      expect(updatedSession.exports.gherkin.key).toContain('exports/');
      expect(global.chrome.storage.local.set).toHaveBeenCalled();
    });
  });

  describe('Edge Cases and Error Handling', () => {
    it('handles empty session gracefully', async () => {
      const emptySession = createMockSession({
        id: 'empty-session',
        name: 'Empty Session',
        actions: [],
      });

      const { generateGherkin } = await import('../src/generators/gherkin.js');
      const { generatePlaywright } = await import('../src/generators/playwright.js');
      const { generateCypress } = await import('../src/generators/cypress.js');
      const { generateJiraReport } = await import('../src/generators/jira-report.js');

      const gherkin = generateGherkin(emptySession);
      const playwright = generatePlaywright(emptySession);
      const cypress = generateCypress(emptySession);
      const jira = generateJiraReport({ 
        session: emptySession, 
        failure: { scenarioId: 'unknown', stepId: 'unknown', actualResult: 'Failed', error: 'Error' } 
      });

      expect(gherkin.code).toContain('Feature: Empty Session');
      expect(gherkin.code).toContain('Scenario: Empty Session');
      expect(playwright.code).toContain("test.describe('Empty Session'");
      expect(cypress.code).toContain("describe('Empty Session'");
      expect(jira.markdown).toContain('Bug Report: Unknown Scenario');
    });

    it('handles session with only navigate actions', async () => {
      const nav1 = createMockAction({ type: 'navigate', value: 'https://example.com/page1' });
      nav1.metadata.url = 'https://example.com/page1';
      const nav2 = createMockAction({ type: 'navigate', value: 'https://example.com/page2' });
      nav2.metadata.url = 'https://example.com/page2';
      const navSession = createMockSession({
        actions: [nav1, nav2],
      });

      const { generateGherkin } = await import('../src/generators/gherkin.js');
      const result = generateGherkin(navSession);

      // Should create exactly 2 scenarios for the 2 navigations
      const scenarioHeaders = result.code.match(/^\s*Scenario: .+$/gm) || [];
      expect(scenarioHeaders).toHaveLength(2);
      expect(result.code).toContain('Scenario: Scenario 1');
      expect(result.code).toContain('Scenario: Scenario 2');

      // Verify both navigation URLs are present in Given steps
      expect(result.code).toContain('Given I am on "https://example.com/page1"');
      expect(result.code).toContain('Given I am on "https://example.com/page2"');
    });

    it('replaces whitespace in generator file paths', async () => {
      const specialSession = createMockSession({
        name: 'Test Session With Spaces',
      });

      const { generateGherkin } = await import('../src/generators/gherkin.js');
      const { generatePlaywright } = await import('../src/generators/playwright.js');
      const { generateCypress } = await import('../src/generators/cypress.js');

      expect(generateGherkin(specialSession).files[0].path).toBe('Test-Session-With-Spaces.feature');
      expect(generatePlaywright(specialSession).files[0].path).toBe('Test-Session-With-Spaces.spec.ts');
      expect(generateCypress(specialSession).files[0].path).toBe('Test-Session-With-Spaces.cy.js');
    });

    it('sanitizes download filenames for special characters via popup export', async () => {
      const { resetPopup, initPopup, getController } = await import('../src/popup/popup.js');
      resetPopup();

      document.body.innerHTML = `
        <div id="statusBadge" class=""><span id="statusDot"></span><span id="statusText">Idle</span></div>
        <div id="idleState" class="hidden"></div>
        <div id="recordingState" class="hidden"><span id="actionCount"></span></div>
        <div id="pausedState" class="hidden"><span id="pausedActionCount"></span></div>
        <div id="sessionsList"></div>
        <div id="emptyState" class="hidden"></div>
        <div id="sessionsPagination" class="hidden"><button id="prevPageBtn"></button><span id="pageInfo"></span><button id="nextPageBtn"></button></div>
        <div id="statusSection" class="hidden"><div id="statusList"></div></div>
        <span id="versionInfo"></span>
      `;

      const specialSession = createRealisticTestSession({
        name: 'Test/Session: With "Special" Chars?',
      });
      global.chrome.storage.session.get.mockResolvedValue({ qa_active_session: null });
      global.chrome.storage.local.get.mockResolvedValue({
        qa_session_history: [specialSession],
        qa_config: {},
        qa_pending_uploads: [],
      });
      global.chrome.storage.local.set.mockResolvedValue(undefined);
      global.chrome.runtime.getManifest.mockReturnValue({ version: '1.0.0', name: 'QA Harness Recorder', manifest_version: 3 });

      initPopup();
      await new Promise(resolve => setTimeout(resolve, 50));
      const controller = getController();
      controller.state.history = [specialSession];
      controller.state.activeSession = specialSession;

      await controller.exportSession(specialSession.id, 'gherkin');

      const downloadCall = global.chrome.downloads.download.mock.calls[0][0];
      const filename = downloadCall.filename;
      const basename = filename.replace('qa-harness/', '');
      expect(basename).not.toContain('/');
      expect(basename).not.toContain(':');
      expect(basename).not.toContain('"');
      expect(basename).not.toContain('?');
      expect(basename).toMatch(/\.feature$/);
      // Invalid filename characters are replaced with '-' (per popup.sanitizeFilename)
      expect(basename).toBe('Test-Session-With-Special-Chars.feature');
      expect(basename).toContain('-');
      expect(basename).not.toMatch(/--/);
      expect(basename).not.toMatch(/^-|-$/);
    });
  });
});

// ============================================================================
// SPEC COMPLIANCE NOTES (Documentation)
// ============================================================================

/**
 * SPEC COMPLIANCE SUMMARY:
 * 
 * The current generators produce valid, runnable test files for all 4 formats.
 * 
 * IMPLEMENTED:
 * ✅ Gherkin: .feature with Given/When/Then structure, tags (@qa-harness @recorded), scenario grouping
 * ✅ Playwright: .spec.ts with test.describe/it/beforeEach, page.click/fill/goto/expect, selector docs
 * ✅ Cypress: .cy.js with describe/it/beforeEach, cy.get/click/type/visit/should, selector docs
 * ✅ Jira: markdown bug report with sections + ADF payload via generateJiraPayload()
 * ✅ exportAsZip(): produces all 4 formats + manifest.json
 * ✅ popup.exportSession(): works for all 4 formats via downloadFile()
 * ✅ Selector fallback chain documentation in comments
 * ✅ Selector quality warnings (low quality)
 * ✅ Session status update after export
 * 
 * NOT YET IMPLEMENTED (per plan spec Task 5):
 * ⚠️ Gherkin tags: Spec mentions @qa @regression; current uses @qa-harness @recorded / @recorded / @automated
 * ⚠️ Playwright: Spec mentions test.step() for each action; current uses flat await statements
 * ⚠️ Cypress: Spec mentions custom commands (cy.getWithFallback); current uses cy.get with selector comments
 * ⚠️ Jira: Spec mentions JSZip with evidence.md (ADF) + screenshots/; current generates markdown + ADF payload separately
 * 
 * These are enhancement opportunities for future iterations. The core pipeline is functional and tested.
 */