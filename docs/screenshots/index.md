# Working Project Screenshots

Captured with Chromium against the running three-service Docker Compose app. Desktop viewport: 1440 x 1050; mobile: 390 x 844. Most images are full-page; the approval dialog is a viewport capture so the modal backdrop and fixed navigation are represented accurately. All records are synthetic.

| Capture | Working view |
|---|---|
| [01 Payment exceptions](01-payment-exceptions.png) | Exact amounts, visible-page state distribution, filters and register |
| [02 Dry-run](02-dry-run.png) | Validated transition with no proposal or eligibility write |
| [03 Maker proposal](03-maker-proposal.png) | Pending exact effect and independent-checker boundary |
| [04 Independent approval](04-independent-approval.png) | Labeled checker dialog, exact amount, maker and expected version |
| [05 Approved hold](05-approved-hold.png) | Committed sandbox hold, command ID and applied version |
| [06 Compensating proposal](06-compensating-proposal.png) | New opposite action tied to the original with fresh approval |
| [07 Approved release](07-approved-release.png) | Sandbox ready state, unchanged amount and no transfer |
| [08 History and evidence](08-history-evidence.png) | Durable proposals and decisions |
| [09 Audit events](09-audit-events.png) | Actor, action, resource, decision and correlation evidence |
| [10 MCP schemas](10-mcp-schemas.png) | Approved live capability catalogue |
| [11 About this Project](11-about-project.png) | Scenario, roles and synthetic boundaries |
| [12 Explain the Code](12-explain-the-code.png) | Actual modules, graph and transaction walkthrough |
| [13 Term Glossary](13-term-glossary.png) | Dedicated Knowledge Base left-menu glossary |
| [14 Tools and Frameworks](14-tools-frameworks.png) | Actual technology roles |
| [15 Understanding](15-understanding.png) | Seven-question schema/side-effect assessment |
| [16 API Explorer](16-api-explorer.png) | Every live OpenAPI operation |
| [17 Swagger UI](17-swagger.png) | Interactive typed backend documentation |
| [18 Administration](18-administration.png) | Fixed capability controls and local telemetry |
| [19 Mobile payment console](19-payment-mobile.png) | Responsive 390-pixel console with contained register scrolling |
| [20 Mobile code explanation](20-code-mobile.png) | Responsive learning and control-flow infographic |
| [21 Approval inbox](21-approval-inbox.png) | A pending EU proposal visible to the independent checker |

Reproduce after `docker compose up --build -d --wait`:

```bash
cd frontend
npm ci
npx playwright install chromium
npm run screenshots
```

The capture script performs an independently approved hold and compensating release on the dedicated EU fixture PAY-2042, preserving history. If the fixture starts held, an independently approved release prepares it first. US demonstration records are not mutated. Repeated captures increase EU versions. Set `BASE_URL` for a nondefault UI port.