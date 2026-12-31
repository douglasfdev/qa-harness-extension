# QA Harness Recorder

> **Test Harness & QA Recorder - Multi-agent QA Ecosystem**

A Chrome/Edge Manifest V3 extension that records QA interactions, generates resilient selectors, captures screenshots for Jira evidence, exports tests in Gherkin/Playwright/Cypress formats, and integrates with a Cloudflare Workers orchestrator running a multi-agent QA pipeline (Planner → Generator → Healer → Reviewer → Reporter).

## 🏗 Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           EXTENSION (Manifest V3)                           │
├─────────────────┬─────────────────┬─────────────────┬───────────────────────┤
│  Background SW  │  Content Script │    Popup UI     │    Generators         │
│  (service       │  (all frames,   │  (recording     │  • Gherkin (.feature) │
│   worker)       │   document_start)│   control,     │  • Playwright (.ts)   │
│  • Session mgmt │  • Event capture│   session list, │  • Cypress (.js)      │
│  • Screenshots  │  • Selector gen │   export,      │  • Jira Report (.md)  │
│  • Worker sync  │  • Shadow DOM   │   upload)       │                       │
└────────┬────────┴────────┬────────┴────────┬────────┴───────────┬────────────┘
         │                 │                 │                    │
         ▼                 ▼                 ▼                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                        CLOUDFLARE WORKERS ORCHESTRATOR                      │
├─────────────────┬─────────────────┬─────────────────┬───────────────────────┤
│   Hono Router   │   R2 Storage    │   KV Storage    │    Queues             │
│   (REST API)    │   (Artifacts)   │   (Sessions)    │   (Job Pipeline)      │
└────────┬────────┴────────┬────────┴────────┬────────┴───────────┬────────────┘
         │                 │                 │                    │
         ▼                 ▼                 ▼                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                        MULTI-AGENT PIPELINE                                 │
├──────────────┬──────────────┬──────────────┬──────────────┬────────────────┤
│   Planner    │  Generator   │   Healer     │  Reviewer    │   Reporter     │
│  (reads req) │ (generates   │  (fixes      │ (read-only   │ (Jira bug      │
│  → plan)     │   tests)     │   selectors, │   quality    │   reports w/    │
│              │              │   max 3)     │   check)     │   req citation) │
└──────────────┴──────────────┴──────────────┴──────────────┴────────────────┘
```

## ✨ Features

- **🎯 Resilient Selectors**: Priority-based selector generation (`data-testid`/`data-cy`/`data-qa` → `id` → `aria-label`/`role` → CSS path → relative XPath) with quality scoring and uniqueness checks
- **🌐 Shadow DOM & Iframe Support**: Traverses nested shadow roots and cross-frame boundaries with stable `frameId`
- **⚡ Dynamic Content Handling**: Waits for element stability (MutationObserver + retry) for React/Vue hydration
- **📸 Screenshot Capture**: `chrome.tabs.captureVisibleTab` → stored with session artifacts
- **📦 Multi-format Export**: Gherkin, Playwright, Cypress, Jira-ready bug reports, plus a ZIP bundle
- **🤖 Multi-Agent Pipeline**: Planner → Generator → Healer (3 retries) → Reviewer → Reporter
- **🔄 Offline-First Sync**: Exponential backoff retry, pending-upload queue in `chrome.storage.local`, auto-resume
- **📊 Large Session Handling**: Chunked uploads, progress tracking, no UI freeze
- **♿ Accessible Popup**: Keyboard navigable, ARIA roles/labels/live regions, visible focus rings, WCAG AA contrast, reduced-motion and high-contrast support
- **🛟 Friendly Errors**: Raw failures are mapped to plain-language messages with a recovery hint (`src/popup/error-messages.js`)

## 📁 Project Structure

```
qa-harness-extension/
├── manifest.json                    # Manifest V3 configuration
├── icons/                           # Extension icons (16, 32, 48, 128 PNG)
├── scripts/
│   └── generate-icons.mjs           # Zero-dependency PNG icon generator
├── src/
│   ├── background.js                # Service worker (session mgmt, screenshots, sync)
│   ├── content.js                   # Content script (event capture, selector gen)
│   ├── popup/
│   │   ├── popup.html               # Single-page popup UI
│   │   ├── popup.css                # Popup styles (design tokens, a11y)
│   │   ├── popup.js                 # Popup controller (state machine, export, upload)
│   │   └── error-messages.js        # Friendly error classification + hints
│   └── generators/
│       ├── gherkin.js               # Gherkin (.feature) generator
│       ├── playwright.js            # Playwright (.spec.ts) generator
│       ├── cypress.js               # Cypress (.cy.js) generator
│       └── jira-report.js           # Jira bug report generator
├── workers/                         # Cloudflare Workers orchestrator
│   ├── wrangler.toml                # Worker config (R2, KV, Queues bindings)
│   ├── package.json                 # Worker dependencies & scripts
│   ├── tsconfig.json                # TypeScript config
│   └── src/
│       ├── index.ts                 # Hono router entry point
│       ├── queue-handler.ts         # Queue consumer (pipeline steps)
│       ├── routes/                  # API routes (upload, session, jobs, webhook, status)
│       ├── agents/                  # Pipeline agents (planner, generator, healer, reviewer, reporter)
│       ├── storage/                 # R2, KV, Queue clients
│       └── utils/                   # Claude SDK, Playwright, Jira clients
├── shared/types.ts                  # Shared TypeScript interfaces (single source of truth)
├── specs/
│   ├── requisito.md                 # Requirements (source of truth for Planner)
│   └── plano.md                     # Generated test plan (Planner output)
├── tests/
│   ├── popup.spec.ts                # Popup controller tests (Vitest + jsdom)
│   ├── error-messages.spec.ts       # Friendly error mapping tests
│   ├── e2e.integration.spec.ts      # End-to-end export/integration tests
│   ├── seed.spec.ts                 # Test utilities and seed data
│   ├── setup.ts                     # Vitest setup
│   └── vitest-setup.ts              # jsdom test environment setup
├── vitest.config.ts                 # Extension test configuration
├── .github/workflows/
│   ├── build-extension.yml          # Manifest validation, ZIP packaging, worker checks
│   └── deploy-worker.yml            # Worker typecheck/lint/test/deploy CI/CD
├── README.md
└── LICENSE
```

## 🚀 Install (Developer Mode)

### Prerequisites

- Node.js 20+
- Chrome or Edge (for loading the unpacked extension)
- Cloudflare account (for Workers deployment)
- Wrangler CLI: `npm install -g wrangler` (or use the local `npx wrangler`)

### Load the extension

1. Clone the repository and open the `qa-harness-extension/` directory.
2. Open `chrome://extensions/` (or `edge://extensions/`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `qa-harness-extension/` directory.
5. Pin **QA Harness Recorder** to the toolbar.

The extension runs with **zero build step** — vanilla ES modules only. There is no bundler or transpiler.

### Regenerate icons (optional)

The committed 16/32/48/128 PNG icons are produced by a zero-dependency Node script:

```bash
node scripts/generate-icons.mjs
```

## 🎬 Usage: Record → Preview → Export → Upload

The popup is a **single-page layout** with three stacked sections — **Recording**, **Sessions**, and **Activity** — plus a **Settings** dialog in the footer. There are no tabs to switch between.

1. **Record** — Open the popup and click **Start Recording**. Interact with the page; the content script captures clicks, inputs, and navigation with resilient selectors. Use **Pause** / **Resume** as needed and **Stop** when finished. The action count updates live in the Recording section.
2. **Preview** — Stopped sessions appear in the **Sessions** list with status (recording / paused / completed / exported / archived), action count, screenshot count, and timestamp. Search by name/URL/description and filter by status; results are paginated.
3. **Export** — Use the per-session action buttons to export as Gherkin (`.feature`), Playwright (`.spec.ts`), Cypress (`.cy.js`), Jira bug report (`.md`), or a ZIP bundle. Downloads use the `chrome.downloads` API with an anchor fallback.
4. **Upload** — Open **Settings** (footer gear) and set the **Worker URL** (e.g. `https://qa-harness-orchestrator.<account>.workers.dev/api`). Click the upload button on a session to send it to the QA Pipeline. Uploads retry with exponential backoff (max 3); on failure the session is queued in local storage and retried on popup open and periodically. Progress and outcomes are shown in the **Activity** log.

## ⚙️ Worker Deployment (wrangler)

```bash
cd workers

# Install dependencies
npm install

# Authenticate with Cloudflare
wrangler login

# Create required resources (run once)
wrangler r2 bucket create qa-harness-artifacts
wrangler kv namespace create SESSIONS
wrangler queues create qa-harness-jobs

# Copy the returned KV namespace id/preview_id into wrangler.toml
# (replace the "xxx" / "yyy" placeholders under [[kv_namespaces]])

# Set worker secrets (never commit these)
wrangler secret put CLAUDE_API_KEY
wrangler secret put JIRA_BASE_URL
wrangler secret put JIRA_EMAIL
wrangler secret put JIRA_API_TOKEN
wrangler secret put JIRA_PROJECT_KEY
wrangler secret put JIRA_ISSUE_TYPE

# Develop locally
npm run dev

# Deploy to staging
npm run deploy:staging

# Deploy to production
npm run deploy
```

### Worker Bindings (`workers/wrangler.toml`)

```toml
[[r2_buckets]]
binding = "ARTIFACTS"
bucket_name = "qa-harness-artifacts"

[[kv_namespaces]]
binding = "SESSIONS"
id = "your-kv-namespace-id"
preview_id = "your-preview-kv-id"

[[queues]]
binding = "JOBS"
queue_name = "qa-harness-jobs"
max_batch_size = 10
max_batch_timeout = 30

[observability]
enabled = true

[vars]
ENVIRONMENT = "production"
CLAUDE_MODEL = "claude-3-5-sonnet-20241022"
PLAYWRIGHT_BROWSER = "chromium"
```

### Worker Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `ENVIRONMENT` | Deployment environment | `production` |
| `CLAUDE_API_KEY` | Anthropic API key (secret) | — |
| `CLAUDE_MODEL` | Anthropic model for agents | `claude-3-5-sonnet-20241022` |
| `PLAYWRIGHT_BROWSER` | Browser for Playwright execution | `chromium` |
| `JIRA_BASE_URL` | Jira instance URL (secret) | — |
| `JIRA_EMAIL` | Jira account email (secret) | — |
| `JIRA_API_TOKEN` | Jira API token (secret) | — |
| `JIRA_PROJECT_KEY` | Jira project key | `QA` |
| `JIRA_ISSUE_TYPE` | Jira issue type | `Bug` |

### API Routes

| Method & Path | Purpose |
|---------------|---------|
| `POST /api/upload/session` | Enqueue a recorded session for pipeline processing |
| `POST /api/upload/artifact/signed-url` | Create an artifact upload URL |
| `PUT/GET/DELETE /api/upload/artifact/*` | Artifact storage in R2 |
| `GET/PATCH/DELETE /api/session/:id` | Session CRUD and listing |
| `GET /api/session/:id/export/:format` | Export a stored session |
| `GET /api/jobs`, `GET /api/jobs/:id` | Job status and retry |
| `POST /api/webhook/{jira,github,generic}` | Inbound webhooks |
| `GET /api/status/{health,ready,live,metrics,info,queue}` | Health and queue status |
| `GET /health` | Liveness check |

## 🤖 Multi-Agent Pipeline Explained

Each uploaded session is enqueued on the `JOBS` queue and processed step by step:

1. **Planner** reads `specs/requisito.md` and writes `specs/plano.md` with test scenarios whose `expectedResult` cites requirement text.
2. **Generator** turns the plan into executable tests from the recorded actions.
3. **Healer** fixes failing selectors/tests and retries up to **3 times**. It **never** alters expected results.
4. **Reviewer** performs a read-only quality check of the generated output.
5. **Reporter** writes Jira-ready bug reports that cite the originating requirement.

Every step enqueues the next, and shared types in `shared/types.ts` keep the extension and worker contracts aligned.

## 🎯 Selector Strategy Guide

Selectors are generated in priority order and scored for stability and uniqueness:

| Priority | Strategy | Example | Notes |
|----------|----------|---------|-------|
| 1 | `data-testid` / `data-cy` / `data-qa` | `[data-testid="login-btn"]` | Highest preference; stable across refactors |
| 2 | `id` | `#login-button` | Strong when stable and unique |
| 3 | `aria-label` / `role` | `[aria-label="Close dialog"]` | Accessible and usually stable |
| 4 | CSS path | `form > div:nth-child(2) > input` | Structural fallback |
| 5 | Relative XPath | `//button[text()="Save"]` | Last resort for tricky DOM |

- **Uniqueness**: Each candidate is checked against the element's root (document, shadow root, or iframe). Non-unique selectors are marked `unique: false`, receive fallbacks, and get a `low` quality score; generators emit a warning comment in the exported test.
- **Dynamic content**: The recorder waits for element stability (MutationObserver + retry) before capturing the selector.
- **Shadow DOM / iframes**: Selectors are generated relative to the correct root and paired with a stable `frameId`.

## 🎫 Jira Integration Setup

1. Create a Jira API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.
2. Store the credentials as worker secrets:

   ```bash
   cd workers
   wrangler secret put JIRA_BASE_URL      # e.g. https://your-domain.atlassian.net
   wrangler secret put JIRA_EMAIL
   wrangler secret put JIRA_API_TOKEN
   wrangler secret put JIRA_PROJECT_KEY   # optional, default: QA
   wrangler secret put JIRA_ISSUE_TYPE    # optional, default: Bug
   ```

3. Export the Jira bug report locally from the popup (`.md`), or let the Reporter agent create/attach the report through `workers/src/utils/jira.ts`.
4. Optional: point Jira automation webhooks at `POST /api/webhook/jira` to drive status updates back into the pipeline.

## 🔧 Configuration

### Extension Permissions (`manifest.json`)

```json
{
  "permissions": ["activeTab", "scripting", "tabs", "storage", "downloads", "clipboardWrite"],
  "host_permissions": ["<all_urls>"],
  "content_security_policy": {
    "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
  }
}
```

### Storage

- `chrome.storage.session` holds the active recording.
- `chrome.storage.local` holds session history (max 50 sessions) and the pending-upload queue.

### Popup Settings

- **Worker URL** — defaults to a placeholder; must start with `https://` (or `http://localhost` for local development) and typically ends with `/api`.
- **Auto-upload completed sessions** — toggle to enqueue uploads automatically.

## 📝 Regra de Ouro (Golden Rule)

> **Planner lê `specs/requisito.md` → escreve `specs/plano.md` com `expectedResult` citando texto do requisito. Healer nunca altera resultados esperados. Reviewer apenas lê. Reporter cita requisito em relatórios de bug.**

This ensures full traceability: **Requirement → Plan → Test → Bug Report** without loss of citation.

## ♿ Accessibility & Error Handling

- Keyboard navigation throughout the popup, including Enter/Space selection on session items, a trapped-focus Settings dialog, and Escape-to-close with focus restoration.
- `:focus-visible` outlines on all interactive elements; `:focus:not(:focus-visible)` suppresses mouse-only outlines.
- ARIA roles and labels: `role="status"`, `role="log"`, `role="dialog"`, `role="alert"`, `aria-live`, `aria-labelledby`, and `aria-label` on icon-only controls.
- Color tokens tuned for WCAG AA (≥4.5:1) on light backgrounds, plus dark-mode, `prefers-reduced-motion`, and `prefers-contrast: high` support.
- All failures — background messaging, network/upload, HTTP, permission, storage quota, downloads — are classified by `src/popup/error-messages.js` into plain-language messages with a recovery hint, shown in the Activity log (deduplicated to avoid poll loops).

## 🧪 Testing

```bash
# Extension tests (Vitest + jsdom, no build step)
npm test                 # vitest --run
npm run test:watch       # watch mode
npm run test:coverage    # coverage report
npm run validate:manifest

# Worker tests
cd workers
npm test                 # vitest run
npm run typecheck        # TypeScript validation
npm run lint             # ESLint
```

Test suites cover the popup controller, friendly error mapping (`tests/error-messages.spec.ts`), and end-to-end export/integration flows.

## 📦 CI/CD

| Workflow | Trigger | Purpose |
|----------|---------|---------|
| `build-extension.yml` | Push/PR to main/develop (paths: manifest, src, shared, icons) + manual | Validate manifest, package the extension ZIP artifact, and run worker typecheck/lint/tests |
| `deploy-worker.yml` | Push/PR/develop + manual | Worker typecheck, lint, tests, wrangler.toml validation, deploy to Cloudflare Workers (dry-run on PRs) |

### Required Secrets (GitHub)

| Secret | Description |
|--------|-------------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with Workers/R2/KV/Queues permissions |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |

## 🩺 Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Popup shows **"Extension communication failed"** | Background service worker was reloaded or the extension was updated | Reload the extension from `chrome://extensions` and try again |
| Popup shows **"Network error"** during upload | Worker URL wrong, offline, or CORS mismatch | Check **Settings → Worker URL** (must end with `/api`); confirm the deployed worker allows the extension origin |
| **"Endpoint not found (HTTP 404)"** | Worker URL missing `/api` or wrong path | Set the URL to `https://<worker>.<account>.workers.dev/api` |
| **"Authentication failed (HTTP 401/403)"** | Worker rejects the request | Verify worker secrets (`CLAUDE_API_KEY`, `JIRA_*`) and CORS configuration |
| **"Storage full"** | `chrome.storage.local` quota exceeded | Export or delete old sessions from the Sessions list |
| **"Permission denied"** | Browser blocked downloads/clipboard/tabs | Allow the permission for the extension in `chrome://extensions` |
| **"Download failed"** | Downloads folder not writable or filename invalid | Check browser download settings; the popup falls back to an anchor download automatically |
| Manifest validation fails | Missing required field or wrong MV3 config | Run `npm run validate:manifest` and compare with `build-extension.yml` checks |
| Worker deploy fails | Missing Cloudflare secrets or unprovisioned resources | Re-run the `wrangler` resource creation steps and check GitHub secrets |

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes following the existing code style
4. Run tests and type checks (`npm test`, `npm run validate:manifest`, `cd workers && npm run typecheck`)
5. Commit with conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, etc.)
6. Push and open a Pull Request

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.

## 🙏 Acknowledgments

- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Hono](https://hono.dev/) — Fast, lightweight web framework
- [Playwright](https://playwright.dev/) — Reliable end-to-end testing
- [Anthropic Claude SDK](https://github.com/anthropics/anthropic-sdk-typescript) — AI agent capabilities
- [Vitest](https://vitest.dev/) — Fast unit test framework
