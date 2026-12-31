## [Unreleased]

### Added
- Integrated popup UI JavaScript with background worker communication
- Implemented state machine with modes: idle → recording → paused → uploading → exporting
- Added export functions for Gherkin (.feature), Playwright (.spec.ts), Cypress (.cy.js), and JIRA bug reports
- Implemented ZIP export functionality
- Added upload to worker with exponential backoff retry logic (max 3 attempts)
- Implemented settings management and offline badge/retry functionality
- Created comprehensive popup.spec.ts test suite (45 tests)
- Switched test infrastructure from Jest to Vitest for better TypeScript support
- Added vitest-setup.ts with chrome API mocks and test utilities

### Changed
- Updated package.json to use Vitest instead of Jest
- Added detailed console error handling in popup module
- Added resetPopup() helper for test isolation

## 1.0.0
- Initial release
