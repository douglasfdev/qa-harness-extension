/**
 * Jira Client - QA Harness Orchestrator
 * Wrapper around Jira REST API for bug reporting
 */

import { Env } from '../index';
import { createKVStorage } from '../storage/kv';
import { BugReport } from '@shared/types';

export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
  projectKey: string;
  issueType: string;
}

export interface JiraIssue {
  key: string;
  id: string;
  self: string;
  fields: {
    summary: string;
    description: string;
    status: { name: string };
    project: { key: string };
    issuetype: { name: string };
  };
}

export interface CreateIssueRequest {
  fields: {
    project: { key: string };
    summary: string;
    description: string;
    issuetype: { name: string };
    labels?: string[];
    components?: Array<{ name: string }>;
    customfield_10000?: string; // Example custom field
  };
}

export interface JiraSearchResult {
  issues: JiraIssue[];
  total: number;
  startAt: number;
  maxResults: number;
}

/**
 * Jira Client Class
 */
export class JiraClient {
  private env: Env;
  private kv: ReturnType<typeof createKVStorage>;
  private config: JiraConfig;

  constructor(env: Env) {
    this.env = env;
    this.kv = createKVStorage(env);
    this.config = {
      baseUrl: env.JIRA_BASE_URL || '',
      email: env.JIRA_EMAIL || '',
      apiToken: env.JIRA_API_TOKEN || '',
      projectKey: env.JIRA_PROJECT_KEY || 'QA',
      issueType: env.JIRA_ISSUE_TYPE || 'Bug',
    };
  }

  /**
   * Create a Jira issue from bug report
   */
  async createIssue(bugReport: BugReport): Promise<JiraIssue> {
    console.log('[Jira] Creating issue for:', bugReport.failedScenario.name);

    // Validate config
    if (!this.config.baseUrl || !this.config.email || !this.config.apiToken) {
      throw new Error('Jira configuration incomplete');
    }

    // Build issue description with markdown
    const description = this.buildDescription(bugReport);

    const request: CreateIssueRequest = {
      fields: {
        project: { key: this.config.projectKey },
        summary: `[QA Harness] ${bugReport.failedScenario.name}: ${bugReport.failedStep.description}`,
        description,
        issuetype: { name: this.config.issueType },
        labels: ['qa-harness', 'automated', bugReport.severity],
        components: [{ name: 'QA Automation' }],
      },
    };

    // In production, make actual API call:
    // const response = await fetch(`${this.config.baseUrl}/rest/api/3/issue`, {
    //   method: 'POST',
    //   headers: this.getHeaders(),
    //   body: JSON.stringify(request),
    // });
    // return response.json();

    // Mock response for development
    const mockIssue: JiraIssue = {
      key: `${this.config.projectKey}-${Date.now().toString().slice(-6)}`,
      id: String(Date.now()),
      self: `${this.config.baseUrl}/rest/api/3/issue/${Date.now()}`,
      fields: {
        summary: request.fields.summary,
        description: request.fields.description,
        status: { name: 'Open' },
        project: { key: this.config.projectKey },
        issuetype: { name: this.config.issueType },
      },
    };

    // Store issue reference in KV
    await this.kv.putJson(`jira:${mockIssue.key}`, {
      ...mockIssue,
      bugReport,
      createdAt: Date.now(),
    }, { expirationTtl: 86400 * 365 });

    return mockIssue;
  }

  /**
   * Add comment to existing issue
   */
  async addComment(issueKey: string, comment: string): Promise<void> {
    console.log('[Jira] Adding comment to:', issueKey);
    // Implementation would POST to /rest/api/3/issue/{issueKey}/comment
  }

  /**
   * Attach screenshot to issue
   */
  async addAttachment(issueKey: string, fileName: string, fileContent: ArrayBuffer, contentType: string): Promise<void> {
    console.log('[Jira] Adding attachment to:', issueKey, fileName);
    // Implementation would POST to /rest/api/3/issue/{issueKey}/attachments
  }

  /**
   * Transition issue status
   */
  async transitionIssue(issueKey: string, transitionName: string): Promise<void> {
    console.log('[Jira] Transitioning issue:', issueKey, 'to', transitionName);
    // Implementation would POST to /rest/api/3/issue/{issueKey}/transitions
  }

  /**
   * Search for existing issues (to avoid duplicates)
   */
  async searchIssues(jql: string, maxResults: number = 50): Promise<JiraSearchResult> {
    console.log('[Jira] Searching:', jql);
    // Implementation would GET /rest/api/3/search?jql=...
    return { issues: [], total: 0, startAt: 0, maxResults };
  }

  /**
   * Get issue details
   */
  async getIssue(issueKey: string): Promise<JiraIssue | null> {
    const cached = await this.kv.getJson(`jira:${issueKey}`);
    if (cached) return cached as JiraIssue;

    // Would fetch from API
    // const response = await fetch(`${this.config.baseUrl}/rest/api/3/issue/${issueKey}`, {
    //   headers: this.getHeaders(),
    // });
    // return response.json();

    return null;
  }

  /**
   * Build issue description from bug report
   */
  private buildDescription(bugReport: BugReport): string {
    let desc = `*Automated bug report from QA Harness*\n\n`;
    
    desc += `*Requirement (Regra de Ouro):*\n`;
    desc += `> ${bugReport.requirementText}\n\n`;
    
    desc += `*Failed Scenario:* ${bugReport.failedScenario.name}\n`;
    desc += `*Failed Step:* ${bugReport.failedStep.description}\n\n`;
    
    desc += `*Expected Result:*\n`;
    desc += `${bugReport.expectedResult.expectedBehavior}\n\n`;
    
    desc += `*Actual Result:*\n`;
    desc += `${bugReport.actualResult}\n\n`;
    
    desc += `*Steps to Reproduce:*\n`;
    for (let i = 0; i < bugReport.stepsToReproduce.length; i++) {
      desc += `${i + 1}. ${bugReport.stepsToReproduce[i]}\n`;
    }
    desc += `\n`;
    
    desc += `*Environment:*\n`;
    desc += `- URL: ${bugReport.environment.url}\n`;
    desc += `- User Agent: ${bugReport.environment.userAgent}\n`;
    desc += `- Viewport: ${bugReport.environment.viewport.width}x${bugReport.environment.viewport.height}\n`;
    desc += `- Timestamp: ${new Date(bugReport.environment.timestamp).toISOString()}\n\n`;
    
    if (bugReport.screenshots.length > 0) {
      desc += `*Screenshots:* ${bugReport.screenshots.length} captured\n`;
      // In production, upload screenshots and reference them
    }
    
    if (bugReport.logs.length > 0) {
      desc += `*Logs:*\n`;
      desc += `{code}\n${bugReport.logs.join('\n')}\n{code}\n`;
    }
    
    desc += `\n---\n`;
    desc += `*Generated by QA Harness Reporter Agent at ${new Date(bugReport.createdAt).toISOString()}*`;
    
    return desc;
  }

  /**
   * Get authentication headers
   */
  private getHeaders(): Record<string, string> {
    const auth = Buffer.from(`${this.config.email}:${this.config.apiToken}`).toString('base64');
    return {
      'Authorization': `Basic ${auth}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  /**
   * Check if Jira is configured
   */
  isConfigured(): boolean {
    return !!(this.config.baseUrl && this.config.email && this.config.apiToken);
  }
}

/**
 * Factory function
 */
export function createJiraClient(env: Env): JiraClient {
  return new JiraClient(env);
}