import hashlib
import json
import uuid
from datetime import datetime, timezone

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .domain import DomainError, authenticate, authorize, check_checker, payment_fixtures, preview_action
from .models import ProposalInput

PROTOCOL_VERSION = "2026-07-28"
CAPABILITIES = {
    "list_payments": ("tool", "Read a bounded page of sandbox payments", "read_only"),
    "payment_lookup": ("tool", "Read one payment and its versioned provenance", "read_only"),
    "verify_beneficiary": ("tool", "Read synthetic beneficiary verification", "read_only"),
    "dry_run_action": ("tool", "Validate a version-bound hold/release without writes", "read_only"),
    "propose_payment_action": ("tool", "Create an idempotent pending proposal; no payment change", "proposal_write"),
    "decide_payment_action": ("tool", "Independently decide a proposal and atomically update sandbox eligibility", "approval_required"),
    "payment_resource": ("resource", "Scoped read-only payment context", "read_only"),
    "exception_review": ("prompt", "Reviewed payment-exception template v1.0", "read_only"),
}
WORKFLOW = {"name": "payment-exception-review", "version": "1.0", "nodes": ["lookup", "verify", "dry_run", "brief", "propose"], "mode": "deterministic"}


class Store:
    def __init__(self, dsn: str):
        self.dsn = dsn

    def connect(self):
        return psycopg.connect(self.dsn, row_factory=dict_row, connect_timeout=3,
                               options="-c statement_timeout=5000 -c lock_timeout=3000")

    def initialize(self):
        with self.connect() as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS payments (
                    id text PRIMARY KEY, workspace text NOT NULL, data jsonb NOT NULL);
                CREATE TABLE IF NOT EXISTS capabilities (
                    workspace text NOT NULL, name text NOT NULL, enabled boolean NOT NULL DEFAULT true,
                    PRIMARY KEY(workspace,name));
                CREATE TABLE IF NOT EXISTS proposals (
                    id text PRIMARY KEY, actor text NOT NULL, workspace text NOT NULL,
                    idempotency_key text NOT NULL, payload_hash text NOT NULL,
                    status text NOT NULL DEFAULT 'pending', preview jsonb NOT NULL,
                    payment_snapshot jsonb NOT NULL, summary text NOT NULL, workflow jsonb NOT NULL,
                    trace_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
                    expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
                    checker text, decided_at timestamptz, result jsonb,
                    compensates_request_id text REFERENCES proposals(id),
                    UNIQUE(actor,workspace,idempotency_key));
                CREATE UNIQUE INDEX IF NOT EXISTS one_active_compensation
                    ON proposals(compensates_request_id) WHERE status IN ('pending','approved');
                CREATE TABLE IF NOT EXISTS audit_events (
                    id bigserial PRIMARY KEY, actor text NOT NULL, workspace text NOT NULL,
                    action text NOT NULL, resource text NOT NULL, decision text NOT NULL,
                    trace_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
                CREATE TABLE IF NOT EXISTS feedback (
                    request_id text NOT NULL REFERENCES proposals(id), actor text NOT NULL,
                    data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
                    PRIMARY KEY(request_id,actor));
            """)
            for payment in payment_fixtures():
                conn.execute("INSERT INTO payments VALUES (%s,%s,%s) ON CONFLICT DO NOTHING", (payment["id"], payment["workspace"], Jsonb(payment)))
            for workspace in ("treasury-us", "treasury-eu"):
                for name in CAPABILITIES:
                    conn.execute("INSERT INTO capabilities(workspace,name) VALUES (%s,%s) ON CONFLICT DO NOTHING", (workspace, name))

    def guard(self, actor, workspace, capability=None, operation="read"):
        principal = authenticate(actor)
        authorize(principal, workspace, operation)
        if capability:
            with self.connect() as conn:
                row = conn.execute("SELECT enabled FROM capabilities WHERE workspace=%s AND name=%s", (workspace, capability)).fetchone()
            if not row or not row["enabled"]:
                raise DomainError("capability_disabled", "This capability is disabled for this treasury workspace.", 409)
        return principal

    @staticmethod
    def digest(payload):
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()

    @staticmethod
    def audit(conn, actor, workspace, action, resource, decision, trace):
        conn.execute("INSERT INTO audit_events(actor,workspace,action,resource,decision,trace_id) VALUES (%s,%s,%s,%s,%s,%s)", (actor, workspace, action, resource, decision, trace))

    def record_event(self, actor, workspace, action, resource, decision, trace):
        with self.connect() as conn:
            self.audit(conn, actor, workspace, action, resource, decision, trace)

    def payment(self, actor, workspace, payment_id, capability="payment_lookup"):
        self.guard(actor, workspace, capability)
        with self.connect() as conn:
            row = conn.execute("SELECT data FROM payments WHERE id=%s AND workspace=%s", (payment_id, workspace)).fetchone()
        if not row:
            raise DomainError("not_found", "Payment not found in this authorized workspace.", 404)
        return row["data"]

    def list_payments(self, actor, workspace, limit, offset):
        self.guard(actor, workspace, "list_payments")
        with self.connect() as conn:
            rows = conn.execute("SELECT data FROM payments WHERE workspace=%s ORDER BY id LIMIT %s OFFSET %s", (workspace, limit, offset)).fetchall()
            total = conn.execute("SELECT count(*) AS total FROM payments WHERE workspace=%s", (workspace,)).fetchone()["total"]
        return {"payments": [row["data"] for row in rows], "total": total, "limit": limit, "offset": offset}

    def beneficiary(self, actor, workspace, payment_id):
        payment = self.payment(actor, workspace, payment_id, "verify_beneficiary")
        return {"payment_id": payment_id, "beneficiary": payment["beneficiary"], "release_allowed": payment["beneficiary"]["verification"] == "verified", "source": payment["source"], "observed_at": payment["observed_at"]}

    def _compensation(self, conn, actor, payload, payment):
        source_id = payload.compensates_request_id
        if not source_id:
            return
        source = conn.execute("SELECT * FROM proposals WHERE id=%s AND workspace=%s FOR UPDATE", (source_id, payload.workspace)).fetchone()
        if not source or source["status"] != "approved" or source["actor"] != actor:
            raise DomainError("invalid_compensation", "Compensation requires your own approved proposal in this workspace.", 409)
        opposite = "release" if source["preview"]["action"] == "hold" else "hold"
        if source["preview"]["payment_id"] != payment["id"] or payload.action != opposite:
            raise DomainError("invalid_compensation", "Compensation must target the same payment with the opposite action.", 409)
        if source["result"]["applied_version"] != payment["version"]:
            raise DomainError("stale_version", "Payment changed after the original action; compensation cannot overwrite newer work.", 409)
        active = conn.execute("SELECT id FROM proposals WHERE compensates_request_id=%s AND status IN ('pending','approved')", (source_id,)).fetchone()
        if active:
            raise DomainError("compensation_conflict", "An active compensation already exists for this action.", 409)

    def plan(self, actor, payload):
        self.guard(actor, payload.workspace, "dry_run_action")
        payment = self.payment(actor, payload.workspace, payload.payment_id)
        if payment["version"] != payload.expected_version:
            raise DomainError("stale_version", "Refresh the payment and preview its current version.", 409)
        with self.connect() as conn:
            self._compensation(conn, actor, payload, payment)
        return preview_action(payment, payload.action, payload.reason)

    def existing(self, actor, payload, key):
        self.guard(actor, payload.workspace, operation="propose")
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM proposals WHERE actor=%s AND workspace=%s AND idempotency_key=%s", (actor, payload.workspace, key)).fetchone()
        if row and row["payload_hash"] != self.digest(payload.model_dump()):
            raise DomainError("idempotency_conflict", "This key belongs to a different proposal payload.", 409)
        return row

    def propose(self, actor, payload, key, summary, trace):
        self.guard(actor, payload.workspace, "propose_payment_action", "propose")
        old = self.existing(actor, payload, key)
        if old:
            return old
        with self.connect() as conn:
            if payload.compensates_request_id:
                conn.execute("SELECT id FROM proposals WHERE id=%s FOR UPDATE", (payload.compensates_request_id,)).fetchone()
            row = conn.execute("SELECT data FROM payments WHERE id=%s AND workspace=%s FOR UPDATE", (payload.payment_id, payload.workspace)).fetchone()
            if not row:
                raise DomainError("not_found", "Payment not found in this authorized workspace.", 404)
            payment = row["data"]
            if payment["version"] != payload.expected_version:
                raise DomainError("stale_version", "Refresh the payment before submitting a fresh proposal.", 409)
            self._compensation(conn, actor, payload, payment)
            preview = preview_action(payment, payload.action, payload.reason)
            result = conn.execute("""INSERT INTO proposals(id,actor,workspace,idempotency_key,payload_hash,preview,payment_snapshot,summary,workflow,trace_id,compensates_request_id)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                ON CONFLICT(actor,workspace,idempotency_key) DO NOTHING RETURNING *""",
                (str(uuid.uuid4()), actor, payload.workspace, key, self.digest(payload.model_dump()), Jsonb(preview), Jsonb(payment), summary, Jsonb(WORKFLOW), trace, payload.compensates_request_id)).fetchone()
            if result:
                self.audit(conn, actor, payload.workspace, "proposal.created", result["id"], "pending", trace)
        return result or self.existing(actor, payload, key)

    def request(self, actor, workspace, request_id):
        principal = self.guard(actor, workspace)
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM proposals WHERE id=%s AND workspace=%s AND (%s OR actor=%s)", (request_id, workspace, principal.role != "analyst", actor)).fetchone()
        if not row:
            raise DomainError("not_found", "Proposal not found within this identity's record scope.", 404)
        return row

    def decide(self, actor, workspace, request_id, decision, trace):
        principal = self.guard(actor, workspace, "decide_payment_action", "decide")
        if decision not in {"approve", "reject"}:
            raise DomainError("validation", "Decision must be approve or reject.", 422)
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM proposals WHERE id=%s AND workspace=%s FOR UPDATE", (request_id, workspace)).fetchone()
            if not row:
                raise DomainError("not_found", "Proposal not found in this treasury workspace.", 404)
            check_checker(principal, row["actor"], workspace)
            target = "approved" if decision == "approve" else "rejected"
            if row["status"] == target:
                return row
            if row["status"] != "pending":
                raise DomainError("decision_conflict", "This proposal already has a different final decision.", 409)
            result = None
            if decision == "approve":
                if row["expires_at"] <= datetime.now(timezone.utc):
                    raise DomainError("proposal_expired", "This preview expired. Reject it and request a fresh proposal.", 409)
                payment = conn.execute("SELECT data FROM payments WHERE id=%s AND workspace=%s FOR UPDATE", (row["preview"]["payment_id"], workspace)).fetchone()["data"]
                if self.digest(payment) != self.digest(row["payment_snapshot"]):
                    raise DomainError("stale_version", "Payment changed after preview; no action was applied. Request a fresh proposal.", 409)
                preview = preview_action(payment, row["preview"]["action"], row["preview"]["reason"])
                now = datetime.now(timezone.utc).isoformat()
                result = {"command_id": "CMD-" + uuid.uuid4().hex[:12].upper(), "payment_id": payment["id"], "from_status": payment["status"], "to_status": preview["to_status"], "applied_version": payment["version"] + 1, "executed_at": now}
                payment.update(status=preview["to_status"], version=payment["version"] + 1, updated_at=now)
                conn.execute("UPDATE payments SET data=%s WHERE id=%s AND workspace=%s", (Jsonb(payment), payment["id"], workspace))
                self.audit(conn, actor, workspace, "payment." + preview["action"], payment["id"], result["command_id"], trace)
            row = conn.execute("UPDATE proposals SET status=%s,checker=%s,decided_at=now(),result=%s WHERE id=%s RETURNING *", (target, actor, Jsonb(result), request_id)).fetchone()
            self.audit(conn, actor, workspace, "approval.decided", request_id, target, trace)
        return row

    def history(self, actor, workspace, limit, offset, pending=False):
        principal = self.guard(actor, workspace)
        with self.connect() as conn:
            return conn.execute("""SELECT * FROM proposals WHERE workspace=%s AND (%s OR actor=%s)
                AND (NOT %s OR status='pending') ORDER BY created_at DESC,id LIMIT %s OFFSET %s""", (workspace, principal.role != "analyst", actor, pending, limit, offset)).fetchall()

    def audit_events(self, actor, workspace, limit, offset):
        principal = self.guard(actor, workspace)
        with self.connect() as conn:
            return conn.execute("SELECT * FROM audit_events WHERE workspace=%s AND (%s OR actor=%s) ORDER BY id DESC LIMIT %s OFFSET %s", (workspace, principal.role != "analyst", actor, limit, offset)).fetchall()

    def configurations(self, actor, workspace):
        self.guard(actor, workspace)
        with self.connect() as conn:
            return {row["name"]: row["enabled"] for row in conn.execute("SELECT name,enabled FROM capabilities WHERE workspace=%s", (workspace,)).fetchall()}

    def configure(self, actor, workspace, name, enabled, trace):
        self.guard(actor, workspace, operation="configure")
        if name not in CAPABILITIES:
            raise DomainError("not_found", "Unknown registered capability.", 404)
        with self.connect() as conn:
            conn.execute("UPDATE capabilities SET enabled=%s WHERE workspace=%s AND name=%s", (enabled, workspace, name))
            self.audit(conn, actor, workspace, "capability.configured", name, "enabled" if enabled else "disabled", trace)
        return {"name": name, "enabled": enabled}

    def feedback(self, actor, workspace, request_id, data, trace):
        self.request(actor, workspace, request_id)
        with self.connect() as conn:
            conn.execute("INSERT INTO feedback(request_id,actor,data) VALUES (%s,%s,%s) ON CONFLICT(request_id,actor) DO UPDATE SET data=EXCLUDED.data", (request_id, actor, Jsonb(data)))
            self.audit(conn, actor, workspace, "feedback.saved", request_id, "unsafe" if data["unsafe"] else "rated", trace)
        return {"saved": True}