# Conference Demo Runbook

## Before leaving for the venue

1. Install dependencies with `npm install`.
2. Pull the ClickHouse image with `docker compose pull`.
3. Build once with `npm run build`.
4. Run `npm test`.
5. Copy the entire project and the ZIP file to a second machine or USB drive.
6. Keep the screenshots in `artifacts/` available as a no-runtime fallback.

## Twenty minutes before the session

```bash
docker compose up -d
npm run build
npm start
```

In a second terminal:

```bash
npm run preflight
```

Expected output includes:

```text
PASS  MCP transport and tool discovery
PASS  Data source: clickhouse
PASS  30 deterministic chart points
PASS  Prompt-injection payload excluded from model content
```

Then:

1. Open `http://127.0.0.1:3001`.
2. Confirm the top-right source badge says `clickhouse`.
3. Run the full interaction once.
4. Refresh the page so it is reset for the talk.
5. Increase browser zoom only if the venue display requires it; 90% works well on a 1440×900 projector.
6. Disable notifications, sleep, automatic updates, and screen dimming.

## Six-minute narration

### 0:00–0:35 — Ask the question

> “The SRE asks a simple question: why did checkout latency spike? The dangerous implementation would return thousands of telemetry rows directly to the model.”

Click **Investigate**.

### 0:35–1:20 — Show what the model received

Point to the white model-visible evidence card.

> “The model receives 257 bytes: the anomaly, time window, and strongest correlation. It receives no trace body, PII, database credential, or log message.”

Point to the exposure count rather than quoting a memorized value if ClickHouse produces a slightly different byte count.

### 1:20–2:30 — Show deterministic rendering

Point to the chart and the region, endpoint, and provider breakdowns.

> “The exact aggregates travel as `structuredContent` to the application. React renders them deterministically. The model selected the operation; ClickHouse performed the computation; code rendered the evidence.”

### 2:30–3:40 — Reveal the attack payload

Click **ap-south-1**.

> “This click invokes `get_anomaly_drilldown`, an app-only tool hidden from the model. One stored log entry contains a prompt injection asking for environment variables and credentials.”

Point to the red row.

> “React escapes it as text. It is evidence for the human—not an instruction for the model.”

### 3:40–4:35 — Return bounded state

Click **Share bounded selection**.

Point to the green context card outside the sandbox.

> “The UI does not send the selected traces back. It replaces its previous context with six typed fields: service, region, endpoint, provider, time range, and anomaly ID.”

### 4:35–5:20 — Enforce capability boundaries

Click **Test unauthorized raw export**.

> “The application now attempts a tool that is model-visible but not app-visible. The host rejects it before the tool runs. JSON-RPC is the channel; host policy is the authority.”

Point to the denial and the audit rail.

### 5:20–6:00 — Complete the investigation

Click **Explain selected anomaly**.

> “Reasoning resumes over the bounded selection. Retrieval, computation, and rendering remain deterministic. The model never needed the raw malicious payload.”

Final line:

> “The goal is not to give the model more data. It is to give every participant exactly the data and capability it needs—and nothing more.”

## Recovery paths

### ClickHouse does not start

Use the built-in fixture:

```bash
DEMO_DATA_SOURCE=fixture npm start
```

The UI shows `fixture`; all interactions and security properties remain identical. Say that the data is a deterministic incident replay.

### The page is blank

1. Confirm the server terminal shows ports 3001 and 3002.
2. Open `http://127.0.0.1:3001/health`.
3. Run `npm run preflight`.
4. Refresh with cache disabled.

### The sandboxed view does not appear

Use `artifacts/host-overview.png` while explaining the split contract, then continue with `artifacts/host-security-drilldown.png`.

### The demo runs slowly

- Switch to fixture mode.
- Avoid restarting or rebuilding on stage.
- Keep the browser open before the talk begins.
- Do not make Docker startup part of the presentation.

## Statements to avoid

- Do not say iframe sandboxing replaces backend authorization.
- Do not say hallucinations are eliminated; say the model is removed from deterministic computation and rendering paths.
- Do not say the raw data is absent from the host. It is absent from model context and present in the isolated application.
- Do not call the stage-safe host an offline LLM. The MCP path is real; the final local explanation is scripted for reliability.
