export interface Question { question: string; options: string[]; correct: number; explanation: string }
export interface Topic { slug: string; label: string; title: string; summary: string; sections: { title: string; body: string; code?: string }[]; questions: Question[] }
const question = (text: string, correct: string, other: string, third: string, explanation: string): Question => ({ question: text, options: [correct, other, third], correct: 0, explanation });
const rotate = (questions: Question[]) => questions.map((item, index) => { const shift = index % 3; return { ...item, options: [...item.options.slice(shift), ...item.options.slice(0, shift)], correct: (3 - shift) % 3 }; });

export const topics: Topic[] = [
  {
    slug: 'about', label: 'About this Project', title: 'Payment authority needs a second pair of eyes.',
    summary: 'Chapter 11 turns tool schemas, execution rules and side-effect controls into a synthetic payment-exception workflow. There is no bank connector or real money movement.',
    sections: [
      { title: 'The operations scenario', body: 'A payment analyst investigates a reference mismatch, reads beneficiary verification and dry-runs a hold. Submission creates a pending proposal, not a payment update. A different authorized checker reviews the exact amount, beneficiary, reason and expected version before deciding.' },
      { title: 'People and record scope', body: 'Analysts create proposals and see their own workflow records. Approvers and compliance auditors see permitted workspace history; only approvers can decide. Administrators manage fixed capability availability but still cannot approve their own proposals.' },
      { title: 'Hold, release and compensation', body: 'Hold changes a ready or review payment to held. Release changes a verified, unrestricted held payment to ready. Neither sends funds. Reversal uses a new opposite-action proposal tied to the original action, with fresh policy checks and another independent approval.' },
      { title: 'Synthetic by construction', body: 'Payment amounts, beneficiary names and account-token references are fixtures. Observed timestamps record fixture provenance; updated timestamps record local sandbox mutations. This lab makes no compliance, screening or MCP certification claim.' },
    ],
    questions: rotate([
      question('What does submitting a proposal do?', 'Creates a pending planning record', 'Transfers money', 'Settles a bank payment', 'Payment eligibility changes only after an independent approval.'),
      question('Who may approve an analyst proposal?', 'A different authorized checker', 'The same analyst', 'Every auditor', 'The server enforces both checker role and separation of duties.'),
      question('What does release mean in this lab?', 'Held to ready sandbox eligibility', 'Send funds to a bank', 'Delete the payment', 'There is no transfer or settlement connector.'),
      question('Can an administrator approve their own proposal?', 'No, maker-checker still applies', 'Yes, always', 'Only by hiding the dialog', 'Administrator access does not bypass separation of duties.'),
      question('Where do payment amounts come from?', 'Synthetic fixtures in integer minor units', 'Live customer accounts', 'A floating-point model estimate', 'All records are synthetic; amounts are not model-generated.'),
      question('What does a beneficiary token represent?', 'A synthetic account reference', 'A reusable bank credential', 'An authorization to transfer', 'The demo_account_ values are not real account numbers or secrets.'),
      question('What does this project teach?', 'Chapter 11 tool engineering and side effects', 'Unrestricted autonomous trading', 'Production banking certification', 'The lab focuses on schemas, dry-run, approval, idempotency and compensation.'),
    ]),
  },
  {
    slug: 'schemas', label: 'Schemas & Side Effects', title: 'Describe the contract. Enforce the effect.',
    summary: 'A schema is a contract, not authority. The server validates exact arguments, checks policy and rechecks the approved state before executing a sandbox mutation.',
    sections: [
      { title: 'Strict input and output', body: 'Pydantic contracts reject extra API fields and restrict action to hold or release. IDs have declared patterns, reasons are bounded, and versions are strict positive integers. MCP tools return Pydantic models so discovery exposes actual output schemas, not untyped prose.' },
      { title: 'Three side-effect classes', body: 'Lookup, verification and dry-run are read-only for domain state. propose_payment_action writes a pending proposal without changing eligibility. decide_payment_action can change eligibility only after authorized independent confirmation. Audit metadata may be appended for read operations.' },
      { title: 'Preview binds the future action', body: 'The proposal stores the exact typed preview and full payment snapshot. Approval locks both proposal and payment, compares the snapshot, revalidates the transition and beneficiary, and writes payment state, result and audit in one PostgreSQL transaction.' },
      { title: 'Stable retries, bounded execution', body: 'Request keys are unique per maker and workspace and bound to a payload digest. Same-key/same-payload replay returns the same record; changed input returns a conflict. Final decision replay returns its existing result. SDK sessions and SQL operations have explicit time budgets and no hidden command retries.' },
    ],
    questions: rotate([
      question('What does an MCP read-only annotation grant?', 'No authority; it describes expected behavior', 'Administrator permission', 'A bank transfer credential', 'Annotations are hints. The domain service still enforces policy.'),
      question('Which action changes payment eligibility?', 'Approved decide_payment_action', 'payment_lookup', 'dry_run_action', 'Proposal creation and dry-run never update payment eligibility.'),
      question('Why bind a proposal to a version?', 'To reject stale execution', 'To bypass verification', 'To hide the amount', 'Approval refuses to overwrite a payment changed since preview.'),
      question('What happens to changed input with a reused key?', '409 idempotency conflict', 'A second silent mutation', 'Automatic approval', 'The payload digest binds each maker/workspace/key to one exact request.'),
      question('How are amounts represented?', 'Integer minor units', 'Binary floating-point balances', 'Unvalidated free text', 'Integer amounts avoid floating-point monetary arithmetic.'),
      question('What makes output schemas discoverable?', 'Typed Pydantic MCP tool returns', 'A screenshot of JSON', 'A CSS badge', 'The official SDK derives structured result contracts from typed models.'),
      question('What prevents duplicate concurrent effects?', 'Row locks and atomic final-state checks', 'A disabled UI button alone', 'A random delay', 'Concurrent decisions serialize and return one existing command result.'),
    ]),
  },
  {
    slug: 'code', label: 'Explain the Code', title: 'Trace a payment decision through the source.',
    summary: 'One payment agent owns the fixed review graph. One payment MCP server owns domain capabilities. Policy, storage and protocol concerns remain separate.',
    sections: [
      { title: 'Contracts and HTTP boundary', body: 'backend/app/models.py declares ProposalInput, ActionPreview, Payment and ProposalRecord. api.py validates bearer fixtures and authorized treasury workspaces, exposes OpenAPI, and returns a documented safe-error envelope.', code: 'ProposalInput(workspace="treasury-us", payment_id="PAY-1042",\n              action="hold", expected_version=1,\n              reason="Investigate the reference mismatch")' },
      { title: 'The single payment agent', body: 'backend/app/payment_agent.py builds lookup -> verify -> dry_run -> brief -> propose with LangGraph. LangChain PromptTemplate formats a deterministic briefing. There is no model-driven routing or automatic approval node.', code: 'graph.add_edge("verify", "dry_run")\ngraph.add_edge("dry_run", "brief")\ngraph.add_edge("brief", "propose")' },
      { title: 'The single MCP server', body: 'backend/app/payment_mcp.py registers six tools, one resource template and one reviewed prompt with the official SDK. mcp_adapter.py owns initialization, protocol checks, timeouts, circuit behavior, typed errors and invocation audit.', code: 'result = await client.call_tool("dry_run_action", arguments)\npreview = ActionPreview.model_validate(result.structured_content)' },
      { title: 'Domain and transaction', body: 'backend/app/domain.py owns transitions and maker-checker policy. store.py locks the proposal and payment, rejects expiry or changed snapshots, and commits the synthetic eligibility update, checker identity, result and audit atomically.', code: 'SELECT * FROM proposals\nWHERE id=%s AND workspace=%s FOR UPDATE' },
      { title: 'UI and isolated tests', body: 'frontend/src/App.tsx separates dry-run, submission and independent approval. api.ts handles typed responses and exact integer-based money formatting. Backend tests run in payments_test, not the interactive demo database. Browser tests use an isolated EU fixture workspace for mutations.' },
    ],
    questions: rotate([
      question('Which file owns the single agent?', 'payment_agent.py', 'payment_mcp.py', 'styles.css', 'The fixed LangGraph workflow lives in payment_agent.py.'),
      question('Which file owns the single MCP server?', 'payment_mcp.py', 'learning.ts', 'index.html', 'The server module registers the tools, payment resource and prompt.'),
      question('Which graph node approves payments?', 'None; approval is a separate human operation', 'brief', 'lookup', 'The graph can propose, but it cannot approve or execute eligibility changes.'),
      question('Where is maker-checker policy enforced?', 'domain.py and the transactional store', 'Only in the sidebar', 'Only in a tooltip', 'API callers cannot bypass the server-side role and identity comparison.'),
      question('Which database do backend integration tests reset?', 'payments_test only', 'The interactive payments database', 'Every Docker volume', 'The test harness validates the dedicated database name before clearing fixtures.'),
      question('Why validate an MCP result with a model?', 'To reject a provider contract mismatch', 'To execute its text as instructions', 'To generate a new bearer token', 'Structured results are validated before the host uses them.'),
      question('Does the agent need a model API key?', 'No, orchestration and templating are deterministic', 'Yes, an unrestricted model key', 'Yes, a bank settlement key', 'No model provider or external tracing service is required.'),
    ]),
  },
  {
    slug: 'tools', label: 'Tools & Frameworks', title: 'Each technology has a bounded job.',
    summary: 'The stack supports typed contracts, real MCP sessions, atomic state transitions, inspectable workflows and a responsive React operations console.',
    sections: [
      { title: 'Python, FastAPI and Pydantic', body: 'Python 3.13 runs the API and MCP subprocess. FastAPI generates Swagger/OpenAPI. Pydantic validates API inputs and typed MCP input/output contracts, including strict versions and bounded reason text.' },
      { title: 'Official MCP Python SDK 2.3.0', body: 'The official SDK implements initialized stdio sessions, discovery, tools, resources and prompts. The adapter verifies negotiated protocol 2026-07-28. Typed annotations are descriptive; policy remains server-side.' },
      { title: 'LangChain and LangGraph', body: 'LangChain PromptTemplate creates the deterministic briefing. LangGraph sequences retrieval, verification, dry-run and proposal. Neither library grants approval authority or invokes a real bank.' },
      { title: 'PostgreSQL 17 and Psycopg 3', body: 'JSONB stores typed sandbox records and snapshots. SQL transactions and row locks serialize decisions. Unique request keys, payload hashes, compensation references and audit evidence remain durable across restarts.' },
      { title: 'React, TypeScript, Router and Vite', body: 'React renders operational views; TypeScript defines API contracts; Router preserves workbench links. Vite builds static assets served by nginx. Lucide icons, bundled DM Sans and IBM Plex Mono provide consistent controls and numerical typography.' },
      { title: 'OpenTelemetry, Compose and tests', body: 'OpenTelemetry creates local spans, trace correlation and HTTP aggregates. Compose isolates the API, PostgreSQL and nginx. pytest, Vitest, Playwright and axe check domain policy, real protocol behavior, UI interactions and automated accessibility.' },
    ],
    questions: rotate([
      question('Which library owns the MCP transport?', 'The official MCP Python SDK', 'React Router', 'A handwritten JSON dispatcher', 'Official SDK sessions handle lifecycle and protocol framing.'),
      question('Which framework generates Swagger?', 'FastAPI', 'Lucide', 'PostgreSQL', 'Swagger is generated from the same API/Pydantic contracts used at runtime.'),
      question('Which library defines the review graph?', 'LangGraph', 'Psycopg', 'DM Sans', 'StateGraph defines the bounded workflow without an approval node.'),
      question('Which database feature serializes decisions?', 'PostgreSQL row locks', 'A CSS transition', 'A font weight', 'SELECT FOR UPDATE ensures simultaneous checkers cannot apply duplicate effects.'),
      question('What records local HTTP latency?', 'OpenTelemetry', 'A screenshot filename', 'A beneficiary token', 'Latency histograms use bounded route, method and status labels.'),
      question('Which tool drives browser journeys?', 'Playwright', 'PromptTemplate', 'The payment rail label', 'Playwright checks the running Compose app and captures working screenshots.'),
      question('Which service serves the production React bundle?', 'nginx', 'The PostgreSQL process', 'A model provider', 'The frontend container also proxies same-origin API and Swagger requests.'),
    ]),
  },
  {
    slug: 'glossary', label: 'Term Glossary', title: 'A shared vocabulary for controlled execution.',
    summary: 'Terms used in the payment domain, MCP capability contract and reliability controls.',
    sections: [
      { title: 'Maker / checker / dry-run', body: 'Maker: the analyst who proposes a change. Checker: a different authorized approver. Dry-run: validation and a proposed effect without changing payment state or creating a proposal. Invocation audit can still record that validation happened.' },
      { title: 'Hold / release / compensation', body: 'Hold prevents synthetic processing eligibility. Release returns a verified held payment to ready. Compensation is a new approved opposite action, not deletion of audit history or an unrestricted rollback.' },
      { title: 'Minor units / account token / verification', body: 'Minor units are integer cents for the supported USD/EUR currencies. An account token here is a fake reference, not a credential. Beneficiary verification is a synthetic status, not an external compliance or bank check.' },
      { title: 'Schema / resource / prompt', body: 'Schema: a declared input/output contract. Resource: scoped read-only data addressed by URI. Prompt: a reviewed workflow template; it never grants authority or overrides tenant policy.' },
      { title: 'Idempotency / version / provenance', body: 'Idempotency makes an identical retry return the existing command record. A payment version detects stale proposals. Provenance records the sandbox source and fixture observation time; local updated_at records application state changes.' },
    ],
    questions: rotate([
      question('Who is the maker?', 'The actor who submits the proposal', 'The payment beneficiary', 'The database image maintainer', 'Maker identity is stored with the proposal and compared at decision time.'),
      question('What is compensation?', 'A new approved opposite action', 'Deleting the original audit event', 'An unrestricted rollback', 'Compensation retains original evidence and requires current policy and independent approval.'),
      question('What are minor units for USD here?', 'Integer cents', 'A percentage risk estimate', 'Floating-point dollars', 'The supported currencies use two decimal places; integers store cents.'),
      question('What does dry-run change?', 'No payment or proposal state', 'The beneficiary bank account', 'The payment settlement amount', 'Dry-run returns a typed preview; an invocation audit event may still be recorded.'),
      question('What does a payment version detect?', 'A record changed since preview', 'An expired font license', 'The browser screen size', 'The checker cannot apply an old snapshot over a newer payment state.'),
      question('What does provenance identify?', 'A fact source and observation context', 'A guarantee of compliance', 'A permission to transfer funds', 'Sandbox source and observation timestamps describe the origin of the data.'),
      question('What does an idempotency key identify?', 'One exact maker/workspace request payload', 'A reusable bank login', 'Every action in every tenant', 'Keys are scoped and payload-bound, not global authorization credentials.'),
    ]),
  },
  {
    slug: 'safety', label: 'Approval & Safety', title: 'Make side effects narrow, reviewable and recoverable.',
    summary: 'The server enforces least privilege, independent confirmation, stale-state protection and auditable compensation. Production readiness requires additional controls.',
    sections: [
      { title: 'No self-approval or hidden execution', body: 'Analysts cannot decide. Auditors cannot mutate. Even an administrator cannot decide their own proposal. The host shows exact before/after state and requires explicit acknowledgement before calling the decision tool.' },
      { title: 'Release is a policy decision', body: 'Only held payments with verified, unrestricted beneficiaries can become ready. Settled payments cannot be held or released. Proposals expire after fifteen minutes; rejection remains possible after expiry or stale-state failure.' },
      { title: 'Compensation does not erase evidence', body: 'Only the original maker can request compensation of their approved action. It must reference the same payment, use the opposite action and still be the latest applied version. One active compensation is allowed; it requires another independent approval.' },
      { title: 'Untrusted content stays data', body: 'Reason text is bounded plain data, never HTML, executable code or a system instruction. No tool fetches arbitrary URLs, invokes a shell, sends credentials to a model or talks to a real bank.' },
      { title: 'Production release blockers', body: 'Replace public demo identities with verified OIDC/OAuth, audience and expiry enforcement. Add TLS, secret rotation, least-privilege database roles, retention/deletion controls, encrypted evidence, recovery drills and workload-based SLOs. This lab claims no regulatory compliance.' },
    ],
    questions: rotate([
      question('Why is hiding an approval button insufficient?', 'The API must enforce authority too', 'CSS validates bearer tokens', 'A hidden button encrypts the database', 'A caller can bypass the browser and call the API directly.'),
      question('Can a blocked beneficiary be released?', 'No, release policy rejects it', 'Yes, if the button is green', 'Yes, after a browser refresh', 'An independent checker cannot bypass the verified-beneficiary requirement.'),
      question('What happens to an expired proposal?', 'Approval fails; rejection remains possible', 'It automatically executes', 'It transfers a smaller amount', 'Expiry forces a fresh preview without silently changing payment state.'),
      question('What must a compensation reference?', 'The maker\'s approved latest applied action', 'Any old payment in any tenant', 'A browser screenshot', 'The same payment, opposite action and current applied version are required.'),
      question('What should a network retry preserve?', 'The original key and exact request payload', 'A new key on every attempt', 'The administrator password', 'A stable command identity prevents ambiguity from producing duplicate records.'),
      question('How is service-reason text treated?', 'Bounded data, not executable instruction', 'As privileged system authority', 'As a SQL fragment', 'A deterministic graph and parameterized SQL keep text outside control authority.'),
      question('What is required before production exposure?', 'Verified identity, TLS and operational hardening', 'Only a new logo', 'Only PostgreSQL installation', 'The demo stack is not a qualified banking or compliance platform.'),
    ]),
  },
];