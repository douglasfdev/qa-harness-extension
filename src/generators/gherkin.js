/**
 * Gherkin Generator - QA Harness Recorder
 * Generates Gherkin (.feature) test files from recorded sessions
 * Runs in extension context (Vanilla ES Module)
 * 
 * @module generators/gherkin
 */

/**
 * @typedef {import('../../shared/types').Session} Session
 * @typedef {import('../../shared/types').RecordedAction} RecordedAction
 * @typedef {import('../../shared/types').SelectorBundle} SelectorBundle
 * @typedef {import('../../shared/types').GeneratedTest} GeneratedTest
 */

const SELECTOR_STRATEGY_LABELS = {
  'data-testid': 'data-testid',
  'data-cy': 'data-cy',
  'data-qa': 'data-qa',
  'id': 'id',
  'aria-label': 'aria-label',
  'role': 'role',
  'css-path': 'CSS path',
  'xpath': 'XPath',
};

/**
 * Generate Gherkin feature file from session
 * @param {Session} session 
 * @returns {GeneratedTest}
 */
export function generateGherkin(session) {
  const warnings = [];
  let code = `@qa-harness @recorded\n`;
  code += `Feature: ${escapeGherkin(session.name)}\n\n`;
  code += `  # Auto-generated from QA Harness session ${session.id}\n`;
  code += `  # Source URL: ${session.url}\n`;
  code += `  # Recorded: ${new Date(session.createdAt).toISOString()}\n`;
  code += `  # Actions: ${session.actions.length}\n\n`;

  // Group actions into scenarios (simple heuristic: split on navigation)
  const scenarios = groupActionsIntoScenarios(session.actions);

  for (let i = 0; i < scenarios.length; i++) {
    const scenario = scenarios[i];
    const tags = scenario.tags || ['automated'];
    const tagString = tags.map(t => `@${t}`).join(' ');
    
    code += `  ${tagString}\n`;
    code += `  Scenario: ${escapeGherkin(scenario.name)}\n\n`;

    for (const step of scenario.steps) {
      const gherkinStep = convertActionToGherkinStep(step);
      code += `    ${gherkinStep}\n`;
      
      // Add selector quality warning as comment
      if (step.target?.quality === 'low') {
        warnings.push(`Low quality selector in ${scenario.name} - ${step.id}: ${step.target.primary?.value}`);
        code += `    # WARNING: Low quality selector (${step.target.primary?.strategy}): ${step.target.primary?.value}\n`;
      }
    }
    code += `\n`;
  }

  return {
    sessionId: session.id,
    format: 'gherkin',
    code,
    files: [{ path: `${session.name.replace(/\s+/g, '-')}.feature`, content: code }],
    warnings,
    createdAt: Date.now(),
  };
}

/**
 * Group actions into logical scenarios
 * @param {RecordedAction[]} actions
 * @returns {Array<{name: string, steps: RecordedAction[], tags: string[]}>}
 */
function groupActionsIntoScenarios(actions) {
  if (!actions.length) {
    return [{ name: 'Empty Session', steps: [], tags: ['empty'] }];
  }

  const scenarios = [];
  let currentScenario = { name: 'Scenario 1', steps: [], tags: ['recorded'] };
  let scenarioCount = 1;

  for (const action of actions) {
    currentScenario.steps.push(action);
    
    // Split on navigation actions (but keep first action)
    if (action.type === 'navigate' && currentScenario.steps.length > 1) {
      scenarios.push(currentScenario);
      scenarioCount++;
      currentScenario = { name: `Scenario ${scenarioCount}`, steps: [action], tags: ['recorded'] };
    }
  }

  if (currentScenario.steps.length > 0) {
    scenarios.push(currentScenario);
  }

  return scenarios;
}

/**
 * Convert recorded action to Gherkin step
 * @param {RecordedAction} action
 * @returns {string}
 */
function convertActionToGherkinStep(action) {
  const target = action.target;
  const elementDesc = target?.elementText || target?.elementTag || 'element';
  const selector = target?.primary?.value || '';
  const strategy = target?.primary?.strategy || '';
  
  switch (action.type) {
    case 'click':
      return `When I click "${escapeGherkin(elementDesc)}"`;
    case 'input':
      return `When I enter "${escapeGherkin(action.value || '')}" in "${escapeGherkin(elementDesc)}"`;
    case 'select':
      return `When I select "${escapeGherkin(action.value || '')}" from "${escapeGherkin(elementDesc)}"`;
    case 'navigate':
      return `Given I am on "${escapeGherkin(action.metadata?.url || 'the page')}"`;
    case 'assertion':
      const assertionText = getAssertionText(action);
      return `Then ${assertionText}`;
    case 'hover':
      return `When I hover over "${escapeGherkin(elementDesc)}"`;
    case 'scroll':
      return `When I scroll to ${action.value?.y ? `${action.value.y}px` : 'bottom'}`;
    case 'keydown':
      return `When I press "${escapeGherkin(action.value || '')}"`;
    case 'wait':
      return `When I wait for ${action.value || 'element'}`;
    default:
      return `When I ${action.type} "${escapeGherkin(elementDesc)}"`;
  }
}

/**
 * Get assertion text for Gherkin
 * @param {RecordedAction} action
 * @returns {string}
 */
function getAssertionText(action) {
  const assertionType = action.assertionType;
  const expected = action.expectedValue || '';
  const elementDesc = action.target?.elementText || action.target?.elementTag || 'element';
  
  switch (assertionType) {
    case 'equals':
      return `I should see "${escapeGherkin(expected)}" in "${escapeGherkin(elementDesc)}"`;
    case 'contains':
      return `I should see "${escapeGherkin(expected)}" contained in "${escapeGherkin(elementDesc)}"`;
    case 'exists':
      return `I should see "${escapeGherkin(elementDesc)}" present`;
    case 'not-exists':
      return `I should not see "${escapeGherkin(elementDesc)}" present`;
    case 'visible':
      return `I should see "${escapeGherkin(elementDesc)}" visible`;
    case 'hidden':
      return `I should not see "${escapeGherkin(elementDesc)}" visible`;
    case 'enabled':
      return `I should be able to interact with "${escapeGherkin(elementDesc)}"`;
    case 'disabled':
      return `I should not be able to interact with "${escapeGherkin(elementDesc)}"`;
    default:
      return `I should verify "${escapeGherkin(elementDesc)}"`;
  }
}

/**
 * Escape string for Gherkin
 * @param {string} str
 * @returns {string}
 */
function escapeGherkin(str) {
  if (!str) return '';
  return String(str)
    .replace(/\\/g, '\\\\')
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
  const strategyLabel = SELECTOR_STRATEGY_LABELS[primary?.strategy] || primary?.strategy;
  
  let comment = `# Selector: ${strategyLabel} = "${primary?.value}"`;
  if (!selectorBundle.unique) {
    comment += ` (NOT UNIQUE - quality: ${selectorBundle.quality})`;
  }
  
  if (selectorBundle.fallback?.length) {
    comment += `\n# Fallbacks:`;
    for (const fb of selectorBundle.fallback) {
      const fbLabel = SELECTOR_STRATEGY_LABELS[fb.strategy] || fb.strategy;
      comment += `\n#   ${fbLabel} = "${fb.value}" (unique: ${fb.isUnique})`;
    }
  }
  
  return comment;
}

// Export for use in other modules
export default { generateGherkin, generateSelectorComment };