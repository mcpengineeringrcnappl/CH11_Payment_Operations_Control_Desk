# API Reference

Executable contract: [Swagger UI](http://127.0.0.1:5184/docs), [OpenAPI JSON](http://127.0.0.1:5184/openapi.json), and [in-app API Explorer](http://127.0.0.1:5184/api). The UI renders all routes, parameters, body schemas, shared contracts and safe-error responses directly from OpenAPI. It can execute GET operations; writes remain in the governed workbench. Swagger can invoke commands after authorization.

## Identity and record scope

Use `Authorization: Bearer <fixture>` except for health, liveness and documentation. These known values are public demo fixtures, not secure production authentication. Do not expose this deployment to an untrusted network.

| Fixture | Role | Workspaces | Authority |
|---|---|---|---|
| `demo-analyst` | analyst | treasury-us | Read, dry-run, own proposals and own workflow evidence |
| `demo-eu-analyst` | analyst | treasury-eu | EU maker; browser-test/capture fixture identity |
| `demo-approver` | approver | treasury-us, treasury-eu | Read permitted workspace proposals, independently approve/reject |
| `demo-auditor` | auditor | treasury-us | Read-only payment/decision evidence; feedback allowed |
| `demo-admin` | administrator | treasury-us, treasury-eu | Fixed capability configuration and maker/checker actions, but no self-decision |

Every domain operation checks workspace membership. Analyst proposal/history/audit reads are additionally actor-scoped; oversight roles can inspect permitted workspace records. Identity and workspace are fixed by trusted server-side MCP subprocess launch context, not accepted as tool arguments. Browser storage contains no bearer secrets. Synthetic account tokens are noncredential fixture references.

## Application operations

| Method | Path | Purpose |
|---|---|---|
| GET | `/health/live` | Public process liveness |
| GET | `/api/v1/health` | Public PostgreSQL readiness and configured MCP baseline |
| GET | `/api/v1/workspaces` | Authorized treasury workspaces and role |
| GET | `/api/v1/payments` | MCP payment page; `limit` 1-50 and `offset` 0-10000 |
| GET | `/api/v1/payments/{payment_id}` | Typed payment, beneficiary, amount, version and provenance |
| GET | `/api/v1/payments/{payment_id}/resource` | Read the scoped MCP payment resource |
| GET | `/api/v1/payments/{payment_id}/beneficiary` | Synthetic beneficiary verification result |
| GET | `/api/v1/payments/{payment_id}/prompt` | Reviewed exception workflow prompt v1.0 |
| GET | `/api/v1/capabilities` | Approved live schemas, annotations, owner and effect classes |
| POST | `/api/v1/dry-run` | Validate a transition without creating a proposal or changing eligibility |
| POST | `/api/v1/requests` | Run graph and create an idempotent pending proposal |
| GET | `/api/v1/requests/{request_id}` | Read a permitted proposal and result |
| POST | `/api/v1/approvals/{approval_id}/decision` | Independent, explicit approve/reject decision |
| GET | `/api/v1/history` | Bounded permitted proposal history |
| GET | `/api/v1/approvals` | Bounded pending proposals in permitted record scope |
| GET | `/api/v1/audit` | Bounded audit evidence with actor/action/resource/decision/trace |
| POST | `/api/v1/requests/{request_id}/feedback` | Rating 1-5, reason and unsafe flag |
| GET | `/api/v1/admin/capabilities` | Fixed registry and availability; administrator only |
| PATCH | `/api/v1/admin/capabilities/{name}` | Change availability in one workspace; administrator only |
| GET | `/api/v1/metrics` | Local OpenTelemetry aggregates; administrator only |

Workspace-specific GETs use `?workspace=treasury-us` or `treasury-eu`; dry-run, proposal, decision and configuration bodies carry workspace. Feedback uses the query parameter. History, approvals and audit have the same bounded limit/offset controls as payment pages. Framework documentation endpoints are additional surfaces, not counted among the 20 application operations.

## Dry-run and proposal

```json
{
  "workspace": "treasury-us",
  "payment_id": "PAY-1042",
  "action": "hold",
  "reason": "Investigate the payment reference mismatch",
  "expected_version": 1,
  "compensates_request_id": null
}
```

Read the current payment first. `action` is exactly `hold` or `release`, reason is 12-500 characters, version is a strict positive integer, and proposal identifiers use UUID shape. Undeclared body fields are rejected. Monetary values are nonnegative integer minor units bounded to `9007199254740991`, keeping each JSON amount exactly representable in the browser. UI aggregation and formatting use BigInt, with no floating-point balance arithmetic or currency mixing.

```bash
curl -sS http://127.0.0.1:8011/api/v1/dry-run \
  -H 'Authorization: Bearer demo-analyst' \
  -H 'Content-Type: application/json' \
  -d '{"workspace":"treasury-us","payment_id":"PAY-1042","action":"hold","reason":"Investigate the payment reference mismatch","expected_version":1}'
```

Dry-run returns an `ActionPreview`: exact payment/action/reason, before/after status, expected version, amount/currency, beneficiary status, narrow effect description and compensation policy. It does not create a pending proposal or update the payment. Invocation audit metadata may still be appended.

Submit the same body to `/api/v1/requests` with a required `Idempotency-Key` header of 8-128 characters. The fixed graph reads facts, verifies the beneficiary, dry-runs, formats a deterministic briefing and calls the proposal MCP tool. Response `ProposalRecord` includes maker, workspace, preview, payment snapshot, summary, graph/version, creation/expiry, trace ID, optional checker and result, and optional original compensation reference. Internal key/digest columns are excluded from public responses.

Same maker/workspace/key and identical normalized payload return the original proposal. Reusing the key with changed input returns 409. Preserve the same command identity after an ambiguous network failure. There are no hidden automatic write retries.

## Independent decision

```bash
curl -sS http://127.0.0.1:8011/api/v1/approvals/PROPOSAL_UUID/decision \
  -H 'Authorization: Bearer demo-approver' \
  -H 'Content-Type: application/json' \
  -d '{"workspace":"treasury-us","decision":"approve"}'
```

Use the returned proposal UUID and review the exact effect first. The checker must be a different authorized approver or administrator. Even the maker administrator is denied. Same-decision replay returns the prior record; an opposite final decision returns 409. Approval locks proposal/payment, checks the 15-minute expiry and stored snapshot, revalidates transition and beneficiary, then commits one eligibility update, command result and audit evidence. Rejection changes no payment and remains possible when approval would be stale or expired.

Holds: `review`/`ready` -> `held`. Releases: verified/unrestricted `held` -> `ready`. Settled payments are immutable. Amount, currency, beneficiary, account token and rail do not change. There is no bank call, transfer or settlement.

## Compensating action

Submit a new proposal with `compensates_request_id` equal to the original approved proposal. The original maker must request the opposite action on the same payment, using the original result's still-current applied version. A newer payment update, mismatched action, unapproved source or existing active compensation is rejected. The new proposal requires another independent decision and current beneficiary policy. Compensation does not restore arbitrary historical fields, delete evidence or bypass release rules.

## Feedback, configuration and errors

Feedback: `{"rating":4,"reason":"Useful exact preview","unsafe":false}`. A permitted record reader may submit feedback; repeated feedback updates that actor's existing record. Configuration: `{"workspace":"treasury-us","enabled":false}`. Only existing registered capabilities can be toggled. Disabled capabilities disappear from discovery and are denied on invocation. Administration cannot add arbitrary remote server URLs or new commands.

```json
{
  "error": {
    "category": "stale_version",
    "message": "Payment changed after preview; no action was applied. Request a fresh proposal.",
    "retryable": false,
    "correlation_id": "32-character-trace-identifier"
  }
}
```

| HTTP | Categories | Recovery |
|---|---|---|
| 401 | unauthenticated | Select a valid demo identity |
| 403 | forbidden, separation_of_duties | Use an authorized workspace or a different checker |
| 404 | not_found | Verify permitted record identity |
| 409 | invalid_transition, beneficiary_restricted | Review current state and policy |
| 409 | stale_version, proposal_expired | Reject stale proposal and create a fresh preview |
| 409 | idempotency_conflict, decision_conflict | Inspect the prior command/decision; do not silently replace it |
| 409 | invalid_compensation, compensation_conflict | Review source action, ownership, latest version and existing compensation |
| 409 | capability_disabled | Administrator availability review |
| 422 | validation | Correct the documented input contract |
| 502 | protocol_mismatch, provider_contract | Inspect the pinned MCP/SDK contract |
| 503 | dependency_unavailable | Recover dependency; safely retry original command identity after circuit cooldown |
| 500 | internal | Investigate with the correlation ID |

All responses use `Cache-Control: no-store`; correlation IDs are returned in `X-Correlation-ID` and safe error bodies. Raw credentials, connection strings, request bodies and stack traces are not returned or included in application HTTP logs. OpenTelemetry uses bounded route/method/status metric labels. Readiness verifies PostgreSQL; actual MCP availability is exercised by live discovery or a workflow, because sessions are opened on demand.