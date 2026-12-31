/**
 * Playwright Generator - QA Harness Recorder
 * Generates Playwright (.spec.ts) test files from recorded sessions
 * Runs in extension context (Vanilla ES Module)
 * 
 * @module generators/playwright
 */

/**
 * @typedef {import('../../shared/types').Session} Session
 * @typedef {import('../../shared/types').RecordedAction} RecordedAction
 * @typedef {import('../../shared/types').SelectorBundle} SelectorBundle
 * @typedef {import('../../shared/types').GeneratedTest} GeneratedTest
 */

const PLAYWRIGHT_SELECTOR_PREFIX = {
  'data-testid': '',
  'data-cy': '',
  'data-qa': '',
  'id': '#',
  'aria-label': '[aria-label="',
  'role': '[role="',
  'css-path': '',
  'xpath': 'xpath=',
};

const PLAYWRIGHT_SELECTOR_SUFFIX = {
  'data-testid': '',
  'data-cy': '',
  'data-qa': '',
  'id': '',
  'aria-label': '"]',
  'role': '"]',
  'css-path': '',
  'xpath': '',
};

/**
 * Generate Playwright test file from session
 * @param {Session} session
 * @returns {GeneratedTest}
 */
export function generatePlaywright(session) {
  const warnings = [];
  let code = `import { test, expect } from '@playwright/test';\n\n`;
  code += `// Auto-generated from QA Harness session ${session.id}\n`;
  code += `// Source URL: ${session.url}\n`;
  code += `// Recorded: ${new Date(session.createdAt).toISOString()}\n`;
  code += `// Actions: ${session.actions.length}\n\n`;

  // Group actions into scenarios
  const scenarios = groupActionsIntoScenarios(session.actions);

  code += `test.describe('${escapePlaywright(session.name)}', () => {\n`;
  code += `  test.beforeEach(async ({ page }) => {\n`;
  code += `    await page.goto('${escapePlaywright(session.url)}');\n`;
  code += `  });\n\n`;

  for (let i = 0; i < scenarios.length; i++) {
    const scenario = scenarios[i];
    const testName = scenario.name || `Test ${i + 1}`;
    
    code += `  test('${escapePlaywright(testName)}', async ({ page }) => {\n`;
    
    for (const step of scenario.steps) {
      const playwrightStep = convertActionToPlaywrightStep(step);
      code += `    ${playwrightStep}\n`;
      
      // Add selector quality warning as comment
      if (step.target?.quality === 'low') {
        warnings.push(`Low quality selector in ${testName} - ${step.id}: ${step.target.primary?.value}`);
        code += `    // WARNING: Low quality selector (${step.target.primary?.strategy}): ${step.target.primary?.value}\n`;
      }
      
      // Add selector comment for documentation
      if (step.target?.primary) {
        const selectorComment = generateSelectorComment(step.target);
        if (selectorComment) {
          code += `    // ${selectorComment.split('\n').join('\n    // ')}\n`;
        }
      }
    }
    
    code += `  });\n\n`;
  }

  code += `});\n`;

  return {
    sessionId: session.id,
    format: 'playwright',
    code,
    files: [{ path: `${session.name.replace(/\s+/g, '-')}.spec.ts`, content: code }],
    warnings,
    createdAt: Date.now(),
  };
}

/**
 * Group actions into logical scenarios
 * @param {RecordedAction[]} actions
 * @returns {Array<{name: string, steps: RecordedAction[]}>}
 */
function groupActionsIntoScenarios(actions) {
  if (!actions.length) {
    return [{ name: 'Empty Session', steps: [] }];
  }

  const scenarios = [];
  let currentScenario = { name: 'Test 1', steps: [] };
  let scenarioCount = 1;

  for (const action of actions) {
    currentScenario.steps.push(action);
    
    if (action.type === 'navigate' && currentScenario.steps.length > 1) {
      scenarios.push(currentScenario);
      scenarioCount++;
      currentScenario = { name: `Test ${scenarioCount}`, steps: [action] };
    }
  }

  if (currentScenario.steps.length > 0) {
    scenarios.push(currentScenario);
  }

  return scenarios;
}

/**
 * Convert recorded action to Playwright code
 * @param {RecordedAction} action
 * @returns {string}
 */
function convertActionToPlaywrightStep(action) {
  const target = action.target;
  const selector = buildPlaywrightSelector(target?.primary);
  const value = action.value;
  const actionType = action.type;

  switch (actionType) {
    case 'click':
      return `await page.click('${selector}');`;
    case 'input':
      return `await page.fill('${selector}', '${escapePlaywright(value || '')}');`;
    case 'select':
      return `await page.selectOption('${selector}', '${escapePlaywright(value || '')}');`;
    case 'navigate':
      return `await page.goto('${escapePlaywright(action.metadata?.url || '')}');`;
    case 'assertion':
      return convertAssertionToPlaywright(action, selector);
    case 'hover':
      return `await page.hover('${selector}');`;
    case 'scroll':
      return `await page.evaluate(() => window.scrollTo(0, ${action.value?.y || 'document.body.scrollHeight'}));`;
    case 'keydown':
      return `await page.keyboard.press('${escapePlaywright(value || '')}');`;
    case 'wait':
      return `await page.waitForSelector('${selector}', { state: 'visible' });`;
    default:
      return `// ${actionType}: ${action.target?.elementText || 'unknown'}`;
  }
}

/**
 * Build Playwright selector from primary selector
 * @param {Object} primary
 * @returns {string}
 */
function buildPlaywrightSelector(primary) {
  if (!primary) return '';
  
  const strategy = primary.strategy;
  const value = primary.value;
  const prefix = PLAYWRIGHT_SELECTOR_PREFIX[strategy] || '';
  const suffix = PLAYWRIGHT_SELECTOR_SUFFIX[strategy] || '';
  
  // For data-* attributes, wrap in brackets
  if (['data-testid', 'data-cy', 'data-qa'].includes(strategy)) {
    return `[${strategy}="${escapePlaywright(value)}"]`;
  }
  
  // For aria-label and role, already handled by prefix/suffix
  if (['aria-label', 'role'].includes(strategy)) {
    return `${prefix}${escapePlaywright(value)}${suffix}`;
  }
  
  // For id, CSS path, XPath - use as-is with prefix
  return `${prefix}${escapePlaywright(value)}${suffix}`;
}

/**
 * Convert assertion to Playwright expect
 * @param {RecordedAction} action
 * @param {string} selector
 * @returns {string}
 */
function convertAssertionToPlaywright(action, selector) {
  const assertionType = action.assertionType;
  const expected = action.expectedValue || '';
  const escapedExpected = escapePlaywright(expected);
  
  switch (assertionType) {
    case 'equals':
      return `await expect(page.locator('${selector}')).toHaveValue('${escapedExpected}');`;
    case 'contains':
      return `await expect(page.locator('${selector}')).toContainText('${escapedExpected}');`;
    case 'exists':
      return `await expect(page.locator('${selector}')).toBeAttached();`;
    case 'not-exists':
      return `await expect(page.locator('${selector}')).not.toBeAttached();`;
    case 'visible':
      return `await expect(page.locator('${selector}')).toBeVisible();`;
    case 'hidden':
      return `await expect(page.locator('${selector}')).toBeHidden();`;
    case 'enabled':
      return `await expect(page.locator('${selector}')).toBeEnabled();`;
    case 'disabled':
      return `await expect(page.locator('${selector}')).toBeDisabled();`;
    default:
      return `// Assertion: ${assertionType} "${escapedExpected}"`;
  }
}

/**
 * Escape string for Playwright
 * @param {string} str
 * @returns {string}
 */
function escapePlaywright(str) {
  if (!str) return '';
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

/**
 * Generate selector comment for documentation
 * @param {SelectorBundle} selectorBundle
 * @returns {string}
 */
export function generateSelectorComment(selectorBundle) {
  if (!selectorBundle) return '';
  
  const primary = selectorBundle.primary;
  if (!primary) return '';
  
  let comment = `Selector: ${primary.strategy} = "${primary.value}"`;
  if (!selectorBundle.unique) {
    comment += ` (NOT UNIQUE - quality: ${selectorBundle.quality})`;
  }
  
  if (selectorBundle.fallback?.length) {
    comment += `\n  Fallbacks:`;
    for (const fb of selectorBundle.fallback) {
      comment += `\n    ${fb.strategy} = "${fb.value}" (unique: ${fb.isUnique})`;
    }
  }
  
  return comment;
}

// Export for use in other modules
export default { generatePlaywright, generateSelectorComment };