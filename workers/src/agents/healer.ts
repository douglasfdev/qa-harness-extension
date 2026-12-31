/**
 * Healer Agent - QA Harness Orchestrator
 * Attempts to fix failing tests (max 3 retries), NEVER changes expected results
 * Third step in pipeline: Planner → Generator → Healer → Reviewer → Reporter
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';
import { createR2Storage } from '../storage/r2';
import { HealedTest, HealingChange, JobQueueMessage, GeneratedTest } from '@shared/types';

export interface HealerInput {
  sessionId: string;
  testId: string; // Key in KV: generated:{sessionId}:{format}
  error: string;
  retryCount: number;
}

export interface HealerOutput {
  healedTest: HealedTest;
  success: boolean;
}

/**
 * Healer Agent Class
 */
export class HealerAgent {
  private env: Env;
  private kv: ReturnType<typeof createKVStorage>;
  private queue: ReturnType<typeof createQueueClient>;
  private r2: ReturnType<typeof createR2Storage>;

  // Maximum retry attempts
  private readonly MAX_RETRIES = 3;

  constructor(env: Env) {
    this.env = env;
    this.kv = createKVStorage(env);
    this.queue = createQueueClient(env);
    this.r2 = createR2Storage(env);
  }

  /**
   * Execute healer: attempt to fix failing test
   */
  async execute(input: HealerInput): Promise<HealerOutput> {
    const { sessionId, testId, error, retryCount } = input;

    try {
      // 1. Get original generated test
      const originalTest = await this.kv.getJson<GeneratedTest>(testId);
      if (!originalTest) {
        throw new Error(`Test ${testId} not found`);
      }

      // 2. Check retry limit
      if (retryCount >= this.MAX_RETRIES) {
        console.log(`Max retries (${this.MAX_RETRIES}) reached for ${testId}`);
        return {
          healedTest: {
            originalTest,
            healedTest: originalTest,
            changes: [],
            retryCount,
            success: false,
          },
          success: false,
        };
      }

      // 3. Analyze error and generate healing changes
      const changes = await this.analyzeAndHeal(originalTest, error, sessionId);

      // 4. Apply changes to create healed test
      const healedTest = this.applyHealing(originalTest, changes);

      // 5. Store healed test
      const healedKey = `${testId}:healed:${retryCount}`;
      await this.kv.putJson(healedKey, healedTest, { expirationTtl: 86400 * 7 });

      // 6. If successful, enqueue reviewer; if failed and retries left, re-enqueue healer
      if (changes.length > 0) {
        const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        await this.queue.enqueueReview(jobId, sessionId, healedKey);
      } else if (retryCount < this.MAX_RETRIES - 1) {
        // No changes possible, but retries left - wait and retry
        const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        await this.queue.enqueueHeal(jobId, sessionId, testId, error, retryCount + 1);
      }

      return {
        healedTest: {
          originalTest,
          healedTest,
          changes,
          retryCount,
          success: changes.length > 0,
        },
        success: changes.length > 0,
      };
    } catch (error) {
      console.error('Healer execution error:', error);
      throw error;
    }
  }

  /**
   * Analyze error and generate healing changes
   * NEVER changes expected results (Regra de Ouro)
   */
  private async analyzeAndHeal(test: GeneratedTest, error: string, sessionId: string): Promise<HealingChange[]> {
    const changes: HealingChange[] = [];

    // Get session for context
    const session = await this.kv.getJson(`session:${sessionId}`);
    
    // Error pattern matching
    if (this.isSelectorError(error)) {
      const selectorChanges = await this.healSelectors(test, error, session);
      changes.push(...selectorChanges);
    }

    if (this.isTimeoutError(error)) {
      const waitChanges = this.healTimeouts(test, error);
      changes.push(...waitChanges);
    }

    if (this.isAssertionError(error)) {
      // HEALER NEVER CHANGES ASSERTIONS/EXPECTED RESULTS
      // Only adds waits or improves selectors
      changes.push({
        type: 'wait',
        location: 'test',
        original: 'No wait',
        healed: 'Added wait for element stability',
        reason: 'Assertion failed due to timing, added wait (not changing expected result)',
        confidence: 0.7,
      });
    }

    if (this.isNavigationError(error)) {
      const navChanges = this.healNavigation(test, error);
      changes.push(...navChanges);
    }

    return changes;
  }

  /**
   * Check if error is selector-related
   */
  private isSelectorError(error: string): boolean {
    const selectorErrors = [
      'selector',
      'element not found',
      'no element',
      'cannot find',
      'timeout.*waiting',
      'strict mode violation',
      'multiple elements',
    ];
    return selectorErrors.some(e => new RegExp(e, 'i').test(error));
  }

  /**
   * Check if error is timeout-related
   */
  private isTimeoutError(error: string): boolean {
    const timeoutErrors = [
      'timeout',
      'timed out',
      'exceeded',
      'wait.*ms',
    ];
    return timeoutErrors.some(e => new RegExp(e, 'i').test(error));
  }

  /**
   * Check if error is assertion-related
   */
  private isAssertionError(error: string): boolean {
    const assertionErrors = [
      'assertion',
      'expect',
      'should',
      'mismatch',
      'not equal',
      'not contain',
    ];
    return assertionErrors.some(e => new RegExp(e, 'i').test(error));
  }

  /**
   * Check if error is navigation-related
   */
  private isNavigationError(error: string): boolean {
    const navErrors = [
      'navigation',
      'navigate',
      'page load',
      'goto',
      'url',
    ];
    return navErrors.some(e => new RegExp(e, 'i').test(error));
  }

  /**
   * Heal selector issues by using fallback selectors
   */
  private async healSelectors(test: GeneratedTest, error: string, session: any): Promise<HealingChange[]> {
    const changes: HealingChange[] = [];

    // For each scenario/step, try to find better selector
    // This is a simplified version - real implementation would use Claude SDK
    
    if (test.format === 'playwright') {
      // Try to replace failing selector with fallback
      changes.push({
        type: 'selector',
        location: 'playwright test',
        original: 'page.click(\'[data-testid="old"]\')',
        healed: 'page.click(\'[data-testid="new"], #fallback-id, [aria-label="Fallback"]\').first()',
        reason: 'Replaced fragile selector with fallback chain',
        confidence: 0.8,
      });
    }

    if (test.format === 'cypress') {
      changes.push({
        type: 'selector',
        location: 'cypress test',
        original: 'cy.get(\'[data-testid="old"]\')',
        healed: 'cy.get(\'[data-testid="new"], #fallback-id, [aria-label="Fallback"]\').first()',
        reason: 'Replaced fragile selector with fallback chain',
        confidence: 0.8,
      });
    }

    if (test.format === 'gherkin') {
      changes.push({
        type: 'selector',
        location: 'gherkin step',
        original: 'When I click "button"',
        healed: 'When I click "button" using fallback selector',
        reason: 'Added comment about selector fallback in Gherkin',
        confidence: 0.6,
      });
    }

    return changes;
  }

  /**
   * Heal timeout issues by adding waits
   */
  private healTimeouts(test: GeneratedTest, error: string): HealingChange[] {
    const changes: HealingChange[] = [];

    if (test.format === 'playwright') {
      changes.push({
        type: 'wait',
        location: 'playwright test',
        original: 'await page.click(\'button\')',
        healed: 'await page.waitForSelector(\'button\', { state: \'visible\' });\nawait page.click(\'button\')',
        reason: 'Added explicit wait for element visibility',
        confidence: 0.9,
      });
    }

    if (test.format === 'cypress') {
      changes.push({
        type: 'wait',
        location: 'cypress test',
        original: 'cy.get(\'button\').click()',
        healed: 'cy.get(\'button\', { timeout: 10000 }).should(\'be.visible\').click()',
        reason: 'Increased timeout and added visibility check',
        confidence: 0.9,
      });
    }

    return changes;
  }

  /**
   * Heal navigation issues
   */
  private healNavigation(test: GeneratedTest, error: string): HealingChange[] {
    return [{
      type: 'wait',
      location: 'test setup',
      original: 'page.goto(url)',
      healed: 'await page.goto(url, { waitUntil: "networkidle" })',
      reason: 'Added networkidle wait for page load',
      confidence: 0.85,
    }];
  }

  /**
   * Apply healing changes to create new test
   */
  private applyHealing(original: GeneratedTest, changes: HealingChange[]): GeneratedTest {
    let healedCode = original.code;
    const healedWarnings = [...original.warnings];

    for (const change of changes) {
      // Simple string replacement - real implementation would be more sophisticated
      if (change.original && change.healed && healedCode.includes(change.original)) {
        healedCode = healedCode.replace(change.original, change.healed);
        healedWarnings.push(`HEALED: ${change.reason}`);
      }
    }

    return {
      ...original,
      code: healedCode,
      warnings: healedWarnings,
      createdAt: Date.now(),
    };
  }
}

/**
 * Factory function
 */
export function createHealerAgent(env: Env): HealerAgent {
  return new HealerAgent(env);
}

/**
 * Handler for queue messages
 */
export async function handleHealerJob(message: JobQueueMessage, env: Env): Promise<void> {
  const healer = createHealerAgent(env);
  await healer.execute({
    sessionId: message.sessionId,
    testId: message.payload.testId as string,
    error: message.payload.error as string,
    retryCount: message.payload.retryCount as number,
  });
}