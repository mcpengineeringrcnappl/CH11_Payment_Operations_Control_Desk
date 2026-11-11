import os
import uuid
from contextlib import asynccontextmanager
from typing import Annotated

import psycopg
from fastapi import Depends, FastAPI, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .domain import DomainError, Principal, authenticate, authorize
from .mcp_adapter import MCPAdapter
from .models import (ActionPreview, BeneficiaryCheck, ConfigurationInput, DecisionInput,
                     ErrorResponse, FeedbackInput, HistoryPage, Payment, PaymentId,
                     PaymentPage, ProposalInput, ProposalRecord, RequestId, Workspace)
from .payment_agent import PaymentAgent
from .store import CAPABILITIES, PROTOCOL_VERSION, Store
from .telemetry import Telemetry

store = Store(os.environ.get("DATABASE_URL", "postgresql://payments@localhost/payments"))
telemetry = Telemetry()
adapter = MCPAdapter(store, telemetry.tracer)
agent = PaymentAgent(adapter)


@asynccontextmanager
async def lifespan(app):
    store.initialize()
    yield
    telemetry.close()


app = FastAPI(title="Payment Operations Control Desk API", version="1.0.0", lifespan=lifespan,
              description="Synthetic payment eligibility only. No money movement. Demo bearer identities are nonproduction fixtures. Typed MCP tools, dry-run, independent approval, idempotency and compensating proposals.",
              responses={code: {"model": ErrorResponse, "description": text} for code, text in {
                  400: "Invalid operation", 401: "Demo identity required", 403: "Policy or maker-checker denial",
                  404: "Permitted record not found", 409: "Version, policy, expiry or idempotency conflict",
                  422: "Contract validation failed", 500: "Safe internal error", 502: "MCP contract failure",
                  503: "Retryable dependency failure"}.items()})
app.middleware("http")(telemetry.observe)
security = HTTPBearer(auto_error=False)
WorkspaceQuery = Annotated[Workspace, Query()]
Limit = Annotated[int, Query(ge=1, le=50)]
Offset = Annotated[int, Query(ge=0, le=10000)]


def identity(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(security)]) -> Principal:
    return authenticate(credentials.credentials if credentials else "")


Identity = Annotated[Principal, Depends(identity)]


def trace(request):
    return request.state.trace_id


def error_response(request, category, message, status, retryable=False):
    correlation = getattr(request.state, "trace_id", uuid.uuid4().hex)
    return JSONResponse(status_code=status, content={"error": {"category": category, "message": message,
        "retryable": retryable, "correlation_id": correlation}},
        headers={"X-Correlation-ID": correlation, "Cache-Control": "no-store"})


@app.exception_handler(DomainError)
async def domain_error(request: Request, error: DomainError):
    return error_response(request, error.category, error.message, error.status, error.status == 503)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    return error_response(request, "validation", "Request fields do not match the documented contract.", 422)


@app.exception_handler(psycopg.Error)
async def database_error(request: Request, error: psycopg.Error):
    return error_response(request, "dependency_unavailable", "Database operation failed. Retry safely using the original command identity.", 503, True)


@app.exception_handler(Exception)
async def internal_error(request: Request, error: Exception):
    telemetry.logger.error("payment.request.failed type=%s correlation=%s", type(error).__name__, getattr(request.state, "trace_id", "unknown"))
    return error_response(request, "internal", "The operation could not complete. Consult the correlation ID.", 500)


@app.get("/health/live", tags=["Operations"], summary="Process liveness")
def live() -> dict:
    return {"status": "alive"}


@app.get("/api/v1/health", tags=["Operations"], summary="PostgreSQL readiness and configured MCP baseline")
def health() -> dict:
    with store.connect() as conn:
        conn.execute("SELECT 1")
    return {"status": "ready", "database": "ready", "mcp": "on-demand stdio sessions", "protocol_version": PROTOCOL_VERSION, "synthetic": True}


@app.get("/api/v1/workspaces", tags=["Identity"], summary="Authorized treasury workspaces and role")
def workspaces(principal: Identity) -> dict:
    return {"actor": principal.actor, "role": principal.role, "workspaces": [{"id": item, "name": "US Treasury" if item == "treasury-us" else "EU Treasury"} for item in principal.workspaces]}


@app.get("/api/v1/payments", tags=["Payments"], response_model=PaymentPage, summary="Read a bounded payment page through MCP")
async def payments(workspace: WorkspaceQuery, principal: Identity, request: Request, limit: Limit = 20, offset: Offset = 0):
    async with adapter.connect(principal.actor, workspace, trace(request)) as client:
        return await adapter.invoke(client, principal.actor, workspace, "list_payments", {"limit": limit, "offset": offset}, trace(request))


@app.get("/api/v1/payments/{payment_id}", tags=["Payments"], response_model=Payment, summary="Read typed payment and version through MCP")
async def payment(payment_id: PaymentId, workspace: WorkspaceQuery, principal: Identity, request: Request):
    async with adapter.connect(principal.actor, workspace, trace(request)) as client:
        return await adapter.invoke(client, principal.actor, workspace, "payment_lookup", {"payment_id": payment_id}, trace(request))


@app.get("/api/v1/payments/{payment_id}/resource", tags=["MCP"], response_model=Payment, summary="Read the scoped payment MCP resource")
async def resource(payment_id: PaymentId, workspace: WorkspaceQuery, principal: Identity, request: Request):
    return await adapter.resource(principal.actor, workspace, payment_id, trace(request))


@app.get("/api/v1/payments/{payment_id}/beneficiary", tags=["Payments"], response_model=BeneficiaryCheck, summary="Read synthetic beneficiary verification through MCP")
async def beneficiary(payment_id: PaymentId, workspace: WorkspaceQuery, principal: Identity, request: Request):
    async with adapter.connect(principal.actor, workspace, trace(request)) as client:
        return await adapter.invoke(client, principal.actor, workspace, "verify_beneficiary", {"payment_id": payment_id}, trace(request))


@app.get("/api/v1/payments/{payment_id}/prompt", tags=["MCP"], summary="Get the reviewed exception workflow prompt v1.0")
async def prompt(payment_id: PaymentId, workspace: WorkspaceQuery, principal: Identity, request: Request) -> dict:
    return await adapter.prompt(principal.actor, workspace, payment_id, trace(request))


@app.get("/api/v1/capabilities", tags=["MCP"], summary="Live approved capability discovery with input/output schemas and effects")
async def capabilities(workspace: WorkspaceQuery, principal: Identity, request: Request) -> dict:
    return {"server": "Payment Operations Control Desk", "sdk": "mcp-python 2.3.0", "transport": "stdio", "protocol_version": PROTOCOL_VERSION, "capabilities": await adapter.catalogue(principal.actor, workspace, trace(request))}


@app.post("/api/v1/dry-run", tags=["Workflow"], response_model=ActionPreview, summary="Validate exact proposed action without creating a proposal or changing eligibility")
async def dry_run(payload: ProposalInput, principal: Identity, request: Request):
    async with adapter.connect(principal.actor, payload.workspace, trace(request)) as client:
        return await adapter.invoke(client, principal.actor, payload.workspace, "dry_run_action", payload.model_dump(exclude={"workspace"}), trace(request))


@app.post("/api/v1/requests", tags=["Workflow"], response_model=ProposalRecord, summary="Run the fixed review graph and create an idempotent pending proposal")
async def propose(payload: ProposalInput, principal: Identity, request: Request,
                  idempotency_key: Annotated[str, Header(min_length=8, max_length=128)]):
    authorize(principal, payload.workspace, "propose")
    existing = store.existing(principal.actor, payload, idempotency_key)
    return existing or await agent.run(principal.actor, payload, idempotency_key, trace(request))


@app.get("/api/v1/requests/{request_id}", tags=["Workflow"], response_model=ProposalRecord, summary="Read a proposal in permitted actor/workspace scope")
def proposal(request_id: RequestId, workspace: WorkspaceQuery, principal: Identity):
    return store.request(principal.actor, workspace, request_id)


@app.post("/api/v1/approvals/{approval_id}/decision", tags=["Approval"], response_model=ProposalRecord, summary="Independent checker decision; approval changes only sandbox eligibility")
async def decide(approval_id: RequestId, payload: DecisionInput, principal: Identity, request: Request):
    store.guard(principal.actor, payload.workspace, "decide_payment_action", "decide")
    async with adapter.connect(principal.actor, payload.workspace, trace(request)) as client:
        return await adapter.invoke(client, principal.actor, payload.workspace, "decide_payment_action", {"request_id": approval_id, "decision": payload.decision}, trace(request))


@app.get("/api/v1/history", tags=["Evidence"], response_model=HistoryPage, summary="Bounded proposal history; analysts see own, oversight roles see workspace")
def history(workspace: WorkspaceQuery, principal: Identity, limit: Limit = 20, offset: Offset = 0):
    return {"requests": store.history(principal.actor, workspace, limit, offset), "limit": limit, "offset": offset}


@app.get("/api/v1/approvals", tags=["Approval"], response_model=HistoryPage, summary="Pending proposals in permitted scope")
def approvals(workspace: WorkspaceQuery, principal: Identity, limit: Limit = 20, offset: Offset = 0):
    return {"requests": store.history(principal.actor, workspace, limit, offset, pending=True), "limit": limit, "offset": offset}


@app.get("/api/v1/audit", tags=["Evidence"], summary="Bounded audit evidence with actor, resource, decision and trace")
def audit(workspace: WorkspaceQuery, principal: Identity, limit: Limit = 20, offset: Offset = 0) -> dict:
    return {"events": jsonable_encoder(store.audit_events(principal.actor, workspace, limit, offset)), "limit": limit, "offset": offset}


@app.post("/api/v1/requests/{request_id}/feedback", tags=["Feedback"], summary="Rate or flag a permitted workflow result")
def feedback(request_id: RequestId, payload: FeedbackInput, workspace: WorkspaceQuery, principal: Identity, request: Request) -> dict:
    return store.feedback(principal.actor, workspace, request_id, payload.model_dump(), trace(request))


@app.get("/api/v1/admin/capabilities", tags=["Administration"], summary="Inspect fixed registry and availability; administrator only")
def configuration(workspace: WorkspaceQuery, principal: Identity) -> dict:
    store.guard(principal.actor, workspace, operation="configure")
    config = store.configurations(principal.actor, workspace)
    return {"capabilities": [{"name": name, "kind": meta[0], "description": meta[1], "effect": meta[2], "enabled": config[name]} for name, meta in CAPABILITIES.items()]}


@app.patch("/api/v1/admin/capabilities/{name}", tags=["Administration"], summary="Change registered capability availability; administrator only")
def configure(name: str, payload: ConfigurationInput, principal: Identity, request: Request) -> dict:
    return store.configure(principal.actor, payload.workspace, name, payload.enabled, trace(request))


@app.get("/api/v1/metrics", tags=["Operations"], summary="Local OpenTelemetry counters and latency; administrator only")
def metrics(principal: Identity) -> dict:
    if principal.role != "administrator":
        raise DomainError("forbidden", "Only administrators can inspect local service metrics.", 403)
    return telemetry.metrics()