/**
 * Cypress Generator - QA Harness Recorder
 * Generates Cypress (.cy.js) test files from recorded sessions
 * Runs in extension context (Vanilla ES Module)
 * 
 * @module generators/cypress
 */

/**
 * @typedef {import('../../shared/types').Session} Session
 * @typedef {import('../../shared/types').RecordedAction} RecordedAction
 * @typedef {import('../../shared/types').SelectorBundle} SelectorBundle
 * @typedef {import('../../shared/types').GeneratedTest} GeneratedTest
 */

/**
 * Generate Cypress test file from session
 * @param {Session} session
 * @returns {GeneratedTest}
 */
export function generateCypress(session) {
  const warnings = [];
  let code = `// Auto-generated from QA Harness session ${session.id}\n`;
  code += `// Source URL: ${session.url}\n`;
  code += `// Recorded: ${new Date(session.createdAt).toISOString()}\n`;
  code += `// Actions: ${session.actions.length}\n\n`;

  // Group actions into scenarios
  const scenarios = groupActionsIntoScenarios(session.actions);

  code += `describe('${escapeCypress(session.name)}', () => {\n`;
  code += `  beforeEach(() => {\n`;
  code += `    cy.visit('${escapeCypress(session.url)}');\n`;
  code += `  });\n\n`;

  for (let i = 0; i < scenarios.length; i++) {
    const scenario = scenarios[i];
    const testName = scenario.name || `Test ${i + 1}`;
    
    code += `  it('${escapeCypress(testName)}', () => {\n`;
    
    for (const step of scenario.steps) {
      const cypressStep = convertActionToCypressStep(step);
      code += `    ${cypressStep}\n`;
      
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
    format: 'cypress',
    code,
    files: [{ path: `${session.name.replace(/\s+/g, '-')}.cy.js`, content: code }],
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
 * Convert recorded action to Cypress code
 * @param {RecordedAction} action
 * @returns {string}
 */
function convertActionToCypressStep(action) {
  const target = action.target;
  const selector = buildCypressSelector(target?.primary);
  const value = action.value;
  const actionType = action.type;

  switch (actionType) {
    case 'click':
      return `cy.get('${selector}').click();`;
    case 'input':
      return `cy.get('${selector}').type('${escapeCypress(value || '')}');`;
    case 'select':
      return `cy.get('${selector}').select('${escapeCypress(value || '')}');`;
    case 'navigate':
      return `cy.visit('${escapeCypress(action.metadata?.url || '')}');`;
    case 'assertion':
      return convertAssertionToCypress(action, selector);
    case 'hover':
      return `cy.get('${selector}').trigger('mouseover');`;
    case 'scroll':
      return `cy.scrollTo('bottom');`;
    case 'keydown':
      return `cy.get('${selector}').type('{${escapeCypress(value || '')}}');`;
    case 'wait':
      return `cy.get('${selector}', { timeout: 10000 }).should('be.visible');`;
    default:
      return `// ${actionType}: ${action.target?.elementText || 'unknown'}`;
  }
}

/**
 * Build Cypress selector from primary selector
 * @param {Object} primary
 * @returns {string}
 */
function buildCypressSelector(primary) {
  if (!primary) return '';
  
  const strategy = primary.strategy;
  const value = primary.value;
  
  // For data-* attributes, wrap in brackets
  if (['data-testid', 'data-cy', 'data-qa'].includes(strategy)) {
    return `[${strategy}="${escapeCypress(value)}"]`;
  }
  
  // For aria-label and role
  if (['aria-label', 'role'].includes(strategy)) {
    return `[${strategy}="${escapeCypress(value)}"]`;
  }
  
  // For id, CSS path, XPath - use as-is
  return escapeCypress(value);
}

/**
 * Convert assertion to Cypress should
 * @param {RecordedAction} action
 * @param {string} selector
 * @returns {string}
 */
function convertAssertionToCypress(action, selector) {
  const assertionType = action.assertionType;
  const expected = action.expectedValue || '';
  const escapedExpected = escapeCypress(expected);
  
  switch (assertionType) {
    case 'equals':
      return `cy.get('${selector}').should('have.value', '${escapedExpected}');`;
    case 'contains':
      return `cy.get('${selector}').should('contain', '${escapedExpected}');`;
    case 'exists':
      return `cy.get('${selector}').should('exist');`;
    case 'not-exists':
      return `cy.get('${selector}').should('not.exist');`;
    case 'visible':
      return `cy.get('${selector}').should('be.visible');`;
    case 'hidden':
      return `cy.get('${selector}').should('not.be.visible');`;
    case 'enabled':
      return `cy.get('${selector}').should('be.enabled');`;
    case 'disabled':
      return `cy.get('${selector}').should('be.disabled');`;
    default:
      return `// Assertion: ${assertionType} "${escapedExpected}"`;
  }
}

/**
 * Escape string for Cypress
 * @param {string} str
 * @returns {string}
 */
function escapeCypress(str) {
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
export default { generateCypress, generateSelectorComment };