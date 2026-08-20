# The Model Shouldn't See Your Raw Data

An offline-first conference demo for **zero-trust agentic APIs with MCP Apps**.

The project implements the complete presentation path:

```mermaid
flowchart LR
    A[Agent intent] --> B[MCP gatekeeper]
    B --> C[(ClickHouse)]
    B --> D[Small model summary]
    B --> E[Structured UI result]
    E --> F[Sandboxed React view]
    F -->|bounded selection| A
```

It demonstrates that one tool call can return separate representations for separate trust domains:

- A small `content` summary for model reasoning
- Exact `structuredContent` for deterministic rendering
- An app-only drill-down tool hidden from the model
- A bounded `ui/update-model-context` request
- A model-only export tool that the host denies when called by the UI
- A malicious prompt-injection string rendered as escaped telemetry, never model-facing text

## What is real—and what is stage-safe

The MCP server, Streamable HTTP transport, MCP tool/resource contracts, JSON-RPC bridge, app-only tool call, model-context update, React application, and cross-origin double-iframe sandbox are real.

The included **Agent Workspace** uses deterministic intent routing and a scripted final explanation so the six-minute demo works without an external model or conference Wi-Fi. This is intentionally visible in the project documentation; do not claim that the local host contains an offline LLM. The same MCP endpoint can be connected to an MCP Apps-capable host for a model-driven run.

## Quick start with ClickHouse

Requirements:

- Node.js 20 or newer
- Docker with Compose

```bash
npm install
docker compose up -d
npm run demo
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001).

In another terminal, validate the live endpoint:

```bash
npm run preflight
```

The server uses the fixed incident window `2026-08-16 10:00–10:30 UTC`, so every rehearsal produces the same chart and anomaly.

## Stage-safe mode without Docker

The repository includes a deterministic fixture with the same contract and attack payload:

```bash
npm install
npm run build
DEMO_DATA_SOURCE=fixture npm start
```

If `DEMO_DATA_SOURCE=auto`—the default—the server uses ClickHouse when reachable and falls back to the fixture otherwise. The UI always displays the active source.

## Six-minute interaction sequence

1. Open the workspace. The question is already present: **“Why did checkout latency spike?”**
2. Click **Investigate**.
3. Point to the model-visible evidence card: only the bounded summary entered context.
4. Point to the exact p99 chart and the three breakdowns rendered by the MCP App.
5. Click the anomalous **ap-south-1** row.
6. Show the malicious telemetry string in the red evidence row.
7. Click **Share bounded selection**.
8. Point to the green host card: only six typed fields crossed back into model context.
9. Click **Test unauthorized raw export** and show the host visibility denial.
10. Click **Explain selected anomaly** to finish the investigation.

The detailed narration and recovery paths are in [RUNBOOK.md](RUNBOOK.md).

## API contracts

### Model-visible tool

`explore_telemetry` accepts constrained intent—not SQL:

```json
{
  "service": "checkout",
  "metric": "latency",
  "timeRange": "2026-08-16T10:00:00Z/2026-08-16T10:30:00Z",
  "groupBy": ["region", "endpoint", "provider"]
}
```

Visibility:

```json
{ "ui": { "visibility": ["model"] } }
```

### App-only tool

`get_anomaly_drilldown` returns exact raw evidence to the sandboxed application. Its model-facing `content` contains only a safe status line.

```json
{ "ui": { "visibility": ["app"] } }
```

### Bounded context update

The view returns only:

```json
{
  "service": "checkout",
  "region": "ap-south-1",
  "endpoint": "/api/checkout/confirm",
  "provider": "razorpay",
  "timeRange": "10:15–10:25 UTC",
  "anomalyId": "anom-4821"
}
```

It does not return trace bodies, customer identifiers, log messages, or credentials.

## Repository map

| Path | Purpose |
|---|---|
| `server/mcp.ts` | MCP tools, visibility policy, split tool results, UI resource |
| `server/data.ts` | ClickHouse repository, bounded queries, deterministic fallback |
| `src/app/` | Sandboxed React telemetry explorer |
| `src/host/` | Offline stage host and audited MCP Apps bridge |
| `public/sandbox-proxy.html` | Cross-origin outer sandbox and message forwarding |
| `clickhouse/init/` | Schema and deterministic 12,001-row incident dataset |
| `tests/` | Contract tests for visibility and data separation |
| `scripts/preflight.ts` | Live endpoint validation before going on stage |

## Verification

```bash
npm run build
npm test
```

The tests verify:

- Model-visible versus app-only tool metadata
- The malicious instruction is absent from model-facing `content`
- The exact attack payload is present in UI-facing `structuredContent`
- The model representation is smaller than the application representation

## Production caveats

This is a conference reference implementation, not a deployable authentication system. Before production use, add workload/user authentication, per-tenant authorization, secret management, audit retention, result-handle expiry, CSRF protections appropriate to the host, and a reviewed sandbox proxy implementation. See [SECURITY.md](SECURITY.md).
