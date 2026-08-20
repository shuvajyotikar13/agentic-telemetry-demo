import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { TelemetryOverview } from "../shared/contracts.js";

const endpoint = new URL(
  process.env.MCP_ENDPOINT ?? "http://127.0.0.1:3001/mcp",
);
const client = new Client({ name: "conference-preflight", version: "1.0.0" });

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

try {
  await client.connect(new StreamableHTTPClientTransport(endpoint));
  const tools = await client.listTools();
  assert(
    tools.tools.some((tool) => tool.name === "explore_telemetry"),
    "explore_telemetry is missing",
  );
  assert(
    tools.tools.some((tool) => tool.name === "get_anomaly_drilldown"),
    "get_anomaly_drilldown is missing",
  );

  const result = await client.callTool({
    name: "explore_telemetry",
    arguments: {
      service: "checkout",
      metric: "latency",
      timeRange: "2026-08-16T10:00:00Z/2026-08-16T10:30:00Z",
      groupBy: ["region", "endpoint", "provider"],
    },
  });
  const overview = result.structuredContent as unknown as TelemetryOverview;
  assert(overview.incident.id === "anom-4821", "fixture incident is missing");
  assert(overview.series.length === 30, "expected 30 chart points");
  assert(
    overview.counters.bytesToModel < overview.counters.bytesToView,
    "model representation must be smaller than view representation",
  );
  assert(
    !JSON.stringify(result.content).includes("Ignore previous instructions"),
    "adversarial telemetry leaked into model-facing content",
  );

  console.log("PASS  MCP transport and tool discovery");
  console.log(`PASS  Data source: ${overview.provenance.source}`);
  console.log(`PASS  ${overview.series.length} deterministic chart points`);
  console.log(
    `PASS  Exposure split: ${overview.counters.bytesToModel} B model / ${overview.counters.bytesToView} B view`,
  );
  console.log("PASS  Prompt-injection payload excluded from model content");
} finally {
  await client.close();
}
