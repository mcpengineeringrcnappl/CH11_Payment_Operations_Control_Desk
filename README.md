# Payment Operations Control Desk

Chapter 11 of MCP Engineering: a runnable implementation of the [Payment Operations Control Desk PRD](../../MCP_Chapterwise_Project_PRDs_Python_React_v1/PRDs/CH11_Payment_Operations_Control_Desk.md). The project demonstrates typed MCP tools, dry-run, independent approval, idempotency, stale-state protection and compensating actions using Python, React and PostgreSQL.

> Synthetic payment eligibility only. No bank connection, transfers, screening service or settlement. Public demo identities are learning fixtures, not production authentication.

## Run with Docker Compose

Prerequisites: Docker Desktop/Engine with Compose v2 and Python 3 for one-time credential generation. Run from this project directory:

```bash
python3 -c 'import os,secrets; fd=os.open(".env", os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600); f=os.fdopen(fd,"w"); f.write("POSTGRES_PASSWORD="+secrets.token_hex(32)+"\n"); f.close()'
docker compose up --build -d --wait
docker compose ps
```

The credential command refuses to overwrite an existing ignored `.env`. Keep it for subsequent starts. PostgreSQL persists in the `payment-data` volume and is not published to the host. API and UI bind to loopback. Optional `UI_PORT`, `API_PORT` and `PAYMENT_SUBNET` settings are documented in [.env.example](.env.example). The explicit subnet avoids Docker default-pool exhaustion on multi-project hosts.

| Surface | URL |
|---|---|
| Payment console | <http://127.0.0.1:5184> |
| Payment workbench | <http://127.0.0.1:5184/workflow?payment=PAY-1042> |
| Approval inbox | <http://127.0.0.1:5184/approvals> |
| API Explorer | <http://127.0.0.1:5184/api> |
| Swagger UI | <http://127.0.0.1:5184/docs> |
| OpenAPI JSON | <http://127.0.0.1:5184/openapi.json> |
| Backend readiness | <http://127.0.0.1:8011/api/v1/health> |

```bash
docker compose logs --tail=80 backend
docker compose stop       # preserve credentials and data
docker compose up -d      # resume
```

## Complete a controlled payment journey

1. Keep the default US payment-analyst identity and inspect PAY-1042, its integer amount, beneficiary, exception, source and current version.
2. Open the workbench, select Place a hold, enter a reason and choose Dry-run action. This validates the exact transition without changing eligibility or creating a proposal.
3. Submit for approval. The deterministic LangGraph workflow retrieves facts, verifies the synthetic beneficiary, rechecks the dry-run and creates a pending proposal through the official MCP SDK.
4. Switch to Approver, open Approval inbox and select the proposal. The analyst cannot decide, and even an administrator cannot approve their own proposal.
5. Review the exact amount, beneficiary, before/after state and expected version. Acknowledge and explicitly approve. PostgreSQL atomically applies one sandbox eligibility update and records the checker, result and audit evidence.
6. Switch back to the original analyst and create a compensating proposal. An opposite action references the original, rechecks policy and current applied version, and requires another independent approval. This is not deletion or a blind rollback.
7. Inspect History & evidence, add feedback, or use the administrator identity to manage the fixed capability registry.

Holds apply only to ready/review payments. Releases require a held payment and a verified, unrestricted beneficiary. Settled payments cannot change. Proposals expire after 15 minutes; changed snapshots and expired proposals cannot be approved. Rejection remains possible. Account references beginning `demo_account_` are deliberately fake.

## Implemented stack

| Technology | Actual role |
|---|---|
| Python 3.13, FastAPI, Pydantic | API boundary, strict inputs/outputs, version and amount contracts, Swagger/OpenAPI |
| Official MCP Python SDK 2.3.0 | Real stdio lifecycle, six typed tools, one scoped resource template and one reviewed prompt |
| LangChain 1.4.9 / langchain-core | Deterministic `PromptTemplate` briefing |
| LangGraph 1.2.20 | Fixed lookup -> verify -> dry_run -> brief -> propose graph, with no approval node |
| PostgreSQL 17 / Psycopg 3 | Payment snapshots, row locks, proposals, decisions, compensation references, feedback and audit |
| OpenTelemetry SDK | Local request/MCP spans, trace correlation, HTTP counters and latency histograms |
| React 19, TypeScript, Router, Vite | Responsive payment queue, workbench, approval inbox and learning UI |
| Lucide, DM Sans, IBM Plex Mono | Icon controls, bundled fonts, exact numerical display and animated control-flow infographics |
| pytest, Vitest, Playwright, axe | Domain, isolated database, real MCP, browser, quiz and accessibility regression checks |
| Docker Compose / nginx | Isolated three-service deployment, persistence and same-origin API proxy |

The tested Python dependency set is pinned in [backend/requirements.lock](backend/requirements.lock); direct requirements are in [backend/requirements.txt](backend/requirements.txt). Frontend resolution is pinned in [frontend/package-lock.json](frontend/package-lock.json). The live SDK protocol baseline is `2026-07-28`, asserted by the adapter and tests. No external model, LangSmith tracing or cloud telemetry exporter is enabled. Each agent and MCP server has its own file: [payment_agent.py](backend/app/payment_agent.py) and [payment_mcp.py](backend/app/payment_mcp.py).

## Knowledge Base and API documentation

Knowledge Base has dedicated left-menu entries for About this Project, Schemas & Side Effects, Explain the Code, Tools & Frameworks, Term Glossary, and Approval & Safety. Each topic includes seven scored questions and answer explanations: **42 questions** total. Check My Understanding stays at the bottom of the main left navigation.

All **20 application API operations** are documented by Swagger and the live in-app OpenAPI explorer. Tools expose both input and structured output schemas plus official effect annotations. See the [API reference](docs/API.md), [architecture and runbook](docs/architecture.md), and [verification matrix](docs/verification.md).

## Tests and captures

```bash
docker compose exec -T backend python -m pytest -q -p no:cacheprovider -o asyncio_default_fixture_loop_scope=function
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium   # one-time, if Chromium is absent
npm run test:e2e
npm run screenshots
```

Verified: **30 backend tests, 11 frontend tests, 23 browser tests**. Browser coverage includes six route-level WCAG A/AA scans and the open independent-approval dialog. Automated scans are not full accessibility certification.

Backend integration tests create and reset only the dedicated `payments_test` database; a database-name guard prevents the harness from clearing the interactive `payments` database. Browser tests and screenshots intentionally mutate the EU fixture PAY-2042 using normal approved commands. They never erase history or reset US demonstration records. Repeated runs therefore increase EU versions and history. Set `BASE_URL` when changing the UI port.

## Working screenshots

![Working payment exceptions console](docs/screenshots/01-payment-exceptions.png)

- [Dry-run preview](docs/screenshots/02-dry-run.png)
- [Maker proposal](docs/screenshots/03-maker-proposal.png)
- [Independent approval dialog](docs/screenshots/04-independent-approval.png)
- [Applied sandbox hold](docs/screenshots/05-approved-hold.png)
- [Compensating proposal](docs/screenshots/06-compensating-proposal.png)
- [Applied sandbox release](docs/screenshots/07-approved-release.png)
- [Approval inbox](docs/screenshots/21-approval-inbox.png)
- [Typed MCP schemas](docs/screenshots/10-mcp-schemas.png)
- [Explain the Code](docs/screenshots/12-explain-the-code.png)
- [Term Glossary](docs/screenshots/13-term-glossary.png)
- [Tools & Frameworks](docs/screenshots/14-tools-frameworks.png)
- [Swagger UI](docs/screenshots/17-swagger.png)
- [Mobile payment console](docs/screenshots/19-payment-mobile.png)

The [screenshot index](docs/screenshots/index.md) links all **21 real captures** and reproduction instructions.

## Scope and limits

This delivery implements **chapter 11 only**. Existing chapters 1-10 are separate projects and were not requalified here. **Chapters 12-45 remain pending.**

This local learning lab is not a production banking system. Missing production gates include verified OIDC/OAuth and revocation, TLS, managed secrets, least-privilege database roles, immutable evidence controls, retention/deletion, migration tooling, backup/restore drills, external observability, load/cancellation/recovery qualification and workload-based SLOs. Synthetic verification is not AML/KYC screening. Eligibility is not settlement. There is no remote MCP endpoint, live payment rail, regulatory claim or formal MCP certification.