# Verification and PRD Coverage

This delivery implements chapter 11 only. Existing chapters 1-10 were not requalified. Chapters 12-45 remain pending.

## Executed Gates

| Gate | Result | Scope |
|---|---|---|
| Backend pytest | 30 passed | 13 pure-domain unit checks; 17 isolated PostgreSQL/API/MCP integration checks |
| Frontend Vitest | 11 passed | Exact money formatting, required topics, seven-question coverage, scoring/reset, errors and control-flow label |
| TypeScript/Vite | Passed | Strict typed production bundle |
| Playwright | 23 passed | 17 operational/mobile/quiz journeys; 6 route-level axe WCAG A/AA checks |
| Approval modal accessibility | Passed inside full journey | Labeled dialog, disabled confirmation until acknowledgement, Escape cancellation and axe scan |
| Compose | All 3 services healthy | PostgreSQL, Python API, nginx/React |
| Working captures | 21 screenshots | Real dry-run, maker, inbox, checker, hold/release, evidence, Swagger, learning and mobile views |

Backend integration checks use `payments_test`, with a database-name guard and reset before each integration case. Actual initialized official SDK sessions and PostgreSQL are used; the concurrency test is not a mocked approval handler. Browser mutations use the EU fixture, while US demonstration records stay unchanged. Automated scans are not full accessibility certification.

## PRD Matrix

| Requirement | Implemented behavior and evidence |
|---|---|
| FR-11-01 workspace/context | Authorized treasury memberships, server-side role checks, negative cross-workspace API and MCP-resource tests |
| FR-11-02 discovery | Live six-tool/resource/prompt discovery, typed input/output schemas, owner, protocol and tested effect annotations |
| FR-11-03 retrieval | Payment, beneficiary, fake account token, integer amount, rail, exception, source and observed/updated timestamps |
| FR-11-04 typed invocation | Strict identifiers, enum actions, bounded reasons, positive versions, exact amount bounds, typed MCP outputs and malformed-argument checks |
| FR-11-05 workflow | Versioned reviewed prompt and fixed LangGraph/LangChain review graph with no approval node |
| FR-11-06 preview/approval | Separate dry-run and proposal; maker-checker; acknowledgement dialog; expiry/snapshot/policy recheck; atomic result; compensation |
| FR-11-07 history/audit | Scoped proposal, pending inbox and audit pages with maker/checker, time, trace and bounded pagination |
| FR-11-08 errors/retry | Safe documented categories, retryability and correlation; SDK-wrapper normalization; circuit and browser recovery tests |
| FR-11-09 feedback | Persisted rating, reason and unsafe flag, with API and browser checks |
| FR-11-10 administration | Admin-only toggles for fixed registered capabilities; negative role and direct invocation enforcement |

## Safety and Execution Checks

- Dry-run does not create a proposal or change a payment.
- Pending proposal creation leaves payment amount, beneficiary, state and version unchanged.
- Analyst and auditor cannot decide; even the administrator cannot self-approve.
- Release is denied for blocked or unverified beneficiaries and non-held payments.
- Settled payments cannot be held or released.
- Same-key/same-payload proposal replay returns the same record; changed input returns conflict.
- Concurrent checker calls produce one command ID, one payment-version increment and one payment-effect audit event.
- Opposite final decision returns conflict; approved decision replay returns its existing result.
- Changed snapshots and expired proposals cannot execute; rejection remains possible.
- Compensation references the maker's approved original, same payment, opposite action and latest applied version, and requires a fresh independent approval.
- Amount contracts reject booleans, fractions and unsafe JSON integers; display and visible-page totals use exact integer arithmetic.
- Schema contract includes the real safe 422 envelope and excludes internal key/digest fields from public workflow results.
- MCP tool discovery verifies schemas and official camelCase read-only/destructive hints.
- Bounded circuit behavior is tested with a deterministic dependency outage; no automatic write retry is performed.

## Requested Delivery Items

Python/React, PostgreSQL and Docker Compose; documented APIs in UI and Swagger; state-distribution and animated approval-boundary infographics; Knowledge Base code explanation, About this Project, Tools & Frameworks and Term Glossary left menus; bottom Check My Understanding; six seven-question topics; one agent file and one MCP-server file; LangChain and LangGraph; unit and browser tests; real screenshots linked from README; locked dependencies and a Compose runbook.

## Remaining Production Gates

No production OIDC/OAuth, external payment rails, live screening, transfers/settlement, remote MCP endpoint, subscriptions or arbitrary server registration is implemented. No regulatory, AML/KYC, formal conformance or accessibility certification is claimed. Verified identity, TLS, secrets, least-privilege production DB roles, evidence integrity/encryption, retention/deletion, migration tooling, restore drills, external telemetry, complete adversarial testing and workload-based load/cancellation/recovery/SLO qualification remain required. Architecture notes define target budgets instead of presenting unexecuted operational tests as passed.