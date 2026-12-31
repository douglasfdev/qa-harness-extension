# QA Harness Recorder

> **Test Harness & QA Recorder - Multi-agent QA Ecosystem**

A Chrome/Edge Manifest V3 extension that records QA interactions, generates resilient selectors, exports tests in Gherkin/Playwright/Cypress formats, captures screenshots for Jira evidence, and integrates with a Cloudflare Workers orchestrator running a multi-agent QA pipeline (Planner → Generator → Healer → Reviewer → Reporter).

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

- **🎯 Resilient Selectors**: Priority-based selector generation (`data-testid` → `id` → `aria-label` → CSS → XPath) with quality scoring
- **🌐 Shadow DOM & Iframe Support**: Traverses nested shadow roots and cross-frame boundaries with stable `frameId`
- **⚡ Dynamic Content Handling**: Waits for element stability (MutationObserver + retry) for React/Vue hydration
- **📸 Screenshot Capture**: `chrome.tabs.captureVisibleTab` → R2 via signed URLs
- **📦 Multi-format Export**: Gherkin, Playwright, Cypress, Jira-ready bug reports
- **🤖 Multi-Agent Pipeline**: Planner → Generator → Healer (3 retries) → Reviewer → Reporter
- **🔄 Offline-First Sync**: Exponential backoff retry, local queue persistence, auto-resume
- **📊 Large Session Handling**: Chunked uploads, progress tracking, no UI freeze

## 📁 Project Structure

```
qa-harness-extension/
├── manifest.json                    # Manifest V3 configuration
├── icons/                           # Extension icons (16, 32, 48, 128)
├── src/
│   ├── background.js                # Service worker (session mgmt, screenshots, sync)
│   ├── content.js                   # Content script (event capture, selector gen)
│   ├── popup/
│   │   ├── popup.html               # Popup UI
│   │   ├── popup.css                # Popup styles
│   │   └── popup.js                 # Popup logic
│   └── generators/
│       ├── gherkin.js               # Gherkin (.feature) generator
│       ├── playwright.js            # Playwright (.spec.ts) generator
│       ├── cypress.js               # Cypress (.cy.js) generator
│       └── jira-report.js           # Jira bug report generator
├── workers/                         # Cloudflare Workers orchestrator
│   ├── wrangler.toml                # Worker config (R2, KV, Queues bindings)
│   ├── package.json                 # Worker dependencies
│   ├── tsconfig.json                # TypeScript config
│   └── src/
│       ├── index.ts                 # Hono router entry point
│       ├── routes/                  # API routes (upload, session, jobs, webhook, status)
│       ├── agents/                  # Pipeline agents (planner, generator, healer, reviewer, reporter)
│       ├── storage/                 # R2, KV, Queue clients
│       └── utils/                   # Claude SDK, Playwright, Jira clients
├── shared/types.ts                  # Shared TypeScript interfaces (single source of truth)
├── specs/
│   ├── requisito.md                 # Requirements (source of truth for Planner)
│   └── plano.md                     # Generated test plan (Planner output)
├── tests/
│   └── seed.spec.ts                 # Test utilities and seed data
├── .github/workflows/
│   ├── build-extension.yml          # Extension build & test CI
│   └── deploy-worker.yml            # Worker deploy CI/CD
├── README.md
└── LICENSE
```

## 🚀 Quick Start

### Prerequisites

- Node.js 20+
- Chrome/Edge browser (for extension development)
- Cloudflare account (for Workers deployment)
- Wrangler CLI: `npm install -g wrangler`

### Extension Development

```bash
# Clone and navigate
cd qa-harness-extension

# Load extension in Chrome/Edge:
# 1. Open chrome://extensions/
# 2. Enable "Developer mode"
# 3. Click "Load unpacked"
# 4. Select this directory (qa-harness-extension/)
```

The extension runs with **zero build step** — vanilla ES modules only.

### Worker Development

```bash
cd workers

# Install dependencies
npm install

# Configure Cloudflare credentials
wrangler login

# Create required resources (run once)
wrangler r2 bucket create qa-harness-artifacts
wrangler kv namespace create SESSIONS
wrangler queues create qa-harness-jobs

# Update wrangler.toml with the returned IDs

# Develop locally
npm run dev

# Deploy to staging
npm run deploy:staging

# Deploy to production
npm run deploy
```

## 🔧 Configuration

### Extension Permissions

```json
{
  "permissions": ["activeTab", "scripting", "tabs", "storage", "downloads", "clipboardWrite"],
  "host_permissions": ["<all_urls>"],
  "content_security_policy": {
    "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
  }
}
```

### Worker Bindings (wrangler.toml)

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
```

### Environment Variables (Worker)

| Variable | Description | Default |
|----------|-------------|---------|
| `ENVIRONMENT` | Deployment environment | `production` |
| `CLAUDE_MODEL` | Anthropic model for agents | `claude-3-5-sonnet-20241022` |
| `PLAYWRIGHT_BROWSER` | Browser for Playwright execution | `chromium` |

## 📝 Regra de Ouro (Golden Rule)

> **Planner lê `specs/requisito.md` → escreve `specs/plano.md` com `expectedResult` citando texto do requisito. Healer nunca altera resultados esperados. Reviewer apenas lê. Reporter cita requisito em relatórios de bug.**

This ensures full traceability: **Requirement → Plan → Test → Bug Report** without loss of citation.

## 🧪 Testing

```bash
# Extension tests (Jest + jsdom)
# Note: Extension has no build step, tests run against vanilla JS

# Worker tests
cd workers
npm test           # Run vitest
npm run typecheck  # TypeScript validation
npm run lint       # ESLint
```

## 📦 CI/CD

| Workflow | Trigger | Purpose |
|----------|---------|---------|
| `build-extension.yml` | Push/PR to main/develop | Validate manifest, create ZIP artifact, run tests |
| `deploy-worker.yml` | Push to main/develop, manual | Type-check, lint, test, deploy to Cloudflare Workers |

### Required Secrets (GitHub)

| Secret | Description |
|--------|-------------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token with Workers/R2/KV/Queues permissions |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes following the existing code style
4. Run tests and type checks
5. Commit with conventional commits (`feat:`, `fix:`, `chore:`, etc.)
6. Push and open a Pull Request

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.

## 🙏 Acknowledgments

- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Hono](https://hono.dev/) — Fast, lightweight web framework
- [Playwright](https://playwright.dev/) — Reliable end-to-end testing
- [Anthropic Claude SDK](https://github.com/anthropics/anthropic-sdk-typescript) — AI agent capabilities