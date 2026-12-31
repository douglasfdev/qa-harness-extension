/**
 * Generator Agent - QA Harness Orchestrator
 * Generates executable test code from test plan + recorded session
 * Second step in pipeline: Planner → Generator → Healer → Reviewer → Reporter
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';
import { createR2Storage } from '../storage/r2';
import { TestPlan, GeneratedTest, JobQueueMessage } from '@shared/types';

export interface GeneratorInput {
  sessionId: string;
  format: 'gherkin' | 'playwright' | 'cypress';
  plan: TestPlan;
}

export interface GeneratorOutput {
  generatedTest: GeneratedTest;
}

/**
 * Generator Agent Class
 */
export class GeneratorAgent {
  private env: Env;
  private kv: ReturnType<typeof createKVStorage>;
  private queue: ReturnType<typeof createQueueClient>;
  private r2: ReturnType<typeof createR2Storage>;

  constructor(env: Env) {
    this.env = env;
    this.kv = createKVStorage(env);
    this.queue = createQueueClient(env);
    this.r2 = createR2Storage(env);
  }

  /**
   * Execute generator: create test code from plan
   */
  async execute(input: GeneratorInput): Promise<GeneratorOutput> {
    const { sessionId, format, plan } = input;

    try {
      // Get session data for context
      const session = await this.kv.getJson(`session:${sessionId}`);
      if (!session) {
        throw new Error(`Session ${sessionId} not found`);
      }

      // Generate test code based on format
      const generatedTest = await this.generateTest(session, plan, format);

      // Store generated test in R2
      const fileName = `${sessionId}.${this.getExtension(format)}`;
      const key = `generated/${sessionId}/${format}/${fileName}`;
      await this.r2.put(key, generatedTest.code, { contentType: 'text/plain' });

      // Store metadata
      generatedTest.files = [{ path: fileName, content: generatedTest.code }];
      await this.kv.putJson(`generated:${sessionId}:${format}`, generatedTest, { expirationTtl: 86400 * 7 });

      // Enqueue reviewer job
      const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      await this.queue.enqueueReview(jobId, sessionId, `generated:${sessionId}:${format}`);

      return { generatedTest };
    } catch (error) {
      console.error('Generator execution error:', error);
      throw error;
    }
  }

  /**
   * Generate test code for specific format
   */
  private async generateTest(session: any, plan: TestPlan, format: 'gherkin' | 'playwright' | 'cypress'): Promise<GeneratedTest> {
    switch (format) {
      case 'gherkin':
        return this.generateGherkin(session, plan);
      case 'playwright':
        return this.generatePlaywright(session, plan);
      case 'cypress':
        return this.generateCypress(session, plan);
    }
  }

  /**
   * Generate Gherkin feature file
   */
  private generateGherkin(session: any, plan: TestPlan): GeneratedTest {
    const warnings: string[] = [];
    let code = `@qa-harness @recorded\n`;
    code += `Feature: ${session.name}\n\n`;
    code += `  # Auto-generated from QA Harness session ${session.id}\n`;
    code += `  # Source: ${session.url}\n`;
    code += `  # Recorded: ${new Date(session.createdAt).toISOString()}\n\n`;

    for (const scenario of plan.scenarios) {
      const tags = scenario.tags.map(t => `@${t}`).join(' ');
      code += `  ${tags}\n`;
      code += `  Scenario: ${scenario.name}\n\n`;

      for (const step of scenario.steps) {
        const gherkinStep = this.convertStepToGherkin(step);
        code += `    ${gherkinStep}\n`;
        
        // Check for selector quality warnings
        if (step.selectorBundle?.quality === 'low') {
          warnings.push(`Low quality selector in ${scenario.name} - ${step.id}: ${step.selectorBundle.primary.value}`);
          code += `    # WARNING: Low quality selector - ${step.selectorBundle.primary.value}\n`;
        }
      }
      code += `\n`;
    }

    return {
      sessionId: session.id,
      format: 'gherkin',
      code,
      files: [],
      warnings,
      createdAt: Date.now(),
    };
  }

  /**
   * Convert test step to Gherkin syntax
   */
  private convertStepToGherkin(step: any): string {
    const action = step.action;
    const desc = step.description;
    
    switch (action) {
      case 'click':
        return `When I click "${desc.replace('Click on ', '')}"`;
      case 'input':
        return `When I enter "${step.value}" in "${desc.replace('Enter "', '').replace('" into', '')}"`;
      case 'select':
        return `When I select "${step.value}" from "${desc.replace('Select "', '').replace('" from', '')}"`;
      case 'navigate':
        return `Given I am on "${step.metadata?.url || 'the page'}"`;
      case 'assertion':
        return `Then I should see "${step.assertion?.expected}"`;
      case 'hover':
        return `When I hover over "${desc.replace('Hover over ', '')}"`;
      case 'scroll':
        return `When I scroll to ${step.value?.y || 'bottom'}`;
      default:
        return `When I ${action} "${desc}"`;
    }
  }

  /**
   * Generate Playwright test
   */
  private generatePlaywright(session: any, plan: TestPlan): GeneratedTest {
    const warnings: string[] = [];
    let code = `import { test, expect } from '@playwright/test';\n\n`;
    code += `// Auto-generated from QA Harness session ${session.id}\n`;
    code += `// Source: ${session.url}\n`;
    code += `// Recorded: ${new Date(session.createdAt).toISOString()}\n\n`;

    code += `test.describe('${session.name}', () => {\n`;
    code += `  test.beforeEach(async ({ page }) => {\n`;
    code += `    await page.goto('${session.url}');\n`;
    code += `  });\n\n`;

    for (const scenario of plan.scenarios) {
      code += `  test('${scenario.name.replace(/'/g, "\\'")}', async ({ page }) => {\n`;
      
      for (const step of scenario.steps) {
        const playwrightStep = this.convertStepToPlaywright(step);
        code += `    ${playwrightStep}\n`;
        
        if (step.selectorBundle?.quality === 'low') {
          warnings.push(`Low quality selector in ${scenario.name} - ${step.id}: ${step.selectorBundle.primary.value}`);
          code += `    // WARNING: Low quality selector - ${step.selectorBundle.primary.value}\n`;
        }
      }
      
      code += `  });\n\n`;
    }

    code += `});\n`;

    return {
      sessionId: session.id,
      format: 'playwright',
      code,
      files: [],
      warnings,
      createdAt: Date.now(),
    };
  }

  /**
   * Convert test step to Playwright code
   */
  private convertStepToPlaywright(step: any): string {
    const selector = step.selectorBundle?.primary?.value || '';
    const value = step.value;
    const action = step.action;

    // Escape quotes in selector
    const escapedSelector = selector.replace(/'/g, "\\'").replace(/"/g, '\\"');

    switch (action) {
      case 'click':
        return `await page.click('${escapedSelector}');`;
      case 'input':
        return `await page.fill('${escapedSelector}', '${value}');`;
      case 'select':
        return `await page.selectOption('${escapedSelector}', '${value}');`;
      case 'navigate':
        return `await page.goto('${step.metadata?.url || ''}');`;
      case 'assertion':
        if (step.assertion?.type === 'visible') {
          return `await expect(page.locator('${escapedSelector}')).toBeVisible();`;
        }
        if (step.assertion?.type === 'equals') {
          return `await expect(page.locator('${escapedSelector}')).toHaveValue('${step.assertion.expected}');`;
        }
        return `// Assertion: ${step.assertion?.type} "${step.assertion?.expected}"`;
      case 'hover':
        return `await page.hover('${escapedSelector}');`;
      case 'scroll':
        return `await page.evaluate(() => window.scrollTo(0, ${step.value?.y || 'document.body.scrollHeight'}));`;
      default:
        return `// ${action}: ${step.description}`;
    }
  }

  /**
   * Generate Cypress test
   */
  private generateCypress(session: any, plan: TestPlan): GeneratedTest {
    const warnings: string[] = [];
    let code = `// Auto-generated from QA Harness session ${session.id}\n`;
    code += `// Source: ${session.url}\n`;
    code += `// Recorded: ${new Date(session.createdAt).toISOString()}\n\n`;

    code += `describe('${session.name.replace(/'/g, "\\'")}', () => {\n`;
    code += `  beforeEach(() => {\n`;
    code += `    cy.visit('${session.url}');\n`;
    code += `  });\n\n`;

    for (const scenario of plan.scenarios) {
      code += `  it('${scenario.name.replace(/'/g, "\\'")}', () => {\n`;
      
      for (const step of scenario.steps) {
        const cypressStep = this.convertStepToCypress(step);
        code += `    ${cypressStep}\n`;
        
        if (step.selectorBundle?.quality === 'low') {
          warnings.push(`Low quality selector in ${scenario.name} - ${step.id}: ${step.selectorBundle.primary.value}`);
          code += `    // WARNING: Low quality selector - ${step.selectorBundle.primary.value}\n`;
        }
      }
      
      code += `  });\n\n`;
    }

    code += `});\n`;

    return {
      sessionId: session.id,
      format: 'cypress',
      code,
      files: [],
      warnings,
      createdAt: Date.now(),
    };
  }

  /**
   * Convert test step to Cypress code
   */
  private convertStepToCypress(step: any): string {
    const selector = step.selectorBundle?.primary?.value || '';
    const value = step.value;
    const action = step.action;

    // Convert CSS selector to Cypress-friendly format
    const cySelector = selector;

    switch (action) {
      case 'click':
        return `cy.get('${cySelector}').click();`;
      case 'input':
        return `cy.get('${cySelector}').type('${value}');`;
      case 'select':
        return `cy.get('${cySelector}').select('${value}');`;
      case 'navigate':
        return `cy.visit('${step.metadata?.url || ''}');`;
      case 'assertion':
        if (step.assertion?.type === 'visible') {
          return `cy.get('${cySelector}').should('be.visible');`;
        }
        if (step.assertion?.type === 'equals') {
          return `cy.get('${cySelector}').should('have.value', '${step.assertion.expected}');`;
        }
        if (step.assertion?.type === 'contains') {
          return `cy.get('${cySelector}').should('contain', '${step.assertion.expected}');`;
        }
        return `// Assertion: ${step.assertion?.type} "${step.assertion?.expected}"`;
      case 'hover':
        return `cy.get('${cySelector}').trigger('mouseover');`;
      case 'scroll':
        return `cy.scrollTo('bottom');`;
      default:
        return `// ${action}: ${step.description}`;
    }
  }

  /**
   * Get file extension for format
   */
  private getExtension(format: string): string {
    switch (format) {
      case 'gherkin': return 'feature';
      case 'playwright': return 'spec.ts';
      case 'cypress': return 'cy.js';
      default: return 'txt';
    }
  }
}

/**
 * Factory function
 */
export function createGeneratorAgent(env: Env): GeneratorAgent {
  return new GeneratorAgent(env);
}

/**
 * Handler for queue messages
 */
export async function handleGeneratorJob(message: JobQueueMessage, env: Env): Promise<void> {
  const generator = createGeneratorAgent(env);
  
  // Get plan from KV
  const kv = createKVStorage(env);
  const plan = await kv.getJson(`plan:${message.sessionId}`);
  
  if (!plan) {
    throw new Error(`Plan not found for session ${message.sessionId}`);
  }

  await generator.execute({
    sessionId: message.sessionId,
    format: message.payload.format as 'gherkin' | 'playwright' | 'cypress',
    plan,
  });
}