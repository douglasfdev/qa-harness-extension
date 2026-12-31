/**
 * Shared TypeScript types for QA Harness Extension and Cloudflare Workers
 * These types enforce contracts between extension and worker components
 */

/**
 * Selector strategy priority (highest to lowest):
 * data-testid/data-cy/data-qa → id → aria-label/role → optimized CSS path → relative XPath
 */
export type SelectorStrategy =
  | 'data-testid'
  | 'data-cy'
  | 'data-qa'
  | 'id'
  | 'aria-label'
  | 'role'
  | 'css-path'
  | 'xpath';

/**
 * Quality assessment of a selector bundle
 */
export type SelectorQuality = 'high' | 'medium' | 'low';

/**
 * A single selector with its strategy and metadata
 */
export interface Selector {
  strategy: SelectorStrategy;
  value: string;
  isUnique: boolean;
  score: number; // 0-1, higher = more stable
}

/**
 * Bundle of selectors for an element, ordered by priority
 */
export interface SelectorBundle {
  selectors: Selector[];
  primary: Selector;
  fallback: Selector[];
  unique: boolean;
  quality: SelectorQuality;
  elementTag: string;
  elementText?: string;
  frameId: string; // Identifies which frame/shadow root the element belongs to
}

/**
 * Metadata captured with each recorded action
 */
export interface ActionMetadata {
  timestamp: number; // Unix ms
  url: string;
  title: string;
  viewport: { width: number; height: number };
  scrollPosition: { x: number; y: number };
  userAgent: string;
  frameId: string;
  frameUrl: string;
  screenshotRef?: string; // R2 object key if screenshot captured
  selectorBundle: SelectorBundle;
  // Additional context for healing/replay
  elementHash?: string; // Hash of element attributes for change detection
  parentContext?: SelectorBundle; // Parent element selector for relative locating
}

/**
 * A single recorded user action during a QA session
 */
export interface RecordedAction {
  id: string; // UUID
  type: 'click' | 'input' | 'select' | 'navigate' | 'scroll' | 'hover' | 'keydown' | 'assertion' | 'wait';
  target: SelectorBundle;
  value?: string; // For input/select: the value entered/selected
  metadata: ActionMetadata;
  // For assertions
  assertionType?: 'equals' | 'contains' | 'exists' | 'not-exists' | 'visible' | 'hidden' | 'enabled' | 'disabled';
  expectedValue?: string;
  actualValue?: string;
  passed?: boolean;
}

/**
 * A complete QA recording session
 */
export interface Session {
  id: string; // UUID
  name: string;
  description?: string;
  createdAt: number; // Unix ms
  updatedAt: number; // Unix ms
  url: string; // Starting URL
  actions: RecordedAction[];
  screenshots: ArtifactRef[]; // References to screenshots in R2
  metadata: {
    userAgent: string;
    viewport: { width: number; height: number };
    totalActions: number;
    duration: number; // ms
    tags?: string[];
  };
  status: 'recording' | 'paused' | 'completed' | 'exported' | 'archived';
  // Export tracking
  exports?: {
    gherkin?: ArtifactRef;
    playwright?: ArtifactRef;
    cypress?: ArtifactRef;
    jiraReport?: ArtifactRef;
  };
}

/**
 * Reference to an artifact stored in R2
 */
export interface ArtifactRef {
  key: string; // R2 object key
  bucket: string; // R2 bucket name
  contentType: string;
  size: number; // bytes
  uploadedAt: number; // Unix ms
  publicUrl?: string; // Signed URL if generated
}

/**
 * Job types in the multi-agent pipeline
 */
export type JobType =
  | 'plan'
  | 'generate'
  | 'heal'
  | 'review'
  | 'report'
  | 'export-gherkin'
  | 'export-playwright'
  | 'export-cypress'
  | 'export-jira';

/**
 * Job status in the queue
 */
export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'retrying';

/**
 * A job in the multi-agent QA pipeline
 * Pipeline order: Planner → Generator → Healer (max 3 retries) → Reviewer (read-only) → Reporter
 */
export interface Job {
  id: string; // UUID
  type: JobType;
  sessionId: string;
  status: JobStatus;
  payload: Record<string, unknown>; // Job-specific data
  result?: Record<string, unknown>; // Job output
  error?: string;
  retryCount: number;
  maxRetries: number;
  createdAt: number; // Unix ms
  startedAt?: number;
  completedAt?: number;
  // Pipeline tracking
  pipelineStep?: number; // 1=Planner, 2=Generator, 3=Healer, 4=Reviewer, 5=Reporter
  parentJobId?: string; // For chaining jobs
}

/**
 * Queue message for job processing
 */
export interface JobQueueMessage {
  jobId: string;
  type: JobType;
  sessionId: string;
  payload: Record<string, unknown>;
  attempt: number;
  timestamp: number;
}

/**
 * Planner agent output: test plan derived from requirements
 */
export interface TestPlan {
  sessionId: string;
  requirementRef: string; // Path to specs/requisito.md
  scenarios: TestScenario[];
  expectedResults: ExpectedResult[];
  createdAt: number;
}

/**
 * Individual test scenario in a plan
 */
export interface TestScenario {
  id: string;
  name: string;
  description: string;
  steps: TestStep[];
  tags: string[];
  priority: 'critical' | 'high' | 'medium' | 'low';
}

/**
 * A single step in a test scenario
 */
export interface TestStep {
  id: string;
  action: RecordedAction['type'];
  description: string;
  selectorBundle?: SelectorBundle;
  value?: string;
  assertion?: {
    type: RecordedAction['assertionType'];
    expected: string;
  };
  expectedResult: string; // Cites requirement text per Regra de Ouro
}

/**
 * Expected result mapping to requirement
 */
export interface ExpectedResult {
  scenarioId: string;
  stepId: string;
  requirementText: string; // Direct quote from requisito.md
  expectedBehavior: string;
  acceptanceCriteria: string[];
}

/**
 * Generator agent output: executable test code
 */
export interface GeneratedTest {
  sessionId: string;
  format: 'gherkin' | 'playwright' | 'cypress';
  code: string;
  files: { path: string; content: string }[];
  warnings: string[]; // e.g., selector quality warnings
  createdAt: number;
}

/**
 * Healer agent output: healed test with fixes
 */
export interface HealedTest {
  originalTest: GeneratedTest;
  healedTest: GeneratedTest;
  changes: HealingChange[];
  retryCount: number;
  success: boolean;
}

/**
 * A single healing change
 */
export interface HealingChange {
  type: 'selector' | 'assertion' | 'wait' | 'step-order' | 'step-add' | 'step-remove';
  location: string; // File path and line/step reference
  original: string;
  healed: string;
  reason: string;
  confidence: number; // 0-1
}

/**
 * Reviewer agent output: read-only quality assessment
 */
export interface ReviewResult {
  sessionId: string;
  testFormat: 'gherkin' | 'playwright' | 'cypress';
  score: number; // 0-100
  issues: ReviewIssue[];
  recommendations: string[];
  approved: boolean;
  reviewedAt: number;
}

/**
 * Issue found during review
 */
export interface ReviewIssue {
  severity: 'critical' | 'major' | 'minor' | 'info';
  category: 'selector-quality' | 'assertion-completeness' | 'requirement-coverage' | 'flakiness-risk' | 'best-practices';
  location: string;
  message: string;
  suggestion?: string;
}

/**
 * Reporter agent output: Jira-ready bug report
 */
export interface BugReport {
  sessionId: string;
  failedScenario: TestScenario;
  failedStep: TestStep;
  actualResult: string;
  expectedResult: ExpectedResult;
  requirementText: string; // Cited from requisito.md per Regra de Ouro
  screenshots: ArtifactRef[];
  logs: string[];
  environment: {
    url: string;
    userAgent: string;
    viewport: { width: number; height: number };
    timestamp: number;
  };
  severity: 'blocker' | 'critical' | 'major' | 'minor' | 'cosmetic';
  reproducible: boolean;
  stepsToReproduce: string[];
  createdAt: number;
}

/**
 * Configuration for the extension (stored in chrome.storage.sync)
 */
export interface ExtensionConfig {
  selectorPriority: SelectorStrategy[];
  autoCaptureScreenshots: boolean;
  screenshotQuality: number; // 0-1
  maxSessions: number;
  maxSessionSize: number; // MB
  uploadEndpoint: string; // Worker URL
  jiraConfig?: {
    baseUrl: string;
    projectKey: string;
    issueType: string;
  };
}

/**
 * Message types for extension communication
 */
export type ExtensionMessageType =
  | 'start-recording'
  | 'stop-recording'
  | 'pause-recording'
  | 'resume-recording'
  | 'get-session'
  | 'list-sessions'
  | 'delete-session'
  | 'export-session'
  | 'upload-session'
  | 'capture-screenshot'
  | 'session-update'
  | 'action-recorded'
  | 'error';

/**
 * Base message structure for extension communication
 */
export interface ExtensionMessage<T = unknown> {
  type: ExtensionMessageType;
  payload: T;
  requestId?: string;
  timestamp: number;
}

/**
 * Response from extension message handlers
 */
export interface ExtensionResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  requestId?: string;
}