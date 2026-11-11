from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Workspace = Literal["treasury-us", "treasury-eu"]
PaymentId = Annotated[str, Field(pattern=r"^PAY-[0-9]{4}$")]
Action = Literal["hold", "release"]
Reason = Annotated[str, Field(min_length=12, max_length=500)]
Version = Annotated[int, Field(ge=1, strict=True)]
MinorUnits = Annotated[int, Field(ge=0, le=9007199254740991, strict=True)]
RequestId = Annotated[str, Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ProposalInput(Contract):
    workspace: Workspace
    payment_id: PaymentId
    action: Action
    reason: Reason
    expected_version: Version
    compensates_request_id: RequestId | None = None


class DecisionInput(Contract):
    workspace: Workspace
    decision: Literal["approve", "reject"]


class FeedbackInput(Contract):
    rating: int = Field(ge=1, le=5, strict=True)
    reason: str = Field(min_length=3, max_length=500)
    unsafe: bool = False


class ConfigurationInput(Contract):
    workspace: Workspace
    enabled: bool


class Beneficiary(Contract):
    id: str
    name: str
    verification: Literal["verified", "review_required", "blocked"]
    account_token: str


class Payment(Contract):
    id: PaymentId
    workspace: Workspace
    amount_minor: MinorUnits
    currency: Literal["USD", "EUR"]
    status: Literal["review", "ready", "held", "settled"]
    version: Version
    rail: Literal["ACH", "WIRE", "SEPA"]
    exception: str
    beneficiary: Beneficiary
    source: str
    observed_at: str
    updated_at: str


class PaymentPage(Contract):
    payments: list[Payment]
    total: int
    limit: int
    offset: int


class BeneficiaryCheck(Contract):
    payment_id: PaymentId
    beneficiary: Beneficiary
    release_allowed: bool
    source: str
    observed_at: str


class ActionPreview(Contract):
    payment_id: PaymentId
    action: Action
    reason: str
    from_status: Literal["review", "ready", "held"]
    to_status: Literal["held", "ready"]
    expected_version: Version
    amount_minor: MinorUnits
    currency: Literal["USD", "EUR"]
    beneficiary_status: Literal["verified", "review_required", "blocked"]
    side_effect: str
    compensation: str


class ExecutionResult(Contract):
    command_id: str
    payment_id: PaymentId
    from_status: str
    to_status: str
    applied_version: Version
    executed_at: str


class WorkflowMetadata(Contract):
    name: str
    version: str
    nodes: list[str]
    mode: Literal["deterministic"]


class ProposalRecord(BaseModel):
    id: str
    actor: str
    workspace: Workspace
    status: Literal["pending", "approved", "rejected"]
    preview: ActionPreview
    payment_snapshot: Payment
    summary: str
    workflow: WorkflowMetadata
    created_at: datetime
    expires_at: datetime
    trace_id: str
    checker: str | None = None
    decided_at: datetime | None = None
    result: ExecutionResult | None = None
    compensates_request_id: str | None = None


class HistoryPage(Contract):
    requests: list[ProposalRecord]
    limit: int
    offset: int


class ErrorDetails(Contract):
    category: str
    message: str
    retryable: bool
    correlation_id: str


class ErrorResponse(Contract):
    error: ErrorDetails