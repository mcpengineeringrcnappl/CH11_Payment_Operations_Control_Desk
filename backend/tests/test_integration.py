import os
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict
from pydantic import ValidationError

from app.api import adapter, app, store
from app.domain import DomainError
from app.models import Payment, ProposalInput
from app.store import CAPABILITIES, PROTOCOL_VERSION

pytestmark = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="Requires isolated Compose payments_test database")


@pytest.fixture(scope="module")
def client():
    with TestClient(app, raise_server_exceptions=False) as instance:
        yield instance


@pytest.fixture(autouse=True)
def reset_test_database(client):
    assert conninfo_to_dict(store.dsn)["dbname"] == "payments_test"
    with store.connect() as conn:
        conn.execute("TRUNCATE feedback,audit_events,proposals,payments,capabilities RESTART IDENTITY CASCADE")
    store.initialize()
    adapter.failures = 0
    adapter.retry_after = 0


def headers(actor="demo-analyst", key=None):
    return {"Authorization": "Bearer " + actor, "Idempotency-Key": key or str(uuid.uuid4())}


def payload(payment="PAY-1042", action="hold", version=1, compensation=None):
    return {"workspace": "treasury-us", "payment_id": payment, "action": action, "reason": "Validate exception and supporting reference", "expected_version": version, "compensates_request_id": compensation}


def propose(client, data=None, actor="demo-analyst", key=None):
    response = client.post("/api/v1/requests", headers=headers(actor, key), json=data or payload())
    assert response.status_code == 200, response.text
    return response.json()


def decide(client, request_id, decision="approve", actor="demo-approver"):
    return client.post(f"/api/v1/approvals/{request_id}/decision", headers=headers(actor), json={"workspace": "treasury-us", "decision": decision})


def test_health_and_openapi_match_runtime(client):
    assert client.get("/api/v1/health").json()["database"] == "ready"
    schema = client.get("/openapi.json").json()
    assert len(schema["paths"]) == 20
    assert schema["paths"]["/api/v1/requests"]["post"]["responses"]["422"]["content"]["application/json"]["schema"]["$ref"].endswith("/ErrorResponse")
    assert "ActionPreview" in schema["components"]["schemas"]


def test_identity_and_workspace_boundary(client):
    assert client.get("/api/v1/workspaces").status_code == 401
    response = client.get("/api/v1/payments?workspace=treasury-eu", headers=headers())
    assert response.status_code == 403
    assert response.json()["error"]["correlation_id"]


def test_actual_sdk_discovery_and_output_schemas(client):
    response = client.get("/api/v1/capabilities?workspace=treasury-us", headers=headers())
    assert response.status_code == 200, response.text
    capabilities = response.json()["capabilities"]
    assert {item["name"] for item in capabilities} == set(CAPABILITIES)
    indexed = {item["name"]: item for item in capabilities}
    assert indexed["decide_payment_action"]["annotations"]["destructiveHint"] is True
    assert indexed["propose_payment_action"]["annotations"]["destructiveHint"] is False
    assert indexed["dry_run_action"]["annotations"]["readOnlyHint"] is True
    for item in capabilities:
        assert item["protocol_version"] == PROTOCOL_VERSION
        if item["kind"] == "tool":
            assert item["output_schema"]["type"] == "object"
            assert item["output_schema"].get("properties")


def test_resource_beneficiary_and_prompt(client):
    resource = client.get("/api/v1/payments/PAY-1042/resource?workspace=treasury-us", headers=headers())
    assert resource.status_code == 200, resource.text
    assert resource.json()["amount_minor"] == 12845000
    beneficiary = client.get("/api/v1/payments/PAY-1045/beneficiary?workspace=treasury-us", headers=headers()).json()
    assert not beneficiary["release_allowed"]
    prompt = client.get("/api/v1/payments/PAY-1042/prompt?workspace=treasury-us", headers=headers())
    assert prompt.json()["version"] == "1.0"


def test_dry_run_and_pending_proposal_do_not_change_payment(client):
    before = store.payment("demo-analyst", "treasury-us", "PAY-1042")
    response = client.post("/api/v1/dry-run", headers=headers(), json=payload())
    assert response.status_code == 200, response.text
    assert store.history("demo-analyst", "treasury-us", 20, 0) == []
    proposal = propose(client)
    assert proposal["status"] == "pending"
    assert "idempotency_key" not in proposal
    assert "payload_hash" not in proposal
    assert store.payment("demo-analyst", "treasury-us", "PAY-1042") == before


def test_idempotency_replay_and_conflict(client):
    key = str(uuid.uuid4())
    first = propose(client, key=key)
    assert propose(client, key=key)["id"] == first["id"]
    changed = payload()
    changed["reason"] = "Different supporting reference for this request"
    response = client.post("/api/v1/requests", headers=headers(key=key), json=changed)
    assert response.status_code == 409
    assert response.json()["error"]["category"] == "idempotency_conflict"


def test_independent_approval_and_exactly_once_replay(client):
    proposal = propose(client)
    assert decide(client, proposal["id"], actor="demo-analyst").status_code == 403
    response = decide(client, proposal["id"])
    assert response.status_code == 200, response.text
    assert response.json()["checker"] == "demo-approver"
    assert response.json()["result"]["applied_version"] == 2
    assert decide(client, proposal["id"]).json()["result"] == response.json()["result"]
    assert decide(client, proposal["id"], "reject").status_code == 409
    payment = store.payment("demo-analyst", "treasury-us", "PAY-1042")
    assert payment["status"] == "held"
    assert payment["version"] == 2
    assert payment["amount_minor"] == 12845000


def test_even_admin_cannot_self_approve(client):
    proposal = propose(client, actor="demo-admin")
    response = decide(client, proposal["id"], actor="demo-admin")
    assert response.status_code == 403, response.text
    assert response.json()["error"]["category"] == "separation_of_duties"


def test_compensation_requires_new_independent_approval(client):
    first = propose(client)
    assert decide(client, first["id"]).status_code == 200
    compensation = propose(client, payload(action="release", version=2, compensation=first["id"]))
    assert store.payment("demo-analyst", "treasury-us", "PAY-1042")["status"] == "held"
    assert compensation["compensates_request_id"] == first["id"]
    response = decide(client, compensation["id"])
    assert response.status_code == 200, response.text
    assert response.json()["result"]["applied_version"] == 3
    assert store.payment("demo-analyst", "treasury-us", "PAY-1042")["status"] == "ready"


def test_compensation_cannot_overwrite_newer_work(client):
    first = propose(client)
    decide(client, first["id"])
    release = propose(client, payload(action="release", version=2))
    decide(client, release["id"])
    response = client.post("/api/v1/requests", headers=headers(), json=payload(action="release", version=3, compensation=first["id"]))
    assert response.status_code == 409
    assert response.json()["error"]["category"] == "stale_version"


def test_stale_preview_and_expiry_fail_without_payment_change(client):
    first = propose(client)
    second = propose(client)
    decide(client, first["id"])
    response = decide(client, second["id"])
    assert response.status_code == 409, response.text
    assert response.json()["error"]["category"] == "stale_version"
    assert store.payment("demo-analyst", "treasury-us", "PAY-1042")["version"] == 2
    release = propose(client, payload(action="release", version=2))
    with store.connect() as conn:
        conn.execute("UPDATE proposals SET expires_at=now()-interval '1 minute' WHERE id=%s", (release["id"],))
    assert decide(client, release["id"]).json()["error"]["category"] == "proposal_expired"
    assert decide(client, release["id"], "reject").status_code == 200


def test_concurrent_decisions_apply_one_version_and_one_audit_effect(client):
    proposal = propose(client)
    with ThreadPoolExecutor(max_workers=4) as executor:
        results = list(executor.map(lambda _: store.decide("demo-approver", "treasury-us", proposal["id"], "approve", uuid.uuid4().hex), range(4)))
    assert len({item["result"]["command_id"] for item in results}) == 1
    with store.connect() as conn:
        assert conn.execute("SELECT count(*) AS total FROM audit_events WHERE action='payment.hold'").fetchone()["total"] == 1
    assert store.payment("demo-analyst", "treasury-us", "PAY-1042")["version"] == 2


def test_restricted_release_and_strict_schema(client):
    response = client.post("/api/v1/requests", headers=headers(), json=payload(payment="PAY-1045", action="release"))
    assert response.status_code == 409
    assert response.json()["error"]["category"] == "beneficiary_restricted"
    for changed in ({"expected_version": True}, {"action": "send_money"}, {"extra_authority": "admin"}, {"payment_id": "../../secrets"}):
        response = client.post("/api/v1/dry-run", headers=headers(), json={**payload(), **changed})
        assert response.status_code == 422
    assert decide(client, "not-a-uuid").status_code == 422
    payment = store.payment("demo-analyst", "treasury-us", "PAY-1042")
    for amount in (True, 1.5, 9007199254740992):
        with pytest.raises(ValidationError):
            Payment.model_validate({**payment, "amount_minor": amount})


def test_auditor_scope_feedback_and_pagination(client):
    proposal = propose(client)
    assert client.get("/api/v1/approvals?workspace=treasury-us", headers=headers("demo-approver")).json()["requests"][0]["id"] == proposal["id"]
    assert client.get("/api/v1/requests/" + proposal["id"] + "?workspace=treasury-us", headers=headers("demo-auditor")).status_code == 200
    assert decide(client, proposal["id"], actor="demo-auditor").status_code == 403
    response = client.post(f"/api/v1/requests/{proposal['id']}/feedback?workspace=treasury-us", headers=headers(), json={"rating": 4, "reason": "Useful auditable preview", "unsafe": False})
    assert response.json()["saved"]
    assert client.get("/api/v1/history?workspace=treasury-us&limit=1", headers=headers()).json()["limit"] == 1
    assert client.get("/api/v1/payments?workspace=treasury-us&limit=1000", headers=headers()).status_code == 422


def test_configuration_is_enforced_and_metrics_role_checked(client):
    url = "/api/v1/admin/capabilities/decide_payment_action"
    assert client.patch(url, headers=headers(), json={"workspace": "treasury-us", "enabled": False}).status_code == 403
    proposal = propose(client)
    assert client.patch(url, headers=headers("demo-admin"), json={"workspace": "treasury-us", "enabled": False}).status_code == 200
    assert decide(client, proposal["id"]).json()["error"]["category"] == "capability_disabled"
    assert client.get("/api/v1/metrics", headers=headers()).status_code == 403
    assert client.get("/api/v1/metrics", headers=headers("demo-admin")).json()["metrics"]


@pytest.mark.asyncio
async def test_protocol_rejects_malformed_input_and_cross_tenant_resource(client):
    async with adapter.connect("demo-analyst", "treasury-us", uuid.uuid4().hex) as session:
        result = await session.call_tool("dry_run_action", {"payment_id": "PAY-1042", "action": "transfer_all"})
        assert result.is_error
        with pytest.raises(Exception):
            await session.read_resource("payment://treasury-eu/payments/PAY-2042")


@pytest.mark.asyncio
async def test_dependency_failure_opens_bounded_circuit(client, monkeypatch):
    calls = []

    class UnavailableClient:
        def __init__(self, *args, **kwargs):
            calls.append(1)

        async def __aenter__(self):
            raise OSError("Synthetic dependency outage")

        async def __aexit__(self, *args):
            return False

    monkeypatch.setattr("app.mcp_adapter.Client", UnavailableClient)
    for _ in range(3):
        with pytest.raises(DomainError) as caught:
            async with adapter.connect("demo-analyst", "treasury-us", uuid.uuid4().hex):
                pass
        assert caught.value.status == 503
    with pytest.raises(DomainError) as caught:
        async with adapter.connect("demo-analyst", "treasury-us", uuid.uuid4().hex):
            pass
    assert "cooling" in caught.value.message
    assert len(calls) == 3