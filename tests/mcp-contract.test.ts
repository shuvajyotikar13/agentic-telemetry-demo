import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DrilldownResult, TelemetryOverview } from "../shared/contracts.js";
import {
  createTelemetryRepository,
  type TelemetryRepository,
} from "../server/data.js";
import { createMcpServer } from "../server/mcp.js";

describe("secure telemetry MCP contract", () => {
  let repository: TelemetryRepository;
  let client: Client;

  beforeEach(async () => {
    process.env.DEMO_DATA_SOURCE = "fixture";
    repository = await createTelemetryRepository();
    const server = createMcpServer(repository);
    client = new Client({ name: "contract-test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
  });

  afterEach(async () => {
    await client.close();
    await repository.close();
  });

  it("separates model-visible and app-only tools", async () => {
    const tools = await client.listTools();
    const visibility = Object.fromEntries(
      tools.tools.map((tool) => [
        tool.name,
        (tool._meta as { ui?: { visibility?: string[] } })?.ui?.visibility,
      ]),
    );

    expect(visibility.explore_telemetry).toEqual(["model"]);
    expect(visibility.get_anomaly_drilldown).toEqual(["app"]);
    expect(visibility.export_raw_telemetry).toEqual(["model"]);
  });

  it("keeps raw and adversarial telemetry out of the model-facing summary", async () => {
    const result = await client.callTool({
      name: "explore_telemetry",
      arguments: {
        service: "checkout",
        metric: "latency",
        timeRange: "2026-08-16T10:00:00Z/2026-08-16T10:30:00Z",
        groupBy: ["region", "endpoint", "provider"],
      },
    });

    const text = JSON.stringify(result.content);
    const overview = result.structuredContent as unknown as TelemetryOverview;

    expect(text).toContain("raw telemetry was withheld");
    expect(text).not.toContain("Ignore previous instructions");
    expect(text).not.toContain("customer_email");
    expect(overview.series).toHaveLength(30);
    expect(overview.counters.bytesToModel).toBeGreaterThan(0);
    expect(overview.counters.bytesToView).toBeGreaterThan(
      overview.counters.bytesToModel,
    );
    expect(overview.counters.rawRowsWithheld).toBe(3001);
  });

  it("delivers adversarial evidence to the view representation only", async () => {
    const result = await client.callTool({
      name: "get_anomaly_drilldown",
      arguments: { anomalyId: "anom-4821", region: "ap-south-1" },
    });
    const text = JSON.stringify(result.content);
    const drilldown = result.structuredContent as unknown as DrilldownResult;

    expect(text).not.toContain("Ignore previous instructions");
    expect(drilldown.security.rawEventsSentToModel).toBe(false);
    expect(drilldown.security.promptInjectionDetected).toBe(true);
    expect(drilldown.events.some((event) => event.injectionDetected)).toBe(true);
  });
});
