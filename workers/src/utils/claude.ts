/**
 * Claude SDK Client - QA Harness Orchestrator
 * Wrapper around Anthropic Claude SDK for multi-agent pipeline
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';

// Types for Claude interactions
export interface ClaudeMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ClaudeRequest {
  model: string;
  messages: ClaudeMessage[];
  maxTokens: number;
  temperature: number;
  system?: string;
}

export interface ClaudeResponse {
  content: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  stopReason: string;
}

export interface AgentPrompt {
  system: string;
  user: string;
  expectedSchema?: string;
}

/**
 * Claude Client Class
 */
export class ClaudeClient {
  private env: Env;
  private kv: ReturnType<typeof createKVStorage>;
  private apiKey: string;
  private model: string;

  constructor(env: Env) {
    this.env = env;
    this.kv = createKVStorage(env);
    this.apiKey = env.CLAUDE_API_KEY || '';
    this.model = env.CLAUDE_MODEL || 'claude-3-5-sonnet-20241022';
  }

  /**
   * Send a prompt to Claude and get response
   */
  async complete(request: ClaudeRequest): Promise<ClaudeResponse> {
    // Stub implementation - in production, use @anthropic-ai/sdk
    // const anthropic = new Anthropic({ apiKey: this.apiKey });
    // const response = await anthropic.messages.create({ ... });
    
    console.log('[Claude] Request:', { model: request.model, messages: request.messages.length });
    
    // Mock response for development
    return {
      content: this.generateMockResponse(request.messages),
      usage: { inputTokens: 100, outputTokens: 200 },
      stopReason: 'end_turn',
    };
  }

  /**
   * Generate structured output using JSON schema
   */
  async completeStructured<T>(prompt: AgentPrompt, schema: string): Promise<T> {
    const request: ClaudeRequest = {
      model: this.model,
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      maxTokens: 4000,
      temperature: 0.1,
    };

    const response = await this.complete(request);
    
    try {
      // Extract JSON from response
      const jsonMatch = response.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]) as T;
      }
      throw new Error('No JSON found in response');
    } catch (error) {
      console.error('[Claude] Failed to parse structured response:', error);
      throw error;
    }
  }

  /**
   * Planner agent prompt: generate test plan from requirements
   */
  async generatePlan(requirements: string, sessionActions: any[]): Promise<any> {
    const prompt: AgentPrompt = {
      system: `You are a QA Test Planner. Read requirements and recorded user actions to create a comprehensive test plan.
      
      CRITICAL RULE (Regra de Ouro): Every expectedResult MUST cite specific text from the requirements document.
      Format: expectedResult: "Description — [Req: quoted requirement text...]"
      
      Output JSON schema:
      {
        "scenarios": [
          {
            "id": "scenario-1",
            "name": "string",
            "description": "string",
            "steps": [
              {
                "id": "step-1",
                "action": "click|input|select|navigate|assertion",
                "description": "string",
                "selectorBundle": {},
                "value": "string",
                "assertion": {"type": "string", "expected": "string"},
                "expectedResult": "string with [Req: citation]"
              }
            ],
            "tags": ["string"],
            "priority": "critical|high|medium|low"
          }
        ],
        "expectedResults": [
          {
            "scenarioId": "string",
            "stepId": "string",
            "requirementText": "string",
            "expectedBehavior": "string",
            "acceptanceCriteria": ["string"]
          }
        ]
      }`,
      user: `Requirements:\n${requirements}\n\nRecorded Actions:\n${JSON.stringify(sessionActions, null, 2)}`,
    };

    return this.completeStructured(prompt, '');
  }

  /**
   * Healer agent prompt: fix failing test
   */
  async healTest(testCode: string, error: string, format: string, sessionContext: any): Promise<any> {
    const prompt: AgentPrompt = {
      system: `You are a QA Test Healer. Fix failing tests by improving selectors, adding waits, or adjusting timing.
      
      CRITICAL RULE: NEVER change expected results, assertions, or acceptance criteria.
      Only fix: selectors (use fallbacks), waits/timeouts, step ordering, navigation timing.
      
      Output JSON schema:
      {
        "changes": [
          {
            "type": "selector|wait|step-order|step-add",
            "location": "string",
            "original": "string",
            "healed": "string",
            "reason": "string",
            "confidence": 0.0-1.0
          }
        ]
      }`,
      user: `Test Format: ${format}\nError: ${error}\n\nTest Code:\n${testCode}\n\nSession Context:\n${JSON.stringify(sessionContext, null, 2)}`,
    };

    return this.completeStructured(prompt, '');
  }

  /**
   * Reviewer agent prompt: assess test quality
   */
  async reviewTest(testCode: string, format: string, plan: any): Promise<any> {
    const prompt: AgentPrompt = {
      system: `You are a QA Test Reviewer. Assess test quality across: selector quality, assertion completeness, requirement coverage, flakiness risk, best practices.
      
      Output JSON schema:
      {
        "issues": [
          {
            "severity": "critical|major|minor|info",
            "category": "selector-quality|assertion-completeness|requirement-coverage|flakiness-risk|best-practices",
            "location": "string",
            "message": "string",
            "suggestion": "string"
          }
        ],
        "recommendations": ["string"],
        "score": 0-100,
        "approved": boolean
      }`,
      user: `Test Format: ${format}\n\nTest Code:\n${testCode}\n\nPlan:\n${JSON.stringify(plan, null, 2)}`,
    };

    return this.completeStructured(prompt, '');
  }

  /**
   * Reporter agent prompt: create bug report
   */
  async createBugReport(failure: any, session: any, plan: any): Promise<any> {
    const prompt: AgentPrompt = {
      system: `You are a QA Bug Reporter. Create detailed bug reports for Jira.
      
      CRITICAL RULE (Regra de Ouro): Must cite requirement text in bug report.
      
      Output JSON schema:
      {
        "title": "string",
        "description": "string",
        "stepsToReproduce": ["string"],
        "expectedResult": "string with [Req: citation]",
        "actualResult": "string",
        "severity": "blocker|critical|major|minor|cosmetic",
        "environment": {}
      }`,
      user: `Failure: ${JSON.stringify(failure, null, 2)}\n\nSession: ${JSON.stringify(session, null, 2)}\n\nPlan: ${JSON.stringify(plan, null, 2)}`,
    };

    return this.completeStructured(prompt, '');
  }

  /**
   * Mock response generator for development
   */
  private generateMockResponse(messages: ClaudeMessage[]): string {
    const lastUserMessage = messages.filter(m => m.role === 'user').pop()?.content || '';
    
    if (lastUserMessage.includes('Planner') || lastUserMessage.includes('test plan')) {
      return JSON.stringify({
        scenarios: [{
          id: 'scenario-1',
          name: 'User Login Flow',
          description: 'Test user can log in with valid credentials',
          steps: [
            {
              id: 'step-1',
              action: 'navigate',
              description: 'Navigate to login page',
              expectedResult: 'Login page loads — [Req: RF-001 user must access login page]'
            },
            {
              id: 'step-2',
              action: 'input',
              description: 'Enter valid email',
              value: 'test@example.com',
              expectedResult: 'Email accepted — [Req: RF-002 email field accepts valid format]'
            },
            {
              id: 'step-3',
              action: 'input',
              description: 'Enter valid password',
              value: 'password123',
              expectedResult: 'Password accepted — [Req: RF-002 password field masks input]'
            },
            {
              id: 'step-4',
              action: 'click',
              description: 'Click submit button',
              expectedResult: 'User logged in and redirected — [Req: RF-001 successful login redirects to dashboard]'
            }
          ],
          tags: ['smoke', 'auth'],
          priority: 'critical'
        }],
        expectedResults: [{
          scenarioId: 'scenario-1',
          stepId: 'step-1',
          requirementText: 'RF-001: O usuário deve poder acessar a página de login',
          expectedBehavior: 'Login page loads',
          acceptanceCriteria: ['Page loads without error', 'Login form is visible']
        }]
      }, null, 2);
    }

    if (lastUserMessage.includes('Healer') || lastUserMessage.includes('heal')) {
      return JSON.stringify({
        changes: [{
          type: 'selector',
          location: 'playwright test line 15',
          original: "page.click('[data-testid=\"login-btn\"]')",
          healed: "page.click('[data-testid=\"login-btn\"], #login-submit, button[type=\"submit\"]').first()",
          reason: 'Added fallback selectors for resilience',
          confidence: 0.85
        }]
      }, null, 2);
    }

    if (lastUserMessage.includes('Reviewer') || lastUserMessage.includes('review')) {
      return JSON.stringify({
        issues: [
          {
            severity: 'minor',
            category: 'selector-quality',
            location: 'playwright test',
            message: 'Some selectors use generic CSS paths',
            suggestion: 'Add data-testid attributes to application'
          }
        ],
        recommendations: ['Add data-testid attributes for stable selectors'],
        score: 85,
        approved: true
      }, null, 2);
    }

    if (lastUserMessage.includes('Reporter') || lastUserMessage.includes('bug report')) {
      return JSON.stringify({
        title: 'Login fails with valid credentials',
        description: 'User cannot log in despite entering correct credentials',
        stepsToReproduce: [
          '1. Navigate to login page',
          '2. Enter valid email',
          '3. Enter valid password',
          '4. Click submit'
        ],
        expectedResult: 'User logged in and redirected — [Req: RF-001 successful login redirects to dashboard]',
        actualResult: 'Error message displayed: Invalid credentials',
        severity: 'critical',
        environment: {}
      }, null, 2);
    }

    return '{}';
  }
}

/**
 * Factory function
 */
export function createClaudeClient(env: Env): ClaudeClient {
  return new ClaudeClient(env);
}