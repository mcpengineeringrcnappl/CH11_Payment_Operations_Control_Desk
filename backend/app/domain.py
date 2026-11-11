from dataclasses import dataclass
from datetime import datetime, timezone


@dataclass(frozen=True)
class Principal:
    actor: str
    role: str
    workspaces: tuple[str, ...]


IDENTITIES = {
    "demo-analyst": Principal("demo-analyst", "analyst", ("treasury-us",)),
    "demo-eu-analyst": Principal("demo-eu-analyst", "analyst", ("treasury-eu",)),
    "demo-approver": Principal("demo-approver", "approver", ("treasury-us", "treasury-eu")),
    "demo-auditor": Principal("demo-auditor", "auditor", ("treasury-us",)),
    "demo-admin": Principal("demo-admin", "administrator", ("treasury-us", "treasury-eu")),
}


class DomainError(Exception):
    def __init__(self, category: str, message: str, status: int = 400):
        super().__init__(message)
        self.category = category
        self.message = message
        self.status = status


def authenticate(token: str) -> Principal:
    principal = IDENTITIES.get(token)
    if not principal:
        raise DomainError("unauthenticated", "Select a documented demo identity.", 401)
    return principal


def authorize(principal: Principal, workspace: str, operation: str = "read") -> None:
    if workspace not in principal.workspaces:
        raise DomainError("forbidden", "This identity cannot access this treasury workspace.", 403)
    roles = {"read": {"analyst", "approver", "auditor", "administrator"},
             "propose": {"analyst", "administrator"},
             "decide": {"approver", "administrator"}, "configure": {"administrator"}}
    if principal.role not in roles.get(operation, set()):
        raise DomainError("forbidden", "This role cannot perform the requested operation.", 403)


def check_checker(principal: Principal, maker: str, workspace: str) -> None:
    authorize(principal, workspace, "decide")
    if principal.actor == maker:
        raise DomainError("separation_of_duties", "The maker cannot decide their own proposal. A different approver is required.", 403)


def payment_fixtures() -> list[dict]:
    observed = datetime.now(timezone.utc).isoformat()
    records = [
        ("PAY-1042", "treasury-us", "Northstar Components", 12845000, "USD", "review", "verified", "Beneficiary reference mismatch", "ACH"),
        ("PAY-1043", "treasury-us", "Atlas Logistics", 6842000, "USD", "held", "verified", "Documentation review completed", "WIRE"),
        ("PAY-1044", "treasury-us", "Meridian Supplies", 3421800, "USD", "ready", "review_required", "Beneficiary verification pending", "ACH"),
        ("PAY-1045", "treasury-us", "Cedar Manufacturing", 21990000, "USD", "held", "blocked", "Sandbox compliance restriction", "WIRE"),
        ("PAY-1046", "treasury-us", "Harbor Services", 875000, "USD", "settled", "verified", "Completed sandbox record", "ACH"),
        ("PAY-2042", "treasury-eu", "Alpine Instruments", 9250000, "EUR", "review", "verified", "Invoice reference mismatch", "SEPA"),
    ]
    return [{"id": payment_id, "workspace": workspace, "amount_minor": amount, "currency": currency,
             "status": status, "version": 1, "rail": rail, "exception": exception,
             "beneficiary": {"id": "BEN-" + payment_id[4:], "name": name, "verification": verification,
                             "account_token": "demo_account_" + payment_id[4:]},
             "source": f"sandbox://{workspace}/payments/{payment_id}", "observed_at": observed, "updated_at": observed}
            for payment_id, workspace, name, amount, currency, status, verification, exception, rail in records]


def preview_action(payment: dict, action: str, reason: str) -> dict:
    reason = reason.strip()
    if action not in {"hold", "release"}:
        raise DomainError("validation", "Action must be hold or release.", 422)
    if not 12 <= len(reason) <= 500:
        raise DomainError("validation", "A decision reason must contain 12 to 500 characters.", 422)
    if action == "hold" and payment["status"] not in {"ready", "review"}:
        raise DomainError("invalid_transition", "Only ready or review payments can be held.", 409)
    if action == "release":
        if payment["status"] != "held":
            raise DomainError("invalid_transition", "Only held payments can be released.", 409)
        if payment["beneficiary"]["verification"] != "verified":
            raise DomainError("beneficiary_restricted", "Release requires a verified, unrestricted sandbox beneficiary.", 409)
    return {"payment_id": payment["id"], "action": action, "reason": reason,
            "from_status": payment["status"], "to_status": "held" if action == "hold" else "ready",
            "expected_version": payment["version"], "amount_minor": payment["amount_minor"],
            "currency": payment["currency"], "beneficiary_status": payment["beneficiary"]["verification"],
            "side_effect": "Change sandbox processing eligibility only; no transfer, settlement or bank connection.",
            "compensation": "A new opposite-action proposal with an independent approval and fresh policy checks."}