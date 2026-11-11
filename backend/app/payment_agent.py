from typing import TypedDict

from langchain_core.prompts import PromptTemplate
from langgraph.graph import END, START, StateGraph

from .models import ActionPreview, BeneficiaryCheck, Payment, ProposalRecord


class PaymentState(TypedDict, total=False):
    payment: dict
    beneficiary: dict
    preview: dict
    briefing: str
    proposal: dict


class PaymentAgent:
    def __init__(self, adapter):
        self.adapter = adapter
        self.template = PromptTemplate.from_template(
            "{action} proposal for {payment_id}: {from_status} to {to_status}, expected version {expected_version}. "
            "Beneficiary status: {beneficiary_status}. Source: {source}. Synthetic eligibility change only; "
            "a different authorized checker must approve before any state change."
        )

    async def run(self, actor, payload, key, trace):
        async with self.adapter.connect(actor, payload.workspace, trace) as client:
            async def invoke(name, arguments):
                return await self.adapter.invoke(client, actor, payload.workspace, name, arguments, trace)

            async def lookup(state: PaymentState):
                result = await invoke("payment_lookup", {"payment_id": payload.payment_id})
                return {"payment": Payment.model_validate(result).model_dump()}

            async def verify(state: PaymentState):
                result = await invoke("verify_beneficiary", {"payment_id": payload.payment_id})
                return {"beneficiary": BeneficiaryCheck.model_validate(result).model_dump()}

            arguments = payload.model_dump(exclude={"workspace"})

            async def dry_run(state: PaymentState):
                result = await invoke("dry_run_action", arguments)
                return {"preview": ActionPreview.model_validate(result).model_dump()}

            async def brief(state: PaymentState):
                return {"briefing": self.template.format(**state["preview"], source=state["payment"]["source"])}

            async def propose(state: PaymentState):
                result = await invoke("propose_payment_action", {**arguments, "idempotency_key": key, "briefing": state["briefing"]})
                return {"proposal": ProposalRecord.model_validate(result).model_dump(mode="json")}

            graph = StateGraph(PaymentState)
            for name, function in [("lookup", lookup), ("verify", verify), ("dry_run", dry_run), ("brief", brief), ("propose", propose)]:
                graph.add_node(name, function)
            for source, target in [(START, "lookup"), ("lookup", "verify"), ("verify", "dry_run"), ("dry_run", "brief"), ("brief", "propose"), ("propose", END)]:
                graph.add_edge(source, target)
            state = await graph.compile().ainvoke({})
            return state["proposal"]