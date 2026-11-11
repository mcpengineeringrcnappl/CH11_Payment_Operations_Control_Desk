import json
import logging
import time

from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from opentelemetry.sdk.trace import TracerProvider


class Telemetry:
    def __init__(self):
        self.traces = TracerProvider()
        self.tracer = self.traces.get_tracer("payment-operations", "1.0.0")
        self.reader = InMemoryMetricReader()
        self.meters = MeterProvider(metric_readers=[self.reader])
        meter = self.meters.get_meter("payment-operations")
        self.requests = meter.create_counter("payments.http.requests")
        self.latency = meter.create_histogram("payments.http.duration", unit="ms")
        self.logger = logging.getLogger("uvicorn.error")

    async def observe(self, request, call_next):
        started = time.monotonic()
        with self.tracer.start_as_current_span("http.request") as span:
            request.state.trace_id = format(span.get_span_context().trace_id, "032x")
            response = await call_next(request)
            route = request.scope.get("route")
            attributes = {"http.request.method": request.method, "http.route": route.path if route else "unmatched", "http.response.status_code": response.status_code}
            for key, value in attributes.items():
                span.set_attribute(key, value)
            duration = (time.monotonic() - started) * 1000
            self.requests.add(1, attributes)
            self.latency.record(duration, attributes)
            response.headers["X-Correlation-ID"] = request.state.trace_id
            response.headers["Cache-Control"] = "no-store"
            self.logger.info(json.dumps({"event": "http.completed", **attributes, "duration_ms": round(duration), "correlation_id": request.state.trace_id}))
            return response

    def metrics(self):
        result = []
        data = self.reader.get_metrics_data()
        for resource in data.resource_metrics if data else []:
            for scope in resource.scope_metrics:
                for metric in scope.metrics:
                    result.append({"name": metric.name, "unit": metric.unit, "points": [{"attributes": dict(point.attributes), "value": getattr(point, "value", None), "count": getattr(point, "count", None), "sum": getattr(point, "sum", None)} for point in metric.data.data_points]})
        return {"metrics": result, "exporter": "local only; no external telemetry"}

    def close(self):
        self.meters.shutdown()
        self.traces.shutdown()