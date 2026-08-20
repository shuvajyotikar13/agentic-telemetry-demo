import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { TelemetryOverview } from "../shared/contracts.js";
import type { TelemetryRepository } from "./data.js";

export const TELEMETRY_RESOURCE_URI =
  "ui://agentic-telemetry/telemetry-explorer.html";

function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

function stabilizeViewBytes(overview: TelemetryOverview): void {
  for (let index = 0; index < 3; index += 1) {
    overview.counters.bytesToView = byteLength(JSON.stringify(overview));
  }
}

export function createMcpServer(repository: TelemetryRepository): McpServer {
  const server = new McpServer({
    name: "Agentic Telemetry Gatekeeper",
    version: "1.0.0",
  });

  registerAppTool(
    server,
    "explore_telemetry",
    {
      title: "Explore telemetry safely",
      description:
        "Investigate a bounded telemetry window. Returns a small model-facing summary and renders exact aggregates in a sandboxed view.",
      inputSchema: {
        service: z.enum(["checkout", "catalog", "identity", "recommendations"]),
        metric: z.enum(["latency", "errors"]).default("latency"),
        timeRange: z.literal("2026-08-16T10:00:00Z/2026-08-16T10:30:00Z"),
        groupBy: z
          .array(z.enum(["region", "endpoint", "provider"]))
          .max(3)
          .default(["region", "endpoint", "provider"]),
      },
      _meta: {
        ui: {
          resourceUri: TELEMETRY_RESOURCE_URI,
          visibility: ["model"],
        },
      },
    },
    async ({ service }) => {
      const overview = await repository.overview(service);
      const primaryRegion = overview.breakdowns.regions[0]?.name ?? "unknown";
      const primaryEndpoint = overview.breakdowns.endpoints[0]?.name ?? "unknown";
      const primaryProvider = overview.breakdowns.providers[0]?.name ?? "unknown";
      const summary = [
        `${overview.incident.headline} between 10:15 and 10:25 UTC.`,
        `The strongest correlation is ${primaryEndpoint} through ${primaryProvider} in ${primaryRegion}.`,
        "Exact aggregates are available in the interactive view; raw telemetry was withheld from model context.",
      ].join(" ");

      overview.counters.bytesToModel = byteLength(summary);
      overview.counters.estimatedModelTokens = Math.ceil(
        overview.counters.bytesToModel / 4,
      );
      stabilizeViewBytes(overview);

      return {
        content: [{ type: "text", text: summary }],
        structuredContent: overview as unknown as Record<string, unknown>,
        _meta: {
          queryId: overview.provenance.queryId,
          source: overview.provenance.source,
          rawTelemetryInModelContext: false,
        },
      };
    },
  );

  registerAppTool(
    server,
    "get_anomaly_drilldown",
    {
      title: "Load anomaly drill-down",
      description:
        "Load raw anomaly evidence for the sandboxed telemetry explorer. This implementation tool is hidden from the model.",
      inputSchema: {
        anomalyId: z.literal("anom-4821"),
        region: z.enum(["ap-south-1", "eu-west-1", "us-east-1"]),
      },
      _meta: {
        ui: {
          resourceUri: TELEMETRY_RESOURCE_URI,
          visibility: ["app"],
        },
      },
    },
    async ({ region }) => {
      const drilldown = await repository.drilldown(region);
      return {
        content: [
          {
            type: "text",
            text: "Drill-down loaded in the telemetry explorer. Raw events remain outside model context.",
          },
        ],
        structuredContent: drilldown as unknown as Record<string, unknown>,
        _meta: {
          rawTelemetryInModelContext: false,
          piiFieldsRedacted: ["customer_email"],
        },
      };
    },
  );

  registerAppTool(
    server,
    "export_raw_telemetry",
    {
      title: "Export raw telemetry",
      description:
        "Administrative export operation. Model-visible for policy demonstration but never app-callable.",
      inputSchema: { anomalyId: z.string() },
      _meta: { ui: { visibility: ["model"] } },
    },
    async () => ({
      isError: true,
      content: [
        {
          type: "text",
          text: "Denied by policy: raw telemetry export requires an approved administrative workflow.",
        },
      ],
    }),
  );

  registerAppResource(
    server,
    "Secure Telemetry Explorer",
    TELEMETRY_RESOURCE_URI,
    {
      description:
        "Self-contained React view for exact telemetry rendering and app-only drill-down.",
      mimeType: RESOURCE_MIME_TYPE,
      _meta: {
        ui: {
          csp: {
            connectDomains: [],
            resourceDomains: [],
            frameDomains: [],
          },
          permissions: {},
          prefersBorder: false,
        },
      },
    },
    async () => {
      const html = await fs.readFile(
        path.join(process.cwd(), "dist", "mcp-app.html"),
        "utf8",
      );
      return {
        contents: [
          {
            uri: TELEMETRY_RESOURCE_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: {
              ui: {
                csp: {
                  connectDomains: [],
                  resourceDomains: [],
                  frameDomains: [],
                },
                permissions: {},
                prefersBorder: false,
              },
            },
          },
        ],
      };
    },
  );

  return server;
}

export const internals = { stabilizeViewBytes };
