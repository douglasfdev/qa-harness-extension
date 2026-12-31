/**
 * Reporter Agent - QA Harness Orchestrator
 * Creates Jira-ready bug reports citing requirements (Regra de Ouro)
 * Fifth step in pipeline: Planner → Generator → Healer → Reviewer → Reporter
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createR2Storage } from '../storage/r2';
import { BugReport, TestScenario, TestStep, ExpectedResult, JobQueueMessage, ReviewResult } from '@shared/types';

export interface ReporterInput {
  sessionId: string;
  reviewResult: ReviewResult;
  failedScenario?: TestScenario;
  failedStep?: TestStep;
  actualResult?: string;
  error?: string;
}

export interface ReporterOutput {
  bugReport: BugReport;
  jiraIssueKey?: string;
}

/**
 * Reporter Agent Class
 */
export class ReporterAgent {
  private env: Env;
  private kv: ReturnType<typeof createKVStorage>;
  private r2: ReturnType<typeof createR2Storage>;

  constructor(env: Env) {
    this.env = env;
    this.kv = createKVStorage(env);
    this.r2 = createR2Storage(env);
  }

  /**
   * Execute reporter: create bug report from failed test
   */
  async execute(input: ReporterInput): Promise<ReporterOutput> {
    const { sessionId, reviewResult, failedScenario, failedStep, actualResult, error } = input;

    try {
      // 1. Get session and plan for context
      const session = await this.kv.getJson(`session:${sessionId}`);
      const plan = await this.kv.getJson(`plan:${sessionId}`);

      if (!session || !plan) {
        throw new Error('Session or plan not found');
      }

      // 2. Determine failure details
      const failure = this.determineFailure(session, plan, reviewResult, failedScenario, failedStep, actualResult, error);

      // 3. Get requirement text (Regra de Ouro: cite requirement in bug report)
      const requirementText = this.findRequirementText(plan, failure.scenarioId, failure.stepId);

      // 4. Collect screenshots from session
      const screenshots = session.screenshots || [];

      // 5. Create bug report
      const bugReport = this.createBugReport(
        session,
        plan,
        failure,
        requirementText,
        screenshots,
        error
      );

      // 6. Store bug report in R2
      const reportKey = `reports/${sessionId}/bug-${Date.now()}.md`;
      const markdown = this.generateBugReportMarkdown(bugReport);
      await this.r2.put(reportKey, markdown, { contentType: 'text/markdown' });

      // 7. Store bug report metadata in KV
      bugReport.screenshots = screenshots.map(s => ({ ...s, key: s.key }));
      await this.kv.putJson(`bugreport:${sessionId}:${Date.now()}`, bugReport, { expirationTtl: 86400 * 30 });

      // 8. Optionally create Jira issue (stub)
      const jiraIssueKey = await this.createJiraIssue(bugReport);

      return { bugReport, jiraIssueKey };
    } catch (err) {
      console.error('Reporter execution error:', err);
      throw err;
    }
  }

  /**
   * Determine failure details from review or explicit failure
   */
  private determineFailure(
    session: any,
    plan: any,
    reviewResult: ReviewResult,
    failedScenario?: TestScenario,
    failedStep?: TestStep,
    actualResult?: string,
    error?: string
  ): { scenarioId: string; stepId: string; expectedResult: ExpectedResult; actualResult: string; error: string } {
    // If explicit failure provided, use it
    if (failedScenario && failedStep) {
      const expectedResult = plan.expectedResults.find((er: ExpectedResult) => 
        er.scenarioId === failedScenario.id && er.stepId === failedStep.id
      );
      return {
        scenarioId: failedScenario.id,
        stepId: failedStep.id,
        expectedResult: expectedResult || { expectedBehavior: '', requirementText: '', acceptanceCriteria: [] },
        actualResult: actualResult || 'Test step failed',
        error: error || 'Unknown error',
      };
    }

    // Otherwise, derive from review issues
    const criticalIssue = reviewResult.issues.find(i => i.severity === 'critical');
    const majorIssue = reviewResult.issues.find(i => i.severity === 'major');

    const issue = criticalIssue || majorIssue || reviewResult.issues[0];
    
    // Find corresponding scenario/step from issue location
    let scenarioId = 'unknown';
    let stepId = 'unknown';
    
    if (plan.scenarios.length > 0) {
      scenarioId = plan.scenarios[0].id;
      stepId = plan.scenarios[0].steps[0]?.id || 'unknown';
    }

    const expectedResult = plan.expectedResults.find((er: ExpectedResult) => 
      er.scenarioId === scenarioId && er.stepId === stepId
    ) || { expectedBehavior: 'Test should pass', requirementText: '', acceptanceCriteria: [] };

    return {
      scenarioId,
      stepId,
      expectedResult,
      actualResult: actualResult || issue?.message || 'Test failed review',
      error: error || 'Review failed',
    };
  }

  /**
   * Find requirement text for citation (Regra de Ouro)
   */
  private findRequirementText(plan: any, scenarioId: string, stepId: string): string {
    const expectedResult = plan.expectedResults?.find((er: ExpectedResult) => 
      er.scenarioId === scenarioId && er.stepId === stepId
    );
    
    if (expectedResult?.requirementText) {
      return expectedResult.requirementText;
    }

    // Fallback: return first requirement from plan
    return plan.scenarios?.[0]?.steps?.[0]?.expectedResult 
      ? plan.scenarios[0].steps[0].expectedResult.split('— [Req: ')[1]?.split('...]')[0] || ''
      : 'Requirement reference not found in plan';
  }

  /**
   * Create structured bug report
   */
  private createBugReport(
    session: any,
    plan: any,
    failure: { scenarioId: string; stepId: string; expectedResult: ExpectedResult; actualResult: string; error: string },
    requirementText: string,
    screenshots: any[],
    error?: string
  ): BugReport {
    const failedScenario = plan.scenarios.find((s: TestScenario) => s.id === failure.scenarioId);
    const failedStep = failedScenario?.steps.find((s: TestStep) => s.id === failure.stepId);

    return {
      sessionId: session.id,
      failedScenario: failedScenario || { id: failure.scenarioId, name: 'Unknown', description: '', steps: [], tags: [], priority: 'high' },
      failedStep: failedStep || { id: failure.stepId, action: 'unknown', description: '', expectedResult: '' },
      actualResult: failure.actualResult,
      expectedResult: failure.expectedResult,
      requirementText: requirementText || 'Requirement text not available',
      screenshots: screenshots.map(s => ({ ...s, key: s.key })),
      logs: error ? [error] : [],
      environment: {
        url: session.url,
        userAgent: session.metadata.userAgent,
        viewport: session.metadata.viewport,
        timestamp: Date.now(),
      },
      severity: this.determineSeverity(failure),
      reproducible: true,
      stepsToReproduce: this.generateReproSteps(failedScenario, failedStep, session),
      createdAt: Date.now(),
    };
  }

  /**
   * Determine bug severity
   */
  private determineSeverity(failure: any): 'blocker' | 'critical' | 'major' | 'minor' | 'cosmetic' {
    // Simple heuristic based on error type
    const error = failure.error?.toLowerCase() || '';
    
    if (error.includes('crash') || error.includes('fatal') || error.includes('blocker')) {
      return 'blocker';
    }
    if (error.includes('critical') || error.includes('data loss') || error.includes('security')) {
      return 'critical';
    }
    if (error.includes('assertion') || error.includes('expected') || error.includes('functional')) {
      return 'major';
    }
    if (error.includes('ui') || error.includes('visual') || error.includes('layout')) {
      return 'minor';
    }
    return 'major'; // Default
  }

  /**
   * Generate steps to reproduce
   */
  private generateReproSteps(scenario: TestScenario | undefined, step: TestStep | undefined, session: any): string[] {
    const steps: string[] = [];
    
    steps.push(`1. Open ${session.url}`);
    
    if (scenario?.steps) {
      scenario.steps.forEach((s, i) => {
        if (i < 10) { // Limit steps
          steps.push(`${i + 2}. ${s.description}`);
        }
      });
    }

    if (step) {
      steps.push(`Expected: ${step.expectedResult}`);
      steps.push(`Actual: Step failed`);
    }

    return steps;
  }

  /**
   * Generate markdown bug report
   */
  private generateBugReportMarkdown(report: BugReport): string {
    let md = `# Bug Report: ${report.failedScenario.name}\n\n`;
    md += `**Session:** ${report.sessionId}  \n`;
    md += `**Generated:** ${new Date(report.createdAt).toISOString()}  \n`;
    md += `**Severity:** ${report.severity.toUpperCase()}  \n`;
    md += `**Reproducible:** ${report.reproducible ? 'Yes' : 'No'}  \n\n`;

    md += `## Requirement (Regra de Ouro)\n\n`;
    md += `> ${report.requirementText}\n\n`;

    md += `## Failed Scenario\n\n`;
    md += `- **Scenario:** ${report.failedScenario.name} (${report.failedScenario.id})\n`;
    md += `- **Step:** ${report.failedStep.description} (${report.failedStep.id})\n`;
    md += `- **Action:** ${report.failedStep.action}\n\n`;

    md += `## Expected vs Actual\n\n`;
    md += `### Expected\n`;
    md += `${report.expectedResult.expectedBehavior || 'N/A'}\n\n`;
    md += `### Actual\n`;
    md += `${report.actualResult}\n\n`;

    md += `## Acceptance Criteria\n\n`;
    for (const ac of report.expectedResult.acceptanceCriteria || []) {
      md += `- [ ] ${ac}\n`;
    }
    md += `\n`;

    md += `## Steps to Reproduce\n\n`;
    for (const step of report.stepsToReproduce) {
      md += `${step}\n`;
    }
    md += `\n`;

    md += `## Environment\n\n`;
    md += `- **URL:** ${report.environment.url}\n`;
    md += `- **User Agent:** ${report.environment.userAgent}\n`;
    md += `- **Viewport:** ${report.environment.viewport.width}x${report.environment.viewport.height}\n`;
    md += `- **Timestamp:** ${new Date(report.environment.timestamp).toISOString()}\n\n`;

    md += `## Screenshots\n\n`;
    if (report.screenshots.length > 0) {
      for (const screenshot of report.screenshots) {
        md += `- ![](${screenshot.publicUrl || screenshot.key})\n`;
      }
    } else {
      md += `No screenshots available.\n`;
    }
    md += `\n`;

    md += `## Logs\n\n`;
    if (report.logs.length > 0) {
      md += `\`\`\`\n${report.logs.join('\n')}\n\`\`\`\n`;
    } else {
      md += `No logs available.\n`;
    }
    md += `\n`;

    md += `---\n`;
    md += `*Generated by QA Harness Reporter Agent*\n`;

    return md;
  }

  /**
   * Create Jira issue (stub - would use Jira REST API)
   */
  private async createJiraIssue(bugReport: BugReport): Promise<string | undefined> {
    // This would use the Jira client from utils/jira.ts
    // For now, return a mock issue key
    console.log('Would create Jira issue:', bugReport.failedScenario.name);
    return `QA-${Date.now().toString().slice(-6)}`;
  }
}

/**
 * Factory function
 */
export function createReporterAgent(env: Env): ReporterAgent {
  return new ReporterAgent(env);
}

/**
 * Handler for queue messages
 */
export async function handleReporterJob(message: JobQueueMessage, env: Env): Promise<void> {
  const reporter = createReporterAgent(env);
  await reporter.execute({
    sessionId: message.sessionId,
    reviewResult: message.payload.reviewResult as any,
    failedScenario: message.payload.failedScenario as any,
    failedStep: message.payload.failedStep as any,
    actualResult: message.payload.actualResult as string,
    error: message.payload.error as string,
  });
}