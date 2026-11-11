import {
  ArrowRight,
  Check,
  CheckCircle2,
  FileCheck2,
  LockKeyhole,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  api,
  humanize,
  money,
  query,
  timestamp,
  type ActionInput,
  type Payment,
  type PaymentPage,
  type Preview,
  type Proposal,
} from "./api";
import {
  BoundaryNote,
  ControlFlow,
  ErrorNotice,
  Loading,
  Status,
  useRemote,
} from "./components";
import { useSession } from "./session";

function FeedbackForm({ proposal }: { proposal: Proposal }) {
  const { actor, workspace } = useSession();
  const [rating, setRating] = useState("4");
  const [reason, setReason] = useState("");
  const [unsafe, setUnsafe] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(
        `/api/v1/requests/${proposal.id}/feedback${query(workspace)}`,
        actor,
        {
          method: "POST",
          body: JSON.stringify({ rating: Number(rating), reason, unsafe }),
        },
      );
      setSaved(true);
    } catch (error) {
      setError(error as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="feedback-form" onSubmit={submit}>
      <h3>Evaluate this result</h3>
      <div className="feedback-fields">
        <label>
          Usefulness
          <select
            value={rating}
            onChange={(event) => {
              setRating(event.target.value);
              setSaved(false);
            }}
          >
            {[5, 4, 3, 2, 1].map((value) => (
              <option key={value} value={value}>
                {value} / 5
              </option>
            ))}
          </select>
        </label>
        <label>
          Feedback reason
          <input
            minLength={3}
            maxLength={500}
            required
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setSaved(false);
            }}
            placeholder="What was useful or incorrect?"
          />
        </label>
      </div>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={unsafe}
          onChange={(event) => {
            setUnsafe(event.target.checked);
            setSaved(false);
          }}
        />
        Flag as unsafe or incorrect
      </label>
      <button className="secondary" disabled={busy || reason.trim().length < 3}>
        <Check size={16} />
        {saved ? "Feedback saved" : busy ? "Saving" : "Save feedback"}
      </button>
      <ErrorNotice error={error} />
    </form>
  );
}

function Workbench() {
  const { actor, workspace, role } = useSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const requestId = params.get("request");
  const compensationId = params.get("compensates");
  const inventory = useRemote<PaymentPage>(
    "/api/v1/payments" + query(workspace) + "&limit=50",
    actor,
  );
  const [paymentId, setPaymentId] = useState(params.get("payment") ?? "");
  const effectiveId = paymentId || inventory.data?.payments[0]?.id || "";
  const current = useRemote<Payment>(
    effectiveId
      ? `/api/v1/payments/${encodeURIComponent(effectiveId)}${query(workspace)}`
      : null,
    actor,
  );
  const existing = useRemote<Proposal>(
    requestId
      ? `/api/v1/requests/${encodeURIComponent(requestId)}${query(workspace)}`
      : null,
    actor,
  );
  const [action, setAction] = useState<"hold" | "release">(
    params.get("action") === "release" ? "release" : "hold",
  );
  const [reason, setReason] = useState(
    compensationId
      ? "Compensate the prior sandbox action after reviewing current supporting evidence."
      : "Investigate the payment reference mismatch against supporting documentation.",
  );
  const [preview, setPreview] = useState<Preview | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [tab, setTab] = useState("action");
  const key = useRef({ signature: "", value: "" });
  const dialog = useRef<HTMLDialogElement>(null);
  const context = useRemote<Record<string, unknown>>(
    tab === "resource"
      ? `/api/v1/payments/${effectiveId}/resource${query(workspace)}`
      : tab === "prompt"
        ? `/api/v1/payments/${effectiveId}/prompt${query(workspace)}`
        : null,
    actor,
  );
  useEffect(() => {
    if (existing.data) {
      setProposal(existing.data);
      setPreview(existing.data.preview);
      setPaymentId(existing.data.preview.payment_id);
      setAction(existing.data.preview.action);
      setReason(existing.data.preview.reason);
    }
  }, [existing.data]);
  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);
  const canPropose = role === "analyst" || role === "administrator";
  const canDecide = Boolean(
    proposal &&
      (role === "approver" || role === "administrator") &&
      proposal.actor !== actor,
  );
  const fresh = Boolean(
    proposal &&
      current.data &&
      proposal.preview.expected_version === current.data.version &&
      Date.parse(proposal.expires_at) > Date.now(),
  );
  const payload: ActionInput = {
    workspace,
    payment_id: effectiveId,
    action,
    reason,
    expected_version: current.data?.version ?? 1,
    compensates_request_id: compensationId,
  };

  async function dryRun() {
    setBusy(true);
    setError(null);
    try {
      setPreview(
        await api<Preview>("/api/v1/dry-run", actor, {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      );
    } catch (error) {
      setError(error as Error);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    setBusy(true);
    setError(null);
    const signature = JSON.stringify(payload);
    if (key.current.signature !== signature)
      key.current = { signature, value: crypto.randomUUID() };
    try {
      const result = await api<Proposal>("/api/v1/requests", actor, {
        method: "POST",
        headers: { "Idempotency-Key": key.current.value },
        body: signature,
      });
      navigate(
        `/workflow?request=${result.id}&payment=${result.preview.payment_id}`,
        { replace: true },
      );
    } catch (error) {
      setError(error as Error);
    } finally {
      setBusy(false);
    }
  }
  async function decide(decision: string) {
    if (!proposal) return;
    setBusy(true);
    setError(null);
    try {
      setProposal(
        await api<Proposal>(
          `/api/v1/approvals/${proposal.id}/decision`,
          actor,
          { method: "POST", body: JSON.stringify({ workspace, decision }) },
        ),
      );
      setConfirm(false);
      current.reload();
    } catch (error) {
      setError(error as Error);
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }
  function refresh() {
    current.reload();
    if (requestId) existing.reload();
    else setPreview(null);
  }
  return (
    <section>
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            Operations / Versioned action contract
          </span>
          <h1>Payment workbench</h1>
          <p>Exact inputs. A visible dry-run. An independent decision.</p>
        </div>
        <button className="secondary" onClick={refresh} disabled={busy}>
          <RefreshCw size={16} />
          Refresh context
        </button>
      </div>
      <BoundaryNote />
      <ControlFlow />
      <div
        className="workspace-tabs"
        role="tablist"
        aria-label="Payment workbench views"
      >
        {[
          ["action", "Action & approval"],
          ["resource", "Payment resource"],
          ["prompt", "Review prompt"],
        ].map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <ErrorNotice
        error={inventory.error || current.error || existing.error}
        retry={refresh}
      />
      {inventory.loading || (requestId && existing.loading) ? (
        <Loading />
      ) : (
        <>
          <div className="workbench-grid">
            <form
              className="action-form"
              onSubmit={(event) => {
                event.preventDefault();
                void dryRun();
              }}
            >
              <span className="eyebrow">01 / Action contract</span>
              <h2>
                {compensationId
                  ? "Compensating proposal"
                  : requestId
                    ? "Submitted proposal"
                    : "Review an exception"}
              </h2>
              <label>
                Payment
                <select
                  value={effectiveId}
                  disabled={Boolean(requestId) || busy}
                  onChange={(event) => {
                    setPaymentId(event.target.value);
                    setPreview(null);
                  }}
                >
                  <option value="" disabled>
                    Select payment
                  </option>
                  {inventory.data?.payments.map((payment) => (
                    <option key={payment.id} value={payment.id}>
                      {payment.id} / {payment.beneficiary.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Proposed action
                <select
                  value={action}
                  disabled={Boolean(requestId) || busy}
                  onChange={(event) => {
                    setAction(event.target.value as "hold" | "release");
                    setPreview(null);
                  }}
                >
                  <option value="hold">Place a hold</option>
                  <option value="release">Release to ready</option>
                </select>
              </label>
              <label>
                Decision reason
                <textarea
                  value={reason}
                  required
                  minLength={12}
                  maxLength={500}
                  rows={5}
                  disabled={Boolean(requestId) || busy}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setPreview(null);
                  }}
                />
              </label>
              <small className="character-count">
                {reason.length} / 500 characters
              </small>
              <div className="version-note">
                <LockKeyhole size={15} />
                <span>
                  Bound to payment version{" "}
                  <strong>
                    {requestId
                      ? proposal?.preview.expected_version
                      : (current.data?.version ?? "...")}
                  </strong>
                </span>
              </div>
              {compensationId && (
                <div className="compensation-note">
                  <RotateCcw size={16} />
                  <div>
                    <strong>New approval required</strong>
                    <code>Original: {compensationId}</code>
                  </div>
                </div>
              )}
              {!requestId ? (
                <>
                  <button
                    className="primary"
                    disabled={
                      busy || !current.data || reason.trim().length < 12
                    }
                  >
                    <ScanLine size={16} />
                    {busy ? "Processing" : "Dry-run action"}
                  </button>
                  {preview && (
                    <button
                      className="secondary"
                      type="button"
                      disabled={busy || !canPropose}
                      onClick={submit}
                    >
                      <FileCheck2 size={16} />
                      Submit for approval
                    </button>
                  )}
                  {!canPropose && (
                    <p className="muted">
                      This identity can inspect and dry-run, but cannot create a
                      maker proposal.
                    </p>
                  )}
                </>
              ) : (
                <Link
                  className="secondary button-link"
                  to={`/workflow?payment=${effectiveId}`}
                >
                  New proposal
                  <ArrowRight size={16} />
                </Link>
              )}
            </form>
            <div className="action-result">
              <span className="eyebrow">
                02 /{" "}
                {tab === "action"
                  ? "Facts, preview & execution"
                  : tab === "resource"
                    ? "Read-only MCP resource"
                    : "Reviewed MCP prompt v1.0"}
              </span>
              {tab !== "action" ? (
                <>
                  {context.loading && <Loading label="Reading MCP context" />}
                  <ErrorNotice error={context.error} retry={context.reload} />
                  {context.data && (
                    <pre className="context-json">
                      {JSON.stringify(context.data, null, 2)}
                    </pre>
                  )}
                </>
              ) : (
                <>
                  {current.loading && !proposal && <Loading />}
                  {current.data && (
                    <div className="payment-facts">
                      <div className="payment-title">
                        <div>
                          <h2>{current.data.id}</h2>
                          <p>{current.data.beneficiary.name}</p>
                        </div>
                        <Status value={current.data.status} />
                      </div>
                      <strong className="payment-amount">
                        {money(
                          current.data.amount_minor,
                          current.data.currency,
                        )}
                        <span>
                          {current.data.currency} / {current.data.rail}
                        </span>
                      </strong>
                      <div className="beneficiary-line">
                        <ShieldCheck size={16} />
                        <span>Beneficiary</span>
                        <Status value={current.data.beneficiary.verification} />
                        <code>{current.data.beneficiary.account_token}</code>
                      </div>
                      <p className="exception-text">{current.data.exception}</p>
                    </div>
                  )}
                  {preview ? (
                    <>
                      <div className="typed-preview">
                        <div className="section-heading">
                          <span className="eyebrow">
                            {proposal
                              ? "Submitted exact effect"
                              : "Dry-run / no state change"}
                          </span>
                          {proposal && <Status value={proposal.status} />}
                        </div>
                        <div className="transition">
                          <Status value={preview.from_status} />
                          <ArrowRight size={19} />
                          <Status value={preview.to_status} />
                          <span>Expected v{preview.expected_version}</span>
                        </div>
                        <p>{preview.reason}</p>
                        <small>{preview.side_effect}</small>
                      </div>
                      {proposal ? (
                        <>
                          <p className="briefing">{proposal.summary}</p>
                          <dl className="decision-metadata">
                            <dt>Maker</dt>
                            <dd>{proposal.actor}</dd>
                            <dt>Checker</dt>
                            <dd>
                              {proposal.checker ??
                                "Independent decision pending"}
                            </dd>
                            <dt>Preview expiry</dt>
                            <dd>{timestamp(proposal.expires_at)}</dd>
                            {proposal.compensates_request_id && (
                              <>
                                <dt>Compensates</dt>
                                <dd>
                                  <Link
                                    to={`/workflow?request=${proposal.compensates_request_id}`}
                                  >
                                    {proposal.compensates_request_id}
                                  </Link>
                                </dd>
                              </>
                            )}
                          </dl>
                          {proposal.status === "pending" && (
                            <div className="decision-section">
                              {canDecide ? (
                                <>
                                  <button
                                    className="primary"
                                    disabled={busy || !fresh}
                                    onClick={() => {
                                      setAcknowledged(false);
                                      setConfirm(true);
                                    }}
                                  >
                                    <ShieldCheck size={16} />
                                    Review approval
                                  </button>
                                  <button
                                    className="secondary"
                                    disabled={busy}
                                    onClick={() => decide("reject")}
                                  >
                                    <X size={16} />
                                    Reject proposal
                                  </button>
                                  {!fresh && (
                                    <p className="muted">
                                      The preview is expired or differs from the
                                      current payment version. Reject it and
                                      request a fresh proposal.
                                    </p>
                                  )}
                                </>
                              ) : (
                                <div className="waiting-note">
                                  <LockKeyhole size={18} />
                                  <div>
                                    <strong>
                                      Awaiting an independent checker
                                    </strong>
                                    <p>
                                      The maker cannot approve. An authorized
                                      different actor must review this proposal.
                                    </p>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          {proposal.result && (
                            <div className="success-message" role="status">
                              <CheckCircle2 size={21} />
                              <div>
                                <strong>
                                  Sandbox eligibility updated:{" "}
                                  {humanize(proposal.result.to_status)}
                                </strong>
                                <p>
                                  {proposal.result.command_id} / applied v
                                  {proposal.result.applied_version}
                                </p>
                                <small>
                                  No funds transferred. Original amount and
                                  beneficiary are unchanged.
                                </small>
                              </div>
                            </div>
                          )}
                          {proposal.status === "rejected" && (
                            <div className="waiting-note">
                              <X size={18} />
                              <span>
                                Proposal rejected. Payment eligibility was not
                                changed by this decision.
                              </span>
                            </div>
                          )}
                          {proposal.status === "approved" &&
                            proposal.actor === actor &&
                            canPropose && (
                              <Link
                                className="secondary button-link compensate-link"
                                to={`/workflow?payment=${proposal.preview.payment_id}&action=${proposal.preview.action === "hold" ? "release" : "hold"}&compensates=${proposal.id}`}
                              >
                                <RotateCcw size={16} />
                                Create compensating proposal
                              </Link>
                            )}
                          <div className="trace-line">
                            <span>Proposal</span>
                            <code>{proposal.id}</code>
                            <span>Correlation</span>
                            <code>{proposal.trace_id}</code>
                          </div>
                        </>
                      ) : (
                        <div className="waiting-note">
                          <FileCheck2 size={18} />
                          <div>
                            <strong>
                              Preview validated. No proposal exists yet.
                            </strong>
                            <p>
                              A maker must submit it before an independent
                              checker can decide.
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="empty-preview">
                      <ShieldCheck size={34} strokeWidth={1.3} />
                      <h3>Validate before you commit.</h3>
                      <p>
                        Schema, version, transition and beneficiary policy are
                        checked before a proposal is recorded.
                      </p>
                    </div>
                  )}
                  {current.data && (
                    <div className="provenance">
                      <span>Source</span>
                      <code>{current.data.source}</code>
                      <span>Observed fixture</span>
                      <span>{timestamp(current.data.observed_at)}</span>
                      <span>Sandbox updated</span>
                      <span>{timestamp(current.data.updated_at)}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          <ErrorNotice
            error={error}
            retry={() =>
              requestId
                ? existing.reload()
                : preview
                  ? void submit()
                  : void dryRun()
            }
          />
          {proposal && <FeedbackForm key={proposal.id} proposal={proposal} />}
        </>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="approval-title"
        onCancel={() => setConfirm(false)}
        className="approval-dialog"
      >
        <form method="dialog" onSubmit={(event) => event.preventDefault()}>
          <div className="dialog-heading">
            <ShieldCheck size={25} />
            <button
              className="icon-button"
              title="Close approval"
              aria-label="Close approval"
              onClick={() => setConfirm(false)}
            >
              <X size={20} />
            </button>
          </div>
          <span className="eyebrow">Independent checker / {effectiveId}</span>
          <h2 id="approval-title">Approve this exact effect?</h2>
          {proposal && (
            <>
              <strong className="dialog-amount">
                {money(
                  proposal.preview.amount_minor,
                  proposal.preview.currency,
                )}
              </strong>
              <p>{proposal.payment_snapshot.beneficiary.name}</p>
              <div className="transition">
                <Status value={proposal.preview.from_status} />
                <ArrowRight size={18} />
                <Status value={proposal.preview.to_status} />
              </div>
              <p>{proposal.preview.reason}</p>
              <dl>
                <dt>Maker</dt>
                <dd>{proposal.actor}</dd>
                <dt>Checker</dt>
                <dd>{actor}</dd>
                <dt>Expected state</dt>
                <dd>Payment version {proposal.preview.expected_version}</dd>
              </dl>
            </>
          )}
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            I independently reviewed the exact proposal. This changes sandbox
            eligibility only, not funds.
          </label>
          <div className="dialog-actions">
            <button className="secondary" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={!acknowledged || busy}
              onClick={() => decide("approve")}
            >
              <Check size={16} />
              {busy ? "Applying decision" : "Approve sandbox action"}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

export function WorkbenchRoute() {
  const location = useLocation();
  return <Workbench key={location.search} />;
}
