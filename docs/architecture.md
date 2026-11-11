# Architecture, Trust Boundaries and Runbook

## Components

```mermaid
flowchart LR
    MAKER[Analyst] --> UI[React host]
    CHECKER[Independent approver] --> UI
    UI --> API[FastAPI identity and contracts]
    API --> GRAPH[LangGraph payment agent]
    GRAPH --> CLIENT[Official MCP client adapter]
    API --> CLIENT
    CLIENT -->|SDK stdio lifecycle| MCP[Payment MCP server]
    MCP --> POLICY[Domain transition and maker-checker rules]
    POLICY --> DB[(PostgreSQL)]
    API --> DB
    API --> OBS[Local OpenTelemetry and structured logs]
    CLIENT --> OBS
```

| Source | Responsibility |
|---|---|
| [api.py](../backend/app/api.py) | REST/BFF, trusted identity, strict route contracts, safe errors and generated OpenAPI |
| [models.py](../backend/app/models.py) | Typed inputs and outputs, UUID/payment identifiers, versions and exact amount bounds |
| [domain.py](../backend/app/domain.py) | Synthetic fixtures, transition rules, role/tenant checks and maker-checker policy |
| [store.py](../backend/app/store.py) | Parameterized SQL, payload-bound keys, row locking, approvals, compensation and audit |
| [payment_mcp.py](../backend/app/payment_mcp.py) | The single domain MCP server; six tools, resource and prompt |
| [mcp_adapter.py](../backend/app/mcp_adapter.py) | SDK lifecycle, discovery, protocol baseline, typed results, timeouts and circuit breaker |
| [payment_agent.py](../backend/app/payment_agent.py) | The single deterministic LangGraph agent and LangChain briefing template |
| [telemetry.py](../backend/app/telemetry.py) | Local traces, HTTP counters/latency and credential-free structured request logs |
| [App.tsx](../frontend/src/App.tsx) | Queue, approval inbox, history, capabilities, identity/workspace and administration |
| [Workbench.tsx](../frontend/src/Workbench.tsx) | Separate dry-run, maker submission, checker confirmation and compensation |
| [api.ts](../frontend/src/api.ts) | Typed HTTP boundary and BigInt currency formatting |
| [KnowledgeBase.tsx](../frontend/src/KnowledgeBase.tsx) | Code explanations, learning articles and scored assessments |

The graph is lookup -> verify -> dry_run -> brief -> propose. It has no decision or eligibility-update node. LangChain formats a deterministic briefing, not a model instruction with authority. Identity and workspace are bound to each child session by trusted host launch context. Tool arguments cannot impersonate another principal.

## MCP Contract

Baseline: official Python SDK `2.3.0`, stdio, protocol `2026-07-28`. The adapter asserts the live version. Lifecycle, framing, request metadata and protocol methods are handled by the SDK rather than a handwritten JSON-RPC endpoint. REST routes are the host/BFF surface, not the MCP protocol itself. The project claims tested interoperability for its selected surfaces, not full formal certification or every optional MCP capability.

| Surface | Capability | Effect |
|---|---|---|
| Tool | `list_payments` | Bounded scoped domain read |
| Tool | `payment_lookup` | Payment, version and source read |
| Tool | `verify_beneficiary` | Synthetic verification read |
| Tool | `dry_run_action` | Validate exact policy/version/compensation, no domain write |
| Tool | `propose_payment_action` | Add one idempotent pending proposal, no payment change |
| Tool | `decide_payment_action` | Independent decision; may update existing sandbox eligibility |
| Resource | `payment://{workspace_id}/payments/{payment_id}` | Scoped read-only payment JSON |
| Prompt | `exception_review`, version 1.0 | Reviewed, planning-only workflow template |

Each tool returns an explicit Pydantic model. The SDK publishes an output schema and structured content; both are tested and visible in the UI. Domain policy errors become tool-error results rather than unrestricted side effects or raw traces. The adapter normalizes the SDK's error wrapper/task-group handling to the documented API envelope.

Annotations follow the [official ToolAnnotations schema](https://modelcontextprotocol.io/specification/latest/schema#toolannotations): reads carry `readOnlyHint`; proposal creation is an additive write; decision carries `readOnlyHint: false` and conservative `destructiveHint: true` because it updates an existing record. Write tools advertise idempotent replay and closed-world interaction. Hints are not authorization. Read-only classification describes domain effects; observational audit metadata can still be appended. Protocol annotation names are shown in their official camelCase form.

References: [official SDK](https://github.com/modelcontextprotocol/python-sdk), [versioned protocol schema](https://modelcontextprotocol.io/specification/2026-07-28/schema), [tools](https://modelcontextprotocol.io/specification/latest/server/tools), [resources](https://modelcontextprotocol.io/specification/latest/server/resources), [prompts](https://modelcontextprotocol.io/specification/latest/server/prompts). No remote Streamable HTTP/OAuth endpoint, subscriptions or arbitrary server registration is claimed.

## Decision Sequence

```mermaid
sequenceDiagram
    actor Maker as Analyst
    participant UI as React host
    participant API as FastAPI
    participant MCP as Payment MCP server
    participant DB as PostgreSQL
    actor Checker as Different approver
    Maker->>UI: Dry-run exact action and version
    UI->>API: Typed inputs
    API->>MCP: dry_run_action over SDK
    MCP-->>UI: Validated preview via API, no proposal or payment change
    Maker->>UI: Submit for independent approval
    API->>MCP: Fixed lookup/verify/dry-run/propose graph
    MCP->>DB: Save snapshot, proposal, key/digest and audit
    Checker->>UI: Open inbox and review exact effect
    Checker->>UI: Acknowledge and explicitly approve
    API->>MCP: decide_payment_action in checker context
    MCP->>DB: Lock proposal and payment; recheck identity, expiry, snapshot and policy
    MCP->>DB: Commit eligibility, checker, command result and audit atomically
    MCP-->>UI: Typed final result via API
```

There is no transfer connector. A released record is merely ready in this sandbox. Amount, currency, beneficiary and account token never change through these commands. Compensation is a new opposite-action proposal tied to the latest original applied version; it rechecks present policy, requires another checker and preserves historical evidence. It is not a restoration of arbitrary historical state.

## Data and Threat Controls

Tables: `payments`, `capabilities`, `proposals`, `audit_events`, `feedback`. Payment JSON includes beneficiary and fake account-token references. Proposal snapshots bind exact state; UUID keys identify proposals, while actor/workspace/idempotency-key uniqueness and payload hashes bind retries. A partial unique index prevents more than one active compensation for an action.

Analysts see only their own workflow evidence in their authorized workspace. Oversight roles see their permitted workspace records. Auditors cannot write payment commands. Administrators can toggle only existing capability entries and cannot self-decide. SQL is parameterized. Free text is bounded data; there is no shell, arbitrary URL fetcher, HTML injection, model provider or bank credential flow.

All data is synthetic. Retention is indefinite for the local exercise; there is no automatic deletion job. Feedback is mutable by its author; final decisions are not reversed in place. SQL backup permits full lab export. Production must separately define lawful retention, deletion, encrypted storage, tamper-resistant evidence, identity verification and recovery policy. Do not enter real payment/customer data or credentials.

Observed timestamps describe seeded fixture provenance and are not refreshed as if a live feed existed. `updated_at` and version identify subsequent local eligibility changes. Browser totals are limited to the visible payment page, grouped by currency, and use BigInt. The UI never adds USD and EUR into a misleading common balance.

## Reliability Budgets

- MCP read timeout: 8 seconds; total child-session budget: 25 seconds.
- PostgreSQL connection timeout: 3 seconds; statement timeout: 5 seconds; lock timeout: 3 seconds.
- Circuit: 3 dependency connection failures open a 15-second cooldown; the next eligible session probes recovery.
- Browser operations: 30-second budget; component unmount cancels data reads.
- Proposal approval window: 15 minutes; server time is authoritative. Stale/expired proposals may still be rejected.
- No automatic command retries. Same key/payload or same final decision can be explicitly retried safely.
- Concurrency: proposal/payment row locks, final-state checks and one atomic result prevent duplicate payment-version increments on decision replay.

Initial targets to qualify under real workloads: read p95 below 3 seconds, proposal p95 below 6 seconds, and zero duplicate eligibility mutations under concurrent replay. These are engineering targets, not measured SLO claims. Broader capacity, cancellation, recovery and availability qualification remain production gates.

## Operational Runbook

Use the [README Compose instructions](../README.md#run-with-docker-compose). API/UI publish only to loopback. PostgreSQL has no published host port. The backend runs non-root on a read-only filesystem with temporary scratch space. An explicit private subnet is configurable. The demo database role can create the isolated test database; replace it with a least-privilege production role and separately provisioned test infrastructure before exposure.

```bash
docker compose ps
docker compose logs --tail=100 backend
docker compose exec -T postgres pg_isready -U payments -d payments
docker compose exec -T backend python -m pytest -q -p no:cacheprovider -o asyncio_default_fixture_loop_scope=function
docker compose exec -T postgres pg_dump -U payments -d payments > payment-lab-backup.sql
```

Readiness checks PostgreSQL. MCP is opened on demand; exercise discovery or a workflow to verify that boundary. OpenTelemetry creates local spans, trace correlation, counters and latency aggregates, but has no external exporter or durable trace store. HTTP logs omit bearer values, request bodies and database connection strings. Audit records include actor, workspace, action, resource, decision, time and correlation.

Backend integration tests explicitly require the database name `payments_test` before clearing test fixtures. The interactive database is `payments`. Browser tests and capture scripts perform approved commands only against the dedicated EU fixture PAY-2042 and preserve history; repeated runs increase its version. They must not be pointed at production. US interactive fixtures remain untouched by the automated browser mutation journeys.

`docker compose stop` preserves credentials and volumes. Removing the data volume destroys the lab and must be an explicit operator decision. Export before discarding valuable exercise evidence. Backup restore into a separate disposable database and verify snapshot/decision consistency before planning production recovery; a restore drill is not qualified by the current functional suite.

Before production: verified OIDC/OAuth, audience/expiry/revocation enforcement, TLS, managed secret rotation, network restrictions, least-privilege DB roles, schema migrations, retention/deletion, evidence integrity, backup/restore drills, external telemetry/alerts, dependency scanning, load and chaos/cancellation/recovery tests, and measurable workload-based SLOs. Regulatory/compliance qualification and real beneficiary screening are entirely separate.