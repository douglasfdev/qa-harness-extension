/**
 * Reviewer Agent - QA Harness Orchestrator
 * Read-only quality assessment of generated tests
 * Fourth step in pipeline: Planner → Generator → Healer → Reviewer → Reporter
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';
import { ReviewResult, ReviewIssue, JobQueueMessage, GeneratedTest, TestPlan } from '@shared/types';

export interface ReviewerInput {
  sessionId: string;
  testId: string; // Key in KV: generated:{sessionId}:{format} or healed variant
}

export interface ReviewerOutput {
  review: ReviewResult;
}

/**
 * Reviewer Agent Class
 */
export class ReviewerAgent {
  private env: Env;
  private kv: ReturnType<typeof createKVStorage>;
  private queue: ReturnType<typeof createQueueClient>;

  constructor(env: Env) {
    this.env = env;
    this.kv = createKVStorage(env);
    this.queue = createQueueClient(env);
  }

  /**
   * Execute reviewer: assess test quality
   */
  async execute(input: ReviewerInput): Promise<ReviewerOutput> {
    const { sessionId, testId } = input;

    try {
      // 1. Get test to review
      const test = await this.kv.getJson<GeneratedTest>(testId);
      if (!test) {
        throw new Error(`Test ${testId} not found`);
      }

      // 2. Get plan for requirement coverage check
      const plan = await this.kv.getJson<TestPlan>(`plan:${sessionId}`);

      // 3. Perform quality review
      const review = await this.reviewTest(test, plan);

      // 4. Store review result
      await this.kv.putJson(`review:${testId}`, review, { expirationTtl: 86400 * 7 });

      // 5. If approved, enqueue reporter for bug reporting capability
      if (review.approved) {
        const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        await this.queue.enqueueReport(jobId, sessionId, review);
      }

      return { review };
    } catch (error) {
      console.error('Reviewer execution error:', error);
      throw error;
    }
  }

  /**
   * Review test quality across multiple dimensions
   */
  private async reviewTest(test: GeneratedTest, plan: TestPlan | null): Promise<ReviewResult> {
    const issues: ReviewIssue[] = [];
    const recommendations: string[] = [];
    let score = 100;

    // 1. Selector quality review
    const selectorIssues = this.reviewSelectors(test);
    issues.push(...selectorIssues);

    // 2. Assertion completeness review
    const assertionIssues = this.reviewAssertions(test);
    issues.push(...assertionIssues);

    // 3. Requirement coverage review
    if (plan) {
      const coverageIssues = this.reviewCoverage(test, plan);
      issues.push(...coverageIssues);
    }

    // 4. Flakiness risk review
    const flakinessIssues = this.reviewFlakiness(test);
    issues.push(...flakinessIssues);

    // 5. Best practices review
    const bestPracticeIssues = this.reviewBestPractices(test);
    issues.push(...bestPracticeIssues);

    // Calculate score based on issues
    for (const issue of issues) {
      switch (issue.severity) {
        case 'critical': score -= 25; break;
        case 'major': score -= 15; break;
        case 'minor': score -= 5; break;
        case 'info': score -= 1; break;
      }
    }

    score = Math.max(0, score);

    // Generate recommendations
    if (issues.some(i => i.category === 'selector-quality')) {
      recommendations.push('Add data-testid attributes to application elements for stable selectors');
    }
    if (issues.some(i => i.category === 'assertion-completeness')) {
      recommendations.push('Add explicit assertions for each critical user action');
    }
    if (issues.some(i => i.category === 'requirement-coverage')) {
      recommendations.push('Ensure all requirement acceptance criteria have corresponding test steps');
    }
    if (issues.some(i => i.category === 'flakiness-risk')) {
      recommendations.push('Add explicit waits and avoid hardcoded timeouts');
    }
    if (issues.some(i => i.category === 'best-practices')) {
      recommendations.push('Follow testing best practices: page objects, data attributes, isolation');
    }

    // Determine approval (score >= 70 and no critical issues)
    const hasCritical = issues.some(i => i.severity === 'critical');
    const approved = score >= 70 && !hasCritical;

    return {
      sessionId: '', // Will be filled by caller
      testFormat: test.format,
      score,
      issues,
      recommendations,
      approved,
      reviewedAt: Date.now(),
    };
  }

  /**
   * Review selector quality
   */
  private reviewSelectors(test: GeneratedTest): ReviewIssue[] {
    const issues: ReviewIssue[] = [];

    // Check for warnings from generator
    for (const warning of test.warnings) {
      if (warning.toLowerCase().includes('selector')) {
        issues.push({
          severity: warning.includes('LOW') || warning.includes('low') ? 'major' : 'minor',
          category: 'selector-quality',
          location: `${test.format} test`,
          message: warning,
          suggestion: 'Use data-testid, data-cy, or data-qa attributes for stable selectors',
        });
      }
    }

    // Format-specific checks
    if (test.format === 'playwright') {
      if (test.code.includes('page.click(') && !test.code.includes('waitForSelector')) {
        issues.push({
          severity: 'minor',
          category: 'selector-quality',
          location: 'playwright test',
          message: 'Click actions without explicit waits may be flaky',
          suggestion: 'Add page.waitForSelector before click actions',
        });
      }
    }

    if (test.format === 'cypress') {
      if (test.code.includes('cy.get(') && !test.code.includes('should(')) {
        issues.push({
          severity: 'minor',
          category: 'selector-quality',
          location: 'cypress test',
          message: 'Commands without assertions may miss failures',
          suggestion: 'Chain .should() assertions after cy.get()',
        });
      }
    }

    return issues;
  }

  /**
   * Review assertion completeness
   */
  private reviewAssertions(test: GeneratedTest): ReviewIssue[] {
    const issues: ReviewIssue[] = [];
    const actionCount = (test.code.match(/click|fill|type|select|press/g) || []).length;
    const assertionCount = (test.code.match(/expect|should|assert/g) || []).length;

    if (actionCount > 0 && assertionCount === 0) {
      issues.push({
        severity: 'major',
        category: 'assertion-completeness',
        location: `${test.format} test`,
        message: `Test has ${actionCount} actions but 0 assertions`,
        suggestion: 'Add assertions to verify expected outcomes after each action',
      });
    } else if (actionCount > assertionCount * 2) {
      issues.push({
        severity: 'minor',
        category: 'assertion-completeness',
        location: `${test.format} test`,
        message: `Low assertion-to-action ratio (${assertionCount} assertions for ${actionCount} actions)`,
        suggestion: 'Add more assertions to verify intermediate states',
      });
    }

    return issues;
  }

  /**
   * Review requirement coverage
   */
  private reviewCoverage(test: GeneratedTest, plan: TestPlan): ReviewIssue[] {
    const issues: ReviewIssue[] = [];

    // Check if test references requirement traceability
    if (!test.code.includes('requisito') && !test.code.includes('requirement') && !test.code.includes('Req:')) {
      issues.push({
        severity: 'minor',
        category: 'requirement-coverage',
        location: `${test.format} test`,
        message: 'Test does not reference source requirements',
        suggestion: 'Add comments linking test steps to requirement IDs',
      });
    }

    // Check scenario coverage
    const scenarioCount = plan.scenarios.length;
    const testScenarioCount = (test.code.match(/Scenario:|test\(|it\(/g) || []).length;
    
    if (testScenarioCount < scenarioCount) {
      issues.push({
        severity: 'minor',
        category: 'requirement-coverage',
        location: `${test.format} test`,
        message: `Test covers ${testScenarioCount} of ${scenarioCount} planned scenarios`,
        suggestion: 'Generate tests for all planned scenarios',
      });
    }

    return issues;
  }

  /**
   * Review flakiness risk
   */
  private reviewFlakiness(test: GeneratedTest): ReviewIssue[] {
    const issues: ReviewIssue[] = [];

    // Check for hardcoded waits
    if (test.code.includes('waitForTimeout') || test.code.includes('cy.wait(') || test.code.includes('setTimeout')) {
      issues.push({
        severity: 'major',
        category: 'flakiness-risk',
        location: `${test.format} test`,
        message: 'Test uses hardcoded timeouts/waits',
        suggestion: 'Replace with explicit condition-based waits (waitForSelector, should)',
      });
    }

    // Check for random/test data dependencies
    if (test.code.includes('Math.random') || test.code.includes('Date.now')) {
      issues.push({
        severity: 'minor',
        category: 'flakiness-risk',
        location: `${test.format} test`,
        message: 'Test uses non-deterministic values',
        suggestion: 'Use fixed test data or seeded random values',
      });
    }

    // Check for external dependencies
    if (test.code.includes('fetch') || test.code.includes('axios') || test.code.includes('request')) {
      issues.push({
        severity: 'info',
        category: 'flakiness-risk',
        location: `${test.format} test`,
        message: 'Test makes external network requests',
        suggestion: 'Mock external APIs or use test doubles',
      });
    }

    return issues;
  }

  /**
   * Review best practices
   */
  private reviewBestPractices(test: GeneratedTest): ReviewIssue[] {
    const issues: ReviewIssue[] = [];

    // Check for page object pattern
    if (test.format === 'playwright' && test.code.length > 5000 && !test.code.includes('page object')) {
      issues.push({
        severity: 'info',
        category: 'best-practices',
        location: 'playwright test',
        message: 'Large test file without page object pattern',
        suggestion: 'Consider extracting page objects for maintainability',
      });
    }

    // Check for test isolation
    if (test.code.includes('localStorage') || test.code.includes('sessionStorage') || test.code.includes('cookie')) {
      issues.push({
        severity: 'minor',
        category: 'best-practices',
        location: `${test.format} test`,
        message: 'Test interacts with browser storage',
        suggestion: 'Clear storage in beforeEach/afterEach for isolation',
      });
    }

    // Check for console.log/debug statements
    if (test.code.includes('console.log') || test.code.includes('debugger')) {
      issues.push({
        severity: 'info',
        category: 'best-practices',
        location: `${test.format} test`,
        message: 'Test contains debug statements',
        suggestion: 'Remove debug statements before committing',
      });
    }

    return issues;
  }
}

/**
 * Factory function
 */
export function createReviewerAgent(env: Env): ReviewerAgent {
  return new ReviewerAgent(env);
}

/**
 * Handler for queue messages
 */
export async function handleReviewerJob(message: JobQueueMessage, env: Env): Promise<void> {
  const reviewer = createReviewerAgent(env);
  const result = await reviewer.execute({
    sessionId: message.sessionId,
    testId: message.payload.testId as string,
  });
  
  // Update review with sessionId
  const kv = createKVStorage(env);
  const review = await kv.getJson(`review:${message.payload.testId}`);
  if (review) {
    review.sessionId = message.sessionId;
    await kv.putJson(`review:${message.payload.testId}`, review);
  }
}