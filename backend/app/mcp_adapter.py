import asyncio
import json
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path

from mcp import Client
from mcp.client.stdio import StdioServerParameters
from mcp.shared.exceptions import MCPError

from .domain import DomainError
from .models import Payment
from .store import CAPABILITIES, PROTOCOL_VERSION


def exception_leaves(group):
    for child in group.exceptions:
        if isinstance(child, BaseExceptionGroup):
            yield from exception_leaves(child)
        else:
            yield child


class MCPAdapter:
    def __init__(self, store, tracer):
        self.store = store
        self.tracer = tracer
        self.failures = 0
        self.retry_after = 0.0

    @asynccontextmanager
    async def connect(self, actor, workspace, trace):
        self.store.guard(actor, workspace)
        if self.failures >= 3 and time.monotonic() < self.retry_after:
            raise DomainError("dependency_unavailable", "MCP circuit is cooling down. Retry after 15 seconds.", 503)
        params = StdioServerParameters(command=sys.executable, cwd=Path(__file__).resolve().parent.parent,
            args=["-m", "app.payment_mcp", "--actor", actor, "--workspace", workspace, "--trace", trace],
            env={"DATABASE_URL": self.store.dsn, "PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1",
                 "LANGSMITH_TRACING": "false", "LANGCHAIN_TRACING_V2": "false"})
        try:
            async with asyncio.timeout(25):
                async with Client(params, read_timeout_seconds=8) as client:
                    if client.protocol_version != PROTOCOL_VERSION:
                        raise DomainError("protocol_mismatch", "An unapproved MCP protocol baseline was negotiated.", 502)
                    yield client
            self.failures = 0
        except ExceptionGroup as error:
            errors = list(exception_leaves(error))
            domain = next((item for item in errors if isinstance(item, DomainError)), None)
            if domain:
                raise domain from error
            if any(isinstance(item, (TimeoutError, OSError, MCPError)) for item in errors):
                self.failures += 1
                self.retry_after = time.monotonic() + 15
                raise DomainError("dependency_unavailable", "MCP session failed. Retry safely with the same command identity.", 503) from error
            raise
        except (TimeoutError, OSError, MCPError) as error:
            self.failures += 1
            self.retry_after = time.monotonic() + 15
            raise DomainError("dependency_unavailable", "MCP server is unavailable. Retry safely with the same command identity.", 503) from error

    async def invoke(self, client, actor, workspace, name, arguments, trace):
        if name not in CAPABILITIES or CAPABILITIES[name][0] != "tool":
            raise DomainError("forbidden", "Unapproved tool invocation.", 403)
        operation = {"propose_payment_action": "propose", "decide_payment_action": "decide"}.get(name, "read")
        self.store.guard(actor, workspace, name, operation)
        outcome = "failed"
        try:
            with self.tracer.start_as_current_span("mcp.tools.call") as span:
                span.set_attribute("rpc.method", "tools/call")
                span.set_attribute("payment.capability", name)
                result = await client.call_tool(name, arguments)
            if result.is_error:
                text = "\n".join(item.text for item in result.content if item.type == "text")
                try:
                    detail = json.loads(text.removeprefix(f"Error executing tool {name}: "))
                except json.JSONDecodeError as error:
                    raise DomainError("provider_contract", "MCP returned an invalid error contract.", 502) from error
                raise DomainError(detail.get("category", "provider_error"), detail.get("message", "Payment tool failed."), int(detail.get("status", 502)))
            if not isinstance(result.structured_content, dict):
                raise DomainError("provider_contract", "MCP returned no structured object.", 502)
            outcome = "completed"
            return result.structured_content
        finally:
            self.store.record_event(actor, workspace, "tool." + name, arguments.get("request_id", arguments.get("payment_id", workspace)), outcome, trace)

    async def catalogue(self, actor, workspace, trace):
        async with self.connect(actor, workspace, trace) as client:
            tools = (await client.list_tools()).tools
            resources = (await client.list_resource_templates()).resource_templates
            prompts = (await client.list_prompts()).prompts
            found = [{"name": item.name, "kind": "tool", "description": item.description,
                      "input_schema": item.input_schema, "output_schema": item.output_schema,
                      "annotations": item.annotations.model_dump(mode="json", by_alias=True) if item.annotations else {}}
                     for item in tools]
            found += [{"name": item.name, "kind": "resource", "description": CAPABILITIES["payment_resource"][1], "uri": str(item.uri_template), "input_schema": {}} for item in resources]
            found += [{"name": item.name, "kind": "prompt", "description": item.description, "input_schema": {arg.name: "string" for arg in item.arguments or []}, "version": "1.0"} for item in prompts]
            if {item["name"] for item in found} != set(CAPABILITIES):
                raise DomainError("provider_contract", "The MCP server differs from the approved capability registry.", 502)
            config = self.store.configurations(actor, workspace)
            return [{**item, "owner": "Payment operations engineering", "effect": CAPABILITIES[item["name"]][2],
                     "enabled": True, "protocol_version": client.protocol_version} for item in found if config[item["name"]]]

    async def resource(self, actor, workspace, payment_id, trace):
        self.store.payment(actor, workspace, payment_id, "payment_resource")
        async with self.connect(actor, workspace, trace) as client:
            result = await client.read_resource(f"payment://{workspace}/payments/{payment_id}")
            if len(result.contents) != 1 or not hasattr(result.contents[0], "text"):
                raise DomainError("provider_contract", "Invalid MCP payment resource representation.", 502)
            return Payment.model_validate_json(result.contents[0].text)

    async def prompt(self, actor, workspace, payment_id, trace):
        self.store.payment(actor, workspace, payment_id, "exception_review")
        async with self.connect(actor, workspace, trace) as client:
            result = await client.get_prompt("exception_review", {"payment_id": payment_id})
            return {"name": "exception_review", "version": "1.0", "owner": "Payment operations engineering", "messages": [message.model_dump(mode="json") for message in result.messages]}