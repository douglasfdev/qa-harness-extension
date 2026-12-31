/**
 * Planner Agent - QA Harness Orchestrator
 * Reads specs/requisito.md → writes specs/plano.md with expectedResult citing requirement text
 * First step in pipeline: Planner → Generator → Healer → Reviewer → Reporter
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { createQueueClient } from '../storage/queue';
import { createR2Storage } from '../storage/r2';
import { TestPlan, TestScenario, TestStep, ExpectedResult, JobQueueMessage } from '@shared/types';

export interface PlannerInput {
  sessionId: string;
  requirementPath: string;
}

export interface PlannerOutput {
  plan: TestPlan;
  planPath: string;
}

/**
 * Planner Agent Class
 */
export class PlannerAgent {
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
   * Execute planner: read requirements, generate test plan
   */
  async execute(input: PlannerInput): Promise<PlannerOutput> {
    const { sessionId, requirementPath } = input;

    try {
      // 1. Read requirements from R2 (or KV for specs)
      const requirements = await this.readRequirements(requirementPath);
      
      // 2. Get session data
      const session = await this.kv.getJson(`session:${sessionId}`);
      if (!session) {
        throw new Error(`Session ${sessionId} not found`);
      }

      // 3. Generate test plan using Claude (stub for now)
      const plan = await this.generatePlan(session, requirements);

      // 4. Write plan to specs/plano.md (via R2)
      const planPath = `plans/${sessionId}/plano.md`;
      await this.writePlan(planPath, plan, requirements);

      // 5. Store plan in KV for quick access
      await this.kv.putJson(`plan:${sessionId}`, plan, { expirationTtl: 86400 * 7 });

      // 6. Enqueue generator jobs for each format
      await this.enqueueGenerators(sessionId, plan);

      return { plan, planPath };
    } catch (error) {
      console.error('Planner execution error:', error);
      throw error;
    }
  }

  /**
   * Read requirements document
   */
  private async readRequirements(path: string): Promise<string> {
    // Try R2 first (for specs bucket)
    const content = await this.r2.getArtifactText(path);
    if (content) return content;

    // Fallback to KV
    const kvContent = await this.kv.getArtifactText(`spec:${path}`);
    if (kvContent) return kvContent;

    // Default requirements if not found
    return `# Default Requirements\n\nNo custom requirements found at ${path}. Using default QA test scenarios.`;
  }

  /**
   * Generate test plan from session and requirements
   * Per Regra de Ouro: expectedResult must cite requirement text
   */
  private async generatePlan(session: any, requirements: string): Promise<TestPlan> {
    // Extract key requirements for citation
    const requirementLines = requirements
      .split('\n')
      .filter(line => line.trim().startsWith('**Critérios de Aceite:**') || line.trim().match(/^[-*]\s/))
      .slice(0, 10);

    const citedRequirements = requirementLines.join('\n') || requirements.slice(0, 500);

    // Analyze session actions to create scenarios
    const actions = session.actions || [];
    const scenarios = this.createScenariosFromActions(actions, citedRequirements);

    const plan: TestPlan = {
      sessionId: session.id,
      requirementRef: 'specs/requisito.md',
      scenarios,
      expectedResults: this.createExpectedResults(scenarios, citedRequirements),
      createdAt: Date.now(),
    };

    return plan;
  }

  /**
   * Create test scenarios from recorded actions
   */
  private createScenariosFromActions(actions: any[], requirements: string): TestScenario[] {
    // Group actions by page/flow
    const flows = this.groupActionsIntoFlows(actions);
    
    return flows.map((flow, index) => ({
      id: `scenario-${index + 1}`,
      name: flow.name || `Test Flow ${index + 1}`,
      description: flow.description || `Automated test for ${flow.name || 'recorded flow'}`,
      steps: flow.actions.map((action, stepIndex) => this.createTestStep(action, stepIndex, requirements)),
      tags: ['automated', 'recorded'],
      priority: 'high',
    }));
  }

  /**
   * Group actions into logical flows
   */
  private groupActionsIntoFlows(actions: any[]): Array<{ name: string; description: string; actions: any[] }> {
    if (actions.length === 0) return [{ name: 'Empty Session', description: 'No actions recorded', actions: [] }];

    // Simple grouping: split on navigation actions
    const flows: Array<{ name: string; description: string; actions: any[] }> = [];
    let currentFlow: any[] = [];
    let flowIndex = 0;

    for (const action of actions) {
      currentFlow.push(action);
      
      if (action.type === 'navigate' && currentFlow.length > 1) {
        flows.push({
          name: `Flow ${++flowIndex}`,
          description: `Navigation flow ending at ${action.metadata?.url || 'unknown'}`,
          actions: [...currentFlow],
        });
        currentFlow = [];
      }
    }

    if (currentFlow.length > 0) {
      flows.push({
        name: `Flow ${++flowIndex}`,
        description: `Final flow with ${currentFlow.length} actions`,
        actions: currentFlow,
      });
    }

    return flows.length > 0 ? flows : [{ name: 'Single Flow', description: 'All recorded actions', actions }];
  }

  /**
   * Create a test step from an action
   */
  private createTestStep(action: any, index: number, requirements: string): TestStep {
    const stepId = `step-${index + 1}`;
    
    let expectedResult = `Action ${action.type} on ${action.target?.primary?.value || 'element'}`;
    if (action.assertionType) {
      expectedResult = `Assert ${action.assertionType}: ${action.expectedValue}`;
    }

    return {
      id: stepId,
      action: action.type,
      description: this.describeAction(action),
      selectorBundle: action.target,
      value: action.value,
      assertion: action.assertionType ? {
        type: action.assertionType,
        expected: action.expectedValue || '',
      } : undefined,
      expectedResult: `${expectedResult} — [Req: ${requirements.slice(0, 100)}...]`,
    };
  }

  /**
   * Create human-readable action description
   */
  private describeAction(action: any): string {
    switch (action.type) {
      case 'click':
        return `Click on ${action.target?.elementText || action.target?.elementTag || 'element'}`;
      case 'input':
        return `Enter "${action.value}" into ${action.target?.elementTag || 'input'}`;
      case 'select':
        return `Select "${action.value}" from ${action.target?.elementTag || 'dropdown'}`;
      case 'navigate':
        return `Navigate to ${action.metadata?.url || 'new page'}`;
      case 'assertion':
        return `Assert ${action.assertionType}: ${action.expectedValue}`;
      default:
        return `Perform ${action.type}`;
    }
  }

  /**
   * Create expected results mapping to requirements
   */
  private createExpectedResults(scenarios: TestScenario[], requirements: string): ExpectedResult[] {
    const results: ExpectedResult[] = [];

    for (const scenario of scenarios) {
      for (const step of scenario.steps) {
        results.push({
          scenarioId: scenario.id,
          stepId: step.id,
          requirementText: requirements.slice(0, 200),
          expectedBehavior: step.expectedResult,
          acceptanceCriteria: [
            'Action completes without error',
            'Expected result matches requirement',
            'Selector correctly identifies element',
          ],
        });
      }
    }

    return results;
  }

  /**
   * Write plan to R2 as markdown
   */
  private async writePlan(path: string, plan: TestPlan, requirements: string): Promise<void> {
    const markdown = this.generatePlanMarkdown(plan, requirements);
    await this.r2.put(path, markdown, { contentType: 'text/markdown' });
  }

  /**
   * Generate plano.md markdown
   */
  private generatePlanMarkdown(plan: TestPlan, requirements: string): string {
    let md = `# Plano de Teste - ${plan.sessionId}\n\n`;
    md += `**Gerado em:** ${new Date(plan.createdAt).toISOString()}\n`;
    md += `**Requisito:** ${plan.requirementRef}\n\n`;
    md += `---\n\n`;

    md += `## Cenários de Teste\n\n`;
    for (const scenario of plan.scenarios) {
      md += `### ${scenario.name} (${scenario.id})\n\n`;
      md += `${scenario.description}\n\n`;
      md += `**Prioridade:** ${scenario.priority}  \n`;
      md += `**Tags:** ${scenario.tags.join(', ')}\n\n`;

      md += `#### Passos\n\n`;
      for (const step of scenario.steps) {
        md += `**${step.id}:** ${step.description}\n\n`;
        if (step.assertion) {
          md += `- **Asserção:** ${step.assertion.type} "${step.assertion.expected}"\n`;
        }
        md += `- **Resultado Esperado:** ${step.expectedResult}\n\n`;
      }
    }

    md += `---\n\n`;
    md += `## Resultados Esperados (Rastreabilidade)\n\n`;
    md += `> **Regra de Ouro:** Cada resultado esperado cita o texto do requisito em \`specs/requisito.md\`\n\n`;
    
    for (const er of plan.expectedResults) {
      md += `### ${er.scenarioId} → ${er.stepId}\n\n`;
      md += `**Requisito:** ${er.requirementText}\n\n`;
      md += `**Comportamento Esperado:** ${er.expectedBehavior}\n\n`;
      md += `**Critérios de Aceite:**\n`;
      for (const ac of er.acceptanceCriteria) {
        md += `- ${ac}\n`;
      }
      md += `\n`;
    }

    return md;
  }

  /**
   * Enqueue generator jobs for each export format
   */
  private async enqueueGenerators(sessionId: string, plan: TestPlan): Promise<void> {
    const formats: Array<'gherkin' | 'playwright' | 'cypress'> = ['gherkin', 'playwright', 'cypress'];

    for (const format of formats) {
      const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      await this.queue.enqueueGenerate(jobId, sessionId, format, plan);
    }
  }
}

/**
 * Factory function
 */
export function createPlannerAgent(env: Env): PlannerAgent {
  return new PlannerAgent(env);
}

/**
 * Handler for queue messages
 */
export async function handlePlannerJob(message: JobQueueMessage, env: Env): Promise<void> {
  const planner = createPlannerAgent(env);
  await planner.execute({
    sessionId: message.sessionId,
    requirementPath: message.payload.requirementPath as string || 'specs/requisito.md',
  });
}