/**
 * Jira Report Generator - QA Harness Recorder
 * Generates Jira-ready bug report markdown from failed sessions
 * Runs in extension context (Vanilla ES Module)
 * 
 * @module generators/jira-report
 */

/**
 * @typedef {import('../../shared/types').Session} Session
 * @typedef {import('../../shared/types').RecordedAction} RecordedAction
 * @typedef {import('../../shared/types').SelectorBundle} SelectorBundle
 * @typedef {import('../../shared/types').BugReport} BugReport
 * @typedef {import('../../shared/types').ArtifactRef} ArtifactRef
 */

/**
 * Generate Jira bug report markdown from session and failure info
 * @param {Object} params
 * @param {Session} params.session
 * @param {Object} params.failure - Failure details
 * @param {string} params.failure.scenarioId
 * @param {string} params.failure.stepId
 * @param {string} params.failure.actualResult
 * @param {string} params.failure.error
 * @param {Object} params.plan - Test plan (optional)
 * @returns {BugReport}
 */
export function generateJiraReport({ session, failure, plan }) {
  const screenshots = session.screenshots || [];
  const failedScenario = plan?.scenarios?.find(s => s.id === failure.scenarioId);
  const failedStep = failedScenario?.steps?.find(s => s.id === failure.stepId);
  const expectedResult = plan?.expectedResults?.find(er => 
    er.scenarioId === failure.scenarioId && er.stepId === failure.stepId
  );

  const requirementText = expectedResult?.requirementText || 
    failedStep?.expectedResult?.split('— [Req: ')[1]?.split('...]')[0] || 
    'Requirement text not available';

  const bugReport = {
    sessionId: session.id,
    failedScenario: failedScenario || { 
      id: failure.scenarioId, 
      name: 'Unknown Scenario', 
      description: '', 
      steps: [], 
      tags: [], 
      priority: 'high' 
    },
    failedStep: failedStep || { 
      id: failure.stepId, 
      action: 'unknown', 
      description: 'Unknown step', 
      expectedResult: '' 
    },
    actualResult: failure.actualResult || 'Test step failed',
    expectedResult: expectedResult || { 
      expectedBehavior: 'Test should pass', 
      requirementText, 
      acceptanceCriteria: [] 
    },
    requirementText,
    screenshots: screenshots.map(s => ({ ...s })),
    logs: failure.error ? [failure.error] : [],
    environment: {
      url: session.url,
      userAgent: session.metadata.userAgent,
      viewport: session.metadata.viewport,
      timestamp: Date.now(),
    },
    severity: determineSeverity(failure),
    reproducible: true,
    stepsToReproduce: generateReproSteps(failedScenario, failedStep, session),
    createdAt: Date.now(),
  };

  const markdown = generateMarkdown(bugReport);

  return {
    ...bugReport,
    markdown,
  };
}

/**
 * Determine bug severity from failure
 * @param {Object} failure
 * @returns {'blocker'|'critical'|'major'|'minor'|'cosmetic'}
 */
function determineSeverity(failure) {
  const error = (failure.error || '').toLowerCase();
  const actualResult = (failure.actualResult || '').toLowerCase();
  
  if (error.includes('crash') || error.includes('fatal') || error.includes('blocker') ||
      actualResult.includes('crash') || actualResult.includes('data loss')) {
    return 'blocker';
  }
  if (error.includes('critical') || error.includes('security') || 
      actualResult.includes('security') || actualResult.includes('unauthorized')) {
    return 'critical';
  }
  if (error.includes('assertion') || error.includes('expected') || error.includes('functional') ||
      actualResult.includes('incorrect') || actualResult.includes('wrong') || actualResult.includes('missing')) {
    return 'major';
  }
  if (error.includes('ui') || error.includes('visual') || error.includes('layout') ||
      actualResult.includes('misaligned') || actualResult.includes('wrong color')) {
    return 'minor';
  }
  return 'major'; // Default
}

/**
 * Generate steps to reproduce
 * @param {Object} scenario
 * @param {Object} step
 * @param {Session} session
 * @returns {string[]}
 */
function generateReproSteps(scenario, step, session) {
  const steps = [];
  
  steps.push(`1. Open ${session.url}`);
  
  if (scenario?.steps) {
    scenario.steps.forEach((s, i) => {
      if (i < 15) { // Limit steps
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
 * @param {BugReport} report
 * @returns {string}
 */
function generateMarkdown(report) {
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
  md += `*Generated by QA Harness Reporter*\n`;

  return md;
}

/**
 * Generate Jira REST API payload
 * @param {BugReport} report
 * @param {Object} jiraConfig - Jira configuration
 * @returns {Object}
 */
export function generateJiraPayload(report, jiraConfig) {
  const description = generateMarkdown(report);
  
  return {
    fields: {
      project: { key: jiraConfig.projectKey || 'QA' },
      summary: `[QA Harness] ${report.failedScenario.name}: ${report.failedStep.description}`,
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: description }]
          }
        ]
      },
      issuetype: { name: jiraConfig.issueType || 'Bug' },
      labels: ['qa-harness', 'automated', report.severity],
      components: [{ name: 'QA Automation' }],
    },
  };
}

// Export for use in other modules
export default { generateJiraReport, generateJiraPayload, generateMarkdown };