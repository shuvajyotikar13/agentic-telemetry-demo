import {
  AppBridge,
  getToolUiResourceUri,
  PostMessageTransport,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  BoundedSelection,
  TelemetryOverview,
} from "../../shared/contracts.js";
import "./styles.css";

type HostClient = Client;

interface AuditEvent {
  id: number;
  time: string;
  kind: "tool" | "data" | "context" | "policy" | "bridge";
  title: string;
  detail: string;
}

interface AppPayload {
  html: string;
  resourceMeta?: Record<string, unknown>;
  toolInput: Record<string, unknown>;
  toolResult: CallToolResult;
}

let clientPromise: Promise<HostClient> | null = null;

function getClient(): Promise<HostClient> {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    const client = new Client(
      { name: "Stage-safe Agent Host", version: "1.0.0" },
      {
        capabilities: {
          extensions: {
            "io.modelcontextprotocol/ui": {
              mimeTypes: [RESOURCE_MIME_TYPE],
            },
          },
        },
      },
    );
    const transport = new StreamableHTTPClientTransport(
      new URL("/mcp", window.location.origin),
    );
    await client.connect(transport);
    return client;
  })();
  return clientPromise;
}

function toolVisibility(tool: Tool): string[] {
  const meta = tool._meta as
    | { ui?: { visibility?: string[] } }
    | undefined;
  return meta?.ui?.visibility ?? ["model", "app"];
}

function SandboxedApp({
  client,
  payload,
  onContext,
  onAudit,
}: {
  client: HostClient;
  payload: AppPayload;
  onContext: (selection: BoundedSelection, bytes: number) => void;
  onAudit: (event: Omit<AuditEvent, "id" | "time">) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(870);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe?.contentWindow) return;
    let disposed = false;

    const bridge = new AppBridge(
      null,
      { name: "Stage-safe Agent Host", version: "1.0.0" },
      { serverTools: { listChanged: false }, logging: {} },
      {
        hostContext: {
          theme: "dark",
          displayMode: "inline",
          availableDisplayModes: ["inline", "fullscreen"],
          locale: "en-IN",
          timeZone: "Asia/Kolkata",
          platform: "web",
          containerDimensions: { width: 1060, maxHeight: 1100 },
          sandbox: {
            permissions: {},
            csp: {
              connectDomains: [],
              resourceDomains: [],
              frameDomains: [],
            },
          },
        },
      },
    );

    bridge.oncalltool = async (params) => {
      const listed = await client.listTools();
      const tool = listed.tools.find((candidate) => candidate.name === params.name);
      if (!tool || !toolVisibility(tool).includes("app")) {
        onAudit({
          kind: "policy",
          title: "UI tool call denied",
          detail: `${params.name} is not app-visible`,
        });
        throw new Error(
          `Host policy denied ${params.name}: tool visibility excludes app`,
        );
      }
      onAudit({
        kind: "tool",
        title: `App → ${params.name}`,
        detail: "Typed JSON-RPC tool call accepted",
      });
      const result = (await client.callTool(params)) as CallToolResult;
      onAudit({
        kind: "data",
        title: `${params.name} result`,
        detail: "structuredContent delivered to sandbox only",
      });
      return result;
    };

    bridge.onupdatemodelcontext = async (params) => {
      const selection = params.structuredContent as unknown as BoundedSelection;
      const bytes = new TextEncoder().encode(JSON.stringify(params)).byteLength;
      onContext(selection, bytes);
      onAudit({
        kind: "context",
        title: "Bounded context update",
        detail: `${bytes} bytes replaced the previous UI context`,
      });
      return {};
    };

    bridge.onopenlink = async ({ url }) => {
      onAudit({
        kind: "policy",
        title: "External navigation denied",
        detail: url,
      });
      return { isError: true };
    };

    bridge.addEventListener("sizechange", ({ height: nextHeight }) => {
      if (nextHeight) setHeight(Math.min(1120, Math.max(680, nextHeight)));
    });

    bridge.addEventListener("sandboxready", () => {
      const ui = (payload.resourceMeta?.ui ?? {}) as {
        csp?: {
          connectDomains?: string[];
          resourceDomains?: string[];
          frameDomains?: string[];
        };
        permissions?: Record<string, never>;
      };
      void bridge.sendSandboxResourceReady({
        html: payload.html,
        sandbox: "allow-scripts",
        csp: ui.csp,
        permissions: ui.permissions,
      });
      onAudit({
        kind: "bridge",
        title: "Sandbox resource loaded",
        detail: "Cross-origin proxy → inner opaque-origin iframe",
      });
    });

    bridge.addEventListener("initialized", () => {
      void (async () => {
        await bridge.sendToolInput({ arguments: payload.toolInput });
        await bridge.sendToolResult(payload.toolResult);
        onAudit({
          kind: "bridge",
          title: "MCP App initialized",
          detail: "JSON-RPC channel ready; tool result delivered",
        });
      })();
    });

    bridge.onerror = (bridgeError) => {
      onAudit({
        kind: "policy",
        title: "Bridge error",
        detail: bridgeError.message,
      });
    };

    const transport = new PostMessageTransport(
      iframe.contentWindow,
      iframe.contentWindow,
    );
    void bridge.connect(transport).then(() => {
      if (!disposed) {
        iframe.src = `http://127.0.0.1:3002/sandbox-proxy.html?session=${Date.now()}`;
      }
    });

    return () => {
      disposed = true;
      void bridge.close();
    };
  }, [client, payload, onAudit, onContext]);

  return (
    <iframe
      ref={iframeRef}
      className="app-frame"
      title="Sandboxed secure telemetry explorer"
      sandbox="allow-scripts allow-same-origin"
      style={{ height }}
    />
  );
}

function App() {
  const [status, setStatus] = useState<"connecting" | "ready" | "running" | "done" | "error">("connecting");
  const [client, setClient] = useState<HostClient | null>(null);
  const [dataSource, setDataSource] = useState<string>("checking");
  const [payload, setPayload] = useState<AppPayload | null>(null);
  const [summary, setSummary] = useState<string>();
  const [overview, setOverview] = useState<TelemetryOverview>();
  const [selection, setSelection] = useState<BoundedSelection>();
  const [contextBytes, setContextBytes] = useState(0);
  const [explained, setExplained] = useState(false);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const eventId = useRef(0);

  const addAudit = useCallback((event: Omit<AuditEvent, "id" | "time">) => {
    const now = new Date();
    setAudit((current) => [
      ...current,
      {
        ...event,
        id: ++eventId.current,
        time: now.toLocaleTimeString("en-GB", {
          hour12: false,
          minute: "2-digit",
          second: "2-digit",
        }),
      },
    ]);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [connectedClient, health] = await Promise.all([
          getClient(),
          fetch("/health").then((response) => response.json()) as Promise<{
            dataSource: string;
          }>,
        ]);
        setClient(connectedClient);
        setDataSource(health.dataSource);
        setStatus("ready");
        addAudit({
          kind: "bridge",
          title: "MCP connection ready",
          detail: `Streamable HTTP · ${health.dataSource}`,
        });
      } catch (connectionError) {
        setStatus("error");
        addAudit({
          kind: "policy",
          title: "Connection failed",
          detail:
            connectionError instanceof Error
              ? connectionError.message
              : String(connectionError),
        });
      }
    })();
  }, []);

  async function investigate() {
    if (!client || status === "running") return;
    setStatus("running");
    setExplained(false);
    setSelection(undefined);
    setPayload(null);
    const toolInput = {
      service: "checkout",
      metric: "latency",
      timeRange: "2026-08-16T10:00:00Z/2026-08-16T10:30:00Z",
      groupBy: ["region", "endpoint", "provider"],
    };

    try {
      addAudit({
        kind: "tool",
        title: "Agent → explore_telemetry",
        detail: "Constrained intent; no SQL and no credentials",
      });
      const tools = await client.listTools();
      const tool = tools.tools.find((candidate) => candidate.name === "explore_telemetry");
      if (!tool || !toolVisibility(tool).includes("model")) {
        throw new Error("explore_telemetry is not model-visible");
      }
      const result = (await client.callTool({
        name: "explore_telemetry",
        arguments: toolInput,
      })) as CallToolResult;
      const modelSummary = result.content
        ?.filter((item) => item.type === "text")
        .map((item) => (item.type === "text" ? item.text : ""))
        .join("\n");
      const nextOverview = result.structuredContent as unknown as TelemetryOverview;
      setSummary(modelSummary);
      setOverview(nextOverview);
      addAudit({
        kind: "data",
        title: "Split result received",
        detail: `${nextOverview.counters.bytesToModel} B to model · ${nextOverview.counters.bytesToView} B to view`,
      });

      const resourceUri = getToolUiResourceUri(tool);
      if (!resourceUri) throw new Error("Tool did not declare an MCP App resource");
      const resource = await client.readResource({ uri: resourceUri });
      const content = resource.contents.find(
        (item) => item.uri === resourceUri && "text" in item,
      );
      if (!content || !("text" in content) || typeof content.text !== "string") {
        throw new Error("MCP App resource did not contain HTML");
      }

      setPayload({
        html: content.text,
        resourceMeta: content._meta as Record<string, unknown> | undefined,
        toolInput,
        toolResult: result,
      });
      setStatus("done");
    } catch (runError) {
      setStatus("error");
      addAudit({
        kind: "policy",
        title: "Investigation failed",
        detail: runError instanceof Error ? runError.message : String(runError),
      });
    }
  }

  const acceptContext = useCallback((nextSelection: BoundedSelection, bytes: number) => {
    setSelection(nextSelection);
    setContextBytes(bytes);
  }, []);

  return (
    <div className="workspace">
      <header className="workspace-header">
        <div className="workspace-brand">
          <span className="logo">A</span>
          <div>
            <strong>Agent Workspace</strong>
            <small>secure incident investigation</small>
          </div>
        </div>
        <div className="header-status">
          <span className={`connection ${status}`}><i /> MCP {status}</span>
          <span>{dataSource}</span>
          <span>tenant: retail-apac</span>
        </div>
      </header>

      <div className="workspace-body">
        <aside className="rail left-rail">
          <div className="rail-label">Trust boundaries</div>
          <ol className="boundaries">
            <li className="active"><i>1</i><div><strong>Reasoning</strong><span>intent only</span></div></li>
            <li className={payload ? "active" : ""}><i>2</i><div><strong>Data plane</strong><span>ClickHouse gateway</span></div></li>
            <li className={payload ? "active" : ""}><i>3</i><div><strong>Sandboxed view</strong><span>exact rendering</span></div></li>
            <li className={selection ? "active" : ""}><i>4</i><div><strong>Context sync</strong><span>bounded update</span></div></li>
          </ol>
          <div className="invariants">
            <span>Security invariants</span>
            <p><b>✓</b> Credentials server-side</p>
            <p><b>✓</b> Arbitrary SQL denied</p>
            <p><b>✓</b> Raw rows excluded</p>
            <p><b>✓</b> UI calls mediated</p>
          </div>
        </aside>

        <main className="conversation">
          <div className="conversation-title">
            <div>
              <span>INC-4821</span>
              <h1>Checkout latency investigation</h1>
            </div>
            <span className="replay">Fixed replay · 10:00–10:30 UTC</span>
          </div>

          <div className="message user-message">
            <div className="avatar user">SJ</div>
            <div className="bubble">
              <span>You</span>
              <p>Why did checkout latency spike?</p>
            </div>
          </div>

          {!payload ? (
            <div className="run-card">
              <div>
                <span className="run-icon">⌁</span>
                <div>
                  <strong>Run the bounded investigation</strong>
                  <p>The agent will call one typed MCP tool. No SQL or raw events enter model context.</p>
                </div>
              </div>
              <button onClick={investigate} disabled={status !== "ready" && status !== "error"}>
                {status === "running" ? "Investigating…" : "Investigate"}
              </button>
            </div>
          ) : null}

          {summary ? (
            <div className="message agent-message">
              <div className="avatar agent">A</div>
              <div className="bubble">
                <span>Agent · model-visible evidence</span>
                <p>{summary}</p>
                {overview ? (
                  <div className="context-meter">
                    <strong>{overview.counters.bytesToModel} B</strong>
                    <span>entered model context</span>
                    <em>≈ {overview.counters.estimatedModelTokens} tokens</em>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {payload && client ? (
            <div className="embedded-app">
              <div className="embedded-label">
                <span>MCP App · isolated application surface</span>
                <strong>Cross-origin sandbox</strong>
              </div>
              <SandboxedApp
                client={client}
                payload={payload}
                onContext={acceptContext}
                onAudit={addAudit}
              />
            </div>
          ) : null}

          {selection ? (
            <div className="context-update">
              <div className="context-update-head">
                <span>UI → model context</span>
                <strong>{contextBytes} bytes · bounded selection only</strong>
              </div>
              <pre>{JSON.stringify(selection, null, 2)}</pre>
              <button onClick={() => setExplained(true)} disabled={explained}>
                {explained ? "Explained ✓" : "Explain selected anomaly"}
              </button>
            </div>
          ) : null}

          {explained && selection ? (
            <div className="message agent-message final-answer">
              <div className="avatar agent">A</div>
              <div className="bubble">
                <span>Agent · reasoning over bounded evidence</span>
                <p>
                  The spike is isolated to <b>{selection.endpoint}</b> in <b>{selection.region}</b> through <b>{selection.provider}</b>. Provider timeouts triggered upstream retries between {selection.timeRange}, amplifying checkout p99 without affecting the other regions. The malicious log value was quarantined in the view and did not influence this explanation.
                </p>
              </div>
            </div>
          ) : null}
        </main>

        <aside className="rail audit-rail">
          <div className="rail-label">Auditable channel</div>
          <div className="audit-list">
            {audit.length === 0 ? <p className="empty">JSON-RPC events will appear here.</p> : null}
            {audit.map((event) => (
              <article className={`audit-event ${event.kind}`} key={event.id}>
                <div><i /><span>{event.time}</span></div>
                <strong>{event.title}</strong>
                <p>{event.detail}</p>
              </article>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
